
async function hashToken(token) {
  const data = new TextEncoder().encode(token);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash), b =>
    b.toString(16).padStart(2, "0")
  ).join("");
}

export async function onRequestGet({ request, env }) {
  try {
    const authorization = request.headers.get("Authorization") || "";
    const tokenMatch = authorization.match(/^Bearer\s+([a-f0-9]{64})$/i);

    if (!tokenMatch) {
      return Response.json(
        { success: false, error: "Valid access token required." },
        { status: 401 }
      );
    }

    const url = new URL(request.url);
    const postId = url.searchParams.get("post_id");
    const purpose = url.searchParams.get("purpose");

    if (!postId || !["exam_access", "pdf_download"].includes(purpose)) {
      return Response.json(
        { success: false, error: "Invalid resource details." },
        { status: 400 }
      );
    }

    const tokenHash = await hashToken(tokenMatch[1].toLowerCase());

    const entitlement = await env.DB.prepare(`
      SELECT e.id, p.r2_key, p.title_en
      FROM entitlements e
      INNER JOIN posts p ON p.id = e.post_id
      INNER JOIN payments payment ON payment.id = e.payment_id
      WHERE e.token_hash = ?
        AND e.post_id = ?
        AND e.purpose = ?
        AND e.status = 'active'
        AND payment.status = 'approved'
        AND p.status = 'published'
        AND (e.expires_at IS NULL OR e.expires_at > CURRENT_TIMESTAMP)
      LIMIT 1
    `).bind(tokenHash, postId, purpose).first();

    if (!entitlement) {
      return Response.json(
        { success: false, error: "Access denied or entitlement expired." },
        { status: 403 }
      );
    }

    if (!entitlement.r2_key) {
      return Response.json(
        { success: false, error: "This resource is not available yet." },
        { status: 404 }
      );
    }

    const object = await env.DOCS_BUCKET.get(entitlement.r2_key);

    if (!object) {
      return Response.json(
        { success: false, error: "Resource file not found." },
        { status: 404 }
      );
    }

    const contentType =
      object.httpMetadata?.contentType || "application/octet-stream";

    return new Response(object.body, {
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": purpose === "pdf_download"
          ? 'attachment; filename="rwanda-past-paper"'
          : "inline",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff"
      }
    });
  } catch (error) {
    return Response.json(
      { success: false, error: "Unable to open this resource." },
      { status: 500 }
    );
  }
}
