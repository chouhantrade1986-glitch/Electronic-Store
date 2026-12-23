// Customer registration/login OTP contract + public Admin Panel visibility guard.
// Locks:
//   1. Registration verifies backend OTP challenges through /api/auth/otp/verify
//      and never rejects a real backend OTP against the stale local demo code.
//   2. The legacy login OTP option requests a real backend challenge first and
//      only falls back to the local preview code when the API is unavailable.
//   3. Admin entry points stay hidden for guests/customers even when CSS display
//      rules target the same classes, and only an authenticated admin sees them.
//   4. Direct /admin.html still routes through auth.html?mode=admin + 2FA.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

const registerJs = read('register.js');
const loginJs = read('login.js');
const authJs = read('auth.js');
const authStateJs = read('auth-state.js');
const accountJs = read('account.js');
const authCss = read('auth.css');
const themeCss = read('amazon-theme.css');
const accountCss = read('account.css');
const authHtml = read('auth.html');
const accountHtml = read('account.html');
const adminPortalJs = read('admin-portal.js');

// 1. Registration backend OTP verification is not blocked by the local demo code.
assert.match(
  registerJs,
  /if \(!backendRegisterChallengeId && enteredOtp !== simulatedOtp && enteredOtp !== "123456"\)/,
  'register.js must skip the local demo OTP check when a backend challenge is active'
);
assert.match(registerJs, /\/api\/auth\/otp\/verify/, 'register.js must verify backend OTPs');
assert.match(registerJs, /ElectroMartAuth\.persistSession\(session\)/, 'register.js must persist the verified session');
assert.match(registerJs, /window\.ElectroMartAuth\.createSession\(payload/, 'register.js must mint the session from the verified payload');

// 2. Login OTP option uses the backend challenge before any local preview fallback.
const otpOptionStart = loginJs.indexOf('loginOtpOptionBtn.addEventListener("click"');
const otpOptionEnd = loginJs.indexOf('if (loginOtpSubmitBtn)', otpOptionStart);
assert.ok(otpOptionStart !== -1 && otpOptionEnd > otpOptionStart, 'login.js must keep the OTP option handler');
const otpOptionHandler = loginJs.slice(otpOptionStart, otpOptionEnd);
assert.match(otpOptionHandler, /fetch\("\/api\/auth\/otp\/request"/, 'login OTP option must request a backend challenge');
assert.match(otpOptionHandler, /purpose: "login"/, 'login OTP request must use the login purpose');
assert.match(otpOptionHandler, /emailOrMobile: identifier/, 'login OTP request must send the resolved identifier');
assert.match(otpOptionHandler, /password/, 'login OTP request must send the account password');
assert.match(otpOptionHandler, /backendLoginChallengeId = payload\.challengeId/, 'login OTP option must store the backend challenge');
assert.ok(
  otpOptionHandler.indexOf('/api/auth/otp/request') < otpOptionHandler.indexOf('Demo OTP is:'),
  'login OTP option must try the backend before showing any demo OTP'
);
assert.match(loginJs, /if \(backendLoginChallengeId\)[\s\S]*?\/api\/auth\/otp\/verify/, 'login OTP submit must verify backend challenges');

// 3. Hidden admin surfaces stay hidden regardless of class display rules.
assert.match(authCss, /\.admin-access-card\[hidden\][\s\S]*?display:\s*none\s*!important/, 'auth.css must force hidden admin access card off');
assert.match(authCss, /\.admin-2fa-panel\[hidden\][\s\S]*?display:\s*none\s*!important/, 'auth.css must force hidden 2FA panel off');
assert.match(themeCss, /\.amazon-account-tile\[hidden\][\s\S]*?display:\s*none\s*!important/, 'amazon-theme.css must force hidden account tiles off');
assert.match(accountCss, /\.menu-btn\[hidden\][\s\S]*?display:\s*none\s*!important/, 'account.css must force hidden menu links off');
assert.match(authHtml, /id="adminAccessCard"[^>]*\bhidden\b/, 'auth.html admin access card must default to hidden');
assert.match(authHtml, /id="admin2faPanel"[^>]*\bhidden\b/, 'auth.html 2FA panel must default to hidden');
assert.match(accountHtml, /id="adminQuickCard"[^>]*\bhidden\b/, 'account.html admin card must default to hidden');
assert.match(accountHtml, /id="adminDashboardLink"[^>]*\bhidden\b/, 'account.html admin link must default to hidden');

// 4. Only an authenticated admin may reveal the admin access card/links.
assert.match(authJs, /const isAdminSession = Boolean\(session && String\(session\.role \|\| ""\)\.toLowerCase\(\) === "admin"\);/, 'auth.js must detect an authenticated admin session');
assert.match(authJs, /adminAccessCard\.hidden = !\(isAdminMode && isAdminSession\);/, 'auth.js must reveal the admin card only for an admin in admin mode');
assert.match(authJs, /authHeading\.setAttribute\("data-i18n", "admin_signin_title"\);/, 'auth.js must keep the admin sign-in heading translated in admin mode');
assert.match(authStateJs, /if \(!session \|\| String\(session\.role \|\| ""\)\.toLowerCase\(\) !== "admin"\) \{\s*return null;/, 'auth-state.js must not build the header admin link for guests/customers');
assert.match(authStateJs, /link\.hidden = true;/, 'auth-state.js must hide the admin link for non-admin sessions');
assert.match(accountJs, /const isAdmin = session && session\.role === "admin";/, 'account.js must gate admin surfaces on role admin');
assert.match(accountJs, /adminDashboardLink\.hidden = !isAdmin;/, 'account.js must hide the admin dashboard link for non-admin');
assert.match(accountJs, /adminQuickCard\.hidden = !isAdmin;/, 'account.js must hide the admin quick card for non-admin');

// 5. Direct /admin.html still routes to admin + 2FA sign-in.
assert.match(adminPortalJs, /auth\.html\?mode=admin&redirect=admin-dashboard\.html/, 'admin portal must route anonymous visitors to admin sign-in');
assert.match(authJs, /ADMIN_2FA_REQUIRED/, 'auth.js must keep handling the admin 2FA challenge');
assert.match(authJs, /\/auth\/admin\/login/, 'auth.js must keep calling the admin login endpoint');

console.log('PASS: customer OTP registration/login + admin visibility guards verified.');
