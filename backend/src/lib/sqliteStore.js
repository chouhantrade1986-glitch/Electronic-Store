const fs = require("fs");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");
const {
  encryptPiiFieldsWithContext,
  isPiiEncryptionConfigured
} = require("../middleware/piiEncryption");

const SQLITE_FILENAME = "electromart.sqlite";
const VALID_SQLITE_NORMALIZATION_MODES = new Set(["compat", "strict"]);
const SAFE_SQLITE_EXTENSIONS = /\.(?:sqlite|sqlite3|db)$/i;
const BLOCKED_SQLITE_BASENAMES = new Set([
  "db.json",
  "db.json.bak",
  ".env",
  "opencode.json",
  "openconfig.json"
]);

// Explicit non-financial app_state fallback allowlist for strict mode. Any
// money-critical or unknown top-level key must be a managed SQLite table;
// unregistered keys fail closed with SQLITE_NORMALIZATION_INCOMPLETE.
const STRICT_APP_STATE_FALLBACK_ALLOWLIST = Object.freeze(["phoneVerification"]);

const MANAGED_TABLES = {
  productQuestions: {
    table: "product_questions", key: "productQuestions", kind: "collection",
    columns: ["product_id", "user_id", "status", "created_at"],
    values(item) { return [String(item && item.productId || ""), String(item && item.userId || ""), String(item && item.status || ""), String(item && item.createdAt || "")]; }
  },
  productAnswers: {
    table: "product_answers", key: "productAnswers", kind: "collection",
    columns: ["product_id", "question_id", "user_id", "status", "created_at"],
    values(item) { return [String(item && item.productId || ""), String(item && item.questionId || ""), String(item && item.userId || ""), String(item && item.status || ""), String(item && item.createdAt || "")]; }
  },
  productQuestionVotes: {
    table: "product_question_votes", key: "productQuestionVotes", kind: "collection",
    columns: ["question_id", "user_id", "helpful_flag"],
    values(item) { return [String(item && item.questionId || ""), String(item && item.userId || ""), item && item.helpful === false ? "0" : "1"]; }
  },
  productReviews: {
    table: "product_reviews", key: "productReviews", kind: "collection",
    columns: ["product_id", "user_id", "rating", "status", "created_at"],
    values(item) { return [String(item && item.productId || ""), String(item && item.userId || ""), Number(item && item.rating || 0), String(item && item.status || ""), String(item && item.createdAt || "")]; }
  },
  productReviewVotes: {
    table: "product_review_votes", key: "productReviewVotes", kind: "collection",
    columns: ["review_id", "user_id"],
    values(item) { return [String(item && item.reviewId || ""), String(item && item.userId || "")]; }
  },
  products: {
    table: "products",
    key: "products",
    kind: "collection",
    columns: ["sku", "name", "brand", "category", "status", "segment", "price", "stock", "updated_at"],
    values(item) {
      return [
        String(item && item.sku ? item.sku : "").toUpperCase(),
        String(item && item.name ? item.name : ""),
        String(item && item.brand ? item.brand : ""),
        String(item && item.category ? item.category : "").toLowerCase(),
        String(item && item.status ? item.status : "").toLowerCase(),
        String(item && item.segment ? item.segment : "").toLowerCase(),
        Number.isFinite(Number(item && item.price)) ? Number(item.price) : 0,
        Number.isFinite(Number(item && item.stock)) ? Number(item.stock) : 0,
        String(item && item.updatedAt ? item.updatedAt : "")
      ];
    }
  },
  users: {
    table: "users",
    key: "users",
    kind: "collection",
    columns: ["email", "role", "updated_at"],
    values(item) {
      return [
        String(item && item.email ? item.email : "").toLowerCase(),
        String(item && item.role ? item.role : "").toLowerCase(),
        String(item && item.updatedAt ? item.updatedAt : "")
      ];
    }
  },
  orders: {
    table: "orders",
    key: "orders",
    kind: "collection",
    columns: ["user_id", "status", "payment_status", "created_at", "updated_at"],
    values(item) {
      return [
        String(item && item.userId ? item.userId : ""),
        String(item && item.status ? item.status : "").toLowerCase(),
        String(item && item.paymentStatus ? item.paymentStatus : "").toLowerCase(),
        String(item && item.createdAt ? item.createdAt : ""),
        String(item && item.updatedAt ? item.updatedAt : "")
      ];
    }
  },
  exchangeQuotes: {
    table: "exchange_quotes",
    key: "exchangeQuotes",
    kind: "collection",
    columns: ["user_id", "target_product_id", "status", "expires_at", "created_at", "used_at", "order_id"],
    values(item) {
      return [
        String(item && item.userId ? item.userId : ""),
        String(item && item.targetProductId ? item.targetProductId : ""),
        String(item && item.status ? item.status : "").toUpperCase(),
        String(item && item.expiresAt ? item.expiresAt : ""),
        String(item && item.createdAt ? item.createdAt : ""),
        String(item && item.usedAt ? item.usedAt : ""),
        String(item && item.orderId ? item.orderId : "")
      ];
    }
  },
  payments: {
    table: "payments",
    key: "payments",
    kind: "collection",
    columns: ["order_id", "provider", "status", "created_at", "updated_at"],
    values(item) {
      return [
        String(item && item.orderId ? item.orderId : ""),
        String(item && item.provider ? item.provider : "").toLowerCase(),
        String(item && item.status ? item.status : "").toLowerCase(),
        String(item && item.createdAt ? item.createdAt : ""),
        String(item && item.updatedAt ? item.updatedAt : "")
      ];
    }
  },
  paymentIdempotencyIntents: {
    table: "payment_idempotency_intents",
    key: "paymentIdempotencyIntents",
    kind: "collection",
    columns: ["key", "operation", "order_id", "payment_id", "status", "provider", "amount", "currency", "updated_at"],
    values(item) {
      return [
        String(item && item.key ? item.key : ""),
        String(item && item.operation ? item.operation : ""),
        String(item && item.orderId ? item.orderId : ""),
        String(item && item.paymentId ? item.paymentId : ""),
        String(item && item.status ? item.status : "").toLowerCase(),
        String(item && item.provider ? item.provider : "").toLowerCase(),
        Number(item && item.amount !== undefined && item.amount !== null ? item.amount : 0),
        String(item && item.currency ? item.currency : "").toUpperCase(),
        String(item && item.updatedAt ? item.updatedAt : "")
      ];
    }
  },
  paymentOutbox: {
    table: "payment_outbox",
    key: "paymentOutbox",
    kind: "collection",
    columns: ["dedupe_key", "order_id", "user_id", "event_key", "status", "attempts", "updated_at"],
    values(item) {
      return [
        String(item && item.dedupeKey ? item.dedupeKey : ""),
        String(item && item.orderId ? item.orderId : ""),
        String(item && item.userId ? item.userId : ""),
        String(item && item.eventKey ? item.eventKey : ""),
        String(item && item.status ? item.status : "").toLowerCase(),
        Number(item && item.attempts !== undefined && item.attempts !== null ? item.attempts : 0),
        String(item && item.updatedAt ? item.updatedAt : "")
      ];
    }
  },
  afterSalesCases: {
    table: "after_sales_cases",
    key: "afterSalesCases",
    kind: "collection",
    columns: ["order_id", "user_id", "type", "status", "updated_at"],
    values(item) {
      return [
        String(item && item.orderId ? item.orderId : ""),
        String(item && item.userId ? item.userId : ""),
        String(item && item.type ? item.type : "").toLowerCase(),
        String(item && item.status ? item.status : "").toLowerCase(),
        String(item && item.updatedAt ? item.updatedAt : "")
      ];
    }
  },
  creditNotes: {
    table: "credit_notes",
    key: "creditNotes",
    kind: "collection",
    columns: ["order_id", "case_id", "refund_id", "credit_note_number", "issued_at"],
    values(item) {
      return [
        String(item && item.orderId ? item.orderId : ""),
        String(item && item.caseId ? item.caseId : ""),
        String(item && (item.refundId || item.settlementId) ? (item.refundId || item.settlementId) : ""),
        String(item && item.creditNoteNumber ? item.creditNoteNumber : ""),
        String(item && item.issuedAt ? item.issuedAt : "")
      ];
    }
  },
  corporateInvoices: {
    table: "corporate_invoices",
    key: "corporateInvoices",
    kind: "collection",
    columns: ["order_id", "user_id", "status", "requested_at"],
    values(item) {
      return [
        String(item && item.orderId ? item.orderId : ""),
        String(item && item.userId ? item.userId : ""),
        String(item && item.status ? item.status : "").toLowerCase(),
        String(item && item.requestedAt ? item.requestedAt : "")
      ];
    }
  },
  corporateRegistries: {
    table: "corporate_registries",
    key: "corporateRegistries",
    kind: "collection",
    columns: ["created_by", "organization_id", "occasion", "event_date", "created_at", "updated_at"],
    values(item) {
      return [
        String(item && item.createdBy ? item.createdBy : ""),
        String(item && item.organizationId ? item.organizationId : ""),
        String(item && item.occasion ? item.occasion : "").toLowerCase(),
        String(item && item.eventDate ? item.eventDate : ""),
        String(item && item.createdAt ? item.createdAt : ""),
        String(item && item.updatedAt ? item.updatedAt : "")
      ];
    }
  },
  giftCards: {
    table: "gift_cards",
    key: "giftCards",
    kind: "collection",
    columns: ["order_id", "buyer_user_id", "status", "amount", "balance", "issued_at", "redeemed_at"],
    values(item) {
      return [
        String(item && item.orderId ? item.orderId : ""),
        String(item && item.buyerUserId ? item.buyerUserId : ""),
        String(item && item.status ? item.status : "").toLowerCase(),
        Number(item && item.amount || 0),
        Number(item && item.balance || 0),
        String(item && item.issuedAt ? item.issuedAt : ""),
        String(item && item.redeemedAt ? item.redeemedAt : "")
      ];
    }
  },
  giftCardRedemptions: {
    table: "gift_card_redemptions",
    key: "giftCardRedemptions",
    kind: "collection",
    columns: ["reservation_id", "gift_card_id", "order_id", "user_id", "status", "amount", "redeemed_at"],
    values(item) {
      return [
        String(item && item.reservationId ? item.reservationId : ""),
        String(item && item.giftCardId ? item.giftCardId : ""),
        String(item && item.orderId ? item.orderId : ""),
        String(item && item.userId ? item.userId : ""),
        String(item && item.status ? item.status : "").toLowerCase(),
        Number(item && item.amount || 0),
        String(item && item.redeemedAt ? item.redeemedAt : "")
      ];
    }
  },
  paymentSourceReservations: {
    table: "payment_source_reservations",
    key: "paymentSourceReservations",
    kind: "collection",
    columns: ["order_id", "user_id", "gift_card_id", "status", "amount_due", "created_at", "expires_at", "settled_at", "released_at"],
    values(item) {
      return [
        String(item && item.orderId ? item.orderId : ""),
        String(item && item.userId ? item.userId : ""),
        String(item && item.giftCardId ? item.giftCardId : ""),
        String(item && item.status ? item.status : "").toLowerCase(),
        Number(item && item.amountDue || 0),
        String(item && item.createdAt ? item.createdAt : ""),
        String(item && item.expiresAt ? item.expiresAt : ""),
        String(item && item.settledAt ? item.settledAt : ""),
        String(item && item.releasedAt ? item.releasedAt : "")
      ];
    }
  },
  loyaltyLedger: {
    table: "loyalty_ledger",
    key: "loyaltyLedger",
    kind: "collection",
    columns: ["user_id", "order_id", "entry_type", "points", "delta", "reason", "idempotency_key", "order_total", "created_at"],
    values(item) {
      return [
        String(item && item.userId ? item.userId : ""),
        String(item && item.orderId ? item.orderId : ""),
        String(item && item.type ? item.type : "").toLowerCase(),
        Number(item && item.points || 0),
        Number(item && item.delta || 0),
        String(item && item.reason ? item.reason : ""),
        String(item && item.idempotencyKey ? item.idempotencyKey : ""),
        item && item.orderTotal !== undefined ? Number(item.orderTotal) : null,
        String(item && item.createdAt ? item.createdAt : "")
      ];
    }
  },
  coinsLedger: {
    table: "coins_ledger",
    key: "coinsLedger",
    kind: "collection",
    columns: ["user_id", "order_id", "entry_type", "coins", "delta", "reason", "idempotency_key", "order_total", "created_at"],
    values(item) {
      return [
        String(item && item.userId ? item.userId : ""),
        String(item && item.orderId ? item.orderId : ""),
        String(item && item.type ? item.type : "").toLowerCase(),
        Number(item && item.coins || 0),
        Number(item && item.delta || 0),
        String(item && item.reason ? item.reason : ""),
        String(item && item.idempotencyKey ? item.idempotencyKey : ""),
        item && item.orderTotal !== undefined ? Number(item.orderTotal) : null,
        String(item && item.createdAt ? item.createdAt : "")
      ];
    }
  },
  adminAuditTrail: {
    table: "admin_audit_trail",
    key: "adminAuditTrail",
    kind: "collection",
    columns: ["category", "action_key", "actor_email", "entity_id", "order_id", "payment_id", "case_id", "created_at"],
    values(item) {
      return [
        String(item && item.category ? item.category : "").toLowerCase(),
        String(item && item.actionKey ? item.actionKey : "").toLowerCase(),
        String(item && item.actorEmail ? item.actorEmail : "").toLowerCase(),
        String(item && item.entityId ? item.entityId : ""),
        String(item && item.orderId ? item.orderId : ""),
        String(item && item.paymentId ? item.paymentId : ""),
        String(item && item.caseId ? item.caseId : ""),
        String(item && item.createdAt ? item.createdAt : "")
      ];
    }
  },
  orderNotifications: {
    table: "order_notifications",
    key: "orderNotifications",
    kind: "collection",
    columns: ["order_id", "user_id", "channel", "event_key", "status", "created_at"],
    values(item) {
      return [
        String(item && item.orderId ? item.orderId : ""),
        String(item && item.userId ? item.userId : ""),
        String(item && item.channel ? item.channel : "").toLowerCase(),
        String(item && item.eventKey ? item.eventKey : "").toLowerCase(),
        String(item && item.status ? item.status : "").toLowerCase(),
        String(item && item.createdAt ? item.createdAt : "")
      ];
    }
  },
  paymentWebhookEvents: {
    table: "payment_webhook_events",
    key: "paymentWebhookEvents",
    kind: "collection",
    columns: ["event_name", "created_at"],
    values(item) {
      return [
        String(item && item.event ? item.event : "").toLowerCase(),
        String(item && item.createdAt ? item.createdAt : "")
      ];
    }
  },
  authOtpChallenges: {
    table: "auth_otp_challenges",
    key: "authOtpChallenges",
    kind: "collection",
    columns: ["purpose", "channel", "destination", "identifier", "user_id", "status", "created_at", "expires_at"],
    values(item) {
      return [
        String(item && item.purpose ? item.purpose : "").toLowerCase(),
        String(item && item.channel ? item.channel : "").toLowerCase(),
        String(item && item.destination ? item.destination : "").toLowerCase(),
        String(item && item.identifier ? item.identifier : "").toLowerCase(),
        String(item && item.userId ? item.userId : ""),
        String(item && item.status ? item.status : "").toLowerCase(),
        String(item && item.createdAt ? item.createdAt : ""),
        String(item && item.expiresAt ? item.expiresAt : "")
      ];
    }
  },
  socialAuthStates: {
    table: "social_auth_states",
    key: "socialAuthStates",
    kind: "collection",
    columns: ["provider", "status", "user_id", "created_at", "expires_at"],
    values(item) {
      return [
        String(item && item.provider ? item.provider : "").toLowerCase(),
        String(item && item.status ? item.status : "").toLowerCase(),
        String(item && item.userId ? item.userId : ""),
        String(item && item.createdAt ? item.createdAt : ""),
        String(item && item.expiresAt ? item.expiresAt : "")
      ];
    }
  },
  orderOtpChallenges: {
    table: "order_otp_challenges",
    key: "orderOtpChallenges",
    kind: "collection",
    columns: ["purpose", "channel", "order_id", "user_id", "status", "created_at", "expires_at"],
    values(item) {
      return [
        String(item && item.purpose ? item.purpose : "").toLowerCase(),
        String(item && item.channel ? item.channel : "").toLowerCase(),
        String(item && item.orderId ? item.orderId : ""),
        String(item && item.userId ? item.userId : ""),
        String(item && item.status ? item.status : "").toLowerCase(),
        String(item && item.createdAt ? item.createdAt : ""),
        String(item && item.expiresAt ? item.expiresAt : "")
      ];
    }
  },
  orderCancellationLog: {
    table: "order_cancellation_log",
    key: "orderCancellationLog",
    kind: "collection",
    columns: ["order_id", "user_id", "channel", "created_at"],
    values(item) {
      return [
        String(item && item.orderId ? item.orderId : ""),
        String(item && item.userId ? item.userId : ""),
        String(item && (item.channel || item.cancelledBy) ? (item.channel || item.cancelledBy) : "").toLowerCase(),
        String(item && (item.createdAt || item.cancelledAt) ? (item.createdAt || item.cancelledAt) : "")
      ];
    }
  },
  securityAuditLog: {
    table: "security_audit_log",
    key: "securityAuditLog",
    kind: "collection",
    columns: ["event_key", "outcome", "actor_email", "ip", "created_at"],
    values(item) {
      return [
        String(item && item.eventKey ? item.eventKey : "").toLowerCase(),
        String(item && item.outcome ? item.outcome : "").toLowerCase(),
        String(item && item.actorEmail ? item.actorEmail : "").toLowerCase(),
        String(item && item.ip ? item.ip : ""),
        String(item && item.createdAt ? item.createdAt : "")
      ];
    }
  },
  backInStockRequests: {
    table: "back_in_stock_requests",
    key: "backInStockRequests",
    kind: "collection",
    columns: ["product_id", "email", "status", "created_at", "last_notified_at"],
    values(item) {
      return [
        String(item && item.productId ? item.productId : ""),
        String(item && item.email ? item.email : "").toLowerCase(),
        String(item && item.status ? item.status : "").toLowerCase(),
        String(item && item.createdAt ? item.createdAt : ""),
        String(item && item.lastNotifiedAt ? item.lastNotifiedAt : "")
      ];
    }
  },
  backInStockNotifications: {
    table: "back_in_stock_notifications",
    key: "backInStockNotifications",
    kind: "collection",
    columns: ["request_id", "product_id", "email", "status", "created_at"],
    values(item) {
      return [
        String(item && item.requestId ? item.requestId : ""),
        String(item && item.productId ? item.productId : ""),
        String(item && item.email ? item.email : "").toLowerCase(),
        String(item && item.status ? item.status : "").toLowerCase(),
        String(item && item.createdAt ? item.createdAt : "")
      ];
    }
  },
  phoneVerificationReminders: {
    table: "phone_verification_reminders",
    key: "phoneVerificationReminders",
    kind: "collection",
    columns: ["user_id", "email", "mobile", "channel", "status", "created_at", "next_retry_at"],
    values(item) {
      return [
        String(item && item.userId ? item.userId : ""),
        String(item && item.email ? item.email : "").toLowerCase(),
        String(item && item.mobile ? item.mobile : ""),
        String(item && item.channel ? item.channel : "").toLowerCase(),
        String(item && item.status ? item.status : "").toLowerCase(),
        String(item && item.createdAt ? item.createdAt : ""),
        String(item && item.nextRetryAt ? item.nextRetryAt : "")
      ];
    }
  },
  inventorySettings: {
    table: "inventory_settings",
    key: "inventorySettings",
    kind: "singleton",
    idColumn: "singleton_key",
    idValue: "default",
    columns: ["updated_at"],
    values(item) {
      return [
        String(item && item.updatedAt ? item.updatedAt : "")
      ];
    }
  },
  phoneVerificationAutomationJobState: {
    table: "phone_verification_automation_job_state",
    key: "automationJobs",
    nestedKey: "phoneVerificationReminder",
    kind: "nestedSingleton",
    idColumn: "singleton_key",
    idValue: "phoneVerificationReminder",
    columns: ["last_run_at", "last_finished_at", "last_status"],
    values(item) {
      return [
        String(item && item.lastRunAt ? item.lastRunAt : ""),
        String(item && item.lastFinishedAt ? item.lastFinishedAt : ""),
        String(item && item.lastStatus ? item.lastStatus : "").toLowerCase()
      ];
    }
  },
  phoneVerificationAutomationSettings: {
    table: "phone_verification_automation_settings",
    key: "automationSettings",
    nestedKey: "phoneVerificationReminder",
    kind: "nestedSingleton",
    idColumn: "singleton_key",
    idValue: "phoneVerificationReminder",
    columns: ["updated_at", "updated_by", "enabled_flag"],
    values(item) {
      return [
        String(item && item.updatedAt ? item.updatedAt : ""),
        String(item && item.updatedBy ? item.updatedBy : ""),
        item && item.enabled === true ? "1" : "0"
      ];
    }
  },
  phoneVerificationAutomationRunHistory: {
    table: "phone_verification_automation_run_history",
    key: "automationRunHistory",
    nestedKey: "phoneVerificationReminder",
    kind: "nestedCollection",
    columns: ["status", "trigger_name", "started_at", "finished_at"],
    values(item) {
      return [
        String(item && item.status ? item.status : "").toLowerCase(),
        String(item && item.trigger ? item.trigger : "").toLowerCase(),
        String(item && item.startedAt ? item.startedAt : ""),
        String(item && item.finishedAt ? item.finishedAt : "")
      ];
    }
  },
  privacyConsents: {
    table: "privacy_consents",
    key: "privacyConsents",
    kind: "collection",
    columns: ["user_id", "version", "action", "source", "created_at"],
    values(item) {
      return [
        String(item && item.userId ? item.userId : ""),
        String(item && item.version ? item.version : ""),
        String(item && item.action ? item.action : ""),
        String(item && item.source ? item.source : ""),
        String(item && item.createdAt ? item.createdAt : "")
      ];
    }
  },
  privacyGrievances: {
    table: "privacy_grievances",
    key: "privacyGrievances",
    kind: "collection",
    columns: ["user_id", "ticket_id", "category", "status", "created_at", "updated_at"],
    values(item) {
      return [
        String(item && item.userId ? item.userId : ""),
        String(item && item.ticketId ? item.ticketId : ""),
        String(item && item.category ? item.category : "").toLowerCase(),
        String(item && item.status ? item.status : "").toLowerCase(),
        String(item && item.createdAt ? item.createdAt : ""),
        String(item && item.updatedAt ? item.updatedAt : "")
      ];
    }
  },
  privacyAuditLog: {
    table: "privacy_audit_log",
    key: "privacyAuditLog",
    kind: "collection",
    columns: ["user_id", "action", "entity_type", "entity_id", "created_at"],
    values(item) {
      return [
        String(item && item.userId ? item.userId : ""),
        String(item && item.action ? item.action : ""),
        String(item && item.entityType ? item.entityType : ""),
        String(item && item.entityId ? item.entityId : ""),
        String(item && item.createdAt ? item.createdAt : "")
      ];
    }
  }
};

let sqliteDb = null;

function getDbProvider() {
  return String(process.env.DB_PROVIDER || "json").trim().toLowerCase();
}

function isSqliteProviderEnabled() {
  return getDbProvider() === "sqlite";
}

function getSqliteNormalizationMode(env = process.env) {
  const normalized = String(env && env.SQLITE_NORMALIZATION_MODE ? env.SQLITE_NORMALIZATION_MODE : "compat")
    .trim()
    .toLowerCase();
  return VALID_SQLITE_NORMALIZATION_MODES.has(normalized) ? normalized : "compat";
}

function getManagedStateSchema() {
  const topLevelSet = new Set();
  const nestedByParent = new Map();

  Object.values(MANAGED_TABLES).forEach((config) => {
    const parentKey = String(config.key || "").trim();
    if (!parentKey) {
      return;
    }
    topLevelSet.add(parentKey);
    if (!config.nestedKey) {
      return;
    }
    if (!nestedByParent.has(parentKey)) {
      nestedByParent.set(parentKey, new Set());
    }
    nestedByParent.get(parentKey).add(String(config.nestedKey));
  });

  const topLevelKeys = [...topLevelSet].sort();
  const nestedKeysByParent = [...nestedByParent.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .reduce((accumulator, [parent, childSet]) => {
      accumulator[parent] = [...childSet].sort();
      return accumulator;
    }, {});

  return {
    topLevelKeys,
    nestedKeysByParent
  };
}

function summarizeNormalizationCoverage(snapshot) {
  const safeSnapshot = snapshot && typeof snapshot === "object" ? snapshot : {};
  const schema = getManagedStateSchema();
  const topLevelSet = new Set(schema.topLevelKeys);
  const snapshotKeys = Object.keys(safeSnapshot);
  const unmanagedTopLevelKeys = snapshotKeys
    .filter((key) => !topLevelSet.has(String(key)))
    .sort();
  const allowlistSet = new Set(STRICT_APP_STATE_FALLBACK_ALLOWLIST);
  const allowlistedTopLevelKeys = unmanagedTopLevelKeys.filter((key) => allowlistSet.has(String(key)));
  const blockingUnmanagedTopLevelKeys = unmanagedTopLevelKeys.filter((key) => !allowlistSet.has(String(key)));

  const unmanagedNestedKeysByParent = Object.entries(schema.nestedKeysByParent)
    .reduce((accumulator, [parent, managedNestedKeys]) => {
      const parentValue = safeSnapshot[parent];
      if (!parentValue || typeof parentValue !== "object" || Array.isArray(parentValue)) {
        return accumulator;
      }
      const managedSet = new Set(managedNestedKeys);
      const unknownNested = Object.keys(parentValue)
        .filter((child) => !managedSet.has(String(child)))
        .sort();
      if (unknownNested.length > 0) {
        accumulator[parent] = unknownNested;
      }
      return accumulator;
    }, {});

  return {
    managedTopLevelKeys: schema.topLevelKeys,
    managedNestedKeysByParent: schema.nestedKeysByParent,
    unmanagedTopLevelKeys,
    allowlistedTopLevelKeys,
    blockingUnmanagedTopLevelKeys,
    unmanagedNestedKeysByParent,
    fullyNormalized:
      blockingUnmanagedTopLevelKeys.length === 0
      && Object.keys(unmanagedNestedKeysByParent).length === 0
  };
}

function buildNormalizationError(summary, normalizationMode) {
  const blockingKeys = Array.isArray(summary.blockingUnmanagedTopLevelKeys)
    ? summary.blockingUnmanagedTopLevelKeys
    : summary.unmanagedTopLevelKeys;
  const error = new Error(`SQLite normalization is incomplete for mode ${normalizationMode}. ${JSON.stringify({
    unmanagedTopLevelKeys: blockingKeys,
    unmanagedNestedKeysByParent: summary.unmanagedNestedKeysByParent
  })}`);
  error.code = "SQLITE_NORMALIZATION_INCOMPLETE";
  error.details = {
    normalizationMode,
    unmanagedTopLevelKeys: [...blockingKeys],
    allowlistedTopLevelKeys: Array.isArray(summary.allowlistedTopLevelKeys) ? [...summary.allowlistedTopLevelKeys] : [],
    unmanagedNestedKeysByParent: {
      ...summary.unmanagedNestedKeysByParent
    }
  };
  return error;
}

function assertNormalizationCoverage(snapshot, options = {}) {
  const summary = summarizeNormalizationCoverage(snapshot);
  const normalizationMode = String(
    options.normalizationMode || getSqliteNormalizationMode(options.env)
  ).trim().toLowerCase() || "compat";

  if (normalizationMode === "strict" && !summary.fullyNormalized) {
    throw buildNormalizationError(summary, normalizationMode);
  }

  return {
    normalizationMode,
    summary
  };
}

function createSqlitePathError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function getSqliteDbPath(env = process.env) {
  const raw = String(env && env.SQLITE_DB_PATH || "").trim();
  if (raw) {
    return path.resolve(raw);
  }
  return path.join(__dirname, "..", "data", SQLITE_FILENAME);
}

function validateSqliteTargetPath(filePath) {
  const source = String(filePath || "").trim();
  if (!source || source.includes("\u0000")) {
    throw createSqlitePathError("SQLITE_PATH_UNSAFE", "SQLite target path is empty or invalid.");
  }
  if (/[\\/]$/.test(source)) {
    throw createSqlitePathError("SQLITE_PATH_UNSAFE", "SQLite target must be a file path, not a directory.");
  }
  const resolved = path.resolve(source);
  const basename = path.basename(resolved).toLowerCase();
  if (BLOCKED_SQLITE_BASENAMES.has(basename)) {
    throw createSqlitePathError("SQLITE_PATH_UNSAFE", "SQLite target must never point at a protected config or JSON datastore file.");
  }
  if (!SAFE_SQLITE_EXTENSIONS.test(basename)) {
    throw createSqlitePathError("SQLITE_PATH_UNSAFE", "SQLite target must use a .sqlite, .sqlite3 or .db file extension.");
  }
  if (fs.existsSync(resolved)) {
    let lstat;
    try {
      lstat = fs.lstatSync(resolved);
    } catch (error) {
      throw createSqlitePathError("SQLITE_PATH_UNSAFE", "SQLite target path cannot be inspected safely.");
    }
    if (lstat.isSymbolicLink()) {
      throw createSqlitePathError("SQLITE_PATH_UNSAFE", "SQLite target must not be a symbolic link.");
    }
    if (!lstat.isFile()) {
      throw createSqlitePathError("SQLITE_PATH_UNSAFE", "SQLite target exists but is not a regular file.");
    }
  }
  return resolved;
}

function ensureDirectory(filePath) {
  const resolved = validateSqliteTargetPath(filePath);
  const directory = path.dirname(resolved);
  try {
    fs.mkdirSync(directory, { recursive: true });
  } catch (error) {
    throw createSqlitePathError("SQLITE_DIRECTORY_UNSAFE", "SQLite target directory could not be prepared.");
  }
  try {
    if (!fs.statSync(directory).isDirectory()) {
      throw createSqlitePathError("SQLITE_DIRECTORY_UNSAFE", "SQLite target directory is not a directory.");
    }
  } catch (error) {
    if (error && error.code === "SQLITE_DIRECTORY_UNSAFE") throw error;
    throw createSqlitePathError("SQLITE_DIRECTORY_UNSAFE", "SQLite target directory is not accessible.");
  }
  return resolved;
}

function resolveBusyTimeoutMs() {
  const parsed = Number.parseInt(process.env.SQLITE_BUSY_TIMEOUT_MS, 10);
  if (Number.isFinite(parsed) && parsed >= 0) {
    return Math.min(parsed, 120000);
  }
  return 5000;
}

function getSqliteDb() {
  if (sqliteDb) {
    return sqliteDb;
  }
  const filePath = ensureDirectory(getSqliteDbPath());
  let opened = null;
  try {
    opened = new DatabaseSync(filePath);
    opened.exec(`PRAGMA busy_timeout = ${resolveBusyTimeoutMs()};`);
    opened.exec("PRAGMA journal_mode = WAL;");
    opened.exec("PRAGMA synchronous = NORMAL;");
    opened.exec("PRAGMA foreign_keys = ON;");
    opened.exec("PRAGMA wal_autocheckpoint = 1000;");
    ensureSchema(opened);
    sqliteDb = opened;
    return sqliteDb;
  } catch (error) {
    if (opened) {
      try {
        opened.close();
      } catch (closeError) {
        /* ignore: original open error wins */
      }
    }
    sqliteDb = null;
    throw error;
  }
}

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS product_questions (
      id TEXT PRIMARY KEY, ordinal INTEGER NOT NULL DEFAULT 0, product_id TEXT, user_id TEXT,
      status TEXT, created_at TEXT, json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_product_questions_product ON product_questions(product_id, status);
    CREATE TABLE IF NOT EXISTS product_answers (
      id TEXT PRIMARY KEY, ordinal INTEGER NOT NULL DEFAULT 0, product_id TEXT, question_id TEXT,
      user_id TEXT, status TEXT, created_at TEXT, json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_product_answers_question ON product_answers(question_id, status);
    CREATE TABLE IF NOT EXISTS product_question_votes (
      id TEXT PRIMARY KEY, ordinal INTEGER NOT NULL DEFAULT 0, question_id TEXT, user_id TEXT,
      helpful_flag TEXT, json TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_product_question_votes_unique ON product_question_votes(question_id, user_id);
    CREATE TABLE IF NOT EXISTS product_reviews (
      id TEXT PRIMARY KEY, ordinal INTEGER NOT NULL DEFAULT 0, product_id TEXT, user_id TEXT,
      rating INTEGER, status TEXT, created_at TEXT, json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_product_reviews_product ON product_reviews(product_id, status);
    CREATE TABLE IF NOT EXISTS product_review_votes (
      id TEXT PRIMARY KEY, ordinal INTEGER NOT NULL DEFAULT 0, review_id TEXT, user_id TEXT, json TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_product_review_votes_unique ON product_review_votes(review_id, user_id);
    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      ordinal INTEGER NOT NULL DEFAULT 0,
      sku TEXT,
      name TEXT,
      brand TEXT,
      category TEXT,
      status TEXT,
      segment TEXT,
      price REAL NOT NULL DEFAULT 0,
      stock REAL NOT NULL DEFAULT 0,
      updated_at TEXT,
      json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_products_sku ON products(sku);
    CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);
    CREATE INDEX IF NOT EXISTS idx_products_status ON products(status);
    CREATE INDEX IF NOT EXISTS idx_products_name ON products(name);

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      ordinal INTEGER NOT NULL DEFAULT 0,
      email TEXT,
      role TEXT,
      updated_at TEXT,
      json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      ordinal INTEGER NOT NULL DEFAULT 0,
      user_id TEXT,
      status TEXT,
      payment_status TEXT,
      created_at TEXT,
      updated_at TEXT,
      json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_orders_user_id ON orders(user_id);
    CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);

    CREATE TABLE IF NOT EXISTS exchange_quotes (
      id TEXT PRIMARY KEY,
      ordinal INTEGER NOT NULL DEFAULT 0,
      user_id TEXT NOT NULL,
      target_product_id TEXT NOT NULL,
      status TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      used_at TEXT,
      order_id TEXT,
      json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_exchange_quotes_user_status ON exchange_quotes(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_exchange_quotes_expiry ON exchange_quotes(expires_at);

    CREATE TABLE IF NOT EXISTS payments (
      id TEXT PRIMARY KEY,
      ordinal INTEGER NOT NULL DEFAULT 0,
      order_id TEXT,
      provider TEXT,
      status TEXT,
      created_at TEXT,
      updated_at TEXT,
      json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_payments_order_id ON payments(order_id);

    CREATE TABLE IF NOT EXISTS payment_idempotency_intents (
      id TEXT PRIMARY KEY,
      ordinal INTEGER NOT NULL DEFAULT 0,
      key TEXT,
      operation TEXT,
      order_id TEXT,
      payment_id TEXT,
      status TEXT,
      provider TEXT,
      amount REAL,
      currency TEXT,
      updated_at TEXT,
      json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_payment_idempotency_intents_key ON payment_idempotency_intents(key);
    CREATE INDEX IF NOT EXISTS idx_payment_idempotency_intents_order_id ON payment_idempotency_intents(order_id);

    CREATE TABLE IF NOT EXISTS payment_outbox (
      id TEXT PRIMARY KEY,
      ordinal INTEGER NOT NULL DEFAULT 0,
      dedupe_key TEXT,
      order_id TEXT,
      user_id TEXT,
      event_key TEXT,
      status TEXT,
      attempts INTEGER,
      updated_at TEXT,
      json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_payment_outbox_dedupe_key ON payment_outbox(dedupe_key);
    CREATE INDEX IF NOT EXISTS idx_payment_outbox_order_id ON payment_outbox(order_id);
    CREATE INDEX IF NOT EXISTS idx_payment_outbox_status ON payment_outbox(status);

    CREATE TABLE IF NOT EXISTS after_sales_cases (
      id TEXT PRIMARY KEY,
      ordinal INTEGER NOT NULL DEFAULT 0,
      order_id TEXT,
      user_id TEXT,
      type TEXT,
      status TEXT,
      updated_at TEXT,
      json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_after_sales_order_id ON after_sales_cases(order_id);

    CREATE TABLE IF NOT EXISTS credit_notes (
      id TEXT PRIMARY KEY,
      ordinal INTEGER NOT NULL DEFAULT 0,
      order_id TEXT,
      case_id TEXT,
      refund_id TEXT,
      credit_note_number TEXT,
      issued_at TEXT,
      json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_credit_notes_order_id ON credit_notes(order_id);
    CREATE INDEX IF NOT EXISTS idx_credit_notes_case_id ON credit_notes(case_id);

    CREATE TABLE IF NOT EXISTS corporate_invoices (
      id TEXT PRIMARY KEY,
      ordinal INTEGER NOT NULL DEFAULT 0,
      order_id TEXT,
      user_id TEXT,
      status TEXT,
      requested_at TEXT,
      json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_corporate_invoices_order_id ON corporate_invoices(order_id);
    CREATE INDEX IF NOT EXISTS idx_corporate_invoices_status ON corporate_invoices(status);

    CREATE TABLE IF NOT EXISTS corporate_registries (
      id TEXT PRIMARY KEY,
      ordinal INTEGER NOT NULL DEFAULT 0,
      created_by TEXT,
      organization_id TEXT,
      occasion TEXT,
      event_date TEXT,
      created_at TEXT,
      updated_at TEXT,
      json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_corporate_registries_created_by ON corporate_registries(created_by);
    CREATE INDEX IF NOT EXISTS idx_corporate_registries_organization_id ON corporate_registries(organization_id);

    CREATE TABLE IF NOT EXISTS gift_cards (
      id TEXT PRIMARY KEY,
      ordinal INTEGER NOT NULL DEFAULT 0,
      order_id TEXT,
      buyer_user_id TEXT,
      status TEXT,
      amount REAL,
      balance REAL,
      issued_at TEXT,
      redeemed_at TEXT,
      json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_gift_cards_order_id ON gift_cards(order_id);
    CREATE INDEX IF NOT EXISTS idx_gift_cards_buyer_user_id ON gift_cards(buyer_user_id);
    CREATE INDEX IF NOT EXISTS idx_gift_cards_status ON gift_cards(status);

    CREATE TABLE IF NOT EXISTS gift_card_redemptions (
      id TEXT PRIMARY KEY,
      ordinal INTEGER NOT NULL DEFAULT 0,
      reservation_id TEXT,
      gift_card_id TEXT,
      order_id TEXT,
      user_id TEXT,
      status TEXT,
      amount REAL,
      redeemed_at TEXT,
      json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_gift_card_redemptions_reservation_id ON gift_card_redemptions(reservation_id);
    CREATE INDEX IF NOT EXISTS idx_gift_card_redemptions_gift_card_id ON gift_card_redemptions(gift_card_id);
    CREATE INDEX IF NOT EXISTS idx_gift_card_redemptions_order_id ON gift_card_redemptions(order_id);

    CREATE TABLE IF NOT EXISTS payment_source_reservations (
      id TEXT PRIMARY KEY,
      ordinal INTEGER NOT NULL DEFAULT 0,
      order_id TEXT,
      user_id TEXT,
      gift_card_id TEXT,
      status TEXT,
      amount_due REAL,
      created_at TEXT,
      expires_at TEXT,
      settled_at TEXT,
      released_at TEXT,
      json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_payment_source_reservations_order_id ON payment_source_reservations(order_id);
    CREATE INDEX IF NOT EXISTS idx_payment_source_reservations_status ON payment_source_reservations(status);

    CREATE TABLE IF NOT EXISTS loyalty_ledger (
      id TEXT PRIMARY KEY,
      ordinal INTEGER NOT NULL DEFAULT 0,
      user_id TEXT,
      order_id TEXT,
      entry_type TEXT,
      points INTEGER,
      delta INTEGER,
      reason TEXT,
      idempotency_key TEXT,
      order_total REAL,
      created_at TEXT,
      json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_loyalty_ledger_user_created ON loyalty_ledger(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_loyalty_ledger_order_type ON loyalty_ledger(order_id, entry_type);

    CREATE TABLE IF NOT EXISTS coins_ledger (
      id TEXT PRIMARY KEY,
      ordinal INTEGER NOT NULL DEFAULT 0,
      user_id TEXT,
      order_id TEXT,
      entry_type TEXT,
      coins INTEGER,
      delta INTEGER,
      reason TEXT,
      idempotency_key TEXT,
      order_total REAL,
      created_at TEXT,
      json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_coins_ledger_user_created ON coins_ledger(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_coins_ledger_order_type ON coins_ledger(order_id, entry_type);

    CREATE TABLE IF NOT EXISTS admin_audit_trail (
      id TEXT PRIMARY KEY,
      ordinal INTEGER NOT NULL DEFAULT 0,
      category TEXT,
      action_key TEXT,
      actor_email TEXT,
      entity_id TEXT,
      order_id TEXT,
      payment_id TEXT,
      case_id TEXT,
      created_at TEXT,
      json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_admin_audit_category ON admin_audit_trail(category);
    CREATE INDEX IF NOT EXISTS idx_admin_audit_created_at ON admin_audit_trail(created_at);

    CREATE TABLE IF NOT EXISTS order_notifications (
      id TEXT PRIMARY KEY,
      ordinal INTEGER NOT NULL DEFAULT 0,
      order_id TEXT,
      user_id TEXT,
      channel TEXT,
      event_key TEXT,
      status TEXT,
      created_at TEXT,
      json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_order_notifications_order_id ON order_notifications(order_id);
    CREATE INDEX IF NOT EXISTS idx_order_notifications_user_id ON order_notifications(user_id);
    CREATE INDEX IF NOT EXISTS idx_order_notifications_created_at ON order_notifications(created_at);

    CREATE TABLE IF NOT EXISTS payment_webhook_events (
      id TEXT PRIMARY KEY,
      ordinal INTEGER NOT NULL DEFAULT 0,
      event_name TEXT,
      created_at TEXT,
      json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_payment_webhook_events_created_at ON payment_webhook_events(created_at);

    CREATE TABLE IF NOT EXISTS auth_otp_challenges (
      id TEXT PRIMARY KEY,
      ordinal INTEGER NOT NULL DEFAULT 0,
      purpose TEXT,
      channel TEXT,
      destination TEXT,
      identifier TEXT,
      user_id TEXT,
      status TEXT,
      created_at TEXT,
      expires_at TEXT,
      json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_auth_otp_identifier ON auth_otp_challenges(identifier);
    CREATE INDEX IF NOT EXISTS idx_auth_otp_status ON auth_otp_challenges(status);

    CREATE TABLE IF NOT EXISTS social_auth_states (
      id TEXT PRIMARY KEY,
      ordinal INTEGER NOT NULL DEFAULT 0,
      provider TEXT,
      status TEXT,
      user_id TEXT,
      created_at TEXT,
      expires_at TEXT,
      json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_social_auth_states_provider ON social_auth_states(provider, status);

    CREATE TABLE IF NOT EXISTS order_otp_challenges (
      id TEXT PRIMARY KEY,
      ordinal INTEGER NOT NULL DEFAULT 0,
      purpose TEXT,
      channel TEXT,
      order_id TEXT,
      user_id TEXT,
      status TEXT,
      created_at TEXT,
      expires_at TEXT,
      json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_order_otp_order ON order_otp_challenges(order_id, purpose);
    CREATE INDEX IF NOT EXISTS idx_order_otp_status ON order_otp_challenges(status);

    CREATE TABLE IF NOT EXISTS order_cancellation_log (
      id TEXT PRIMARY KEY,
      ordinal INTEGER NOT NULL DEFAULT 0,
      order_id TEXT,
      user_id TEXT,
      channel TEXT,
      created_at TEXT,
      json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_order_cancellation_log_order ON order_cancellation_log(order_id);

    CREATE TABLE IF NOT EXISTS security_audit_log (
      id TEXT PRIMARY KEY,
      ordinal INTEGER NOT NULL DEFAULT 0,
      event_key TEXT,
      outcome TEXT,
      actor_email TEXT,
      ip TEXT,
      created_at TEXT,
      json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_security_audit_log_event ON security_audit_log(event_key, created_at);
    CREATE INDEX IF NOT EXISTS idx_auth_otp_created_at ON auth_otp_challenges(created_at);

    CREATE TABLE IF NOT EXISTS back_in_stock_requests (
      id TEXT PRIMARY KEY,
      ordinal INTEGER NOT NULL DEFAULT 0,
      product_id TEXT,
      email TEXT,
      status TEXT,
      created_at TEXT,
      last_notified_at TEXT,
      json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_back_in_stock_requests_product_id ON back_in_stock_requests(product_id);
    CREATE INDEX IF NOT EXISTS idx_back_in_stock_requests_email ON back_in_stock_requests(email);

    CREATE TABLE IF NOT EXISTS back_in_stock_notifications (
      id TEXT PRIMARY KEY,
      ordinal INTEGER NOT NULL DEFAULT 0,
      request_id TEXT,
      product_id TEXT,
      email TEXT,
      status TEXT,
      created_at TEXT,
      json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_back_in_stock_notifications_request_id ON back_in_stock_notifications(request_id);
    CREATE INDEX IF NOT EXISTS idx_back_in_stock_notifications_created_at ON back_in_stock_notifications(created_at);

    CREATE TABLE IF NOT EXISTS phone_verification_reminders (
      id TEXT PRIMARY KEY,
      ordinal INTEGER NOT NULL DEFAULT 0,
      user_id TEXT,
      email TEXT,
      mobile TEXT,
      channel TEXT,
      status TEXT,
      created_at TEXT,
      next_retry_at TEXT,
      json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_phone_verification_reminders_user_id ON phone_verification_reminders(user_id);
    CREATE INDEX IF NOT EXISTS idx_phone_verification_reminders_status ON phone_verification_reminders(status);
    CREATE INDEX IF NOT EXISTS idx_phone_verification_reminders_created_at ON phone_verification_reminders(created_at);

    CREATE TABLE IF NOT EXISTS inventory_settings (
      singleton_key TEXT PRIMARY KEY,
      updated_at TEXT,
      json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS phone_verification_automation_job_state (
      singleton_key TEXT PRIMARY KEY,
      last_run_at TEXT,
      last_finished_at TEXT,
      last_status TEXT,
      json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS phone_verification_automation_settings (
      singleton_key TEXT PRIMARY KEY,
      updated_at TEXT,
      updated_by TEXT,
      enabled_flag TEXT,
      json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS phone_verification_automation_run_history (
      id TEXT PRIMARY KEY,
      ordinal INTEGER NOT NULL DEFAULT 0,
      status TEXT,
      trigger_name TEXT,
      started_at TEXT,
      finished_at TEXT,
      json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_phone_verification_automation_run_history_started_at
      ON phone_verification_automation_run_history(started_at);

    CREATE TABLE IF NOT EXISTS privacy_consents (
      id TEXT PRIMARY KEY,
      ordinal INTEGER NOT NULL DEFAULT 0,
      user_id TEXT,
      version TEXT,
      action TEXT,
      source TEXT,
      created_at TEXT,
      json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_privacy_consents_user_id ON privacy_consents(user_id, created_at);

    CREATE TABLE IF NOT EXISTS privacy_grievances (
      id TEXT PRIMARY KEY,
      ordinal INTEGER NOT NULL DEFAULT 0,
      user_id TEXT,
      ticket_id TEXT,
      category TEXT,
      status TEXT,
      created_at TEXT,
      updated_at TEXT,
      json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_privacy_grievances_user_id ON privacy_grievances(user_id);
    CREATE INDEX IF NOT EXISTS idx_privacy_grievances_ticket_id ON privacy_grievances(ticket_id);
    CREATE INDEX IF NOT EXISTS idx_privacy_grievances_status ON privacy_grievances(status);

    CREATE TABLE IF NOT EXISTS privacy_audit_log (
      id TEXT PRIMARY KEY,
      ordinal INTEGER NOT NULL DEFAULT 0,
      user_id TEXT,
      action TEXT,
      entity_type TEXT,
      entity_id TEXT,
      created_at TEXT,
      json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_privacy_audit_log_user_id ON privacy_audit_log(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_privacy_audit_log_action ON privacy_audit_log(action, created_at);

    CREATE TABLE IF NOT EXISTS app_state (
      state_key TEXT PRIMARY KEY,
      json TEXT NOT NULL
    );
  `);
}

function closeSqliteDb() {
  if (!sqliteDb) {
    return;
  }
  const db = sqliteDb;
  sqliteDb = null;
  try {
    checkpointSqliteDb(db, { mode: "TRUNCATE" });
  } catch (error) {
    /* best-effort checkpoint before close */
  }
  try {
    db.close();
  } catch (error) {
    /* closing must always release the module handle */
  }
}

function checkpointSqliteDb(db, options = {}) {
  const target = db || sqliteDb;
  if (!target) {
    return { ok: false, skipped: true, mode: "PASSIVE", busy: false, log: -1, checkpointed: -1 };
  }
  const requested = String(options.mode || "PASSIVE").trim().toUpperCase();
  const mode = ["PASSIVE", "FULL", "RESTART", "TRUNCATE"].includes(requested) ? requested : "PASSIVE";
  try {
    const row = target.prepare(`PRAGMA wal_checkpoint(${mode})`).get() || {};
    const values = Object.values(row);
    const busy = Number(row.busy !== undefined ? row.busy : values[0] || 0) !== 0;
    const log = Number(row.log !== undefined ? row.log : values[1] || 0);
    const checkpointed = Number(row.checkpointed !== undefined ? row.checkpointed : values[2] || 0);
    return {
      ok: !busy,
      mode,
      busy,
      log,
      checkpointed,
      errorCode: busy ? "SQLITE_CHECKPOINT_BUSY" : ""
    };
  } catch (error) {
    return {
      ok: false,
      mode,
      busy: false,
      log: -1,
      checkpointed: -1,
      errorCode: "SQLITE_CHECKPOINT_FAILED"
    };
  }
}

function checkSqliteIntegrity(db, options = {}) {
  const target = db || sqliteDb;
  if (!target) {
    return { ok: false, skipped: true, integrity: "no_connection", errorCode: "SQLITE_NO_CONNECTION" };
  }
  try {
    const row = target.prepare("PRAGMA integrity_check").get() || {};
    const values = Object.values(row).map((value) => String(value === undefined || value === null ? "" : value));
    const ok = values.length === 1 && values[0].trim().toLowerCase() === "ok";
    return {
      ok,
      skipped: false,
      integrity: ok ? "ok" : "failed",
      detailCount: ok ? 0 : Math.min(values.length, 20),
      errorCode: ok ? "" : "SQLITE_INTEGRITY_FAILED"
    };
  } catch (error) {
    return {
      ok: false,
      skipped: false,
      integrity: "failed",
      detailCount: 1,
      errorCode: "SQLITE_INTEGRITY_FAILED"
    };
  }
}

function readFileSizeSafe(filePath) {
  try {
    const stats = fs.statSync(filePath);
    return stats.isFile() ? Math.max(0, Number(stats.size) || 0) : 0;
  } catch (error) {
    return 0;
  }
}

function getSqliteDurabilityHealth(options = {}) {
  const env = options.env && typeof options.env === "object" ? options.env : process.env;
  let targetPath;
  try {
    targetPath = validateSqliteTargetPath(options.path || getSqliteDbPath(env));
  } catch (error) {
    return {
      ok: false,
      filePresent: false,
      probed: false,
      journalMode: "unknown",
      integrity: "unavailable",
      sizeBytes: 0,
      walPresent: false,
      walSizeBytes: 0,
      shmPresent: false,
      shmSizeBytes: 0,
      errorCode: error && error.code ? error.code : "SQLITE_PATH_UNSAFE"
    };
  }
  const actualExists = fs.existsSync(targetPath);
  const pathExistsFn = typeof options.pathExists === "function" ? options.pathExists : fs.existsSync;
  let filePresent = actualExists;
  try {
    filePresent = Boolean(pathExistsFn(targetPath));
  } catch (error) {
    filePresent = actualExists;
  }
  const walPath = `${targetPath}-wal`;
  const shmPath = `${targetPath}-shm`;
  const base = {
    filePresent,
    probed: false,
    journalMode: "unknown",
    integrity: "not_probed",
    sizeBytes: actualExists ? readFileSizeSafe(targetPath) : 0,
    walPresent: actualExists ? fs.existsSync(walPath) : false,
    walSizeBytes: actualExists ? readFileSizeSafe(walPath) : 0,
    shmPresent: actualExists ? fs.existsSync(shmPath) : false,
    shmSizeBytes: actualExists ? readFileSizeSafe(shmPath) : 0
  };
  if (!filePresent || !actualExists || options.probe === false) {
    return { ok: true, ...base };
  }
  let probeDb = null;
  try {
    probeDb = new DatabaseSync(targetPath, { readOnly: true });
    try {
      probeDb.exec("PRAGMA busy_timeout = 250;");
    } catch (error) {
      /* read-only handles may reject busy_timeout pragmas on some builds */
    }
    const integrity = checkSqliteIntegrity(probeDb);
    let journalMode = "unknown";
    try {
      const journalRow = probeDb.prepare("PRAGMA journal_mode").get() || {};
      const journalValue = journalRow.journal_mode !== undefined ? journalRow.journal_mode : Object.values(journalRow)[0];
      journalMode = String(journalValue || "unknown").trim().toLowerCase() || "unknown";
    } catch (error) {
      journalMode = "unknown";
    }
    return {
      ok: integrity.ok === true,
      ...base,
      probed: true,
      journalMode,
      integrity: integrity.integrity,
      errorCode: integrity.ok ? "" : integrity.errorCode || "SQLITE_INTEGRITY_FAILED"
    };
  } catch (error) {
    return {
      ok: false,
      ...base,
      probed: false,
      integrity: "failed",
      errorCode: "SQLITE_INTEGRITY_PROBE_FAILED"
    };
  } finally {
    if (probeDb) {
      try {
        probeDb.close();
      } catch (error) {
        /* ignore */
      }
    }
  }
}

function tableHasRows(db, tableName) {
  const row = db.prepare(`SELECT COUNT(*) AS count FROM ${tableName}`).get();
  return Number(row && row.count ? row.count : 0) > 0;
}

function sqliteSnapshotExists() {
  const db = getSqliteDb();
  return Object.values(MANAGED_TABLES).some((config) => tableHasRows(db, config.table))
    || tableHasRows(db, "app_state");
}

function clearTable(db, tableName) {
  db.exec(`DELETE FROM ${tableName}`);
}

function resolveManagedValue(snapshot, config) {
  if (!snapshot || typeof snapshot !== "object") {
    return undefined;
  }
  if (config.kind === "nestedSingleton" || config.kind === "nestedCollection") {
    const parent = snapshot[config.key];
    if (!parent || typeof parent !== "object") {
      return undefined;
    }
    return parent[config.nestedKey];
  }
  return snapshot[config.key];
}

function prepareManagedItem(item, config) {
  const safeItem = item && typeof item === "object" ? item : {};
  if (!isPiiEncryptionConfigured()) {
    return safeItem;
  }
  return encryptPiiFieldsWithContext(safeItem, config.key);
}

function writeManagedTable(db, config, value) {
  clearTable(db, config.table);

  if (config.kind === "singleton" || config.kind === "nestedSingleton") {
    const rawItem = value && typeof value === "object" ? value : null;
    if (!rawItem) {
      return;
    }
    const safeItem = prepareManagedItem(rawItem, config);
    const placeholders = ["?", ...config.columns.map(() => "?"), "?"].join(", ");
    const statement = db.prepare(
      `INSERT INTO ${config.table} (${config.idColumn}, ${config.columns.join(", ")}, json) VALUES (${placeholders})`
    );
    statement.run(
      String(config.idValue || "default"),
      ...config.values(safeItem),
      JSON.stringify(safeItem)
    );
    return;
  }

  const placeholders = ["?", "?", ...config.columns.map(() => "?"), "?"].join(", ");
  const statement = db.prepare(
    `INSERT INTO ${config.table} (id, ordinal, ${config.columns.join(", ")}, json) VALUES (${placeholders})`
  );
  (Array.isArray(value) ? value : []).forEach((item, index) => {
    const safeItem = prepareManagedItem(item, config);
    statement.run(
      String(safeItem.id || `${config.key}-${index + 1}`),
      index,
      ...config.values(safeItem),
      JSON.stringify(safeItem)
    );
  });
}

function readFallbackValueFromAppState(appState, config) {
  if (config.kind === "nestedSingleton" || config.kind === "nestedCollection") {
    const parent = appState[config.key];
    if (parent && typeof parent === "object") {
      return parent[config.nestedKey];
    }
    return config.kind === "nestedCollection" ? [] : null;
  }
  if (Object.prototype.hasOwnProperty.call(appState, config.key)) {
    return appState[config.key];
  }
  return config.kind === "collection" ? [] : null;
}

function safeParseJson(value, fallback) {
  try {
    const raw = value === undefined || value === null ? "" : String(value);
    const parsed = JSON.parse(raw);
    return parsed === undefined ? fallback : parsed;
  } catch (error) {
    return fallback;
  }
}

function readManagedTable(db, config, appState) {
  if (config.kind === "singleton" || config.kind === "nestedSingleton") {
    const row = db.prepare(`SELECT json FROM ${config.table} LIMIT 1`).get();
    if (row && row.json) {
      const parsed = safeParseJson(row.json, undefined);
      if (parsed !== undefined) {
        return parsed;
      }
    }
    return readFallbackValueFromAppState(appState, config);
  }

  const rows = db.prepare(`SELECT json FROM ${config.table} ORDER BY ordinal ASC`).all();
  if (rows.length > 0) {
    const parsedRows = [];
    rows.forEach((row) => {
      const parsed = safeParseJson(row && row.json, undefined);
      if (parsed !== undefined && parsed !== null) {
        parsedRows.push(parsed);
      }
    });
    if (parsedRows.length > 0) {
      return parsedRows;
    }
  }
  return readFallbackValueFromAppState(appState, config);
}

function getSqliteAppStateSummary(options = {}) {
  const db = typeof options.getDb === "function" ? options.getDb() : getSqliteDb();
  const rows = db.prepare("SELECT state_key FROM app_state ORDER BY state_key ASC").all();
  const keys = rows.map((row) => String(row.state_key || ""));
  return {
    rowCount: keys.length,
    hasFallbackState: keys.length > 0,
    keys
  };
}

function getSqliteNormalizationStatus(snapshot, options = {}) {
  const coverage = summarizeNormalizationCoverage(snapshot);
  const normalizationMode = String(
    options.normalizationMode || getSqliteNormalizationMode(options.env)
  ).trim().toLowerCase() || "compat";
  const appState = options.includeAppState === false
    ? { rowCount: 0, hasFallbackState: false, keys: [] }
    : getSqliteAppStateSummary(options);

  return {
    mode: normalizationMode,
    fullyNormalized: coverage.fullyNormalized,
    unmanagedTopLevelKeys: coverage.unmanagedTopLevelKeys,
    unmanagedNestedKeysByParent: coverage.unmanagedNestedKeysByParent,
    appState
  };
}

function prepareAppStateValue(key, value) {
  if (!isPiiEncryptionConfigured()) {
    return value;
  }
  return encryptPiiFieldsWithContext(value, String(key));
}

function writeAppState(db, snapshot) {
  clearTable(db, "app_state");
  const statement = db.prepare("INSERT INTO app_state (state_key, json) VALUES (?, ?)");
  const fullManagedKeys = new Set(
    Object.values(MANAGED_TABLES)
      .filter((config) => !config.nestedKey)
      .map((config) => config.key)
  );
  const nestedManagedKeys = Object.values(MANAGED_TABLES).reduce((accumulator, config) => {
    if (!config.nestedKey) {
      return accumulator;
    }
    if (!accumulator.has(config.key)) {
      accumulator.set(config.key, new Set());
    }
    accumulator.get(config.key).add(config.nestedKey);
    return accumulator;
  }, new Map());
  Object.entries(snapshot)
    .forEach(([key, value]) => {
      if (fullManagedKeys.has(key)) {
        return;
      }
      if (nestedManagedKeys.has(key) && value && typeof value === "object") {
        const clone = { ...value };
        nestedManagedKeys.get(key).forEach((nestedKey) => {
          delete clone[nestedKey];
        });
        if (Object.keys(clone).length === 0) {
          return;
        }
        statement.run(String(key), JSON.stringify(prepareAppStateValue(key, clone)));
        return;
      }
      statement.run(String(key), JSON.stringify(prepareAppStateValue(key, value)));
    });
}

function readAppState(db) {
  const rows = db.prepare("SELECT state_key, json FROM app_state ORDER BY state_key ASC").all();
  return rows.reduce((accumulator, row) => {
    const parsed = safeParseJson(row && row.json, undefined);
    if (parsed !== undefined) {
      accumulator[String(row.state_key)] = parsed;
    }
    return accumulator;
  }, {});
}

function writeSqliteSnapshot(snapshot, options = {}) {
  const safeSnapshot = snapshot && typeof snapshot === "object" ? snapshot : {};
  assertNormalizationCoverage(safeSnapshot, options);
  const db = getSqliteDb();
  let began = false;
  try {
    db.exec("BEGIN IMMEDIATE TRANSACTION");
    began = true;
    Object.values(MANAGED_TABLES).forEach((config) => {
      writeManagedTable(db, config, resolveManagedValue(safeSnapshot, config));
    });
    writeAppState(db, safeSnapshot);
    db.exec("COMMIT");
  } catch (error) {
    if (began) {
      try {
        db.exec("ROLLBACK");
      } catch (_rollbackError) {
        // noop: best-effort rollback; the original error is more informative
      }
    }
    throw error;
  }
}

function readSqliteSnapshot() {
  const db = getSqliteDb();
  const appState = readAppState(db);
  Object.values(MANAGED_TABLES).forEach((config) => {
    const value = readManagedTable(db, config, appState);
    if (config.kind === "nestedSingleton" || config.kind === "nestedCollection") {
      const parent = appState[config.key] && typeof appState[config.key] === "object" ? appState[config.key] : {};
      appState[config.key] = {
        ...parent,
        [config.nestedKey]: value
      };
      return;
    }
    appState[config.key] = value;
  });
  return appState;
}

function importJsonSnapshotToSqlite(snapshot, options = {}) {
  if (!snapshot || typeof snapshot !== "object") {
    return false;
  }
  writeSqliteSnapshot(snapshot, options);
  return true;
}

function bootstrapSqliteFromJsonFile(jsonFilePath) {
  try {
    if (sqliteSnapshotExists()) {
      return false;
    }
    if (!fs.existsSync(jsonFilePath)) {
      return false;
    }
    const raw = fs.readFileSync(jsonFilePath, "utf8");
    const cleanRaw = raw ? raw.replace(/^\uFEFF/, "") : "{}";
    const snapshot = safeParseJson(cleanRaw, undefined);
    if (!snapshot || typeof snapshot !== "object") {
      return false;
    }
    importJsonSnapshotToSqlite(snapshot);
    return true;
  } catch (error) {
    return false;
  }
}

module.exports = {
  assertNormalizationCoverage,
  bootstrapSqliteFromJsonFile,
  checkpointSqliteDb,
  checkSqliteIntegrity,
  closeSqliteDb,
  getDbProvider,
  getManagedStateSchema,
  getManagedTableDefinitions: () => MANAGED_TABLES,
  getSqliteAppStateSummary,
  getSqliteDb,
  getSqliteDbPath,
  getSqliteDurabilityHealth,
  getSqliteNormalizationMode,
  getSqliteNormalizationStatus,
  importJsonSnapshotToSqlite,
  isSqliteProviderEnabled,
  readSqliteSnapshot,
  STRICT_APP_STATE_FALLBACK_ALLOWLIST,
  summarizeNormalizationCoverage,
  VALID_SQLITE_NORMALIZATION_MODES,
  validateSqliteTargetPath,
  sqliteSnapshotExists,
  writeSqliteSnapshot
};
