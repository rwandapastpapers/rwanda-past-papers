async function hashToken(token) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function onRequestGet({ request, env }) {
  try {
    if (!env.DB) return Response.json({ success: false, error: "Payment status is unavailable." }, { status: 503 });
    const authorization = request.headers.get("Authorization") || "";
    const match = authorization.match(/^Bearer\\s+([a-f0-9]{64})$/i);
    if (!match) return Response.json({ success: false, error: "Valid payment session required." }, { status: 401 });
    const tokenHash = await hashToken(match[1].toLowerCase());
    const payment = await env.DB.prepare(`
      SELECT id, post_id, purpose, status, amount_rwf
      FROM payments WHERE customer_token_hash = ? LIMIT 1
    `).bind(tokenHash).first();
    if (!payment) return Response.json({ success: false, error: "Payment session not found." }, { status: 404 });
    return Response.json({
      success: true, payment_id: payment.id, post_id: payment.post_id,
      purpose: payment.purpose, amount_rwf: payment.amount_rwf, status: payment.status
    }, { headers: { "Cache-Control": "no-store, private" } });
  } catch (error) {
    console.error("Payment status lookup failed:", error);
    return Response.json({ success: false, error: "Unable to check payment status." }, { status: 500 });
  }
}
