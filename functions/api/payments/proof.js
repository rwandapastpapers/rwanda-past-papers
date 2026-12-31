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

    const maxFileSize = 5 * 1024 * 1024;
    if (file.size < 1 || file.size > maxFileSize) {
      return Response.json(
        { success: false, error: "Image must be between 1 byte and 5 MB." },
        { status: 400 }
      );
    }

    const fileBytes = new Uint8Array(await file.arrayBuffer());
    if (fileBytes.length < 1 || fileBytes.length > maxFileSize) {
      return Response.json(
        { success: false, error: "Image must be between 1 byte and 5 MB." },
        { status: 400 }
      );
    }

    const startsWith = signature =>
      signature.every((byte, index) => fileBytes[index] === byte);
    let detectedFormat;

    if (startsWith([0xff, 0xd8, 0xff])) {
      detectedFormat = { mimeType: "image/jpeg", extension: "jpg" };
    } else if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
      detectedFormat = { mimeType: "image/png", extension: "png" };
    } else if (
      fileBytes.length >= 12 &&
      String.fromCharCode(...fileBytes.subarray(0, 4)) === "RIFF" &&
      String.fromCharCode(...fileBytes.subarray(8, 12)) === "WEBP"
    ) {
      detectedFormat = { mimeType: "image/webp", extension: "webp" };
    }

    if (!detectedFormat || file.type !== detectedFormat.mimeType) {
      return Response.json(
        { success: false, error: "File content must match a valid JPG, PNG or WebP image." },
        { status: 400 }
      );
    }

    const payment = await env.DB.prepare(
      "SELECT id, status, proof_r2_key FROM payments WHERE id = ?"
    ).bind(paymentId).first();

    if (!payment || payment.status !== "pending") {
      return Response.json(
        { success: false, error: "Pending payment not found." },
        { status: 404 }
      );
    }

    if (payment.proof_r2_key) {
      return Response.json(
        { success: false, error: "Payment proof has already been submitted." },
        { status: 409 }
      );
    }

    const key = `payment-proofs/${paymentId}/${crypto.randomUUID()}.${detectedFormat.extension}`;
    const stored = await env.DOCS_BUCKET.put(key, fileBytes, {
      onlyIf: { etagDoesNotMatch: "*" },
      httpMetadata: { contentType: detectedFormat.mimeType }
    });

    if (!stored) {
      return Response.json(
        { success: false, error: "Payment proof could not be saved." },
        { status: 503 }
      );
    }

    const updated = await env.DB.prepare(
      "UPDATE payments SET proof_r2_key = ? WHERE id = ? AND status = 'pending' AND proof_r2_key IS NULL"
    ).bind(key, paymentId).run();

    if (!updated.meta?.changes) {
      await env.DOCS_BUCKET.delete(key);
      return Response.json(
        { success: false, error: "Payment proof has already been submitted or the payment was reviewed." },
        { status: 409 }
      );
    }

    return Response.json({
      success: true,
      message: "Payment proof received.",
      payment_id: paymentId,
      payment_reference: paymentId
    }, {
      headers: { "Cache-Control": "no-store" }
    });
  } catch {
    return Response.json(
      { success: false, error: "Unable to upload payment proof." },
      { status: 500 }
    );
  }
}
