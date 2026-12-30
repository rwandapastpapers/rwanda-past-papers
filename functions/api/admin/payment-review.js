
import { requireAdmin } from "./_auth.js";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

function makeToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);

  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);

  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

async function hashToken(token) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token)
  );

  return Array.from(new Uint8Array(digest))
    .map(byte => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function onRequestPost({ request, env }) {
  try {
    const auth = await requireAdmin(request, env);
    if (!auth) return json({ error: "Unauthorized." }, 401);

    const body = await request.json();
    const paymentId = String(body.payment_id || "").trim();
    const decision = String(body.decision || "").trim();
    const adminNote = String(body.admin_note || "").trim();

    if (!paymentId) {
      return json({ error: "Payment ID is required." }, 400);
    }

    if (!["approved", "rejected"].includes(decision)) {
      return json({ error: "Decision must be approved or rejected." }, 400);
    }

    const reviewedAt = new Date().toISOString();

    if (decision === "rejected") {
      const result = await env.DB.prepare(`
        UPDATE payments
        SET status = 'rejected',
            reviewed_at = ?,
            admin_note = ?
        WHERE id = ? AND status = 'pending'
      `).bind(reviewedAt, adminNote || null, paymentId).run();

      if (!result.meta?.changes) {
        return json({
          error: "Payment not found or it has already been reviewed."
        }, 409);
      }

      return json({
        success: true,
        status: "rejected",
        message: "Payment rejected."
      });
    }

    const payment = await env.DB.prepare(`
      SELECT id, post_id, purpose, status
      FROM payments
      WHERE id = ?
    `).bind(paymentId).first();

    if (!payment) {
      return json({ error: "Payment not found." }, 404);
    }

    if (payment.status !== "pending") {
      return json({ error: "This payment has already been reviewed." }, 409);
    }

    const rawToken = makeToken();
    const tokenHash = await hashToken(rawToken);
    const entitlementId = crypto.randomUUID();

    const results = await env.DB.batch([
      env.DB.prepare(`
        UPDATE payments
        SET status = 'approved',
            reviewed_at = ?,
            admin_note = ?
        WHERE id = ? AND status = 'pending'
      `).bind(reviewedAt, adminNote || null, paymentId),

      env.DB.prepare(`
        INSERT INTO entitlements (
          id, payment_id, post_id, purpose,
          token_hash, status, created_at
        )
        SELECT ?, id, post_id, purpose, ?, 'active', ?
        FROM payments
        WHERE id = ?
          AND status = 'approved'
          AND reviewed_at = ?
          AND NOT EXISTS (
            SELECT 1 FROM entitlements WHERE payment_id = ?
          )
      `).bind(
        entitlementId,
        tokenHash,
        reviewedAt,
        paymentId,
        reviewedAt,
        paymentId
      )
    ]);

    if (!results[0]?.meta?.changes || !results[1]?.meta?.changes) {
      return json({
        error: "Approval could not be completed. Check the payment status."
      }, 409);
    }

    return json({
      success: true,
      status: "approved",
      message: "Payment approved. Give this access token to the customer.",
      access_token: rawToken,
      post_id: payment.post_id,
      purpose: payment.purpose
    });

  } catch (error) {
    console.error("Payment review error:", error);
    return json({ error: "An internal error occurred." }, 500);
  }
}
