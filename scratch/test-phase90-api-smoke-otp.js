const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const smoke = fs.readFileSync(path.join(root, "qa-smoke.ps1"), "utf8");
const uiSmoke = fs.readFileSync(path.join(root, "qa-ui-smoke.js"), "utf8");
const helper = smoke.match(/function Post-OrderWithOtp\s*\{[\s\S]*?\n\}/);
const errorPayloadHelper = smoke.match(/function Get-ApiErrorPayload\s*\{[\s\S]*?\n\}/);
const adminHelper = smoke.match(/function Invoke-AdminOtpLogin\s*\{[\s\S]*?\n\}/);

assert.ok(helper, "API smoke must retry OTP-gated order creation with a verified challenge");
assert.match(helper[0], /ORDER_OTP_REQUIRED/, "order helper must only handle the explicit step-up response");
assert.doesNotMatch(helper[0], /StatusCode\.value__/, "order helper must not depend on PowerShell-specific HTTP status enum access");
assert.ok(errorPayloadHelper, "smoke helpers must extract API error response payloads");
assert.match(errorPayloadHelper[0], /ErrorDetails\.Message/, "API errors must read PowerShell's structured response body");
assert.match(errorPayloadHelper[0], /GetResponseStream/, "API errors must fall back to the response stream");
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
assert.ok(adminHelper, "admin smoke login must complete the dedicated two-factor flow");
assert.match(adminHelper[0], /\/auth\/admin\/login/, "admin smoke login must use the dedicated admin authentication route");
assert.match(adminHelper[0], /ADMIN_2FA_REQUIRED/, "admin smoke login must handle the expected step-up challenge");
assert.match(adminHelper[0], /otpChallengeId\s*=/, "admin step-up retry must include its challenge identifier");
assert.match(adminHelper[0], /otpCode\s*=/, "admin step-up retry must include the OTP code");
assert.match(smoke, /\$adminLogin\s*=\s*Invoke-AdminOtpLogin/, "admin checks must use a two-factor-verified session");
assert.match(uiSmoke, /waitForResponse\([\s\S]*?\/auth\/profile[\s\S]*?method\(\) === "PATCH"/, "account smoke must wait for the real profile save response");
assert.match(uiSmoke, /profileSaveResponse\.ok\(\)/, "account smoke must fail explicitly on unsuccessful profile updates");
assert.match(uiSmoke, /async function requestOrderWithOtp\s*\(/, "browser order smoke must handle transaction OTP step-up");
assert.match(uiSmoke, /requestOrderWithOtp\(\s*orderPayload,\s*customerSession\.token\s*\)/, "orders smoke must use the OTP-aware order helper");
assert.match(uiSmoke, /error\.code\s*!==?\s*"ORDER_OTP_REQUIRED"/, "browser helper must retry only the explicit OTP-required response");
assert.match(uiSmoke, /\/orders\/otp\/request/, "browser helper must request the transaction OTP challenge");
assert.match(uiSmoke, /orderOtpChallengeId\s*:/, "browser retry must include the challenge identifier");
assert.match(uiSmoke, /orderOtpCode\s*:/, "browser retry must include the simulated challenge code");

console.log("Phase 90 API smoke order-security contract passed.");
