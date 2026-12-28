const { acquireWriteLock } = require("../lib/db");

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const LOCK_BYPASS_RULES = [
  {
    method: "POST",
    pattern: /^\/api\/payments\/(?:intent|[^/]+\/(?:confirm|refund|cancel))\/?$/i
  },
  {
    // Phase 80: Razorpay webhooks take the write lock inside the handler (the
    // signature check must run before any mutation), so the global lock must
    // not be held for the request or the two acquisitions deadlock.
    method: "POST",
    pattern: /^\/api\/payments\/webhooks\/razorpay\/?$/i
  },
  {
    method: "POST",
    pattern: /^\/api\/admin\/media\/upload-drive\/?$/i
  },
  {
    method: "PATCH",
    pattern: /^\/api\/admin\/orders\/[^/]+\/status\/?$/i
  },
  {
    // Phase 81: Seller Central shipment updates take the write lock inside the
    // handler via withWriteLock, so the global lock must not be held twice.
    method: "PATCH",
    pattern: /^\/api\/admin\/orders\/[^/]+\/shipment\/?$/i
  },
  {
    // Phase 82: promo validation is a read-only POST; holding the global write
    // lock would serialise every shopper's promo check behind order writes.
    method: "POST",
    pattern: /^\/api\/coupons\/validate\/?$/i
  },
  {
    // Phase 82: Seller Central promo create/update takes the write lock itself.
    method: "POST",
    pattern: /^\/api\/admin\/coupons\/?$/i
  },
  {
    method: "PATCH",
    pattern: /^\/api\/admin\/coupons\/[^/]+\/?$/i
  },
  {
    method: "DELETE",
    pattern: /^\/api\/admin\/coupons\/[^/]+\/?$/i
  },
  {
    // Phase 95: bulk catalogue updates take the write lock inside the handler.
    method: "POST",
    pattern: /^\/api\/admin\/products\/bulk-update\/?$/i
  },
  {
    // Phase 103: Catalog Studio CSV import and quick bulk price/stock updates
    // acquire the write lock inside their handlers, so the global lock must
    // not be held for the request or the two acquisitions deadlock.
    method: "POST",
    pattern: /^\/api\/admin\/catalog\/(?:import|bulk-update)\/?$/i
  },
  {
    // Phase 104: Dispatch Desk mutations take the write lock inside their
    // handlers (courier assign, lifecycle update, manifest, alert trigger).
    method: "POST",
    pattern: /^\/api\/admin\/dispatch\/orders\/[^/]+\/(?:assign|status|alerts\/trigger)\/?$/i
  },
  {
    method: "POST",
    pattern: /^\/api\/admin\/dispatch\/manifests\/?$/i
  },
  {
    // Phase 106: logistics config, seller lifecycle and public seller onboarding
    // take the write lock inside their handlers; the rate simulator is read-only.
    method: "PUT",
    pattern: /^\/api\/admin\/logistics\/config\/?$/i
  },
  {
    method: "POST",
    pattern: /^\/api\/admin\/logistics\/sellers\/[^/]+\/lifecycle\/?$/i
  },
  {
    method: "POST",
    pattern: /^\/api\/seller\/onboarding\/?$/i
  },
  {
    method: "POST",
    pattern: /^\/api\/logistics\/quote\/?$/i
  },
  {
    // Phase 95: promo banner CRUD takes the write lock inside the handler.
    method: "POST",
    pattern: /^\/api\/admin\/banners\/?$/i
  },
  {
    method: "PATCH",
    pattern: /^\/api\/admin\/banners\/[^/]+\/?$/i
  },
  {
    method: "DELETE",
    pattern: /^\/api\/admin\/banners\/[^/]+\/?$/i
  },
  {
    method: "PATCH",
    pattern: /^\/api\/orders\/[^/]+\/cancel\/?$/i
  },
  {
    method: "POST",
    pattern: /^\/api\/corporate\/registry(?:\/[^/]+\/share-token)?\/?$/i
  },
  {
    method: "POST",
    pattern: /^\/api\/gift-cards\/redeem\/?$/i
  },
  {
    method: "PATCH",
    pattern: /^\/api\/corporate\/registry\/[^/]+\/items\/?$/i
  },
  {
    // Phase 108: customer after-sales submission and admin refund settlement
    // take the write lock inside their handlers, so the global lock must not
    // be held twice or the request deadlocks.
    method: "POST",
    pattern: /^\/api\/orders\/[^/]+\/after-sales\/?$/i
  },
  {
    method: "PATCH",
    pattern: /^\/api\/admin\/after-sales\/[^/]+\/?$/i
  },
  {
    // Phase 109: promo engine reads (validate, auto-apply) are read-only POSTs,
    // and EMI calculator lookups never mutate the datastore.
    method: "POST",
    pattern: /^\/api\/coupons\/auto-apply\/?$/i
  },
  {
    method: "POST",
    pattern: /^\/api\/emi\/(?:calculate|eligibility|mandate)\/?$/i
  },
  {
    // Phase 109: flash deal claim and admin CRUD take the write lock inside
    // their handlers so validation and stock/counter mutation stay atomic.
    method: "POST",
    pattern: /^\/api\/flash-deals\/[^/]+\/claim\/?$/i
  },
  {
    method: "PATCH",
    pattern: /^\/api\/admin\/store-settings\/?$/i
  },
  {
    method: "POST",
    pattern: /^\/api\/admin\/flash-deals\/?$/i
  },
  {
    method: "PATCH",
    pattern: /^\/api\/admin\/flash-deals\/[^/]+\/?$/i
  },
  {
    method: "DELETE",
    pattern: /^\/api\/admin\/flash-deals\/[^/]+\/?$/i
  },
  {
    // Phase 110 / 118: B2B RFQ submit/estimate/negotiate/follow-up, ITC claims
    // and CMS draft/publish/rollback/preset apply acquire the global write lock
    // inside their handlers after 2FA and validation, so the request middleware
    // must not hold it twice.
    method: "POST",
    pattern: /^\/api\/b2b\/rfqs(?:\/(?:estimate|[^/]+\/(?:counter|follow-up|accept|cancel)))?\/?$/i
  },
  {
    method: "POST",
    pattern: /^\/api\/admin\/b2b\/rfqs\/[^/]+\/(?:quote|negotiate|follow-up|reject)\/?$/i
  },
  {
    method: "POST",
    pattern: /^\/api\/corporate\/itc\/(?:profile|claims(?:\/[^/]+\/reverse)?)\/?$/i
  },
  {
    method: "PUT",
    pattern: /^\/api\/admin\/cms\/draft\/?$/i
  },
  {
    method: "POST",
    pattern: /^\/api\/admin\/cms\/(?:publish|rollback|presets\/apply)\/?$/i
  },
  {
    // Phase 124: corporate onboarding, seat management and credit-terms
    // requests take the write lock inside their handlers after validation.
    method: "POST",
    pattern: /^\/api\/corporate\/growth\/accounts\/?$/i
  },
  {
    method: "POST",
    pattern: /^\/api\/corporate\/growth\/accounts\/[^/]+\/seats\/?$/i
  },
  {
    method: "PATCH",
    pattern: /^\/api\/corporate\/growth\/accounts\/[^/]+\/seats\/[^/]+\/?$/i
  },
  {
    method: "DELETE",
    pattern: /^\/api\/corporate\/growth\/accounts\/[^/]+\/seats\/[^/]+\/?$/i
  },
  {
    method: "POST",
    pattern: /^\/api\/corporate\/growth\/accounts\/[^/]+\/credit-terms\/?$/i
  },
  {
    method: "POST",
    pattern: /^\/api\/corporate\/growth\/accounts\/[^/]+\/credit-terms\/[^/]+\/cancel\/?$/i
  },
  {
    // Phase 124: admin B2B growth status and credit-terms decisions lock
    // inside their handlers after auth + 2FA + validation.
    method: "POST",
    pattern: /^\/api\/admin\/b2b\/growth\/accounts\/[^/]+\/status\/?$/i
  },
  {
    method: "POST",
    pattern: /^\/api\/admin\/b2b\/growth\/credit-terms\/[^/]+\/(?:approve|reject)\/?$/i
  },
  {
    // Phase 131: payment dispute resolution and refund-failure acknowledgement
    // take the write lock inside their handlers after admin 2FA checks.
    method: "PATCH",
    pattern: /^\/api\/admin\/payments\/disputes\/[^/]+\/resolve\/?$/i
  },
  {
    method: "POST",
    pattern: /^\/api\/admin\/payments\/refund-failures\/[^/]+\/acknowledge\/?$/i
  }
];

function normalizeRequestPath(value) {
  const raw = String(value || "").split("?")[0].trim();
  if (!raw) {
    return "/";
  }
  if (raw === "/") {
    return raw;
  }
  return raw.replace(/\/+$/, "") || "/";
}

function shouldBypassGlobalWriteLock(reqOrMethod, maybePath = "") {
  const method = typeof reqOrMethod === "object" && reqOrMethod
    ? String(reqOrMethod.method || "").toUpperCase()
    : String(reqOrMethod || "").toUpperCase();
  const path = normalizeRequestPath(
    typeof reqOrMethod === "object" && reqOrMethod
      ? (reqOrMethod.originalUrl || reqOrMethod.path || reqOrMethod.url || "")
      : maybePath
  );

  return LOCK_BYPASS_RULES.some((rule) => rule.method === method && rule.pattern.test(path));
}

async function serializeDbMutations(req, res, next) {
  if (!MUTATING_METHODS.has(String(req.method || "").toUpperCase())) {
    return next();
  }
  if (shouldBypassGlobalWriteLock(req)) {
    return next();
  }

  let releaseLock;
  try {
    releaseLock = await acquireWriteLock();
  } catch (error) {
    return next(error);
  }

  let released = false;
  const cleanup = () => {
    if (released) {
      return;
    }
    released = true;
    releaseLock();
  };

  res.once("finish", cleanup);
  res.once("close", cleanup);
  res.once("error", cleanup);

  return next();
}

module.exports = {
  serializeDbMutations,
  shouldBypassGlobalWriteLock
};
