async function sha256Hex(input) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function utcTimestamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`;
}

export async function onRequestPost({ request, env }) {
  const authHeader = request.headers.get("Authorization") || "";
  if (!authHeader.startsWith("Bearer ")) {
    return Response.json({ error: "Login required" }, { status: 401 });
  }

  const userRes = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: { Authorization: authHeader, apikey: env.SUPABASE_SERVICE_ROLE_KEY },
  });
  if (!userRes.ok) return Response.json({ error: "Invalid session" }, { status: 401 });
  const user = await userRes.json();

  const { post_id, purpose, provider, phone } = await request.json();
  if (!post_id || !["exam_access", "pdf_download"].includes(purpose)) {
    return Response.json({ error: "Invalid purpose" }, { status: 400 });
  }
  if (!["mtn_momo", "airtel_money"].includes(provider) || !phone) {
    return Response.json({ error: "Invalid provider or phone" }, { status: 400 });
  }

  const amount_rwf = purpose === "exam_access" ? 100 : 2000;
  const tx_ref = `RPP-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;

  const insertRes = await fetch(`${env.SUPABASE_URL}/rest/v1/payments`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      Prefer: "return=representation",
    },
    body: JSON.stringify({
      user_id: user.id,
      post_id,
      purpose,
      amount_rwf,
      provider,
      phone,
      tx_ref,
      status: "pending",
    }),
  });
  if (!insertRes.ok) return Response.json({ error: "Payment record failed" }, { status: 500 });

  const timestamp = utcTimestamp();
  const password = await sha256Hex(
    `${env.INTOUCHPAY_USERNAME}${env.INTOUCHPAY_ACCOUNTNO}${env.INTOUCHPAY_PARTNERPASSWORD}${timestamp}`
  );
  const payUrl =
    env.INTOUCHPAY_ENV === "production"
      ? "https://www.intouchpay.co.rw/api/requestpayment/"
      : "https://developer.intouchpay.co.rw/sandbox/requestpayment/";

  const payRes = await fetch(payUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      username: env.INTOUCHPAY_USERNAME,
      accountno: env.INTOUCHPAY_ACCOUNTNO,
      timestamp,
      amount: amount_rwf,
      password,
      mobilephone: phone,
      requesttransactionid: tx_ref,
      callbackurl: "https://rwandapastpapers.online",
    }),
  });
  const payData = await payRes.json();
  return Response.json({ tx_ref, amount_rwf, gateway: payData });
}
