/* ==========================================================================
   ElectroMart — resource ownership (IDOR) guard (Phase 80)
   --------------------------------------------------------------------------
   Every order, invoice and profile read must prove that the caller owns the
   record. `canAccessOrderResource` accepts only:

     • the authenticated owner (order.userId === token user id), or
     • a legacy/guest order whose owner email matches the token user email, or
     • a real admin token (role === "admin", verified by `requireAuth`).

   Everything else is answered with 403 FORBIDDEN_RESOURCE_ACCESS so probing
   another shopper's order id leaks neither data nor existence details beyond
   the standard 404 for a genuinely missing id.
   ========================================================================== */
"use strict";

const FORBIDDEN_RESOURCE_CODE = "FORBIDDEN_RESOURCE_ACCESS";
const FORBIDDEN_RESOURCE_MESSAGE = "You do not have permission to access this resource.";

const ORDER_OWNER_EMAIL_FIELDS = Object.freeze([
  "customerEmail",
  "customer_email",
  "email",
  "userEmail",
  "contactEmail",
  "billingEmail",
  "shippingEmail"
]);

function normalizeEmail(value) {
  return String(value === null || value === undefined ? "" : value).trim().toLowerCase();
}

function normalizeId(value) {
  return String(value === null || value === undefined ? "" : value).trim();
}

function readNestedEmail(source, field) {
  if (!source || typeof source !== "object") return "";
  return normalizeEmail(source[field]);
}

/**
 * Collects every email address an order may have been created with, including
 * nested shipping/billing/customer blocks, so legacy records stay accessible to
 * their real owner.
 */
function resolveOrderOwnerEmails(order) {
  if (!order || typeof order !== "object") return [];
  const emails = new Set();
  ORDER_OWNER_EMAIL_FIELDS.forEach((field) => {
    const direct = readNestedEmail(order, field);
    if (direct) emails.add(direct);
  });
  ["address", "shippingAddress", "billingAddress", "customer", "details", "contact"].forEach((key) => {
    const nested = order[key];
    if (!nested || typeof nested !== "object") return;
    ORDER_OWNER_EMAIL_FIELDS.forEach((field) => {
      const value = readNestedEmail(nested, field);
      if (value) emails.add(value);
    });
  });
  return [...emails];
}

function isVerifiedAdmin(user) {
  return Boolean(user && typeof user === "object" && normalizeId(user.role).toLowerCase() === "admin");
}

/**
 * Strict ownership check shared by every order/invoice route.
 * `user` is the object populated by `requireAuth` (from the signed JWT).
 */
function canAccessOrderResource(user, order) {
  if (!user || !order || typeof order !== "object") return false;
  if (isVerifiedAdmin(user)) return true;

  const userId = normalizeId(user.id);
  const orderUserId = normalizeId(order.userId || order.user_id);
  if (userId && orderUserId && userId === orderUserId) return true;

  const userEmail = normalizeEmail(user.email);
  if (!userEmail) return false;

  return resolveOrderOwnerEmails(order).includes(userEmail);
}

function buildForbiddenResourcePayload() {
  return {
    code: FORBIDDEN_RESOURCE_CODE,
    message: FORBIDDEN_RESOURCE_MESSAGE
  };
}

function sendForbiddenResource(res) {
  return res.status(403).json(buildForbiddenResourcePayload());
}

/**
 * Detects a request that tries to act on another account by supplying a
 * foreign `userId` / `user_id` / `id` in the body or query string. Returns the
 * foreign value, or "" when the request only refers to the signed-in user.
 */
function findForeignIdentityClaim(req) {
  const userId = normalizeId(req && req.user && req.user.id);
  if (!userId) return "";
  const body = req && req.body && typeof req.body === "object" ? req.body : {};
  const query = req && req.query && typeof req.query === "object" ? req.query : {};
  const claimed = [
    body.userId,
    body.user_id,
    body.id,
    query.userId,
    query.user_id
  ].map(normalizeId).filter(Boolean);
  return claimed.find((value) => value !== userId) || "";
}

module.exports = {
  FORBIDDEN_RESOURCE_CODE,
  FORBIDDEN_RESOURCE_MESSAGE,
  buildForbiddenResourcePayload,
  canAccessOrderResource,
  findForeignIdentityClaim,
  isVerifiedAdmin,
  normalizeEmail,
  resolveOrderOwnerEmails,
  sendForbiddenResource
};
