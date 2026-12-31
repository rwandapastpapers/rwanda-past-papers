export async function onRequestPost({ request, env }) {
  let proofKey = null;

  try {
    if (!env.DB || !env.DOCS_BUCKET) {
      return Response.json(
        { success: false, error: "Payment service is temporarily unavailable." },
        { status: 503 }
      );
    }

    const form = await request.formData();
    const postId = String(form.get("post_id") || "").trim();
    const purpose = String(form.get("purpose") || "").trim();
    const paymentOption = String(form.get("payment_option") || "").trim();
    const payerName = String(form.get("payer_name") || "").trim();
    const phone = String(form.get("phone") || "").trim();
    const proof = form.get("proof");

    if (
      !postId ||
      !["exam_access", "pdf_download"].includes(purpose) ||
      !["mtn_option_1", "mtn_option_2"].includes(paymentOption) ||
      !payerName ||
      !phone ||
      !proof ||
      typeof proof.arrayBuffer !== "function"
    ) {
      return Response.json(
        { success: false, error: "Uzuza ibisabwa byose, ushyiremo n'ifoto y'ubwishyu." },
        { status: 400 }
      );
    }

    if (payerName.length > 100) {
      return Response.json(
        { success: false, error: "Izina ry'uwishyuye ntirigomba kurenza inyuguti 100." },
        { status: 400 }
      );
    }

    const normalizedPhone = phone.replace(/\s+/g, "");
    if (!/^(07[2389]\d{7}|\+2507[2389]\d{7})$/.test(normalizedPhone)) {
      return Response.json(
        { success: false, error: "Andika nimero ya telefone yo mu Rwanda yemewe." },
        { status: 400 }
      );
    }

    const maxFileSize = 5 * 1024 * 1024;
    if (proof.size < 1 || proof.size > maxFileSize) {
      return Response.json(
        { success: false, error: "Ifoto igomba kuba iri munsi ya 5 MB." },
        { status: 400 }
      );
    }

    const fileBytes = new Uint8Array(await proof.arrayBuffer());
    if (fileBytes.length < 1 || fileBytes.length > maxFileSize) {
      return Response.json(
        { success: false, error: "Ifoto igomba kuba iri munsi ya 5 MB." },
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

    if (!detectedFormat || proof.type !== detectedFormat.mimeType) {
      return Response.json(
        { success: false, error: "Ifoto igomba kuba JPG, PNG cyangwa WebP yemewe." },
        { status: 400 }
      );
    }

    const post = await env.DB.prepare(
      "SELECT id FROM posts WHERE id = ? AND status = 'published'"
    ).bind(postId).first();

    if (!post) {
      return Response.json(
        { success: false, error: "Post not found." },
        { status: 404 }
      );
    }

    // Both payment destinations are MTN MoMo; the existing D1 CHECK
    // constraint accepts provider='mtn_momo'. The legacy transaction-id
    // column is NOT NULL, so store an empty value rather than asking customers
    // to retype an ID already visible in their screenshot.
    const provider = "mtn_momo";
    const amount = purpose === "exam_access" ? 100 : 2000;
    const paymentId = crypto.randomUUID();
    const customerTokenBytes = crypto.getRandomValues(new Uint8Array(32));
    const customerToken = Array.from(customerTokenBytes, byte => byte.toString(16).padStart(2, "0")).join("");
    const customerTokenDigest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(customerToken));
    const customerTokenHash = Array.from(new Uint8Array(customerTokenDigest), byte => byte.toString(16).padStart(2, "0")).join("");
    proofKey = `payment-proofs/${paymentId}/${crypto.randomUUID()}.${detectedFormat.extension}`;

    const stored = await env.DOCS_BUCKET.put(proofKey, fileBytes, {
      onlyIf: { etagDoesNotMatch: "*" },
      httpMetadata: { contentType: detectedFormat.mimeType }
    });

    if (!stored) {
      proofKey = null;
      return Response.json(
        { success: false, error: "Could not securely save the payment screenshot." },
        { status: 503 }
      );
    }

    const inserted = await env.DB.prepare(`
      INSERT INTO payments (
        id, post_id, purpose, amount_rwf, provider,
        payer_name, phone, customer_transaction_id,
        proof_r2_key, payment_option, customer_token_hash, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, 'pending')
    `).bind(
      paymentId,
      postId,
      purpose,
      amount,
      provider,
      payerName,
      normalizedPhone,
      proofKey,
      paymentOption,
      customerTokenHash
    ).run();

    if (!inserted.meta?.changes) {
      await env.DOCS_BUCKET.delete(proofKey);
      proofKey = null;
      return Response.json(
        { success: false, error: "Payment request could not be saved. Please try again." },
        { status: 500 }
      );
    }


    // Email is best-effort: a provider outage must never undo a saved payment.
    const notificationRecipient = String(env.PAYMENT_VERIFICATION_EMAIL || "").trim();
    const resendKey = String(env.RESEND_API_KEY || "").trim();
    const emailFrom = String(env.EMAIL_FROM || "").trim();
    let emailNotification = "not_configured";
    if (notificationRecipient && resendKey && emailFrom) {
      const optionLabel = paymentOption === "mtn_option_1"
        ? "MTN MoMo — 0787631823 (Ngendahayo Jean)"
        : "MTN MoMo — merchant code 652792 (Jean)";
      const reviewUrl = new URL("/", request.url).toString();
      try {
        const emailResponse = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${resendKey}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            from: emailFrom,
            to: [notificationRecipient],
            subject: `Payment pending verification — ${amount} RWF`,
            text: [
              "A new payment has been submitted.",
              `Customer: ${payerName}`,
              `Phone: ${normalizedPhone}`,
              `Amount: ${amount} RWF`,
              `Payment option: ${optionLabel}`,
              `Post ID: ${postId}`,
              `Purpose: ${purpose}`,
              `Submitted: ${new Date().toISOString()}`,
              `Admin review: ${reviewUrl}`
            ].join("\n")
          })
        });
        emailNotification = emailResponse.ok ? "sent" : "failed";
        if (!emailResponse.ok) {
          console.error("Payment notification email failed with HTTP", emailResponse.status);
        }
      } catch {
        emailNotification = "failed";
        console.error("Payment notification email request failed.");
      }
    }

    return Response.json({
      success: true,
      message: "Ubwishyu bwoherejwe. Buzasuzumwa n'ubuyobozi.",
      payment_id: paymentId,
      customer_token: customerToken,
      email_notification: emailNotification,
      payment_reference: paymentId,
      amount_rwf: amount,
      provider,
      status: "pending"
    }, {
      headers: { "Cache-Control": "no-store" }
    });
  } catch (error) {
    if (proofKey) {
      try {
        await env.DOCS_BUCKET.delete(proofKey);
      } catch {
        // Best-effort cleanup of the newly-created object only.
      }
    }
    return Response.json(
      { success: false, error: "Ntibyashobotse kohereza ubwishyu. Ongera ugerageze." },
      { status: 500 }
    );
  }
}
