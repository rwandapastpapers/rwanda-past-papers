const MIME_MAP = {
  pdf: "application/pdf",
  html: "text/html; charset=utf-8",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

export async function onRequestPost({ request, env }) {
  const authHeader = request.headers.get("Authorization") || "";
  if (!authHeader.startsWith("Bearer ")) {
    return Response.json({ error: "Login required" }, { status: 401 });
  }

  const userRes = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: { Authorization: authHeader, apikey: env.SUPABASE_SERVICE_ROLE_KEY },
  });
  if (!userRes.ok) return Response.json({ error: "Invalid session" }, { status: 401 });
  const user = await userRes.json();
  if (user.email !== "rwandapastpapers@gmail.com") {
    return Response.json({ error: "Admin only" }, { status: 403 });
  }

  const form = await request.formData();
  const post_id = String(form.get("post_id") || "");
  const file = form.get("file");
  if (!post_id || !file || typeof file === "string") {
    return Response.json({ error: "post_id and file required" }, { status: 400 });
  }

  const ext = file.name.split(".").pop().toLowerCase();
  if (!MIME_MAP[ext]) {
    return Response.json({ error: "Only .pdf, .html, or .docx allowed" }, { status: 400 });
  }

  const r2_key = `docs/${post_id}.${ext}`;
  await env.DOCS_BUCKET.put(r2_key, await file.arrayBuffer(), {
    httpMetadata: { contentType: MIME_MAP[ext] },
  });

  await fetch(`${env.SUPABASE_URL}/rest/v1/posts?id=eq.${post_id}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    },
    body: JSON.stringify({ r2_key }),
  });

  return Response.json({ ok: true, r2_key });
}
