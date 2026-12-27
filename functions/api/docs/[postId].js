const MIME_MAP = {
  pdf: "application/pdf",
  html: "text/html; charset=utf-8",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

export async function onRequestGet({ request, env, params }) {
  const authHeader = request.headers.get("Authorization") || "";
  if (!authHeader.startsWith("Bearer ")) {
    return Response.json({ error: "Login required" }, { status: 401 });
  }

  const userRes = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: { Authorization: authHeader, apikey: env.SUPABASE_SERVICE_ROLE_KEY },
  });
  if (!userRes.ok) return Response.json({ error: "Invalid session" }, { status: 401 });
  const user = await userRes.json();
  const isAdmin = user.email === "rwandapastpapers@gmail.com";

  const url = new URL(request.url);
  const purpose = url.searchParams.get("mode") === "exam" ? "exam_access" : "pdf_download";

  const headers = {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
  };

  if (!isAdmin) {
    const entRes = await fetch(
      `${env.SUPABASE_URL}/rest/v1/entitlements?user_id=eq.${user.id}&post_id=eq.${params.postId}&purpose=eq.${purpose}&select=id&limit=1`,
      { headers }
    );
    const ent = await entRes.json();
    if (!Array.isArray(ent) || ent.length === 0) {
      const fee = purpose === "exam_access" ? "100 RWF" : "2,000 RWF";
      return Response.json({ error: `Payment of ${fee} required` }, { status: 403 });
    }
  }

  const postRes = await fetch(
    `${env.SUPABASE_URL}/rest/v1/posts?id=eq.${params.postId}&select=r2_key&limit=1`,
    { headers }
  );
  const [post] = await postRes.json();
  if (!post?.r2_key) return Response.json({ error: "Document not found" }, { status: 404 });

  const obj = await env.DOCS_BUCKET.get(post.r2_key);
  if (!obj) return Response.json({ error: "File missing in R2" }, { status: 404 });

  const ext = post.r2_key.split(".").pop().toLowerCase();
  const filename = post.r2_key.split("/").pop();
  const disposition =
    purpose === "exam_access" && ext === "html" ? "inline" : `attachment; filename="${filename}"`;

  return new Response(obj.body, {
    headers: {
      "Content-Type": MIME_MAP[ext] || "application/octet-stream",
      "Content-Disposition": disposition,
      "Cache-Control": "private, no-store",
    },
  });
}
