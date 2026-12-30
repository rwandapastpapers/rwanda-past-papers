
import { requireAdmin } from "./_auth.js";

export async function onRequestGet({ request, env }) {
  try {
    if (!(await requireAdmin(request, env))) {
      return Response.json(
        { success: false, error: "Unauthorized" },
        { status: 401 }
      );
    }

    const url = new URL(request.url);
    const paymentId = url.searchParams.get("payment_id");

    if (!paymentId) {
      return Response.json(
        { success: false, error: "Payment ID is required." },
        { status: 400 }
      );
    }

    const payment = await env.DB.prepare(
      "SELECT proof_r2_key FROM payments WHERE id = ?"
    ).bind(paymentId).first();

    if (!payment || !payment.proof_r2_key) {
      return Response.json(
        { success: false, error: "Payment proof not found." },
        { status: 404 }
      );
    }

    const object = await env.DOCS_BUCKET.get(payment.proof_r2_key);

    if (!object) {
      return Response.json(
        { success: false, error: "Proof file not found in storage." },
        { status: 404 }
      );
    }

    return new Response(object.body, {
      headers: {
        "Content-Type": object.httpMetadata?.contentType || "application/octet-stream",
        "Content-Disposition": "inline",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff"
      }
    });
  } catch (error) {
    return Response.json(
      { success: false, error: "Unable to retrieve payment proof." },
      { status: 500 }
    );
  }
}
