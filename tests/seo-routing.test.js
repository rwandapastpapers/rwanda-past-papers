const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
const sitemap = fs.readFileSync(path.join(root, "sitemap.xml"), "utf8");
const middlewareSource = fs.readFileSync(
  path.join(root, "functions/_middleware.js"),
  "utf8"
);

assert.equal(
  (index.match(/<link\s+rel=["']canonical["']/gi) || []).length,
  1,
  "The public page must have exactly one canonical link"
);
assert.match(
  index,
  /<link\s+rel=["']canonical["']\s+href=["']https:\/\/rwandapastpapers\.online\/["']\s*>/i,
  "The homepage canonical must use the preferred origin"
);
assert.match(
  index,
  /<meta\s+property=["']og:url["']\s+content=["']https:\/\/rwandapastpapers\.online\/["']\s*>/i,
  "Open Graph URL must use the preferred origin"
);
assert.doesNotMatch(index, /rwanda-past-papers\.pages\.dev/i);
assert.doesNotMatch(sitemap, /rwanda-past-papers\.pages\.dev/i);
assert.match(sitemap, /<loc>https:\/\/rwandapastpapers\.online\/<\/loc>/);
assert.doesNotMatch(sitemap, /<loc>https?:\/\/(?!rwandapastpapers\.online\/)[^<]+<\/loc>/);

const executableSource = middlewareSource
  .replace("export async function onRequest", "async function onRequest")
  .concat("\nmodule.exports = { onRequest };\n");
const sandbox = { URL, Response, module: { exports: {} } };
vm.runInNewContext(executableSource, sandbox);
const { onRequest } = sandbox.module.exports;

(async () => {
  const redirected = await onRequest({
    request: { url: "https://rwanda-past-papers.pages.dev/some/page?from=search&q=exam" },
    next: () => assert.fail("Old Pages host must redirect")
  });
  assert.equal(redirected.status, 301);
  assert.equal(
    redirected.headers.get("location"),
    "https://rwandapastpapers.online/some/page?from=search&q=exam"
  );

  const passThrough = { status: 200 };
  const result = await onRequest({
    request: { url: "https://rwandapastpapers.online/some/page?from=search&q=exam" },
    next: async () => passThrough
  });
  assert.equal(result, passThrough, "Canonical host must not redirect or loop");
  console.log("SEO and routing checks passed.");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
