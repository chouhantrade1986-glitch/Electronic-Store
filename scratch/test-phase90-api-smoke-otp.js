const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const smoke = fs.readFileSync(path.join(root, "qa-smoke.ps1"), "utf8");
const helper = smoke.match(/function Post-OrderWithOtp\s*\{[\s\S]*?\n\}/);

assert.ok(helper, "API smoke must retry OTP-gated order creation with a verified challenge");
assert.match(helper[0], /ORDER_OTP_REQUIRED/, "order helper must only handle the explicit step-up response");
assert.doesNotMatch(helper[0], /StatusCode\.value__/, "order helper must not depend on PowerShell-specific HTTP status enum access");
assert.match(helper[0], /ErrorDetails\.Message/, "order helper must read PowerShell's structured response body");
assert.match(helper[0], /\/orders\/otp\/request/, "order helper must request a transaction OTP");
assert.match(helper[0], /orderTotal\s*=\s*\$orderFailure\.orderTotal/, "OTP request must use the authoritative server-priced total");
assert.match(helper[0], /paymentMethod\s*=\s*\[string\]\$Body\.paymentMethod/, "OTP request must use the order payment method");
assert.match(helper[0], /orderOtpChallengeId\s*=/, "retried order must include the challenge identifier");
assert.match(helper[0], /orderOtpCode\s*=/, "retried order must include the OTP code");
assert.match(helper[0], /otpChannel\s*=/, "retried order must preserve the OTP channel");
assert.match(helper[0], /return\s+Post-Json[\s\S]*?\/orders/, "order helper must retry the original order request");

assert.match(smoke, /\$orderA\s*=\s*Post-OrderWithOtp/, "COD shipment smoke must handle its order confirmation step-up");
assert.match(smoke, /\$orderB\s*=\s*Post-OrderWithOtp/, "COD cancellation smoke must handle its order confirmation step-up");
assert.match(smoke, /\/api\/orders\/"\s*\+\s*\$orderB\.id\s*\+\s*"\/cancel"[\s\S]*?-Body\s+@\{\s*reason\s*=\s*"Changed my mind"/, "cancellation smoke must supply the required customer reason");

console.log("Phase 90 API smoke order-security contract passed.");
