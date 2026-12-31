const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const privateAddresses = [
  "rwanda" + "pastpapers@" + "gmail.com",
  "jean." + "collaborations@" + "gmail.com"
];

const publicFiles = [
  "index.html",
  "ads.txt",
  "robots.txt",
  "sitemap.xml",
  "google41d24c43ef82a6ee.html"
];

const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
assert.match(
  index,
  /<input[^>]*id=["']search["'][^>]*autocomplete=["']off["']/i,
  "The search input must disable browser autofill"
);
assert.match(
  index,
  /<input[^>]*id=["']search["'][^>]*spellcheck=["']false["']/i,
  "The search input must disable browser spelling/autofill assistance"
);
const publicAddress = "ngndhjohn@" + "gmail.com";
const publicAddressMatches = index.match(
  /ngndhjohn@gmail\.com/g
) || [];

assert.equal(
  publicAddressMatches.length,
  2,
  "The public address must appear once in the visible text and once in the mailto link"
);

function extractBalancedDivById(html, id) {
  const openingPattern = new RegExp(
    `<div\\b[^>]*\\bid=["']${id}["'][^>]*>`,
    "i"
  );
  const opening = openingPattern.exec(html);
  assert.ok(opening, `Expected an element with id="${id}"`);

  let depth = 1;
  let position = opening.index + opening[0].length;
  const tagPattern = /<\/?div\b[^>]*>/gi;
  tagPattern.lastIndex = position;

  let tagMatch;
  while ((tagMatch = tagPattern.exec(html))) {
    if (/^<div\b/i.test(tagMatch[0])) depth += 1;
    else depth -= 1;

    if (depth === 0) {
      position = tagPattern.lastIndex;
      return html.slice(opening.index, position);
    }
  }

  assert.fail(`Element with id="${id}" has no balanced closing div`);
}

const contactSection = extractBalancedDivById(index, "contact");
assert.equal(
  (contactSection.match(/ngndhjohn@gmail\.com/g) || []).length,
  2,
  "The Contact section must contain both the mailto link and visible address"
);

const indexWithoutContact = index.replace(contactSection, "");
assert.equal(
  indexWithoutContact.includes(publicAddress),
  false,
  "The public address must not appear outside the Contact section"
);

for (const relativePath of publicFiles) {
  const text = fs.readFileSync(path.join(root, relativePath), "utf8");
  for (const address of privateAddresses) {
    assert.equal(
      text.includes(address),
      false,
      `${relativePath} must not expose ${address}`
    );
  }
}

const sourceFiles = [];
function walk(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === ".git" || entry.name === "node_modules") continue;
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(entryPath);
    else if (entry.isFile()) sourceFiles.push(entryPath);
  }
}
walk(root);

for (const file of sourceFiles) {
  const text = fs.readFileSync(file, "utf8");
  for (const address of privateAddresses) {
    assert.equal(
      text.includes(address),
      false,
      `${path.relative(root, file)} must not contain ${address}`
    );
  }
}

const functionsDir = path.join(root, "functions");
const submit = fs.readFileSync(
  path.join(functionsDir, "api/payments/submit.js"),
  "utf8"
);
assert.equal(
  submit.includes("env.PAYMENT_VERIFICATION_EMAIL"),
  true,
  "Payment verification email must be read from server-side configuration"
);
assert.match(
  submit,
  /export\s+async\s+function\s+onRequestPost\s*\(\{\s*request,\s*env\s*\}\)/,
  "The payment function must use the Cloudflare Pages Functions env parameter"
);
assert.equal(
  /\b(?:console\.(?:log|info|warn|error)|Response\.json)\([^;]*env\.PAYMENT_VERIFICATION_EMAIL/.test(submit),
  false,
  "The payment verification email or secret configuration value must not be logged or returned"
);

const ads = fs.readFileSync(path.join(root, "ads.txt"), "utf8");
assert.match(ads, /pub-1272738362266216/, "The approved AdSense publisher ID must remain in ads.txt");
assert.equal(
  (index.match(/ca-pub-1272738362266216/g) || []).length,
  1,
  "The approved AdSense publisher ID must remain configured exactly once"
);

const thumbnailEndpoint = fs.readFileSync(
  path.join(functionsDir, "api/admin/thumbnail.js"),
  "utf8"
);
assert.match(thumbnailEndpoint, /requireAdmin/, "Thumbnail uploads must require admin authentication");
assert.match(thumbnailEndpoint, /detectImage/, "Thumbnail uploads must validate image signatures");
assert.match(thumbnailEndpoint, /MAX_SIZE/, "Thumbnail uploads must enforce a size limit");
assert.match(thumbnailEndpoint, /thumbnails\/\$\{postId\}/, "Thumbnails must be stored securely in R2");

console.log("Privacy checks passed.");
