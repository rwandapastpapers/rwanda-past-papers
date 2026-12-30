export async function onRequestGet({ env }) {
  try {
    const result = await env.DB.prepare(`
      SELECT
        id,
        type,
        status,
        title_en,
        title_rw,
        summary_en,
        summary_rw,
        content_en,
        content_rw,
        deadline,
        application_url,
        video_url,
        thumbnail_url,
        resources,
        CASE
          WHEN r2_key IS NOT NULL AND r2_key <> '' THEN 1
          ELSE 0
        END AS has_document,
        created_at
      FROM posts
      WHERE status = 'published'
      ORDER BY created_at DESC
    `).all();

    const posts = (result.results || []).map(post => {
      let resources = [];

      try {
        resources = JSON.parse(post.resources || "[]");
        if (!Array.isArray(resources)) resources = [];
      } catch {
        resources = [];
      }

      return {
        ...post,
        resources
      };
    });

    return Response.json(
      { success: true, posts },
      { headers: { "Cache-Control": "no-store" } }
    );

  } catch (error) {
    return Response.json(
      { success: false, error: "Unable to load posts" },
      { status: 500 }
    );
  }
}
