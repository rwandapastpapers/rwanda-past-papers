
async function hashToken(token) {
  const data = new TextEncoder().encode(token);
  const hash = await crypto.subtle.digest("SHA-256", data);

  return Array.from(new Uint8Array(hash), byte =>
    byte.toString(16).padStart(2, "0")
  ).join("");
}

const MIME_MAP = {
  pdf: "application/pdf",
  html: "text/html; charset=utf-8",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
};

export async function onRequestGet({ request, env, params }) {
  try {
    const authHeader = request.headers.get("Authorization") || "";
    const match = authHeader.match(/^Bearer\s+([a-f0-9]{64})$/i);

    if (!match) {
      return Response.json(
        { success: false, error: "Valid access token required." },
        { status: 401 }
      );
    }

    const postId = String(params.postId || "").trim();
    const url = new URL(request.url);
    const purpose = url.searchParams.get("mode") === "exam"
      ? "exam_access"
      : "pdf_download";

    if (!postId) {
      return Response.json(
        { success: false, error: "Post ID is required." },
        { status: 400 }
      );
    }

    const tokenHash = await hashToken(match[1].toLowerCase());

    const entitlement = await env.DB.prepare(`
      SELECT
        e.id,
        e.purpose,
        p.r2_key,
        p.title_en
      FROM entitlements e
      INNER JOIN posts p ON p.id = e.post_id
      INNER JOIN payments payment ON payment.id = e.payment_id
      WHERE e.token_hash = ?
        AND e.post_id = ?
        AND e.purpose = ?
        AND e.status = 'active'
        AND payment.status = 'approved'
        AND p.status = 'published'
        AND (
          e.expires_at IS NULL
          OR e.expires_at > CURRENT_TIMESTAMP
        )
      LIMIT 1
    `).bind(tokenHash, postId, purpose).first();

    if (!entitlement) {
      return Response.json(
        {
          success: false,
          error: purpose === "exam_access"
            ? "Exam access requires an approved payment of 100 RWF."
            : "PDF download requires an approved payment of 2,000 RWF."
        },
        { status: 403 }
      );
    }

    if (!entitlement.r2_key) {
      return Response.json(
        { success: false, error: "Document has not been uploaded yet." },
        { status: 404 }
      );
    }

    const ext = entitlement.r2_key.split(".").pop().toLowerCase();
    const contentType = MIME_MAP[ext];

    if (!contentType) {
      return Response.json(
        { success: false, error: "Unsupported document format." },
        { status: 415 }
      );
    }

    const object = await env.DOCS_BUCKET.get(entitlement.r2_key);

    if (!object) {
      return Response.json(
        { success: false, error: "Document not found in R2." },
        { status: 404 }
      );
    }

    const filename = `${postId}.${ext}`;
    const disposition =
      purpose === "exam_access" && ext === "html"
        ? "inline"
        : `attachment; filename="${filename}"`;

    return new Response(object.body, {
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": disposition,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff"
      }
    });

  } catch (error) {
    return Response.json(
      { success: false, error: "Unable to open document." },
      { status: 500 }
    );
  }
}
