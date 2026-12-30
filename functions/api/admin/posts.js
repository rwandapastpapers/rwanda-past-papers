
import { requireAdmin } from "./_auth.js";

function parsePost(post) {
  try {
    post.resources = JSON.parse(post.resources || "[]");
  } catch {
    post.resources = [];
  }
  return post;
}

function clean(value) {
  return typeof value === "string" ? value.trim() : "";
}

export async function onRequestGet({ request, env }) {
  try {
    if (!(await requireAdmin(request, env))) {
      return Response.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const result = await env.DB.prepare(
      "SELECT * FROM posts ORDER BY created_at DESC"
    ).all();

    return Response.json({
      success: true,
      posts: (result.results || []).map(parsePost)
    }, {
      headers: { "Cache-Control": "no-store" }
    });
  } catch {
    return Response.json({ success: false, error: "Unable to load posts." }, { status: 500 });
  }
}

export async function onRequestPost({ request, env }) {
  try {
    if (!(await requireAdmin(request, env))) {
      return Response.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();

    const type = clean(body.type);
    const title = clean(body.title_en);
    const summary = clean(body.summary_en);
    const status = body.status === "published" ? "published" : "draft";

    if (!type || !title || !summary) {
      return Response.json({
        success: false,
        error: "Type, English title and English summary are required."
      }, { status: 400 });
    }

    const resources = Array.isArray(body.resources)
      ? JSON.stringify(body.resources)
      : "[]";

    const id = crypto.randomUUID();

    await env.DB.prepare(`
      INSERT INTO posts (
        id, type, status, title_en, title_rw, summary_en, summary_rw,
        content_en, content_rw, deadline, application_url, video_url,
        thumbnail_url, resources, r2_key
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      id,
      type,
      status,
      title,
      clean(body.title_rw),
      summary,
      clean(body.summary_rw),
      clean(body.content_en),
      clean(body.content_rw),
      clean(body.deadline),
      clean(body.application_url),
      clean(body.video_url),
      clean(body.thumbnail_url),
      resources,
      clean(body.r2_key) || null
    ).run();

    return Response.json({ success: true, id }, { status: 201 });
  } catch {
    return Response.json({ success: false, error: "Unable to create post." }, { status: 500 });
  }
}

export async function onRequestPut({ request, env }) {
  try {
    if (!(await requireAdmin(request, env))) {
      return Response.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const id = clean(body.id);

    if (!id) {
      return Response.json({ success: false, error: "Post ID is required." }, { status: 400 });
    }

    const existing = await env.DB.prepare(
      "SELECT * FROM posts WHERE id = ?"
    ).bind(id).first();

    if (!existing) {
      return Response.json({ success: false, error: "Post not found." }, { status: 404 });
    }

    const fields = [
      "type", "status", "title_en", "title_rw", "summary_en", "summary_rw",
      "content_en", "content_rw", "deadline", "application_url", "video_url",
      "thumbnail_url", "resources", "r2_key"
    ];

    const values = fields.map(field => {
      if (field === "resources") {
        return body.resources === undefined
          ? existing.resources
          : JSON.stringify(Array.isArray(body.resources) ? body.resources : []);
      }

      if (body[field] === undefined) return existing[field];

      if (field === "status") {
        return ["draft", "published"].includes(body.status)
          ? body.status
          : existing.status;
      }

      return typeof body[field] === "string"
        ? body[field].trim()
        : existing[field];
    });

    if (!clean(values[0]) || !clean(values[2]) || !clean(values[4])) {
      return Response.json({
        success: false,
        error: "Type, English title and English summary are required."
      }, { status: 400 });
    }

    const assignments = fields.map(field => `${field} = ?`).join(", ");

    await env.DB.prepare(
      `UPDATE posts SET ${assignments} WHERE id = ?`
    ).bind(...values, id).run();

    return Response.json({ success: true, id });
  } catch {
    return Response.json({ success: false, error: "Unable to update post." }, { status: 500 });
  }
}
