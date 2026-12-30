export async function onRequestPost({ request, env }) {
  return Response.json(
    {
      success: false,
      error: "This legacy payment endpoint is retired. Use /api/payments/submit for manual payment verification."
    },
    { status: 410 }
  );
}
