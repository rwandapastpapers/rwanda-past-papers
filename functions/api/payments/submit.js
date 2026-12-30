export async function onRequestPost({ request, env }) {
  try {
    // The private payment-verification recipient is configuration-only.
    // It must never be included in public responses or browser content.
    const paymentVerificationEmailConfigured =
      typeof env.PAYMENT_VERIFICATION_EMAIL === "string" &&
      env.PAYMENT_VERIFICATION_EMAIL.trim().length > 0;

    if (!paymentVerificationEmailConfigured) {
      console.error("PAYMENT_VERIFICATION_EMAIL is not configured.");
    }

    const data = await request.json();
    const {
      post_id,
      purpose,
      provider,
      payer_name,
      phone,
      customer_transaction_id
    } = data;

    if (
      !post_id ||
      !["exam_access", "pdf_download"].includes(purpose) ||
      !["mtn_momo", "airtel_money"].includes(provider) ||
      !payer_name?.trim() ||
      !phone?.trim() ||
      !customer_transaction_id?.trim()
    ) {
      return Response.json(
        { success: false, error: "Please provide all required payment details." },
        { status: 400 }
      );
    }

    if (payer_name.trim().length > 100 ||
        customer_transaction_id.trim().length > 100) {
      return Response.json(
        { success: false, error: "Invalid payment details." },
        { status: 400 }
      );
    }

    const normalizedPhone = phone.trim().replace(/\s+/g, "");

    if (!/^(07[2389]\d{7}|\+2507[2389]\d{7})$/.test(normalizedPhone)) {
      return Response.json(
        { success: false, error: "Enter a valid Rwanda mobile number." },
        { status: 400 }
      );
    }

    const post = await env.DB.prepare(
      "SELECT id FROM posts WHERE id = ? AND status = 'published'"
    ).bind(post_id).first();

    if (!post) {
      return Response.json(
        { success: false, error: "Post not found." },
        { status: 404 }
      );
    }

    const duplicate = await env.DB.prepare(
      "SELECT id FROM payments WHERE provider = ? AND customer_transaction_id = ?"
    ).bind(provider, customer_transaction_id.trim()).first();

    if (duplicate) {
      return Response.json(
        { success: false, error: "This transaction ID has already been submitted." },
        { status: 409 }
      );
    }

    const amount = purpose === "exam_access" ? 100 : 2000;
    const paymentId = crypto.randomUUID();

    const result = await env.DB.prepare(`
      INSERT INTO payments (
        id, post_id, purpose, amount_rwf, provider,
        payer_name, phone, customer_transaction_id, status
      )
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, 'pending'
      WHERE NOT EXISTS (
        SELECT 1 FROM payments
        WHERE provider = ? AND customer_transaction_id = ?
      )
    `).bind(
      paymentId,
      post_id,
      purpose,
      amount,
      provider,
      payer_name.trim(),
      normalizedPhone,
      customer_transaction_id.trim(),
      provider,
      customer_transaction_id.trim()
    ).run();

    if (!result.meta?.changes) {
      return Response.json(
        { success: false, error: "This transaction ID has already been submitted." },
        { status: 409 }
      );
    }

    return Response.json({
      success: true,
      message: "Payment submitted for admin verification.",
      payment_id: paymentId,
      payment_reference: paymentId,
      amount_rwf: amount,
      status: "pending"
    });
  } catch {
    return Response.json(
      { success: false, error: "Unable to submit payment. Please try again." },
      { status: 500 }
    );
  }
}
