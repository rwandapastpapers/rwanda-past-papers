function toBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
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

  return toBase64Url(new Uint8Array(signature));
}

export async function onRequestPost({ request, env }) {
  try {
    if (!env.ADMIN_PASSWORD || !env.ADMIN_SESSION_SECRET) {
      return Response.json(
        { success: false, error: "Admin authentication is not configured." },
        { status: 500 }
      );
    }

    const data = await request.json();
    const password = data?.password;

    if (typeof password !== "string" || password.length > 200) {
      return Response.json(
        { success: false, error: "Invalid login details." },
        { status: 400 }
      );
    }

    const supplied = new TextEncoder().encode(password);
    const expected = new TextEncoder().encode(env.ADMIN_PASSWORD);

    let difference = supplied.length ^ expected.length;
    const length = Math.max(supplied.length, expected.length);

    for (let i = 0; i < length; i++) {
      difference |= (supplied[i] || 0) ^ (expected[i] || 0);
    }

    if (difference !== 0) {
      return Response.json(
        { success: false, error: "Incorrect password." },
        { status: 401 }
      );
    }

    const payload = {
      role: "admin",
      exp: Math.floor(Date.now() / 1000) + 8 * 60 * 60,
      nonce: crypto.randomUUID()
    };

    const encoded = toBase64Url(
      new TextEncoder().encode(JSON.stringify(payload))
    );

    const signature = await sign(encoded, env.ADMIN_SESSION_SECRET);
    const token = `${encoded}.${signature}`;

    return new Response(
      JSON.stringify({ success: true, message: "Admin login successful." }),
      {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
          "Set-Cookie": `rpp_admin_session=${token}; HttpOnly; Secure; SameSite=Strict; Path=/api/admin; Max-Age=28800`
        }
      }
    );
  } catch {
    return Response.json(
      { success: false, error: "Unable to process login." },
      { status: 400 }
    );
  }
}
