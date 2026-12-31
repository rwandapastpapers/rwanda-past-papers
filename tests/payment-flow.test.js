const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");

const submit = read("functions/api/payments/submit.js");
const adminPayments = read("functions/api/admin/payments.js");
const adminProof = read("functions/api/admin/payment-proof.js");
const review = read("functions/api/admin/payment-review.js");
const docs = read("functions/api/docs/[postId].js");
const paymentStatus = read("functions/api/payments/status.js");
const index = read("index.html");

assert.match(submit, /request\.formData\(\)/, "Customer submission must accept multipart form data");
assert.match(submit, /mtn_option_1.*mtn_option_2/s, "Both MTN destinations must be accepted");
assert.match(submit, /purpose === "exam_access" \? 100 : 2000/, "Prices must be enforced server-side");
assert.match(submit, /provider = "mtn_momo"/, "Both destinations must be recorded as MTN MoMo");
assert.match(submit, /DOCS_BUCKET\.put\(proofKey/, "Screenshot must be saved to R2");
assert.match(submit, /proof_r2_key, payment_option, customer_token_hash, status/, "Payment row must store proof key, selected destination, and customer token hash");
assert.match(submit, /customer_token: customerToken/, "Only the submitting customer receives the raw access token");
assert.match(submit, /customerTokenHash/, "Only the token hash is persisted in D1");
assert.match(submit, /VALUES \(\?, \?, \?, \?, \?, \?, \?, '', \?, \?, \?, 'pending'\)/, "Legacy transaction ID must be stored as an empty placeholder");
assert.match(submit, /env\.PAYMENT_VERIFICATION_EMAIL/, "Notification recipient must come from server configuration");

assert.match(adminPayments, /requireAdmin/, "Payment list must require admin authentication");
assert.match(adminPayments, /payment_option/, "Admin payment list must include selected destination");
assert.match(adminProof, /requireAdmin/, "Screenshot retrieval must require admin authentication");
assert.match(adminProof, /DOCS_BUCKET\.get\(payment\.proof_r2_key\)/, "Screenshot must be retrieved from private R2 by key");
assert.match(adminProof, /Cache-Control.*private, no-store/, "Screenshot response must not be publicly cached");

assert.match(review, /requireAdmin/, "Payment review must require admin authentication");
assert.match(review, /hasValidPaymentProof/, "Approval must require a valid stored screenshot");
assert.match(review, /status = 'rejected'[\s\S]*WHERE id = \? AND status = 'pending'/, "Rejection must only transition pending payments");
assert.match(review, /NOT EXISTS \([\s\S]*FROM entitlements WHERE payment_id = payments\.id/, "Approval must guard against duplicate entitlements");
assert.match(review, /env\.DB\.batch\(/, "Approval and entitlement creation must run in one D1 batch");
assert.match(review, /payment\.customer_token_hash \|\| await hashToken\(rawToken\)/, "New payments must grant the customer-owned token while legacy payments retain manual fallback");
assert.match(paymentStatus, /Authorization/, "Customer status endpoint must require bearer authentication");
assert.match(paymentStatus, /customer_token_hash = \?/, "Customer status endpoint must look up only the matching token hash");
assert.doesNotMatch(paymentStatus, /payer_name|phone|proof_r2_key|admin_note/, "Customer status endpoint must not expose private payment details");

assert.match(docs, /e\.status = 'active'/, "Document access must require an active entitlement");
assert.match(docs, /payment\.status = 'approved'/, "Document access must require an approved payment");
assert.match(index, /id="paymentOption"/, "Payment form must submit the selected destination");
assert.match(index, /id="paymentProof"/, "Payment form must collect the screenshot");
assert.doesNotMatch(index, /id="transactionId"/, "Customer must not be asked to enter a separate transaction ID");
assert.match(index, /api\("\/api\/payments\/submit"/, "Payment form must use the single-step submission endpoint");
assert.match(index, /startPaymentStatusPolling\(pending\)/, "Customer browser must poll its own payment after submission");
assert.match(index, /resumePendingPaymentChecks\(\)/, "Pending payment checks must resume after refresh");
assert.match(index, /api\/payments\/status/, "Customer browser must use the private payment status endpoint");

console.log("Payment flow source checks passed. These are static checks, not live Cloudflare integration tests.");
