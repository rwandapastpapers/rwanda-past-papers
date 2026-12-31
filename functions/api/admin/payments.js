import { requireAdmin } from "./_auth.js";

export async function onRequestGet({ request, env }) {
  try {
    const authorized = await requireAdmin(request, env);

    if (!authorized) {
      return Response.json(
        { success: false, error: "Unauthorized" },
        { status: 401 }
      );
    }

    const result = await env.DB.prepare(`
      SELECT
        id,
        post_id,
        purpose,
        amount_rwf,
        provider,\n        payment_option,
        payer_name,
        phone,
        customer_transaction_id,
        status,
        created_at,
        reviewed_at,
        admin_note,
        CASE
          WHEN proof_r2_key IS NOT NULL THEN 1
          ELSE 0
        END AS has_proof
      FROM payments
      ORDER BY created_at DESC
    `).all();

    const totals = await env.DB.prepare(`
      SELECT
        COUNT(*) AS total_payments,
        COALESCE(SUM(CASE WHEN status = 'pending' THEN amount_rwf ELSE 0 END), 0) AS pending_amount,
        COALESCE(SUM(CASE WHEN status = 'approved' THEN amount_rwf ELSE 0 END), 0) AS approved_amount,
        COALESCE(SUM(CASE WHEN status = 'rejected' THEN amount_rwf ELSE 0 END), 0) AS rejected_amount,
        SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_count,
        SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) AS approved_count,
        SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) AS rejected_count
      FROM payments
    `).first();

    return Response.json(
      {
        success: true,
        payments: result.results || [],
        totals: totals || {}
      },
      {
        headers: { "Cache-Control": "no-store" }
      }
    );

  } catch (error) {
    return Response.json(
      { success: false, error: "Unable to load payments." },
      { status: 500 }
    );
  }
}
