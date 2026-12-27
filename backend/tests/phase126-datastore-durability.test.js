/* ==========================================================================
   ElectroMart - Phase 126 datastore durability, PII parity & verified restore
   --------------------------------------------------------------------------
   Locks the Phase 126 contract:

     1. JSON persistence writes primary and encrypted backup snapshots through
        temp + fsync + rename (never unlocked in-place copies).
     2. Startup normalization only persists when the snapshot actually changed.
     3. SQLite read errors fail closed instead of silently serving stale JSON.
     4. Every managed SQLite table encrypts/decrypts PII uniformly while
        staying compatible with legacy plaintext rows.
     5. SQLite/JSON backups are checkpointed/locked consistently, optionally
        encrypted with key-compatible envelopes, and manifests are atomic.
     6. Restore drills run SQLite PRAGMA integrity_check and full collection
        parity checks before reporting success.
   ========================================================================== */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");

const db = require("../src/lib/db");
const sqliteStore = require("../src/lib/sqliteStore");
const {
  decryptPiiFields,
  encryptPiiFields
} = require("../src/middleware/piiEncryption");

const REPO_ROOT = path.join(__dirname, "..", "..");
const BACKEND_ROOT = path.join(__dirname, "..");
const PII_KEY = "phase126-pii-encryption-test-key-32-bytes";
const ENV_KEYS = [
  "DB_PROVIDER",
  "SQLITE_DB_PATH",
  "SQLITE_NORMALIZATION_MODE",
  "EM_DB_JSON_PATH",
  "DB_JSON_PATH",
  "PII_ENCRYPTION_KEY",
  "ALLOW_SEEDED_DEMO_USERS",
  "BACKUP_ENCRYPTION_ENABLED"
];

function snapshotEnv() {
  return Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
}

function restoreEnv(snapshot) {
  ENV_KEYS.forEach((key) => {
    if (snapshot[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = snapshot[key];
    }
  });
}

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `electromart-phase126-${prefix}-`));
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function writeJson(filePath, payload) {
  fs.writeFileSync(filePath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
}

function buildManagedFixture() {
  return {
    productQuestions: [{
      id: "q1",
      productId: "p1",
      userId: "u1",
      askerName: "Question Asker",
      question: "Is this private question?",
      status: "published",
      createdAt: "2026-12-27T00:00:00.000Z"
    }],
    productAnswers: [{
      id: "a1",
      productId: "p1",
      questionId: "q1",
      userId: "u2",
      answererName: "Answer Author",
      answer: "Yes, private answer.",
      status: "published",
      createdAt: "2026-12-27T00:01:00.000Z"
    }],
    productQuestionVotes: [{ id: "qv1", questionId: "q1", userId: "u2", helpful: true }],
    productReviews: [{
      id: "r1",
      productId: "p1",
      userId: "u1",
      reviewerName: "Review Writer",
      headline: "Private review headline",
      text: "Private review body",
      rating: 5,
      status: "published",
      createdAt: "2026-12-27T00:02:00.000Z"
    }],
    productReviewVotes: [{ id: "rv1", reviewId: "r1", userId: "u2" }],
    products: [{
      id: "p1",
      sku: "EM-P126",
      name: "AstraBook Pro 14",
      brand: "AstraTech",
      category: "laptop",
      status: "active",
      segment: "b2c",
      price: 59999,
      stock: 5,
      updatedAt: "2026-12-27T00:03:00.000Z"
    }],
    users: [{
      id: "u1",
      name: "Customer Name",
      email: "customer@example.test",
      mobile: "+919876543210",
      role: "customer",
      updatedAt: "2026-12-27T00:04:00.000Z"
    }],
    orders: [{
      id: "o1",
      userId: "u1",
      status: "processing",
      paymentStatus: "paid",
      createdAt: "2026-12-27T00:05:00.000Z",
      shippingAddress: "1 Private Road",
      email: "order-contact@example.test",
      corporateDetails: {
        gstin: "27ABCDE1234F1Z5",
        billingAddress: "2 Corporate Road"
      }
    }],
    exchangeQuotes: [{
      id: "exq1",
      userId: "u1",
      targetProductId: "p1",
      status: "PENDING",
      expiresAt: "2026-12-28T00:00:00.000Z",
      createdAt: "2026-12-27T00:06:00.000Z",
      shippingAddress: "3 Exchange Lane"
    }],
    payments: [{
      id: "pay1",
      orderId: "o1",
      provider: "razorpay",
      status: "captured",
      createdAt: "2026-12-27T00:07:00.000Z",
      updatedAt: "2026-12-27T00:07:00.000Z",
      billingAddress: "4 Payment Street"
    }],
    afterSalesCases: [{
      id: "as1",
      orderId: "o1",
      userId: "u1",
      type: "return",
      status: "requested",
      createdAt: "2026-12-27T00:08:00.000Z",
      updatedAt: "2026-12-27T00:08:00.000Z",
      customerName: "After Sales Customer",
      customerEmail: "aftersales@example.test",
      customerMobile: "+919812345678",
      pickupAddress: {
        fullName: "Pickup Person",
        addressLine: "5 Pickup Colony",
        city: "Pune",
        state: "MH",
        pincode: "411001",
        phone: "+919800000001"
      },
      refundSettlement: {
        accountNumber: "123456789012",
        ifsc: "HDFC0001234"
      }
    }],
    corporateInvoices: [{
      id: "inv1",
      orderId: "o1",
      userId: "u1",
      status: "requested",
      requestedAt: "2026-12-27T00:09:00.000Z",
      companyGstin: "27ABCDE1234F1Z5",
      billingAddress: "6 Invoice Street"
    }],
    corporateRegistries: [{
      id: "reg1",
      createdBy: "u1",
      organizationId: "org1",
      occasion: "festival",
      eventDate: "2026-12-30",
      createdAt: "2026-12-27T00:10:00.000Z",
      updatedAt: "2026-12-27T00:10:00.000Z",
      recipients: [{
        recipientName: "Registry Recipient",
        recipientEmail: "recipient@example.test"
      }]
    }],
    giftCards: [{
      id: "gc1",
      buyerUserId: "u1",
      status: "active",
      amount: 1000,
      balance: 1000,
      issuedAt: "2026-12-27T00:11:00.000Z",
      recipientEmail: "gift@example.test",
      senderName: "Gift Sender",
      giftMessage: "Private gift message"
    }],
    giftCardRedemptions: [{
      id: "gcr1",
      giftCardId: "gc1",
      orderId: "o1",
      userId: "u1",
      status: "completed",
      amount: 100,
      redeemedAt: "2026-12-27T00:12:00.000Z",
      customerEmail: "redeem@example.test"
    }],
    paymentSourceReservations: [{
      id: "psr1",
      orderId: "o1",
      userId: "u1",
      status: "reserved",
      amountDue: 100,
      createdAt: "2026-12-27T00:13:00.000Z",
      email: "reserve@example.test"
    }],
    loyaltyLedger: [{
      id: "ll1",
      userId: "u1",
      orderId: "o1",
      type: "earn",
      points: 10,
      delta: 10,
      reason: "order",
      idempotencyKey: "ll-key",
      orderTotal: 100,
      createdAt: "2026-12-27T00:14:00.000Z",
      shippingAddress: "7 Loyalty Street"
    }],
    coinsLedger: [{
      id: "cl1",
      userId: "u1",
      orderId: "o1",
      type: "earn",
      coins: 10,
      delta: 10,
      reason: "order",
      idempotencyKey: "cl-key",
      orderTotal: 100,
      createdAt: "2026-12-27T00:15:00.000Z",
      shippingAddress: "8 Coins Street"
    }],
    adminAuditTrail: [{
      id: "aud1",
      category: "admin",
      actionKey: "phase126_test",
      actionLabel: "Phase 126 test",
      actorId: "admin-1",
      actorEmail: "admin-audit@example.test",
      actorName: "Audit Admin",
      ip: "203.0.113.9",
      entityId: "e1",
      createdAt: "2026-12-27T00:16:00.000Z",
      summary: "Audit test",
      details: { email: "audit-detail@example.test" }
    }],
    orderNotifications: [{
      id: "n1",
      orderId: "o1",
      userId: "u1",
      channel: "email",
      destination: "notify@example.test",
      email: "notify@example.test",
      eventKey: "ordered",
      status: "sent",
      createdAt: "2026-12-27T00:17:00.000Z"
    }],
    paymentWebhookEvents: [{
      id: "wh1",
      event: "payment.captured",
      createdAt: "2026-12-27T00:18:00.000Z",
      payload: {
        email: "webhook@example.test",
        contact: { phone: "+919811111111" }
      }
    }],
    authOtpChallenges: [{
      id: "otp1",
      purpose: "login",
      channel: "email",
      destination: "otp@example.test",
      identifier: "otp@example.test",
      code: "123456",
      status: "used",
      createdAt: "2026-12-27T00:19:00.000Z",
      expiresAt: "2026-12-27T00:24:00.000Z",
      pendingUser: {
        name: "Pending Person",
        email: "pending@example.test"
      }
    }],
    socialAuthStates: [{
      id: "soc1",
      provider: "google",
      status: "pending",
      userId: "",
      createdAt: "2026-12-27T00:20:00.000Z",
      expiresAt: "2026-12-27T00:30:00.000Z",
      email: "social@example.test"
    }],
    orderOtpChallenges: [{
      id: "ootp1",
      purpose: "order",
      channel: "email",
      orderId: "o1",
      userId: "u1",
      status: "used",
      createdAt: "2026-12-27T00:21:00.000Z",
      expiresAt: "2026-12-27T00:26:00.000Z",
      destination: "orderotp@example.test"
    }],
    orderCancellationLog: [{
      id: "ocl1",
      orderId: "o1",
      userId: "u1",
      channel: "web",
      createdAt: "2026-12-27T00:22:00.000Z",
      shippingAddress: "9 Cancellation Road"
    }],
    securityAuditLog: [{
      id: "sal1",
      eventKey: "admin_login_failed",
      outcome: "failure",
      actorEmail: "security@example.test",
      identifier: "security@example.test",
      ip: "203.0.113.10",
      createdAt: "2026-12-27T00:23:00.000Z"
    }],
    backInStockRequests: [{
      id: "bis1",
      productId: "p1",
      email: "stock@example.test",
      status: "open",
      createdAt: "2026-12-27T00:24:00.000Z",
      shippingAddress: "10 Stock Road"
    }],
    backInStockNotifications: [{
      id: "bisn1",
      requestId: "bis1",
      productId: "p1",
      email: "stocknotify@example.test",
      status: "sent",
      createdAt: "2026-12-27T00:25:00.000Z"
    }],
    phoneVerificationReminders: [{
      id: "pvr1",
      userId: "u1",
      email: "reminder@example.test",
      mobile: "+919822222222",
      destination: "+919822222222",
      channel: "sms",
      status: "sent",
      createdAt: "2026-12-27T00:26:00.000Z"
    }],
    inventorySettings: {
      defaultLowStockThreshold: 5,
      restockTarget: 9
    },
    automationJobs: {
      phoneVerificationReminder: {
        lastRunAt: "2026-12-27T00:27:00.000Z",
        lastStatus: "success"
      }
    },
    automationSettings: {
      phoneVerificationReminder: {
        enabled: true,
        limit: 10,
        updatedBy: "admin"
      }
    },
    automationRunHistory: {
      phoneVerificationReminder: [{
        id: "run1",
        status: "success",
        trigger: "manual",
        startedAt: "2026-12-27T00:28:00.000Z",
        finishedAt: "2026-12-27T00:28:01.000Z"
      }]
    },
    phoneVerification: {
      pendingCode: "654321",
      pendingMobile: "+919833333333",
      verifiedForMobile: "+919833333333"
    }
  };
}

function buildSqliteFixture() {
  const database = new DatabaseSync(path.join(makeTempDir("seed-unused"), "unused.sqlite"));
  database.close();
  // Only tables required by the smoke/parity paths plus JSON-compatible
  // collections are needed for this fixture.
  return {
    users: [{ id: "u1", email: "user@example.test", role: "customer" }],
    products: [{
      id: "p1",
      sku: "EM-P126",
      name: "AstraBook Pro 14",
      brand: "AstraTech",
      category: "laptop",
      status: "active",
      segment: "b2c",
      price: 59999,
      stock: 5,
      updatedAt: "2026-12-27T00:00:00.000Z"
    }],
    orders: [{ id: "o1", userId: "u1", status: "processing", paymentStatus: "paid", createdAt: "2026-12-27T00:01:00.000Z" }]
  };
}

test("Phase 126 JSON persistence is atomic for primary and backup snapshots and startup does not rewrite unchanged data", () => {
  const tempDir = makeTempDir("json-atomic");
  const envBefore = snapshotEnv();
  const renameOriginal = fs.renameSync;
  const copyOriginal = fs.copyFileSync;
  let renameCalls = [];
  let copyCalls = [];
  try {
    const jsonPath = path.join(tempDir, "db.json");
    const backupPath = `${jsonPath}.bak`;
    process.env.DB_PROVIDER = "json";
    process.env.EM_DB_JSON_PATH = jsonPath;
    process.env.PII_ENCRYPTION_KEY = PII_KEY;

    const initial = {
      users: [{ id: "u1", name: "Initial Customer", email: "initial@example.test" }],
      products: [{ id: "p1", name: "Initial Product", category: "laptop" }]
    };
    const next = {
      users: [{ id: "u1", name: "Next Customer", email: "next@example.test", mobile: "+919876543210" }],
      products: [{ id: "p1", name: "Next Product", category: "laptop" }]
    };
    writeJson(jsonPath, initial);

    fs.renameSync = function patchedRename(source, target) {
      renameCalls.push({ source, target });
      return renameOriginal.apply(fs, arguments);
    };
    fs.copyFileSync = function patchedCopy(source, target) {
      copyCalls.push({ source, target });
      return copyOriginal.apply(fs, arguments);
    };

    db.writeDb(next);

    assert.equal(copyCalls.length, 0, "JSON persistence must not copy over live snapshots in place");
    assert.equal(renameCalls.some((entry) => entry.target === jsonPath), true);
    assert.equal(renameCalls.some((entry) => entry.target === backupPath), true);
    const leftoverTemps = fs.readdirSync(tempDir).filter((name) => name.endsWith(".tmp"));
    assert.deepEqual(leftoverTemps, []);

    const rawPrimary = readJson(jsonPath);
    const rawBackup = readJson(backupPath);
    assert.match(rawPrimary.users[0].email, /^v1:/);
    assert.match(rawPrimary.users[0].mobile, /^v1:/);
    assert.match(rawPrimary.users[0].name, /^v1:/);
    assert.match(rawBackup.users[0].email, /^v1:/);
    assert.deepEqual(decryptPiiFields(rawPrimary), next);
    assert.deepEqual(decryptPiiFields(rawBackup), initial);

    // Startup normalization: first pass may seed/persist; second pass must be a no-op.
    const startupPath = path.join(tempDir, "startup-db.json");
    process.env.EM_DB_JSON_PATH = startupPath;
    delete process.env.ALLOW_SEEDED_DEMO_USERS;
    db.ensureSeedData();
    const firstSize = fs.statSync(startupPath).size;
    renameCalls = [];
    copyCalls = [];
    db.ensureSeedData();
    assert.equal(renameCalls.length, 0, "unchanged startup normalization must not rewrite the datastore");
    assert.equal(copyCalls.length, 0);
    assert.equal(fs.statSync(startupPath).size, firstSize);
  } finally {
    fs.renameSync = renameOriginal;
    fs.copyFileSync = copyOriginal;
    restoreEnv(envBefore);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("Phase 126 SQLite read errors fail closed instead of using stale JSON backups", () => {
  const tempDir = makeTempDir("fail-closed");
  const envBefore = snapshotEnv();
  try {
    const sqlitePath = path.join(tempDir, "corrupt.sqlite");
    const staleJsonPath = path.join(tempDir, "db.json");
    writeJson(staleJsonPath, {
      users: [{ id: "stale-user", email: "stale@example.test" }],
      products: [{ id: "stale-product", name: "Stale" }]
    });
    fs.writeFileSync(sqlitePath, "this is not a sqlite database", "utf8");
    process.env.DB_PROVIDER = "sqlite";
    process.env.SQLITE_DB_PATH = sqlitePath;
    process.env.EM_DB_JSON_PATH = staleJsonPath;
    sqliteStore.closeSqliteDb();

    assert.throws(
      () => db.readDb(),
      (error) => {
        assert.ok(error instanceof Error);
        return true;
      },
      "readDb must throw on SQLite errors"
    );
  } finally {
    sqliteStore.closeSqliteDb();
    restoreEnv(envBefore);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("Phase 126 SQLite managed tables encrypt and decrypt all PII with legacy plaintext compatibility", () => {
  const tempDir = makeTempDir("sqlite-pii");
  const envBefore = snapshotEnv();
  try {
    const sqlitePath = path.join(tempDir, "pii.sqlite");
    process.env.DB_PROVIDER = "sqlite";
    process.env.SQLITE_DB_PATH = sqlitePath;
    process.env.SQLITE_NORMALIZATION_MODE = "compat";
    process.env.PII_ENCRYPTION_KEY = PII_KEY;
    sqliteStore.closeSqliteDb();

    const fixture = buildManagedFixture();
    sqliteStore.writeSqliteSnapshot(fixture);
    const rawDb = sqliteStore.getSqliteDb();
    const tableRows = Object.values(sqliteStore.getManagedTableDefinitions());
    assert.ok(tableRows.length >= 25);

    const sensitiveSecrets = [
      "Question Asker",
      "Is this private question?",
      "Answer Author",
      "Yes, private answer.",
      "Review Writer",
      "Private review headline",
      "Private review body",
      "Customer Name",
      "customer@example.test",
      "+919876543210",
      "1 Private Road",
      "order-contact@example.test",
      "27ABCDE1234F1Z5",
      "2 Corporate Road",
      "3 Exchange Lane",
      "4 Payment Street",
      "After Sales Customer",
      "aftersales@example.test",
      "+919812345678",
      "Pickup Person",
      "5 Pickup Colony",
      "+919800000001",
      "123456789012",
      "HDFC0001234",
      "6 Invoice Street",
      "Registry Recipient",
      "recipient@example.test",
      "gift@example.test",
      "Gift Sender",
      "Private gift message",
      "redeem@example.test",
      "reserve@example.test",
      "7 Loyalty Street",
      "8 Coins Street",
      "admin-audit@example.test",
      "Audit Admin",
      "203.0.113.9",
      "audit-detail@example.test",
      "notify@example.test",
      "webhook@example.test",
      "+919811111111",
      "otp@example.test",
      "123456",
      "123456",
      "pending@example.test",
      "social@example.test",
      "orderotp@example.test",
      "9 Cancellation Road",
      "security@example.test",
      "203.0.113.10",
      "stock@example.test",
      "10 Stock Road",
      "stocknotify@example.test",
      "reminder@example.test",
      "+919822222222",
      "654321",
      "+919833333333"
    ];
    const rawDump = tableRows
      .map((config) => {
        const orderBy = config.kind === "collection" || config.kind === "nestedCollection"
          ? " ORDER BY ordinal ASC"
          : "";
        const rows = rawDb.prepare(`SELECT json FROM ${config.table}${orderBy}`).all();
        return rows.map((row) => String(row.json || "")).join("\n");
      })
      .join("\n");
    sensitiveSecrets.forEach((secret) => {
      assert.equal(rawDump.includes(secret), false, `SQLite raw JSON leaked plaintext PII: ${secret}`);
    });
    assert.equal(rawDump.includes("AstraBook Pro 14"), true, "non-PII product names must remain readable");

    const rawOtp = JSON.parse(rawDb.prepare("SELECT json FROM auth_otp_challenges WHERE id = ?").get("otp1").json);
    assert.match(rawOtp.destination, /^v1:/);
    assert.match(rawOtp.identifier, /^v1:/);
    assert.match(rawOtp.code, /^v1:/);
    assert.match(rawOtp.pendingUser.name, /^v1:/);
    const rawUserRow = rawDb.prepare("SELECT email, json FROM users WHERE id = ?").get("u1");
    assert.match(rawUserRow.email, /^v1:/);
    assert.match(JSON.parse(rawUserRow.json).name, /^v1:/);

    const restored = db.readDb();
    assert.deepEqual(restored.users, fixture.users);
    assert.deepEqual(restored.orders, fixture.orders);
    assert.deepEqual(restored.authOtpChallenges, fixture.authOtpChallenges);
    assert.deepEqual(restored.orderNotifications, fixture.orderNotifications);
    assert.deepEqual(restored.afterSalesCases, fixture.afterSalesCases);
    assert.deepEqual(restored.adminAuditTrail, fixture.adminAuditTrail);
    assert.deepEqual(restored.phoneVerification, fixture.phoneVerification);
    assert.equal(restored.productReviews[0].reviewerName, "Review Writer");
    assert.equal(restored.corporateRegistries[0].recipients[0].recipientEmail, "recipient@example.test");

    // Legacy plaintext rows still decrypt to plaintext and are encrypted on next write.
    rawDb.prepare(
      "INSERT INTO users (id, ordinal, email, role, updated_at, json) VALUES (?, ?, ?, ?, ?, ?)"
    ).run(
      "legacy-user",
      99,
      "legacy@example.test",
      "customer",
      "2026-12-27T00:00:00.000Z",
      JSON.stringify({ id: "legacy-user", name: "Legacy User", email: "legacy@example.test", role: "customer" })
    );
    const legacyRead = db.readDb();
    const legacyUser = legacyRead.users.find((item) => item.id === "legacy-user");
    assert.equal(legacyUser.name, "Legacy User");
    assert.equal(legacyUser.email, "legacy@example.test");

    db.writeDb(legacyRead);
    const legacyStored = rawDb.prepare("SELECT email, json FROM users WHERE id = ?").get("legacy-user");
    assert.match(legacyStored.email, /^v1:/);
    assert.match(JSON.parse(legacyStored.json).name, /^v1:/);

    // Direct partial collection writes must encrypt every supported collection too.
    const collectionSnapshot = structuredClone(legacyRead);
    collectionSnapshot.orderNotifications[0].destination = "partial-notify@example.test";
    collectionSnapshot.adminAuditTrail[0].actorEmail = "partial-admin@example.test";
    collectionSnapshot.afterSalesCases[0].customerName = "Partial Customer";
    collectionSnapshot.paymentWebhookEvents[0].payload.email = "partial-webhook@example.test";
    sqliteStore.writeSqliteSnapshot(collectionSnapshot);
    const {
      writeSqliteOrderPaymentCollections
    } = require("../src/lib/sqliteOrdersPayments");
    writeSqliteOrderPaymentCollections(collectionSnapshot, [
      "orders",
      "exchangeQuotes",
      "payments",
      "orderNotifications",
      "paymentWebhookEvents",
      "afterSalesCases",
      "adminAuditTrail"
    ]);
    const orderRow = rawDb.prepare("SELECT json FROM orders WHERE id = ?").get("o1");
    const notificationRow = rawDb.prepare("SELECT json FROM order_notifications WHERE id = ?").get("n1");
    const auditRow = rawDb.prepare("SELECT json FROM admin_audit_trail WHERE id = ?").get("aud1");
    const afterSalesRow = rawDb.prepare("SELECT json FROM after_sales_cases WHERE id = ?").get("as1");
    assert.match(JSON.parse(orderRow.json).shippingAddress, /^v1:/);
    assert.match(JSON.parse(notificationRow.json).destination, /^v1:/);
    assert.match(JSON.parse(auditRow.json).actorEmail, /^v1:/);
    assert.match(JSON.parse(afterSalesRow.json).customerName, /^v1:/);
  } finally {
    sqliteStore.closeSqliteDb();
    restoreEnv(envBefore);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("Phase 126 GET side-effect routes persist only inside the write lock", () => {
  const files = [
    "src/routes/adminSellerFinanceRoutes.js",
    "src/routes/adminB2bGrowthRoutes.js",
    "src/routes/adminReferralRoutes.js",
    "src/routes/authRoutes.js",
    "src/routes/referralRoutes.js",
    "src/routes/productRoutes.js"
  ];
  files.forEach((relativePath) => {
    const source = fs.readFileSync(path.join(BACKEND_ROOT, relativePath), "utf8");
    assert.match(source, /withWriteLock/, `${relativePath} must use withWriteLock for GET side effects`);
  });

  const sellerFinance = fs.readFileSync(path.join(BACKEND_ROOT, "src/routes/adminSellerFinanceRoutes.js"), "utf8");
  assert.match(sellerFinance, /async function serveCsvExport|function serveCsvExport\([\s\S]*withWriteLock/);
  const referral = fs.readFileSync(path.join(BACKEND_ROOT, "src/routes/referralRoutes.js"), "utf8");
  assert.match(referral, /withWriteLock\(/);
});

test("Phase 126 SQLite backups checkpoint safely, encrypt artifacts, write atomic manifests and pass deep restore drills", () => {
  const tempDir = makeTempDir("sqlite-backup");
  const envBefore = snapshotEnv();
  try {
    const sqlitePath = path.join(tempDir, "electromart.sqlite");
    const backupRoot = path.join(tempDir, "backups");
    process.env.DB_PROVIDER = "sqlite";
    process.env.SQLITE_DB_PATH = sqlitePath;
    process.env.PII_ENCRYPTION_KEY = PII_KEY;
    sqliteStore.closeSqliteDb();

    const sourceDb = new DatabaseSync(sqlitePath);
    sourceDb.exec("PRAGMA journal_mode = WAL;");
    sourceDb.exec("PRAGMA wal_autocheckpoint = 0;");
    sourceDb.exec("PRAGMA foreign_keys = ON;");
    sourceDb.exec("CREATE TABLE products (id TEXT PRIMARY KEY, name TEXT);");
    sourceDb.exec("CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT, role TEXT, updated_at TEXT, json TEXT NOT NULL);");
    sourceDb.exec("INSERT INTO products (id, name) VALUES ('p1', 'AstraBook Pro 14');");
    const insertUser = sourceDb.prepare(
      "INSERT INTO users (id, email, role, updated_at, json) VALUES (?, ?, ?, ?, ?)"
    );
    insertUser.run(
      "u1",
      encryptPiiFields({ email: "wal-user@example.test" }).email,
      "customer",
      "2026-12-27T00:00:00.000Z",
      JSON.stringify(encryptPiiFields({ id: "u1", name: "WAL User", email: "wal-user@example.test" }))
    );
    // Keep the writer open so the backup has to take a consistent snapshot of
    // uncheckpointed WAL data instead of racing a bare file copy.
    assert.ok(fs.statSync(`${sqlitePath}-wal`).size > 0);

    const { runDatastoreBackup } = require("../src/lib/dataBackup");
    const { verifyArtifact } = require("../src/lib/backupManager");
    const { runRestoreDrill } = require("../src/lib/dataRestoreDrill");
    const compatibilitySnapshot = {
      users: [{ id: "u1", name: "WAL User", email: "wal-user@example.test", role: "customer" }],
      products: [{ id: "p1", name: "AstraBook Pro 14" }]
    };

    const renameOriginal = fs.renameSync;
    const renameTargets = [];
    fs.renameSync = function patchedRename(source, target) {
      renameTargets.push(String(target));
      return renameOriginal.apply(fs, arguments);
    };
    const backup = runDatastoreBackup({
      provider: "sqlite",
      now: "2026-12-27T09:00:00.000Z",
      sourcePaths: { sqlitePath },
      readCompatibilitySnapshot: () => structuredClone(compatibilitySnapshot),
      configOverrides: {
        rootDir: backupRoot,
        maxBackups: 3,
        maxAgeDays: 30,
        includeCompatibilitySnapshot: true
      }
    });
    fs.renameSync = renameOriginal;

    assert.equal(backup.ok, true);
    const manifestTarget = path.resolve(path.join(backupRoot, "backup-manifest.json"));
    assert.equal(renameTargets.some((target) => path.resolve(target) === manifestTarget), true);
    assert.equal(fs.readdirSync(backupRoot).some((name) => name.includes(".tmp")), false);

    const sqliteArtifact = backup.files.find((item) => item.kind === "sqlite-database");
    const compatArtifact = backup.files.find((item) => item.kind === "compatibility-json-snapshot");
    assert.ok(sqliteArtifact);
    assert.ok(compatArtifact);
    assert.equal(sqliteArtifact.encryption.mode, "file");
    assert.equal(sqliteArtifact.encryption.keyCompatible, true);
    assert.equal(compatArtifact.encryption.mode, "pii-fields");
    assert.equal(backup.checkpoint.ok, true);
    assert.equal(backup.consistency.snapshotMethod, "vacuum-into");

    const encryptedSqliteBytes = fs.readFileSync(sqliteArtifact.backupPath);
    assert.notEqual(encryptedSqliteBytes.subarray(0, 16).toString("utf8"), "SQLite format 3\u0000");
    const encryptedCompatRaw = fs.readFileSync(compatArtifact.backupPath, "utf8");
    assert.match(encryptedCompatRaw, /v1:/);
    assert.equal(encryptedCompatRaw.includes("wal-user@example.test"), false);

    assert.equal(verifyArtifact(sqliteArtifact).ok, true);
    assert.equal(verifyArtifact(compatArtifact).ok, true);

    const manifest = readJson(backup.manifestPath);
    assert.equal(manifest.entries.length, 1);
    assert.equal(manifest.entries[0].parity.collections.users, 1);
    assert.equal(manifest.entries[0].parity.collections.products, 1);
    assert.equal(manifest.entries[0].sqlite.consistentSnapshot, true);

    const drill = runRestoreDrill({
      backupId: backup.backupId,
      configOverrides: { rootDir: backupRoot }
    });
    assert.equal(drill.ok, true, drill.error);
    assert.equal(drill.smoke.passed, true);
    const integrityCheck = drill.smoke.checks.find((item) => item.name === "sqlite-integrity-check");
    const parityCheck = drill.smoke.checks.find((item) => item.name === "sqlite-collection-parity");
    assert.ok(integrityCheck, "restore drill must expose sqlite-integrity-check");
    assert.equal(integrityCheck.passed, true);
    assert.equal(integrityCheck.details.integrity, "ok");
    assert.ok(parityCheck, "restore drill must expose sqlite-collection-parity");
    assert.equal(parityCheck.passed, true);
    assert.equal(drill.restore.parity.ok, true);

    const restoredSqlite = drill.restore.restoredFiles.find((item) => item.kind === "sqlite-database");
    const restoredCompat = drill.restore.restoredFiles.find((item) => item.kind === "compatibility-json-snapshot");
    assert.equal(
      fs.readFileSync(restoredSqlite.restoredPath).subarray(0, 16).toString("utf8"),
      "SQLite format 3\u0000"
    );
    const restoredDb = new DatabaseSync(restoredSqlite.restoredPath, { readOnly: true });
    try {
      assert.equal(restoredDb.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
      assert.equal(Number(restoredDb.prepare("SELECT COUNT(*) AS count FROM products").get().count), 1);
      assert.equal(Number(restoredDb.prepare("SELECT COUNT(*) AS count FROM users").get().count), 1);
    } finally {
      restoredDb.close();
    }
    assert.deepEqual(readJson(restoredCompat.restoredPath), compatibilitySnapshot);
    assert.equal(fs.existsSync(drill.evidencePath), true);
    assert.equal(fs.existsSync(drill.historyPath), true);

    sourceDb.close();
  } finally {
    sqliteStore.closeSqliteDb();
    restoreEnv(envBefore);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("Phase 126 JSON backups encrypt PII, keep atomic manifests and pass full collection parity restore drills", () => {
  const tempDir = makeTempDir("json-backup");
  const envBefore = snapshotEnv();
  try {
    const primaryPath = path.join(tempDir, "db.json");
    const backupPath = `${primaryPath}.bak`;
    const backupRoot = path.join(tempDir, "backups");
    process.env.PII_ENCRYPTION_KEY = PII_KEY;
    const primarySnapshot = {
      users: [{ id: "u1", name: "JSON Backup User", email: "json-backup@example.test" }],
      products: [{ id: "p1", name: "JSON Backup Product" }],
      orders: [{ id: "o1", userId: "u1", shippingAddress: "12 Backup Road" }]
    };
    const backupSnapshot = {
      users: [{ id: "u1", name: "Older Backup User", email: "older@example.test" }],
      products: [{ id: "p1", name: "Older Product" }],
      orders: []
    };
    writeJson(primaryPath, primarySnapshot);
    writeJson(backupPath, backupSnapshot);

    const { runDatastoreBackup } = require("../src/lib/dataBackup");
    const { runRestoreDrill } = require("../src/lib/dataRestoreDrill");
    const backup = runDatastoreBackup({
      provider: "json",
      now: "2026-12-27T10:00:00.000Z",
      sourcePaths: { jsonPrimaryPath: primaryPath, jsonBackupPath: backupPath },
      configOverrides: { rootDir: backupRoot, maxBackups: 5, maxAgeDays: 30 }
    });
    assert.equal(backup.ok, true);
    assert.equal(backup.files.every((item) => item.encryption && item.encryption.mode === "pii-fields"), true);
    const manifest = readJson(backup.manifestPath);
    assert.equal(manifest.entries[0].parity.collections.users, 1);
    assert.equal(manifest.entries[0].parity.collections.orders, 1);
    const primaryRaw = fs.readFileSync(backup.files.find((item) => item.kind === "json-primary").backupPath, "utf8");
    assert.equal(primaryRaw.includes("json-backup@example.test"), false);
    assert.match(primaryRaw, /v1:/);

    const drill = runRestoreDrill({
      backupId: backup.backupId,
      configOverrides: { rootDir: backupRoot }
    });
    assert.equal(drill.ok, true, drill.error);
    const parityCheck = drill.smoke.checks.find((item) => item.name === "json-collection-parity");
    assert.ok(parityCheck);
    assert.equal(parityCheck.passed, true);
    const restoredPrimary = drill.restore.restoredFiles.find((item) => item.kind === "json-primary");
    assert.deepEqual(readJson(restoredPrimary.restoredPath), primarySnapshot);
  } finally {
    restoreEnv(envBefore);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
