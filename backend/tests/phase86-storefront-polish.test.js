"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");

const previousDbProvider = process.env.DB_PROVIDER;
process.env.DB_PROVIDER = "json";

const dbModule = require("../src/lib/db");
const originalReadDb = dbModule.readDb;
const originalWriteDb = dbModule.writeDb;
const fixtureDb = { products: [] };
let dbReads = 0;
let dbWrites = 0;
dbModule.readDb = () => {
  dbReads += 1;
  return structuredClone(fixtureDb);
};
dbModule.writeDb = () => {
  dbWrites += 1;
  throw new Error("Phase 86 catalog hydration must never write the JSON datastore");
};

const express = require("express");
const catalogCache = require("../src/lib/catalogCache");
delete require.cache[require.resolve("../src/routes/productRoutes")];
const productRoutes = require("../src/routes/productRoutes");
const app = express();
app.use(express.json());
app.use("/api/products", productRoutes);

const { getDefaultCatalogProducts, hydrateProductsIfEmpty } = require("../src/lib/defaultCatalog");
let server;
let baseUrl = "";

test.before(async () => {
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}/api/products`;
});

test.after(async () => {
  if (server) {
    server.close();
    await once(server, "close");
  }
  dbModule.readDb = originalReadDb;
  dbModule.writeDb = originalWriteDb;
  catalogCache.reset();
  if (previousDbProvider === undefined) delete process.env.DB_PROVIDER;
  else process.env.DB_PROVIDER = previousDbProvider;
});

test("the read-only default catalog is populated, normalized, and returned as defensive copies", () => {
  const first = getDefaultCatalogProducts();
  assert.ok(first.length > 0);
  assert.ok(first.every((product) => (
    product.status === "active"
    && product.currency === "INR"
    && Number(product.price) > 0
    && Number(product.rating) > 0
    && (/^https?:\/\//i.test(product.image) || product.image.startsWith("data:image/"))
  )));

  first[0].name = "mutated test copy";
  assert.notEqual(getDefaultCatalogProducts()[0].name, "mutated test copy");

  const emptyList = [];
  const hydrated = hydrateProductsIfEmpty(emptyList, { status: "active" });
  assert.equal(hydrated.hydrated, true);
  assert.equal(hydrated.source, "default-memory");
  assert.ok(hydrated.products.length > 0);
  assert.equal(emptyList.length, 0, "hydration must not mutate the source list");

  const existing = [{ id: "live-product" }];
  assert.deepEqual(hydrateProductsIfEmpty(existing).products, existing);
  assert.equal(hydrateProductsIfEmpty([], { status: "draft" }).hydrated, false);
});

test("an empty cold-start catalog serves memory-only products without writing the datastore", async () => {
  catalogCache.reset();
  dbReads = 0;
  dbWrites = 0;
  const response = await fetch(`${baseUrl}?status=active`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-catalog-hydration"), "default-memory");
  const body = await response.json();
  assert.ok(body.count > 0);
  assert.ok(body.products.every((product) => (
    product.status === "active"
    && Number(product.price) > 0
    && Number(product.rating) > 0
    && (/^https?:\/\//i.test(product.image) || product.image.startsWith("data:image/"))
  )));
  assert.equal(dbReads, 1);
  assert.equal(dbWrites, 0);
  assert.deepEqual(fixtureDb, { products: [] });

  const detail = await fetch(`${baseUrl}/${encodeURIComponent(body.products[0].id)}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.headers.get("x-catalog-hydration"), "default-memory");
  assert.equal((await detail.json()).id, body.products[0].id);
  assert.equal(dbWrites, 0);
});
