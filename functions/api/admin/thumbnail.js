import { requireAdmin } from "./_auth.js";

const MAX_SIZE = 5 * 1024 * 1024;

function detectImage(bytes) {
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) return "image/jpeg";
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) return "image/png";
  if (
    bytes.length >= 12 &&
    String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
    String.fromCharCode(...bytes.slice(8, 12)) === "WEBP"
  ) return "image/webp";
  return null;
}

export async function onRequestPost({ request, env }) {
  if (!(await requireAdmin(request, env))) {
    return Response.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const form = await request.formData();
    const postId = String(form.get("post_id") || "").trim();
    const file = form.get("file");

    if (!postId || !file || typeof file === "string") {
      return Response.json({ success: false, error: "Post ID and file are required." }, { status: 400 });
    }
    if (file.size < 1 || file.size > MAX_SIZE) {
      return Response.json({ success: false, error: "Thumbnail must be between 1 byte and 5 MB." }, { status: 400 });
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const contentType = detectImage(bytes);
    if (!contentType) {
      return Response.json({ success: false, error: "Only JPEG, PNG and WebP images are allowed." }, { status: 400 });
    }

    const post = await env.DB.prepare(
      "SELECT id FROM posts WHERE id = ?"
    ).bind(postId).first();
    if (!post) {
      return Response.json({ success: false, error: "Post not found." }, { status: 404 });
    }

    const r2Key = `thumbnails/${postId}`;
    await env.DOCS_BUCKET.put(r2Key, bytes, {
      httpMetadata: { contentType, cacheControl: "public, max-age=3600" }
    });

    const thumbnailUrl = `/api/thumbnails/${encodeURIComponent(postId)}`;
    await env.DB.prepare(
      "UPDATE posts SET thumbnail_url = ? WHERE id = ?"
    ).bind(thumbnailUrl, postId).run();

    return Response.json({ success: true, thumbnail_url: thumbnailUrl });
  } catch {
    return Response.json({ success: false, error: "Unable to upload thumbnail." }, { status: 500 });
  }
}
