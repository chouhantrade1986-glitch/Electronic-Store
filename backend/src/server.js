require("dotenv").config();
const express = require("express");
const cors = require("cors");
const crypto = require("crypto");
const { buildCorsOptions } = require("./lib/corsPolicy");
const { drainWriteLocks, ensureSeedData, getDbProvider } = require("./lib/db");
const { closeSqliteDb } = require("./lib/sqliteStore");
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
const {
  startOrderReservationExpiryScheduler,
  stopOrderReservationExpiryScheduler
} = require("./lib/orderReservationExpiryScheduler");
const {
  startPhoneVerificationAutomationScheduler,
  stopPhoneVerificationAutomationScheduler
} = require("./lib/phoneVerificationAutomationScheduler");
const {
  startCartRecoveryScheduler,
  stopCartRecoveryScheduler
} = require("./lib/cartRecoveryScheduler");
const {
  startSellerDigestScheduler,
  stopSellerDigestScheduler
} = require("./lib/sellerOpsDigestScheduler");
const {
  startPrivacyRetentionScheduler,
  stopPrivacyRetentionScheduler
} = require("./lib/privacyRetentionScheduler");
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
const privacyRoutes = require("./routes/privacyRoutes");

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

  // Phase 133A: `/api/metrics` stays admin-only for user sessions, while an
  // optional scoped internal service token lets the alert-probe job read the
  // snapshot without an admin JWT. No token configured => auth chain unchanged.
  app.get(
    "/api/metrics",
    (req, res, next) => {
      const configuredToken = String(env && env.ALERT_INTERNAL_SERVICE_TOKEN ? env.ALERT_INTERNAL_SERVICE_TOKEN : "").trim();
      const providedToken = String(req.headers["x-em-internal-token"] || "").trim();
      if (configuredToken && providedToken) {
        const expected = Buffer.from(configuredToken, "utf8");
        const actual = Buffer.from(providedToken, "utf8");
        if (expected.length === actual.length && crypto.timingSafeEqual(expected, actual)) {
          return next();
        }
      }
      return requireAuth(req, res, (authError) => {
        if (authError) {
          return next(authError);
        }
        return requireAdmin(req, res, next);
      });
    },
    (req, res) => res.json(getMetricsSnapshot())
  );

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
  app.use("/api/privacy", privacyRoutes);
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

function stopAllSchedulers() {
  stopOrderReservationExpiryScheduler();
  stopPhoneVerificationAutomationScheduler();
  stopCartRecoveryScheduler();
  stopSellerDigestScheduler();
  stopPrivacyRetentionScheduler();
}

/**
 * Phase 129: drain in-flight work on SIGTERM/SIGINT before the process exits.
 * Stops background schedulers, stops accepting HTTP connections, waits for
 * active write locks, then checkpoints and closes SQLite. Repeated signals
 * share the same shutdown promise so cleanup runs exactly once.
 */
function createGracefulShutdown(options = {}) {
  const server = options.server || null;
  const stopSchedulers = typeof options.stopSchedulers === "function"
    ? options.stopSchedulers
    : stopAllSchedulers;
  const drainLocks = typeof options.drainLocks === "function"
    ? options.drainLocks
    : drainWriteLocks;
  const closeStorage = typeof options.closeStorage === "function"
    ? options.closeStorage
    : closeSqliteDb;
  const logger = typeof options.logger === "function" ? options.logger : logInfo;
  const configuredTimeout = Number(options.shutdownTimeoutMs || process.env.SHUTDOWN_TIMEOUT_MS || 10000);
  const shutdownTimeoutMs = Number.isFinite(configuredTimeout) && configuredTimeout > 0
    ? configuredTimeout
    : 10000;
  let shutdownPromise = null;

  return function shutdown(signal = "SIGTERM") {
    if (shutdownPromise) {
      return shutdownPromise;
    }
    shutdownPromise = (async () => {
      logger("backend_shutdown_started", { signal, timeoutMs: shutdownTimeoutMs }, { requestId: "shutdown" });

      try {
        stopSchedulers();
      } catch (error) {
        logger("backend_shutdown_scheduler_error", {
          signal,
          errorCode: (error && error.code) || "SCHEDULER_STOP_FAILED"
        }, { requestId: "shutdown" });
      }

      await new Promise((resolve) => {
        if (!server || typeof server.close !== "function" || server.listening === false) {
          resolve();
          return;
        }
        let settled = false;
        let forceTimer = null;
        const finish = () => {
          if (settled) {
            return;
          }
          settled = true;
          if (forceTimer) {
            clearTimeout(forceTimer);
            forceTimer = null;
          }
          resolve();
        };
        try {
          server.close(finish);
          if (typeof server.closeIdleConnections === "function") {
            server.closeIdleConnections();
          }
        } catch (error) {
          finish();
        }
        forceTimer = setTimeout(() => {
          if (typeof server.closeAllConnections === "function") {
            try {
              server.closeAllConnections();
            } catch (error) {
              // Best-effort force close on shutdown timeout.
            }
          }
          finish();
        }, shutdownTimeoutMs);
        if (typeof forceTimer.unref === "function") {
          forceTimer.unref();
        }
      });

      let lockDrained = true;
      try {
        await drainLocks({ timeoutMs: shutdownTimeoutMs });
      } catch (error) {
        lockDrained = false;
        logger("backend_shutdown_lock_drain_failed", {
          signal,
          errorCode: (error && error.code) || "WRITE_LOCK_DRAIN_FAILED"
        }, { requestId: "shutdown" });
      }

      let storageClosed = true;
      try {
        closeStorage();
      } catch (error) {
        storageClosed = false;
        logger("backend_shutdown_storage_close_failed", {
          signal,
          errorCode: (error && error.code) || "STORAGE_CLOSE_FAILED"
        }, { requestId: "shutdown" });
      }

      logger("backend_shutdown_complete", { signal, lockDrained, storageClosed }, { requestId: "shutdown" });
      return { signal, lockDrained, storageClosed };
    })();
    return shutdownPromise;
  };
}

function installGracefulShutdownHandlers(server, options = {}) {
  const shutdown = createGracefulShutdown({ ...options, server });
  const handleSignal = (signal) => {
    shutdown(signal)
      .then((result) => {
        process.exit(result.lockDrained && result.storageClosed ? 0 : 1);
      })
      .catch(() => process.exit(1));
  };
  process.once("SIGTERM", () => handleSignal("SIGTERM"));
  process.once("SIGINT", () => handleSignal("SIGINT"));
  return shutdown;
}

function startServer(options = {}) {
  restoreTelemetryStoresOnColdStart();
  const app = createApp(options);
  ensureSeedData();
  const server = app.listen(PORT, HOST, () => {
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
    startPrivacyRetentionScheduler();
  });
  installGracefulShutdownHandlers(server, options.shutdown || {});
  return server;
}

if (require.main === module) {
  startServer();
}

module.exports = {
  createApp,
  createGracefulShutdown,
  restoreTelemetryStoresOnColdStart,
  shouldCaptureRawBody,
  startServer,
  stopAllSchedulers
};
