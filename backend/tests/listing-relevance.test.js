const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const { once } = require("node:events");

const ENV_OVERRIDES = {
  NODE_ENV: "test",
  DB_PROVIDER: "json",
  JWT_SECRET: "listing-relevance-jwt-secret-2026-abcdefghijklmnop",
  PII_ENCRYPTION_KEY: "listing-relevance-pii-key-2026-abcdefghijklmnop"
};
const previousEnv = {};
Object.keys(ENV_OVERRIDES).forEach((key) => {
  previousEnv[key] = process.env[key];
  process.env[key] = ENV_OVERRIDES[key];
});

const baseProduct = {
  brand: "ElectroMart",
  segment: "b2c",
  status: "active",
  stock: 25,
  rating: 4.4,
  listPrice: 24999,
  price: 19999,
  hsnCode: "85171200",
  gstRate: 0.18,
  image: "https://electromart.in/images/listing-fixture.png",
  description: "Listing relevance fixture"
};

const fixtureProducts = [
  {
    ...baseProduct,
    id: "phone-x",
    sku: "EM-PHONE-X",
    name: "Nimbus Phone X",
    category: "mobile",
    collections: ["mobile"],
    keywords: [],
    rating: 4.5
  },
  {
    ...baseProduct,
    id: "tablet-s7",
    sku: "EM-TABLET-S7",
    name: "Space Tablet S7 11 inch 128GB Wi-Fi",
    category: "tablets",
    collections: ["tablets"],
    keywords: ["Tablets"],
    rating: 4.4
  },
  {
    ...baseProduct,
    id: "smartphone-z",
    sku: "EM-SMARTPHONE-Z",
    name: "Smartphone Z Pixel Max",
    category: "best-sellers",
    collections: ["best-sellers"],
    keywords: ["Mobile and Wearable Tech"],
    rating: 4.3
  },
  {
    ...baseProduct,
    id: "laptop-battery",
    sku: "EM-BATTERY-HP",
    name: "Laptop Battery For HP EL04XL 2800mAh",
    category: "laptop-battery",
    collections: ["laptop-battery"],
    keywords: ["Mobile accessory", "battery"],
    rating: 4.8
  },
  {
    ...baseProduct,
    id: "mobile-charger",
    sku: "EM-CHARGER-20W",
    name: "Mobile Charger 20W Fast Adapter",
    category: "accessory",
    collections: ["accessory"],
    keywords: ["mobile"],
    rating: 4.2
  },
  {
    ...baseProduct,
    id: "laptop-v15",
    sku: "EM-LAPTOP-V15",
    name: "Lenovo V15 G4 Laptop",
    category: "laptop",
    collections: ["laptop"],
    keywords: [],
    rating: 4.7
  }
];

const dbModule = require("../src/lib/db");
dbModule.readDb = () => ({
  products: structuredClone(fixtureProducts),
  users: [],
  orders: []
});
dbModule.writeDb = () => {
  throw new Error("listing relevance test must never write datastore");
};
dbModule.withWriteLock = async (task) => task();

const productRoutes = require("../src/routes/productRoutes");

function createApp() {
  const app = express();
  app.use(express.json({ limit: "1mb" }));
  app.use("/api/products", productRoutes);
  app.use((req, res) => res.status(404).json({ message: "Route not found" }));
  return app;
}

async function startServer(app) {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  return { server, baseUrl: `http://127.0.0.1:${server.address().port}` };
}

async function stopServer(server) {
  await new Promise((resolve) => server.close(resolve));
}

test.after(() => {
  Object.entries(previousEnv).forEach(([key, value]) => {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  });
});

test("GET /api/products?search=mobile ranks phones and tablets ahead of batteries and chargers", async () => {
  const { server, baseUrl } = await startServer(createApp());
  try {
    const response = await fetch(`${baseUrl}/api/products?search=mobile&sort=relevance`);
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.ok(Array.isArray(data.products));
    const ids = data.products.map((item) => item.id);
    assert.ok(ids.includes("phone-x"), "category mobile product must match search=mobile");
    assert.ok(ids.includes("tablet-s7"), "tablets must match search=mobile department relevance");
    assert.ok(ids.includes("smartphone-z"), "keyword Mobile product must match");
    assert.ok(!ids.includes("laptop-v15"), "unrelated laptops must not match search=mobile");

    const firstAccessoryIndex = Math.min(
      ids.indexOf("laptop-battery") === -1 ? Number.MAX_SAFE_INTEGER : ids.indexOf("laptop-battery"),
      ids.indexOf("mobile-charger") === -1 ? Number.MAX_SAFE_INTEGER : ids.indexOf("mobile-charger")
    );
    ["phone-x", "tablet-s7", "smartphone-z"].forEach((deviceId) => {
      const deviceIndex = ids.indexOf(deviceId);
      assert.ok(deviceIndex >= 0, `${deviceId} must be in results`);
      assert.ok(deviceIndex < firstAccessoryIndex, `${deviceId} must rank ahead of batteries and chargers`);
    });
  } finally {
    await stopServer(server);
  }
});

test("GET /api/products keeps explicit sort modes and category filters intact", async () => {
  const { server, baseUrl } = await startServer(createApp());
  try {
    const categoryResponse = await fetch(`${baseUrl}/api/products?category=mobile&sort=relevance`);
    assert.equal(categoryResponse.status, 200);
    const categoryData = await categoryResponse.json();
    assert.deepEqual(categoryData.products.map((item) => item.id), ["phone-x"]);

    const priceResponse = await fetch(`${baseUrl}/api/products?search=mobile&sort=price_asc`);
    assert.equal(priceResponse.status, 200);
    const priceData = await priceResponse.json();
    const prices = priceData.products.map((item) => Number(item.price));
    assert.deepEqual(prices, prices.slice().sort((a, b) => a - b), "explicit price sort must still apply");
  } finally {
    await stopServer(server);
  }
});
