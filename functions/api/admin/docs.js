
import { requireAdmin } from "./_auth.js";

const MIME_MAP = {
  pdf: "application/pdf",
  html: "text/html; charset=utf-8",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
};

export async function onRequestPost({ request, env }) {
  try {
    if (!(await requireAdmin(request, env))) {
      return Response.json(
        { success: false, error: "Unauthorized" },
        { status: 401 }
      );
    }

    const form = await request.formData();
    const postId = String(form.get("post_id") || "").trim();
    const file = form.get("file");

    if (!postId || !file || typeof file === "string") {
      return Response.json(
        { success: false, error: "Post ID and file are required." },
        { status: 400 }
      );
    }

    if (!Number.isFinite(file.size) || file.size < 1 || file.size > 25 * 1024 * 1024) {
      return Response.json(
        { success: false, error: "File size must be between 1 byte and 25 MB." },
        { status: 400 }
      );
    }

    const filename = String(file.name || "");
    const ext = filename.split(".").pop().toLowerCase();

    if (!MIME_MAP[ext]) {
      return Response.json(
        { success: false, error: "Only PDF, HTML and DOCX files are allowed." },
        { status: 400 }
      );
    }

    const post = await env.DB.prepare(
      "SELECT id FROM posts WHERE id = ?"
    ).bind(postId).first();

    if (!post) {
      return Response.json(
        { success: false, error: "Post not found." },
        { status: 404 }
      );
    }

    const r2Key = `docs/${postId}.${ext}`;

    const stored = await env.DOCS_BUCKET.put(r2Key, await file.arrayBuffer(), {
      onlyIf: { etagDoesNotMatch: "*" },
      httpMetadata: {
        contentType: MIME_MAP[ext]
      }
    });

    if (!stored) {
      return Response.json(
        { success: false, error: "A document already exists for this post; it was not overwritten." },
        { status: 409 }
      );
    }

    await env.DB.prepare(
      "UPDATE posts SET r2_key = ? WHERE id = ?"
    ).bind(r2Key, postId).run();

    return Response.json({
      success: true,
      message: "Document uploaded successfully."
    });

  } catch (error) {
    return Response.json(
      { success: false, error: "Unable to upload document." },
      { status: 500 }
    );
  }
}
