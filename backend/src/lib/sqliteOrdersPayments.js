const { getSqliteDb, isSqliteProviderEnabled } = require("./sqliteStore");
const {
  decryptPiiFieldsWithContext,
  encryptPiiFieldsWithContext,
  isPiiEncryptionConfigured
} = require("../middleware/piiEncryption");

function isSqliteOrderPaymentQueriesEnabled() {
  return isSqliteProviderEnabled();
}

function parseRow(row, contextKey = "") {
  if (!row || !row.json) {
    return null;
  }
  try {
    const parsed = JSON.parse(String(row.json || "{}"));
    if (!parsed || typeof parsed !== "object") {
      return null;
    }
    return decryptPiiFieldsWithContext(parsed, contextKey);
  } catch (error) {
    return null;
  }
}

function encryptManagedItem(item, contextKey) {
  if (!isPiiEncryptionConfigured()) {
    return item;
  }
  return encryptPiiFieldsWithContext(item, contextKey);
}

function listSqliteOrders(filters = {}) {
  const db = getSqliteDb();
  let sql = "SELECT json FROM orders WHERE 1=1";
  const params = [];

  const userId = String(filters.userId || "").trim();
  if (userId) {
    sql += " AND user_id = ?";
    params.push(userId);
  }

  const status = String(filters.status || "").trim().toLowerCase();
  if (status && status !== "all") {
    sql += " AND status = ?";
    params.push(status);
  }

  const paymentStatus = String(filters.paymentStatus || "").trim().toLowerCase();
  if (paymentStatus && paymentStatus !== "all") {
    sql += " AND payment_status = ?";
    params.push(paymentStatus);
  }

  sql += " ORDER BY COALESCE(updated_at, created_at, '') DESC, ordinal ASC";
  return db.prepare(sql).all(...params).map((row) => parseRow(row, "orders")).filter(Boolean);
}

function getSqliteOrderById(orderId) {
  const db = getSqliteDb();
  const row = db.prepare("SELECT json FROM orders WHERE id = ? LIMIT 1").get(String(orderId || ""));
  return parseRow(row, "orders");
}

function listSqlitePayments(filters = {}) {
  const db = getSqliteDb();
  let sql = "SELECT json FROM payments WHERE 1=1";
  const params = [];

  const orderId = String(filters.orderId || "").trim();
  if (orderId) {
    sql += " AND order_id = ?";
    params.push(orderId);
  }

  const paymentId = String(filters.paymentId || "").trim();
  if (paymentId) {
    sql += " AND id = ?";
    params.push(paymentId);
  }

  const userId = String(filters.userId || "").trim();
  if (userId) {
    sql += " AND json_extract(json, '$.userId') = ?";
    params.push(userId);
  }

  sql += " ORDER BY COALESCE(updated_at, created_at, '') DESC, ordinal ASC";
  return db.prepare(sql).all(...params).map((row) => parseRow(row, "payments")).filter(Boolean);
}

function getSqlitePaymentById(paymentId) {
  const payments = listSqlitePayments({ paymentId });
  return payments[0] || null;
}

function listSqlitePaymentsForOrder(orderId) {
  return listSqlitePayments({ orderId });
}

function getSqliteLatestPaymentForOrder(orderId, predicate = null) {
  const payments = listSqlitePaymentsForOrder(orderId);
  if (typeof predicate !== "function") {
    return payments[0] || null;
  }
  return payments.find((payment) => predicate(payment)) || null;
}

function asNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function requireCollection(snapshot, key) {
  if (!snapshot || typeof snapshot !== "object" || !Array.isArray(snapshot[key])) {
    throw new Error(`SQLite collection '${key}' is missing from the provided snapshot.`);
  }
  return snapshot[key];
}

function replaceOrdersTable(db, orders) {
  db.exec("DELETE FROM orders");
  const statement = db.prepare(
    "INSERT INTO orders (id, ordinal, user_id, status, payment_status, created_at, updated_at, json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
  );
  orders.forEach((order, index) => {
    const item = order && typeof order === "object" ? order : {};
    const storedItem = encryptManagedItem(item, "orders");
    statement.run(
      String(storedItem.id || `order-${index + 1}`),
      index,
      String(storedItem.userId || ""),
      String(storedItem.status || "").toLowerCase(),
      String(storedItem.paymentStatus || "").toLowerCase(),
      String(storedItem.createdAt || ""),
      String(storedItem.updatedAt || storedItem.paymentUpdatedAt || storedItem.createdAt || ""),
      JSON.stringify(storedItem)
    );
  });
}

function replaceExchangeQuotesTable(db, quotes) {
  db.exec("DELETE FROM exchange_quotes");
  const statement = db.prepare(
    "INSERT INTO exchange_quotes (id, ordinal, user_id, target_product_id, status, expires_at, created_at, used_at, order_id, json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  );
  quotes.forEach((quote, index) => {
    const item = quote && typeof quote === "object" ? quote : {};
    const storedItem = encryptManagedItem(item, "exchangeQuotes");
    statement.run(
      String(storedItem.id || `exchange-quote-${index + 1}`),
      index,
      String(storedItem.userId || ""),
      String(storedItem.targetProductId || ""),
      String(storedItem.status || "").toUpperCase(),
      String(storedItem.expiresAt || ""),
      String(storedItem.createdAt || ""),
      String(storedItem.usedAt || ""),
      String(storedItem.orderId || ""),
      JSON.stringify(storedItem)
    );
  });
}

function replacePaymentsTable(db, payments) {
  db.exec("DELETE FROM payments");
  const statement = db.prepare(
    "INSERT INTO payments (id, ordinal, order_id, provider, status, created_at, updated_at, json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
  );
  payments.forEach((payment, index) => {
    const item = payment && typeof payment === "object" ? payment : {};
    const storedItem = encryptManagedItem(item, "payments");
    statement.run(
      String(storedItem.id || `payment-${index + 1}`),
      index,
      String(storedItem.orderId || ""),
      String(storedItem.provider || "").toLowerCase(),
      String(storedItem.status || "").toLowerCase(),
      String(storedItem.createdAt || ""),
      String(storedItem.updatedAt || storedItem.createdAt || ""),
      JSON.stringify(storedItem)
    );
  });
}

function replaceProductsTable(db, products) {
  db.exec("DELETE FROM products");
  const statement = db.prepare(
    "INSERT INTO products (id, ordinal, sku, name, brand, category, status, segment, price, stock, updated_at, json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  );
  products.forEach((product, index) => {
    const item = product && typeof product === "object" ? product : {};
    const storedItem = encryptManagedItem(item, "products");
    statement.run(
      String(storedItem.id || `product-${index + 1}`),
      index,
      String(storedItem.sku || "").toUpperCase(),
      String(storedItem.name || ""),
      String(storedItem.brand || ""),
      String(storedItem.category || "").toLowerCase(),
      String(storedItem.status || "").toLowerCase(),
      String(storedItem.segment || "").toLowerCase(),
      asNumber(storedItem.price, 0),
      asNumber(storedItem.stock, 0),
      String(storedItem.updatedAt || ""),
      JSON.stringify(storedItem)
    );
  });
}

function replaceOrderNotificationsTable(db, notifications) {
  db.exec("DELETE FROM order_notifications");
  const statement = db.prepare(
    "INSERT INTO order_notifications (id, ordinal, order_id, user_id, channel, event_key, status, created_at, json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
  );
  notifications.forEach((notification, index) => {
    const item = notification && typeof notification === "object" ? notification : {};
    const storedItem = encryptManagedItem(item, "orderNotifications");
    statement.run(
      String(storedItem.id || `notification-${index + 1}`),
      index,
      String(storedItem.orderId || ""),
      String(storedItem.userId || ""),
      String(storedItem.channel || "").toLowerCase(),
      String(storedItem.eventKey || "").toLowerCase(),
      String(storedItem.status || "").toLowerCase(),
      String(storedItem.createdAt || ""),
      JSON.stringify(storedItem)
    );
  });
}

function replacePaymentWebhookEventsTable(db, events) {
  db.exec("DELETE FROM payment_webhook_events");
  const statement = db.prepare(
    "INSERT INTO payment_webhook_events (id, ordinal, event_name, created_at, json) VALUES (?, ?, ?, ?, ?)"
  );
  events.forEach((event, index) => {
    const item = event && typeof event === "object" ? event : {};
    const storedItem = encryptManagedItem(item, "paymentWebhookEvents");
    statement.run(
      String(storedItem.id || `webhook-event-${index + 1}`),
      index,
      String(storedItem.event || "").toLowerCase(),
      String(storedItem.createdAt || ""),
      JSON.stringify(storedItem)
    );
  });
}

function replaceAfterSalesCasesTable(db, cases) {
  db.exec("DELETE FROM after_sales_cases");
  const statement = db.prepare(
    "INSERT INTO after_sales_cases (id, ordinal, order_id, user_id, type, status, updated_at, json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
  );
  cases.forEach((caseItem, index) => {
    const item = caseItem && typeof caseItem === "object" ? caseItem : {};
    const storedItem = encryptManagedItem(item, "afterSalesCases");
    statement.run(
      String(storedItem.id || `after-sales-${index + 1}`),
      index,
      String(storedItem.orderId || ""),
      String(storedItem.userId || ""),
      String(storedItem.type || "").toLowerCase(),
      String(storedItem.status || "").toLowerCase(),
      String(storedItem.updatedAt || storedItem.createdAt || ""),
      JSON.stringify(storedItem)
    );
  });
}

function replaceCreditNotesTable(db, creditNotes) {
  db.exec("DELETE FROM credit_notes");
  const statement = db.prepare(
    "INSERT INTO credit_notes (id, ordinal, order_id, case_id, refund_id, credit_note_number, issued_at, json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
  );
  creditNotes.forEach((creditNote, index) => {
    const item = creditNote && typeof creditNote === "object" ? creditNote : {};
    const storedItem = encryptManagedItem(item, "creditNotes");
    statement.run(
      String(storedItem.id || storedItem.creditNoteNumber || `credit-note-${index + 1}`),
      index,
      String(storedItem.orderId || ""),
      String(storedItem.caseId || ""),
      String(storedItem.refundId || storedItem.settlementId || ""),
      String(storedItem.creditNoteNumber || ""),
      String(storedItem.issuedAt || ""),
      JSON.stringify(storedItem)
    );
  });
}

function replaceAdminAuditTrailTable(db, auditEntries) {
  db.exec("DELETE FROM admin_audit_trail");
  const statement = db.prepare(
    "INSERT INTO admin_audit_trail (id, ordinal, category, action_key, actor_email, entity_id, order_id, payment_id, case_id, created_at, json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  );
  auditEntries.forEach((entry, index) => {
    const item = entry && typeof entry === "object" ? entry : {};
    const storedItem = encryptManagedItem(item, "adminAuditTrail");
    statement.run(
      String(storedItem.id || `admin-audit-${index + 1}`),
      index,
      String(storedItem.category || "").toLowerCase(),
      String(storedItem.actionKey || "").toLowerCase(),
      String(storedItem.actorEmail || "").toLowerCase(),
      String(storedItem.entityId || ""),
      String(storedItem.orderId || ""),
      String(storedItem.paymentId || ""),
      String(storedItem.caseId || ""),
      String(storedItem.createdAt || ""),
      JSON.stringify(storedItem)
    );
  });
}

const SQLITE_COLLECTION_WRITERS = {
  orders: replaceOrdersTable,
  exchangeQuotes: replaceExchangeQuotesTable,
  payments: replacePaymentsTable,
  products: replaceProductsTable,
  orderNotifications: replaceOrderNotificationsTable,
  paymentWebhookEvents: replacePaymentWebhookEventsTable,
  afterSalesCases: replaceAfterSalesCasesTable,
  creditNotes: replaceCreditNotesTable,
  adminAuditTrail: replaceAdminAuditTrailTable
};

function writeSqliteOrderPaymentCollections(snapshot, collections = []) {
  const requestedCollections = [...new Set((Array.isArray(collections) ? collections : [])
    .map((value) => String(value || "").trim())
    .filter(Boolean))];
  if (!requestedCollections.length) {
    return 0;
  }

  const db = getSqliteDb();
  db.exec("BEGIN IMMEDIATE TRANSACTION");
  try {
    requestedCollections.forEach((key) => {
      const writer = SQLITE_COLLECTION_WRITERS[key];
      if (!writer) {
        throw new Error(`Unsupported SQLite collection write target: ${key}`);
      }
      writer(db, requireCollection(snapshot, key));
    });
    db.exec("COMMIT");
    return requestedCollections.length;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

module.exports = {
  getSqliteLatestPaymentForOrder,
  getSqliteOrderById,
  getSqlitePaymentById,
  isSqliteOrderPaymentQueriesEnabled,
  listSqliteOrders,
  listSqlitePayments,
  listSqlitePaymentsForOrder,
  writeSqliteOrderPaymentCollections
};
