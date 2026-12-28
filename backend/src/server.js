require("dotenv").config();
const express = require("express");
const cors = require("cors");
const { buildCorsOptions } = require("./lib/corsPolicy");
const { ensureSeedData, getDbProvider } = require("./lib/db");
const { assertRuntimeEnvPolicyConfigured } = require("./lib/envPolicy");
const { buildFrontendConfigScript } = require("./lib/frontendConfig");
const { logInfo } = require("./lib/logger");
const { getMetricsSnapshot, restoreMetricsState } = require("./lib/monitoring");
const { restoreVitalsState } = require("./lib/webVitalsStore");
const { restoreErrorBoundaryState } = require("./lib/errorBoundaryStore");
const { restoreNotificationQueueState } = require("./lib/notificationQueueState");
const {
  buildPublicHealthSnapshot,
  buildReadinessSnapshot,
  buildRuntimeHealthSnapshot
} = require("./lib/runtimeHealth");
const { registerIncidentHooks } = require("./lib/alertingPolicy");
const { startOrderReservationExpiryScheduler } = require("./lib/orderReservationExpiryScheduler");
const { startPhoneVerificationAutomationScheduler } = require("./lib/phoneVerificationAutomationScheduler");
const { startCartRecoveryScheduler } = require("./lib/cartRecoveryScheduler");
const { startSellerDigestScheduler } = require("./lib/sellerOpsDigestScheduler");
const {
  attachRequestContext,
  errorHandler,
  requestLogger
} = require("./middleware/requestContextMiddleware");
const { serializeDbMutations } = require("./middleware/writeLockMiddleware");
const {
  enforceOriginAllowlist,
  securityHeadersMiddleware
} = require("./middleware/securityHeaders");
const { sanitizeRequestBody } = require("./middleware/sanitize");
const { compressionMiddleware } = require("./middleware/compression");
const { cacheHeadersMiddleware } = require("./middleware/cacheHeaders");
const piiEncryption = require("./middleware/piiEncryption");
const { createRateLimiter } = require("./middleware/rateLimiter");
const { resolveTrustProxyHops } = require("./middleware/rateLimitMiddleware");
const { requireAuth, requireAdmin } = require("./middleware/authMiddleware");
const { collectInlineScriptHashes } = require("./lib/cspHashes");
const { createPublicStaticMiddleware } = require("./lib/publicStatic");

const authRoutes = require("./routes/authRoutes");
const productRoutes = require("./routes/productRoutes");
const productReviewRoutes = require("./routes/productReviewRoutes");
const productQuestionRoutes = require("./routes/productQuestionRoutes");
const orderRoutes = require("./routes/orderRoutes");
const afterSalesRoutes = require("./routes/afterSalesRoutes");
const couponRoutes = require("./routes/couponRoutes");
const bannerRoutes = require("./routes/bannerRoutes");
const invoiceRoutes = require("./routes/invoiceRoutes");
const paymentRoutes = require("./routes/paymentRoutes");
const adminRoutes = require("./routes/adminRoutes");
const adminAnalyticsRoutes = require("./routes/adminAnalyticsRoutes");
const catalogStudioRoutes = require("./routes/catalogStudioRoutes");
const dispatchRoutes = require("./routes/dispatchRoutes");
const logisticsRoutes = require("./routes/logisticsRoutes");
const exchangeRoutes = require("./routes/exchangeRoutes");
const giftCardRoutes = require("./routes/giftCardRoutes");
const corporateRoutes = require("./routes/corporateRoutes");
const corporateGrowthRoutes = require("./routes/corporateGrowthRoutes");
const adminB2bGrowthRoutes = require("./routes/adminB2bGrowthRoutes");
const loyaltyRoutes = require("./routes/loyaltyRoutes");
const coinsRoutes = require("./routes/coinsRoutes");
const seoRoutes = require("./routes/seoRoutes");
const storeSettingsRoutes = require("./routes/storeSettingsRoutes");
const emiRoutes = require("./routes/emiRoutes");
const flashDealRoutes = require("./routes/flashDealRoutes");
const b2bQuoteRoutes = require("./routes/b2bQuoteRoutes");
const adminB2bRoutes = require("./routes/adminB2bRoutes");
const gstItcRoutes = require("./routes/gstItcRoutes");
const storefrontCmsRoutes = require("./routes/storefrontCmsRoutes");
const adminCmsRoutes = require("./routes/adminCmsRoutes");
const supportRoutes = require("./routes/supportRoutes");
const adminSupportRoutes = require("./routes/adminSupportRoutes");
const alertRoutes = require("./routes/alertRoutes");
const adminAlertRoutes = require("./routes/adminAlertRoutes");
const perfRoutes = require("./routes/perfRoutes");
const adminPerfRoutes = require("./routes/adminPerfRoutes");
const cartRecoveryRoutes = require("./routes/cartRecoveryRoutes");
const adminCartRecoveryRoutes = require("./routes/adminCartRecoveryRoutes");
const referralRoutes = require("./routes/referralRoutes");
const adminReferralRoutes = require("./routes/adminReferralRoutes");
const adminSellerFinanceRoutes = require("./routes/adminSellerFinanceRoutes");

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || "0.0.0.0";

/**
 * Phase 127: raw-body capture is required only for HMAC-verified provider
 * webhooks. Every other JSON request stays in the parsed-body path.
 */
function shouldCaptureRawBody(pathValue) {
  const requestPath = String(pathValue || "").split(/[?#]/, 1)[0].trim().toLowerCase();
  return requestPath === "/api/payments/webhooks/razorpay";
}

/**
 * Phase 77: build the full Express application without binding a port. The
 * production entrypoint and the isolated launch smoke suite share exactly the
 * same middleware order, so the test cannot drift from what ships.
 */
function createApp(options = {}) {
  const env = options.env && typeof options.env === "object" ? options.env : process.env;
  assertRuntimeEnvPolicyConfigured(env);
  const frontendConfigScript = buildFrontendConfigScript(env);

  const app = express();
  app.set("trust proxy", resolveTrustProxyHops(env));
  // Phase 80: pre-compute inline-script hashes once so every response carries
  // the exact strict CSP without doing file I/O per request.
  collectInlineScriptHashes();
  app.use(securityHeadersMiddleware(process.env));
  app.use(enforceOriginAllowlist(process.env));
  app.use(cors(buildCorsOptions(env)));
  // Phase 74: negotiate br/gzip before routes write their payload, and stamp a
  // cache policy early so downstream handlers can still override it deliberately.
  app.use(compressionMiddleware({ threshold: 1024 }));
  app.use(cacheHeadersMiddleware());
  app.use(attachRequestContext);
  app.use(requestLogger);
  app.use(express.json({
    limit: "2mb",
    verify: (req, res, buffer) => {
      if (shouldCaptureRawBody(req.originalUrl || req.url)) {
        req.rawBody = buffer && buffer.length ? buffer.toString("utf8") : "";
      }
    }
  }));
  app.use(express.urlencoded({ extended: true, limit: "2mb" }));
  app.use(sanitizeRequestBody);
  app.use(piiEncryption);
  app.use(serializeDbMutations);

  // Phase 76/127: liveness probe exposes only the public-safe projection of
  // the internal diagnostics snapshot.
  app.get("/api/health", (req, res) => {
    const snapshot = buildPublicHealthSnapshot(buildRuntimeHealthSnapshot());
    return res.status(snapshot.ok ? 200 : 503).json(snapshot);
  });

  // Phase 76: load-balancer readiness probe backed by a non-mutating DB read.
  app.get("/api/health/ready", (req, res) => {
    const snapshot = buildReadinessSnapshot();
    return res.status(snapshot.ok ? 200 : 503).json(snapshot);
  });

  app.get("/api/config.js", (_req, res) => {
    return res
      .type("application/javascript")
      .set("Cache-Control", "no-store")
      .send(frontendConfigScript);
  });

  app.get("/api/metrics", requireAuth, requireAdmin, (req, res) => {
    return res.json(getMetricsSnapshot());
  });

  // Phase 75: crawl contract (sitemap + robots) is generated from the live
  // catalogue and must answer before the API routers and the 404 fallback.
  app.use(seoRoutes);

  // Phase 80: sliding-window rate limits. The strict auth budget runs first,
  // then checkout, then the broad /api guard; health probes are registered
  // above and stay unlimited for load balancers.
  app.use("/api/auth", createRateLimiter({ profile: "auth" }));
  app.use("/api/seller", createRateLimiter({ profile: "onboarding" }));
  app.use("/api/perf", createRateLimiter({ profile: "telemetry" }));
  app.use("/api/orders", createRateLimiter({ profile: "checkout" }));
  app.use("/api/payments", createRateLimiter({ profile: "checkout" }));
  app.use("/api", createRateLimiter({ profile: "general" }));

  app.use("/api/auth", authRoutes);
  app.use("/api/products", productRoutes);
  app.use("/api/products", productReviewRoutes);
  app.use("/api/products", productQuestionRoutes);
  app.use("/api/orders", orderRoutes);
  app.use("/api/after-sales", afterSalesRoutes);
  app.use("/api/support", supportRoutes);
  app.use("/api/alerts", alertRoutes);
  // Phase 112: anonymous Web Vitals RUM beacon (in-memory only, no-store).
  app.use("/api/perf", perfRoutes);
  app.use("/api/coupons", couponRoutes);
  app.use("/api/banners", bannerRoutes);
  app.use("/api/invoices", invoiceRoutes);
  app.use("/api/exchange", exchangeRoutes);
  app.use("/api/gift-cards", giftCardRoutes);
  app.use("/api/corporate/growth", corporateGrowthRoutes);
  app.use("/api/corporate/itc", gstItcRoutes);
  app.use("/api/corporate", corporateRoutes);
  app.use("/api/loyalty", loyaltyRoutes);
  app.use("/api/coins", coinsRoutes);
  app.use("/api/settings", storeSettingsRoutes);
  app.use("/api/emi", emiRoutes);
  app.use("/api/flash-deals", flashDealRoutes);
  app.use("/api/b2b", b2bQuoteRoutes);
  app.use("/api/cms", storefrontCmsRoutes);
  app.use("/api/payments", paymentRoutes);
  app.use("/api/admin/analytics", adminAnalyticsRoutes);
  app.use("/api/admin/b2b/growth", adminB2bGrowthRoutes);
  app.use("/api/admin/b2b", adminB2bRoutes);
  app.use("/api/admin/cms", adminCmsRoutes);
  app.use("/api/admin/support", adminSupportRoutes);
  app.use("/api/admin/alerts", adminAlertRoutes);
  app.use("/api/admin/perf", adminPerfRoutes);
  app.use("/api/cart-recovery", cartRecoveryRoutes);
  app.use("/api/admin/cart-recovery", adminCartRecoveryRoutes);
  app.use("/api/referrals", referralRoutes);
  app.use("/api/admin/referrals", adminReferralRoutes);
  app.use("/api/admin/seller-finance", adminSellerFinanceRoutes);
  app.use("/api", logisticsRoutes);
  app.use("/api/admin", dispatchRoutes);
  app.use("/api/admin", adminRoutes);
  app.use("/api/admin", catalogStudioRoutes);

  // Phase 78/115: Render Free Tier serves the storefront from this same process.
  // The allowlisted static handler serves `/` as `index.html` (never a directory
  // listing), rejects `/backend`, dotfiles (`/.env`, `/.git`), config files and
  // non-storefront extensions before the JSON 404 fallback. Public banners
  // (`/api/banners`) and published CMS (`/api/cms/storefront`) are mounted above
  // this static middleware; admin CMS stays isolated at `/api/admin/cms`.
  app.use(createPublicStaticMiddleware());

  app.use((req, res) => {
    return res.status(404).json({ message: "Route not found" });
  });
  app.use(errorHandler);

  return app;
}

function restoreTelemetryStoresOnColdStart() {
  const result = {
    metrics: { restored: false, records: 0 },
    vitals: { restored: 0 },
    errors: { restored: 0 },
    notificationQueue: { restored: false }
  };
  try {
    result.metrics = restoreMetricsState();
  } catch (error) {
    result.metrics = { restored: false, records: 0, errorCode: "TELEMETRY_RESTORE_FAILED" };
  }
  try {
    result.vitals = restoreVitalsState();
  } catch (error) {
    result.vitals = { restored: 0, errorCode: "TELEMETRY_RESTORE_FAILED" };
  }
  try {
    result.errors = restoreErrorBoundaryState();
  } catch (error) {
    result.errors = { restored: 0, errorCode: "TELEMETRY_RESTORE_FAILED" };
  }
  try {
    result.notificationQueue = restoreNotificationQueueState();
  } catch (error) {
    result.notificationQueue = { restored: false, errorCode: "TELEMETRY_RESTORE_FAILED" };
  }
  return result;
}

function startServer(options = {}) {
  restoreTelemetryStoresOnColdStart();
  const app = createApp(options);
  ensureSeedData();
  return app.listen(PORT, HOST, () => {
    logInfo("backend_server_started", {
      port: Number(PORT),
      host: HOST,
      storageProvider: getDbProvider()
    }, {
      requestId: "startup"
    });
    registerIncidentHooks({
      service: "electromart-backend",
      env: process.env,
      onIncident: (payload) => {
        logInfo("backend_process_incident", payload, { requestId: "startup" });
      }
    });
    startOrderReservationExpiryScheduler();
    startPhoneVerificationAutomationScheduler();
    startCartRecoveryScheduler();
    startSellerDigestScheduler();
  });
}

if (require.main === module) {
  startServer();
}

module.exports = {
  createApp,
  restoreTelemetryStoresOnColdStart,
  shouldCaptureRawBody,
  startServer
};
