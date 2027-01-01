const PAGES_HOSTNAME = "rwanda-past-papers.pages.dev";
const CANONICAL_HOSTNAME = "rwandapastpapers.online";

export async function onRequest({ request, next }) {
  const url = new URL(request.url);
  if (url.hostname !== PAGES_HOSTNAME) {
    return next();
  }

  url.protocol = "https:";
  url.hostname = CANONICAL_HOSTNAME;
  url.port = "";

  return Response.redirect(url.toString(), 301);
}
