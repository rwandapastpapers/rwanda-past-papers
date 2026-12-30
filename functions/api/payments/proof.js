export async function onRequestPost({ request, env }) {
  try {
    const form = await request.formData();
    const paymentId = form.get("payment_id");
    const file = form.get("proof");

    if (
      typeof paymentId !== "string" ||
      !/^[0-9a-f-]{36}$/i.test(paymentId) ||
      !file ||
      typeof file.arrayBuffer !== "function"
    ) {
      return Response.json(
        { success: false, error: "Payment ID and proof image are required." },
        { status: 400 }
      );
    }

    if (file.size < 1 || file.size > 5 * 1024 * 1024) {
      return Response.json(
        { success: false, error: "Image must be between 1 byte and 5 MB." },
        { status: 400 }
      );
    }

    const allowedTypes = {
      "image/jpeg": "jpg",
      "image/png": "png",
      "image/webp": "webp"
    };
    const extension = allowedTypes[file.type];

    if (!extension) {
      return Response.json(
        { success: false, error: "Only JPG, PNG and WebP images are accepted." },
        { status: 400 }
      );
    }

    const payment = await env.DB.prepare(
      "SELECT id, status FROM payments WHERE id = ?"
    ).bind(paymentId).first();

    if (!payment || payment.status !== "pending") {
      return Response.json(
        { success: false, error: "Pending payment not found." },
        { status: 404 }
      );
    }

    const key = `payment-proofs/${paymentId}/${crypto.randomUUID()}.${extension}`;

    await env.DOCS_BUCKET.put(key, await file.arrayBuffer(), {
      httpMetadata: { contentType: file.type }
    });

    await env.DB.prepare(
      "UPDATE payments SET proof_r2_key = ? WHERE id = ? AND status = 'pending'"
    ).bind(key, paymentId).run();

    return Response.json({
      success: true,
      message: "Payment proof received.",
      payment_id: paymentId,
      payment_reference: paymentId
    });
  } catch {
    return Response.json(
      { success: false, error: "Unable to upload payment proof." },
      { status: 500 }
    );
  }
}
