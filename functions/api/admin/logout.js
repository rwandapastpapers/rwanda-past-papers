import { readAdminSession } from "./_auth.js";

export async function onRequestPost({ request, env }) {
  const headers = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "Set-Cookie": "rpp_admin_session=; HttpOnly; Secure; SameSite=Strict; Path=/api/admin; Max-Age=0"
  };

  try {
    const session = await readAdminSession(request, env);
    if (session) {
      await env.DB.prepare(
        "DELETE FROM admin_sessions WHERE nonce = ?"
      ).bind(session.nonce).run();
    }

    return new Response(JSON.stringify({
      success: true,
      message: "Admin logged out successfully."
    }), { status: 200, headers });
  } catch (error) {
    console.error("Admin logout error:", error);
    return Response.json(
      { success: false, error: "Unable to invalidate admin session." },
      { status: 500, headers }
    );
  }
}
