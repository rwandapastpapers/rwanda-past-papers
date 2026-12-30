
import { requireAdmin } from "./_auth.js";

function makeToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
}

async function hashToken(token) {
  const data = new TextEncoder().encode(token);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash), b =>
    b.toString(16).padStart(2, "0")
  ).join("");
}

async function hasValidPaymentProof(env, payment) {
  const key = payment.proof_r2_key;
  if (
    typeof key !== "string" ||
    !key.startsWith(`payment-proofs/${payment.id}/`)
  ) {
    return false;
  }

  const proof = await env.DOCS_BUCKET.head(key);
  return Boolean(
    proof &&
    proof.size > 0 &&
    proof.size <= 5 * 1024 * 1024 &&
    ["image/jpeg", "image/png", "image/webp"].includes(
      proof.httpMetadata?.contentType
    )
  );
}

export async function onRequestPost({ request, env }) {
  try {
    if (!(await requireAdmin(request, env))) {
      return Response.json(
        { success: false, error: "Unauthorized" },
        { status: 401 }
      );
    }

    const body = await request.json();
    const paymentId = String(body.payment_id || "").trim();
    const action = String(body.action || "").trim();
    const adminNote = String(body.admin_note ?? body.note ?? "").trim();

    if (!paymentId || !["approve", "reject"].includes(action)) {
      return Response.json(
        { success: false, error: "Invalid payment details." },
        { status: 400 }
      );
    }

    const payment = await env.DB.prepare(
      "SELECT id, post_id, purpose, status, proof_r2_key FROM payments WHERE id = ?"
    ).bind(paymentId).first();

    if (!payment) {
      return Response.json(
        { success: false, error: "Payment not found." },
        { status: 404 }
      );
    }

    if (payment.status !== "pending") {
      return Response.json(
        { success: false, error: "This payment has already been reviewed." },
        { status: 409 }
      );
    }

    const reviewedAt = new Date().toISOString();

    if (action === "reject") {
      const result = await env.DB.prepare(`
        UPDATE payments
        SET status = 'rejected', reviewed_at = ?, admin_note = ?
        WHERE id = ? AND status = 'pending'
      `).bind(reviewedAt, adminNote || null, paymentId).run();

      if (!result.meta.changes) {
        return Response.json(
          { success: false, error: "Payment was already reviewed." },
          { status: 409 }
        );
      }

      return Response.json({ success: true, status: "rejected" });
    }

    if (!(await hasValidPaymentProof(env, payment))) {
      return Response.json(
        { success: false, error: "A valid uploaded payment proof is required before approval." },
        { status: 409 }
      );
    }

    const token = makeToken();
    const tokenHash = await hashToken(token);
    const entitlementId = crypto.randomUUID();

    const results = await env.DB.batch([
      env.DB.prepare(`
        UPDATE payments
        SET status = 'approved', reviewed_at = ?, admin_note = ?
        WHERE id = ? AND status = 'pending'
          AND NOT EXISTS (
            SELECT 1 FROM entitlements WHERE payment_id = payments.id
          )
      `).bind(reviewedAt, adminNote || null, paymentId),

      env.DB.prepare(`
        INSERT INTO entitlements (
          id, payment_id, post_id, purpose,
          token_hash, status, created_at
        )
        SELECT ?, id, post_id, purpose, ?, 'active', ?
        FROM payments
        WHERE id = ? AND status = 'approved' AND reviewed_at = ?
          AND NOT EXISTS (
            SELECT 1 FROM entitlements WHERE payment_id = payments.id
          )
      `).bind(entitlementId, tokenHash, reviewedAt, paymentId, reviewedAt)
    ]);

    if (!results[0].meta.changes || !results[1].meta.changes) {
      return Response.json(
        { success: false, error: "Could not approve this payment." },
        { status: 409 }
      );
    }

    return Response.json({
      success: true,
      status: "approved",
      access_token: token,
      message: "Payment approved. Save this access token securely."
    });
  } catch (error) {
    return Response.json(
      { success: false, error: "Unable to review payment." },
      { status: 500 }
    );
  }
}
