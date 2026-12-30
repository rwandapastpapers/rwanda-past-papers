function fromBase64Url(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - base64.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}

async function sign(value, secret) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(value)
  );

  let binary = "";
  for (const byte of new Uint8Array(signature)) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false;

  let result = 0;
  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return result === 0;
}

export async function readAdminSession(request, env) {
  if (!env.ADMIN_SESSION_SECRET) return null;

  const cookie = request.headers.get("Cookie") || "";
  const match = cookie.match(/(?:^|;\s*)rpp_admin_session=([^;]+)/);

  if (!match) return null;

  let payload;
  try {
    const parts = match[1].split(".");
    if (parts.length !== 2) return null;

    const [encoded, suppliedSignature] = parts;
    const expectedSignature = await sign(
      encoded,
      env.ADMIN_SESSION_SECRET
    );

    if (!constantTimeEqual(suppliedSignature, expectedSignature)) {
      return null;
    }

    payload = JSON.parse(
      new TextDecoder().decode(fromBase64Url(encoded))
    );
  } catch {
    return null;
  }

  if (
    payload &&
    typeof payload === "object" &&
    payload.role === "admin" &&
    Number.isInteger(payload.exp) &&
    payload.exp > Math.floor(Date.now() / 1000) &&
    typeof payload.nonce === "string"
  ) {
    if (!env.DB) throw new Error("Missing DB binding for admin sessions.");

    const session = await env.DB.prepare(
      "SELECT expires_at FROM admin_sessions WHERE nonce = ?"
    ).bind(payload.nonce).first();

    if (Number(session?.expires_at) !== payload.exp) return null;
    return payload;
  }

  return null;
}

export async function requireAdmin(request, env) {
  try {
    return Boolean(await readAdminSession(request, env));
  } catch (error) {
    console.error("Admin session lookup failed:", error);
    return false;
  }
}
