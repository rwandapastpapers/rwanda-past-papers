export async function onRequestPost() {
  return Response.json(
    {
      success: false,
      error: "Automatic payment callbacks are retired. Payments remain pending until an administrator verifies the submitted proof."
    },
    { status: 410 }
  );
}
