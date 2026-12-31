export async function onRequestGet({ params, env }) {
  try {
    const postId = String(params.postId || "").trim();
    if (!postId) {
      return new Response("Thumbnail not found.", { status: 404 });
    }

    const post = await env.DB.prepare(
      "SELECT thumbnail_url FROM posts WHERE id = ? AND status = 'published'"
    ).bind(postId).first();

    const expectedUrl = `/api/thumbnails/${encodeURIComponent(postId)}`;
    if (!post || post.thumbnail_url !== expectedUrl) {
      return new Response("Thumbnail not found.", { status: 404 });
    }

    const object = await env.DOCS_BUCKET.get(`thumbnails/${postId}`);
    if (!object) {
      return new Response("Thumbnail not found.", { status: 404 });
    }

    return new Response(object.body, {
      headers: {
        "Content-Type": object.httpMetadata?.contentType || "application/octet-stream",
        "Cache-Control": "public, max-age=3600",
        "X-Content-Type-Options": "nosniff"
      }
    });
  } catch {
    return new Response("Unable to load thumbnail.", { status: 500 });
  }
}
