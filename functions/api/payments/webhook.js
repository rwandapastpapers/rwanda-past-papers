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
  const payload = await request.json();
  const tx_ref = payload.requesttransactionid || payload.request_id || "";
  const transactionid = payload.referenceno || payload.transactionid || "";

  if (tx_ref && transactionid) {
    const timestamp = utcTimestamp();
    const password = await sha256Hex(
      `${env.INTOUCHPAY_USERNAME}${env.INTOUCHPAY_ACCOUNTNO}${env.INTOUCHPAY_PARTNERPASSWORD}${timestamp}`
    );
    const statusUrl =
      env.INTOUCHPAY_ENV === "production"
        ? "https://www.intouchpay.co.rw/api/gettransactionstatus/"
        : "https://developer.intouchpay.co.rw/sandbox/gettransactionstatus/";

    const stRes = await fetch(statusUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: env.INTOUCHPAY_USERNAME,
        accountno: env.INTOUCHPAY_ACCOUNTNO,
        timestamp,
        password,
        requesttransactionid: tx_ref,
        transactionid,
      }),
    });
    const st = await stRes.json();

    const headers = {
      "Content-Type": "application/json",
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    };

    if (String(st.responsecode) === "01") {
      const pRes = await fetch(
        `${env.SUPABASE_URL}/rest/v1/payments?tx_ref=eq.${encodeURIComponent(tx_ref)}`,
        {
          method: "PATCH",
          headers: { ...headers, Prefer: "return=representation" },
          body: JSON.stringify({
            status: "paid",
            provider_ref: String(transactionid),
            paid_at: new Date().toISOString(),
          }),
        }
      );
      const [payment] = await pRes.json();
      if (payment?.user_id) {
        await fetch(`${env.SUPABASE_URL}/rest/v1/entitlements?on_conflict=payment_id`, {
          method: "POST",
          headers: { ...headers, Prefer: "resolution=ignore-duplicates" },
          body: JSON.stringify({
            user_id: payment.user_id,
            post_id: payment.post_id,
            purpose: payment.purpose,
            payment_id: payment.id,
          }),
        });
      }
    } else if (String(payload.status || "").toLowerCase() === "failed") {
      await fetch(
        `${env.SUPABASE_URL}/rest/v1/payments?tx_ref=eq.${encodeURIComponent(tx_ref)}`,
        {
          method: "PATCH",
          headers,
          body: JSON.stringify({ status: "failed", provider_ref: String(transactionid) }),
        }
      );
    }
  }

  return Response.json(
    { message: "success", success: true, request_id: tx_ref || transactionid },
    { status: 200 }
  );
}
