
import { requireAdmin } from "./admin/_auth.js";

const categories = ["scholarships", "jobs", "past_papers", "general"];

export async function onRequestGet({ env }) {
  try {
    const result = await env.DB.prepare(`
      SELECT id, category, title_en, title_rw, message_en,
             message_rw, created_at
      FROM notices
      WHERE status = 'published'
      ORDER BY created_at DESC
    `).all();

    return Response.json({
      success: true,
      notices: result.results || []
    }, {
      headers: { "Cache-Control": "no-store" }
    });
  } catch {
    return Response.json(
      { success: false, error: "Unable to load notices." },
      { status: 500 }
    );
  }
}

export async function onRequestPost({ request, env }) {
  try {
    if (!(await requireAdmin(request, env))) {
      return Response.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const category = String(body.category || "").trim();
    const title = String(body.title_en || "").trim();
    const message = String(body.message_en || "").trim();

    if (!categories.includes(category) || !title || !message) {
      return Response.json({
        success: false,
        error: "Valid category, English title and English message are required."
      }, { status: 400 });
    }

    const id = crypto.randomUUID();
    const status = body.status === "draft" ? "draft" : "published";

    await env.DB.prepare(`
      INSERT INTO notices (
        id, category, title_en, title_rw,
        message_en, message_rw, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `).bind(
      id,
      category,
      title,
      String(body.title_rw || "").trim(),
      message,
      String(body.message_rw || "").trim(),
      status
    ).run();

    return Response.json({ success: true, id }, { status: 201 });
  } catch {
    return Response.json(
      { success: false, error: "Unable to create notice." },
      { status: 500 }
    );
  }
}

export async function onRequestPut({ request, env }) {
  try {
    if (!(await requireAdmin(request, env))) {
      return Response.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const id = String(body.id || "").trim();

    if (!id) {
      return Response.json({ success: false, error: "Notice ID is required." }, { status: 400 });
    }

    const existing = await env.DB.prepare(
      "SELECT * FROM notices WHERE id = ?"
    ).bind(id).first();

    if (!existing) {
      return Response.json({ success: false, error: "Notice not found." }, { status: 404 });
    }

    const category = body.category === undefined
      ? existing.category
      : String(body.category).trim();

    const title = body.title_en === undefined
      ? existing.title_en
      : String(body.title_en).trim();

    const message = body.message_en === undefined
      ? existing.message_en
      : String(body.message_en).trim();

    const status = body.status === undefined
      ? existing.status
      : String(body.status).trim();

    if (!categories.includes(category) || !title || !message ||
        !["draft", "published"].includes(status)) {
      return Response.json({ success: false, error: "Invalid notice details." }, { status: 400 });
    }

    await env.DB.prepare(`
      UPDATE notices SET
        category = ?, title_en = ?, title_rw = ?,
        message_en = ?, message_rw = ?, status = ?
      WHERE id = ?
    `).bind(
      category,
      title,
      body.title_rw === undefined ? existing.title_rw : String(body.title_rw).trim(),
      message,
      body.message_rw === undefined ? existing.message_rw : String(body.message_rw).trim(),
      status,
      id
    ).run();

    return Response.json({ success: true, id });
  } catch {
    return Response.json(
      { success: false, error: "Unable to update notice." },
      { status: 500 }
    );
  }
}
