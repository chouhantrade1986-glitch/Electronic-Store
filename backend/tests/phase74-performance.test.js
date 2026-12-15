/* ==========================================================================
   ElectroMart — Phase 74 performance & Core Web Vitals (backend contracts)
   --------------------------------------------------------------------------
   Covers the three server-side guarantees:

     1. Lightweight TTL catalog cache with automatic invalidation
     2. Dependency-free br/gzip response compression
     3. Smart Cache-Control policy (immutable assets, SWR catalog, no-store)
   ========================================================================== */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const { once } = require("node:events");

const catalogCache = require("../src/lib/catalogCache");
const compression = require("../src/middleware/compression");
const cacheHeaders = require("../src/middleware/cacheHeaders");

/* --------------------------------------------------------------------------
   1. Catalog cache: keying, TTL, eviction, invalidation, observability
   -------------------------------------------------------------------------- */
test("Phase 74 catalog cache builds parameter-stable keys", () => {
  catalogCache.reset();
  assert.equal(
    catalogCache.buildKey("products:list", { b: 2, a: 1 }),
    catalogCache.buildKey("products:list", { a: 1, b: 2 }),
    "parameter order must not create duplicate entries"
  );
  assert.equal(
    catalogCache.buildKey("products:list", { a: 1, b: "" }),
    catalogCache.buildKey("products:list", { a: 1 }),
    "blank filters must fold into the default snapshot"
  );
  assert.notEqual(
    catalogCache.buildKey("products:list", { category: "laptops" }),
    catalogCache.buildKey("products:list", { category: "phones" })
  );
  assert.equal(catalogCache.buildKey("products:list", {}), "products:list");
  assert.equal(catalogCache.DEFAULT_TTL_MS, 15_000);
});

test("Phase 74 catalog cache serves hits, expires on TTL and tracks stats", () => {
  catalogCache.reset();
  const start = 1_000_000;
  const key = catalogCache.buildKey("products:list", { category: "laptops" });
  const payload = { count: 1, products: [{ id: "p1", price: 74990 }] };

  assert.equal(catalogCache.get(key, { now: start }), null, "a cold cache must miss");
  catalogCache.set(key, payload, { now: start, ttlMs: 5000 });
  assert.deepEqual(catalogCache.get(key, { now: start + 2500 }), payload, "a warm entry must hit");
  assert.equal(catalogCache.get(key, { now: start + 6000 }), null, "entries must expire at their TTL");

  const stats = catalogCache.stats();
  assert.equal(stats.hits, 1);
  assert.equal(stats.misses, 2);
  assert.equal(stats.expiredEvictions, 1);
  assert.equal(stats.entries, 0);
  assert.equal(stats.hitRate, 0.3333);
  catalogCache.reset();
});

test("Phase 74 catalog cache getOrSet runs the loader only on a miss and bounds memory", () => {
  catalogCache.reset();
  const key = catalogCache.buildKey("products:detail", { id: "p1" });
  let loaderCalls = 0;
  const loader = () => {
    loaderCalls += 1;
    return { id: "p1" };
  };
  const first = catalogCache.getOrSet(key, loader);
  const second = catalogCache.getOrSet(key, loader);
  assert.equal(loaderCalls, 1, "the loader must run once");
  assert.equal(first.cached, false);
  assert.equal(second.cached, true);
  assert.deepEqual(second.value, { id: "p1" });

  for (let index = 0; index < 10; index += 1) {
    catalogCache.set(`entry-${index}`, index, { maxEntries: 3 });
  }
  assert.equal(catalogCache.size(), 3, "the cache must stay bounded");
  assert.ok(catalogCache.stats().sizeEvictions >= 7);
  catalogCache.reset();
});

test("Phase 74 catalog cache invalidation drops every snapshot and bumps generation", () => {
  catalogCache.reset();
  catalogCache.set("products:list", { count: 0 });
  catalogCache.set("products:detail?id=p1", { id: "p1" });
  const generation = catalogCache.stats().generation;

  const removed = catalogCache.invalidate("products:put:/api/products/p1");
  assert.equal(removed, 2);
  assert.equal(catalogCache.size(), 0);
  assert.equal(catalogCache.stats().generation, generation + 1);
  assert.equal(catalogCache.stats().invalidations, 1);
  assert.equal(catalogCache.stats().lastInvalidation.reason, "products:put:/api/products/p1");
  catalogCache.reset();
});

/* --------------------------------------------------------------------------
   2. Dependency-free compression
   -------------------------------------------------------------------------- */
test("Phase 74 negotiates brotli over gzip and honours q=0 opt-outs", () => {
  assert.equal(compression.pickEncoding(""), "identity");
  assert.equal(compression.pickEncoding(undefined), "identity");
  assert.equal(compression.pickEncoding("gzip"), "gzip");
  assert.equal(compression.pickEncoding("br, gzip"), "br");
  assert.equal(compression.pickEncoding("gzip;q=1, br;q=0.5"), "gzip");
  assert.equal(compression.pickEncoding("br;q=0, gzip"), "gzip");
  assert.equal(compression.pickEncoding("br;q=0, gzip;q=0"), "identity");
  assert.equal(compression.pickEncoding("deflate"), "deflate");
  assert.equal(compression.pickEncoding("x-gzip"), "gzip");
});

test("Phase 74 only compresses text-ish payloads and merges Vary correctly", () => {
  assert.equal(compression.isCompressibleContentType("application/json; charset=utf-8"), true);
  assert.equal(compression.isCompressibleContentType("text/html"), true);
  assert.equal(compression.isCompressibleContentType("application/javascript"), true);
  assert.equal(compression.isCompressibleContentType("image/svg+xml"), true);
  assert.equal(compression.isCompressibleContentType("image/png"), false);
  assert.equal(compression.isCompressibleContentType(""), false);
  assert.equal(compression.appendVary("Accept-Encoding", "Accept-Encoding"), "Accept-Encoding");
  assert.equal(compression.appendVary("Origin", "Accept-Encoding"), "Origin, Accept-Encoding");
  assert.equal(compression.appendVary(undefined, "Accept-Encoding"), "Accept-Encoding");
  assert.ok(compression.MIN_COMPRESS_BYTES >= 512);
});

test("Phase 74 compresses large JSON end-to-end and leaves small payloads alone", async () => {
  const express = require("express");
  const http = require("node:http");
  const app = express();
  app.use(compression.compressionMiddleware({ threshold: 512 }));
  app.get("/large", (_req, res) => res.json({
    products: Array.from({ length: 120 }, (_, index) => ({
      id: `p-${index}`,
      name: `ElectroMart Performance Laptop ${index}`,
      price: 24999 + index
    }))
  }));
  app.get("/small", (_req, res) => res.json({ ok: true }));

  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = server.address().port;
  // node:http is used for the encoded checks because fetch/undici transparently
  // decompresses responses, hiding the wire format we are asserting on.
  const rawGet = (requestPath, headers = {}) => new Promise((resolve, reject) => {
    const request = http.get({ hostname: "127.0.0.1", port, path: requestPath, headers }, (response) => {
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("end", () => resolve({
        status: response.statusCode,
        headers: response.headers,
        body: Buffer.concat(chunks)
      }));
    });
    request.on("error", reject);
    request.end();
  });

  try {
    const brotli = await rawGet("/large", { "accept-encoding": "br, gzip" });
    assert.equal(brotli.status, 200);
    assert.equal(brotli.headers["content-encoding"], "br");
    assert.match(String(brotli.headers.vary), /Accept-Encoding/i);
    const decoded = zlib.brotliDecompressSync(brotli.body).toString("utf8");
    assert.match(decoded, /ElectroMart Performance Laptop 119/);

    const gzip = await rawGet("/large", { "accept-encoding": "gzip" });
    assert.equal(gzip.headers["content-encoding"], "gzip");
    const gunzipped = zlib.gunzipSync(gzip.body).toString("utf8");
    assert.equal(JSON.parse(gunzipped).products.length, 120);

    const identity = await rawGet("/large");
    assert.equal(identity.headers["content-encoding"], undefined, "no Accept-Encoding must stay identity");
    assert.equal(JSON.parse(identity.body.toString("utf8")).products.length, 120);

    const small = await rawGet("/small", { "accept-encoding": "br" });
    assert.equal(small.headers["content-encoding"], undefined, "sub-threshold payloads must not be compressed");
  } finally {
    server.close();
    await once(server, "close");
  }
});

/* --------------------------------------------------------------------------
   3. Cache-Control policy
   -------------------------------------------------------------------------- */
test("Phase 74 resolves the cache policy per surface", () => {
  const cacheable = cacheHeaders.PUBLIC_CATALOG_CACHE;
  assert.match(cacheable, /max-age=15/);
  assert.match(cacheable, /stale-while-revalidate=60/);

  assert.equal(cacheHeaders.resolveCacheControl("GET", "/api/products"), cacheable);
  assert.equal(cacheHeaders.resolveCacheControl("GET", "/api/products?category=laptops"), cacheable);
  assert.equal(cacheHeaders.resolveCacheControl("GET", "/api/products/p-1"), cacheable);
  assert.equal(cacheHeaders.resolveCacheControl("GET", "/api/products/p-1/reviews"), cacheable);

  for (const route of [
    "/api/auth/login",
    "/api/auth/admin/login",
    "/api/orders",
    "/api/orders/order-1",
    "/api/admin/dashboard",
    "/api/admin/catalog",
    "/api/payments/razorpay/webhook",
    "/api/health",
    "/api/metrics",
    "/api/config.js"
  ]) {
    assert.equal(
      cacheHeaders.resolveCacheControl("GET", route),
      cacheHeaders.PRIVATE_API_CACHE,
      `${route} must never be cached`
    );
    assert.match(cacheHeaders.resolveCacheControl("GET", route), /no-store/);
  }

  assert.equal(
    cacheHeaders.resolveCacheControl("GET", "/api/products/back-in-stock/unsubscribe?token=x"),
    cacheHeaders.PRIVATE_API_CACHE,
    "tokenised unsubscribe links must not be cached"
  );

  assert.equal(
    cacheHeaders.resolveCacheControl("GET", "/assets/app.3f9c2a1b.js"),
    cacheHeaders.IMMUTABLE_ASSET_CACHE
  );
  assert.equal(
    cacheHeaders.resolveCacheControl("GET", "/styles/site.css?v=42"),
    cacheHeaders.IMMUTABLE_ASSET_CACHE
  );
  assert.equal(
    cacheHeaders.resolveCacheControl("GET", "/index.html"),
    cacheHeaders.DEFAULT_DOCUMENT_CACHE
  );
  assert.equal(cacheHeaders.resolveCacheControl("POST", "/api/products"), null);
  assert.equal(cacheHeaders.resolveCacheControl("GET", "/api/products?x=1"), cacheable);
  assert.equal(
    cacheHeaders.resolveCacheControl("GET", "/api/products/back-in-stock/unsubscribe"),
    cacheHeaders.PRIVATE_API_CACHE
  );
  assert.equal(cacheHeaders.isVersionedAsset("/assets/app.3f9c2a1b.js"), true);
  assert.equal(cacheHeaders.isVersionedAsset("/assets/app.js"), false);
  assert.equal(cacheHeaders.isVersionedAsset("/app.js?v=9"), true);
  assert.equal(cacheHeaders.isNoStorePath("/api/admin/users"), true);
  assert.equal(cacheHeaders.isNoStorePath("/api/products"), false);
});

test("Phase 74 stamps Cache-Control through Express", async () => {
  const express = require("express");
  const app = express();
  app.use(cacheHeaders.cacheHeadersMiddleware());
  app.get("/api/products", (_req, res) => res.json({ count: 0, products: [] }));
  app.get("/api/auth/session", (_req, res) => res.json({ ok: true }));
  app.get("/static/app.1234abcd.js", (_req, res) => res.type("application/javascript").send("ok"));

  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    const catalog = await fetch(`${baseUrl}/api/products`);
    assert.match(String(catalog.headers.get("cache-control")), /stale-while-revalidate=60/);

    const auth = await fetch(`${baseUrl}/api/auth/session`);
    assert.match(String(auth.headers.get("cache-control")), /no-store/);

    const asset = await fetch(`${baseUrl}/static/app.1234abcd.js`);
    assert.match(String(asset.headers.get("cache-control")), /immutable/);
  } finally {
    server.close();
    await once(server, "close");
  }
});

/* --------------------------------------------------------------------------
   4. Product route integration + wiring
   -------------------------------------------------------------------------- */
test("Phase 74 product listing is cached, bypassed for admins and invalidated", async () => {
  const previousDbProvider = process.env.DB_PROVIDER;
  process.env.DB_PROVIDER = "json";
  catalogCache.reset();

  const dbModule = require("../src/lib/db");
  const originalReadDb = dbModule.readDb;
  let dbReads = 0;
  const fixtureDb = {
    products: [
      { id: "p-74", name: "ElectroMart Aero 14", brand: "ElectroMart", category: "laptops", price: 74990, stock: 9, rating: 4.6, status: "active" },
      { id: "p-75", name: "ElectroMart Studio 27", brand: "ElectroMart", category: "monitors", price: 32990, stock: 4, rating: 4.4, status: "active" }
    ]
  };
  dbModule.readDb = () => {
    dbReads += 1;
    return structuredClone(fixtureDb);
  };

  delete require.cache[require.resolve("../src/middleware/authMiddleware")];
  delete require.cache[require.resolve("../src/routes/productRoutes")];
  const express = require("express");
  const productRoutes = require("../src/routes/productRoutes");
  const app = express();
  app.use(express.json());
  app.use("/api/products", productRoutes);

  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    const first = await fetch(`${baseUrl}/api/products`);
    assert.equal(first.status, 200);
    assert.equal(first.headers.get("x-catalog-cache"), "MISS");
    const firstPayload = await first.json();
    assert.equal(firstPayload.count, 2);
    const readsAfterFirst = dbReads;

    const second = await fetch(`${baseUrl}/api/products`);
    assert.equal(second.headers.get("x-catalog-cache"), "HIT");
    assert.deepEqual(await second.json(), firstPayload);
    assert.equal(dbReads, readsAfterFirst, "a cache hit must not touch the database");

    const adminView = await fetch(`${baseUrl}/api/products?status=all`);
    assert.equal(adminView.headers.get("x-catalog-cache"), "BYPASS", "back-office listings must stay fresh");

    const detail = await fetch(`${baseUrl}/api/products/p-74`);
    assert.equal(detail.status, 200);
    assert.equal(detail.headers.get("x-catalog-cache"), "MISS");
    const detailHit = await fetch(`${baseUrl}/api/products/p-74`);
    assert.equal(detailHit.headers.get("x-catalog-cache"), "HIT");

    catalogCache.invalidate("test");
    const afterInvalidation = await fetch(`${baseUrl}/api/products`);
    assert.equal(afterInvalidation.headers.get("x-catalog-cache"), "MISS", "invalidation must force a reload");
  } finally {
    dbModule.readDb = originalReadDb;
    catalogCache.reset();
    server.close();
    await once(server, "close");
    if (previousDbProvider === undefined) delete process.env.DB_PROVIDER;
    else process.env.DB_PROVIDER = previousDbProvider;
  }
});

test("Phase 74 server wires compression and cache policy before the routes", () => {
  const serverSource = fs.readFileSync(path.join(__dirname, "..", "src", "server.js"), "utf8");
  const corsIndex = serverSource.indexOf("app.use(cors(");
  const compressionIndex = serverSource.indexOf("app.use(compressionMiddleware(");
  const cacheIndex = serverSource.indexOf("app.use(cacheHeadersMiddleware(");
  const authRouteIndex = serverSource.indexOf('app.use("/api/auth"');
  const productRouteIndex = serverSource.indexOf('app.use("/api/products"');
  assert.ok(corsIndex > -1);
  assert.ok(compressionIndex > corsIndex, "compression must wrap every route response");
  assert.ok(cacheIndex > compressionIndex);
  assert.ok(cacheIndex < authRouteIndex && cacheIndex < productRouteIndex);
  assert.ok(compressionIndex < productRouteIndex);
});

test("Phase 74 product and order mutations invalidate the catalog cache", () => {
  const productSource = fs.readFileSync(path.join(__dirname, "..", "src", "routes", "productRoutes.js"), "utf8");
  const orderSource = fs.readFileSync(path.join(__dirname, "..", "src", "routes", "orderRoutes.js"), "utf8");
  assert.match(productSource, /catalogCache\.invalidate\(/);
  assert.match(orderSource, /catalogCache\.invalidate\(/);
  assert.match(productSource, /catalogCache\.get\(cacheKey\)/);
  assert.match(productSource, /catalogCache\.set\(cacheKey, payload\)/);
  assert.match(productSource, /X-Catalog-Cache/);
  assert.match(productSource, /status\)\.toLowerCase\(\) !== "all"/);
});

test("Phase 74 static server marks content-hashed assets immutable", () => {
  const { resolveCacheControl, isVersionedAssetPath } = require("../../qa-static-server");
  assert.equal(isVersionedAssetPath("/assets/app.3f9c2a1b.js"), true);
  assert.equal(isVersionedAssetPath("/translations.js?v=2026"), true);
  assert.equal(isVersionedAssetPath("/translations.js"), false);
  assert.equal(isVersionedAssetPath("/index.html"), false);
  assert.equal(resolveCacheControl("/assets/app.3f9c2a1b.js", false), "public, max-age=31536000, immutable");
  assert.equal(resolveCacheControl("/translations.js", false), "no-cache");
  assert.equal(resolveCacheControl("/index.html", true), "no-store");
});
