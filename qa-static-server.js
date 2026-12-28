const http = require("http");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".map": "application/json; charset=utf-8"
};

const COMPRESSIBLE_EXTENSIONS = new Set([
  ".html", ".css", ".js", ".json", ".svg", ".ico", ".txt", ".xml", ".webmanifest", ".map"
]);

// Phase 116: the local QA static server must not expose test suites, archived
// scripts, backend sources, secrets or release evidence over HTTP.
const PRIVATE_STATIC_PREFIXES = Object.freeze([
  "/api",
  "/backend",
  "/.git",
  "/.github",
  "/.opencode",
  "/.vscode",
  "/node_modules",
  "/scratch",
  "/legacy-archive",
  "/scripts",
  "/seo",
  "/tools",
  "/docs",
  "/imports",
  "/qa-reports",
  "/qa-baselines",
  "/release-evidence"
]);

const PRIVATE_STATIC_FILES = Object.freeze([
  "/.env",
  "/.gitignore",
  "/.dockerignore",
  "/dockerfile",
  "/render.yaml",
  "/package.json",
  "/package-lock.json",
  "/opencode.json",
  "/openconfig.json",
  "/procfile",
  "/header.html",
  "/header"
]);

function normalizeStaticRequestPath(requestPath) {
  let decoded = String(requestPath || "/");
  try {
    decoded = decodeURIComponent(decoded);
  } catch (error) {
    return null;
  }
  if (/%2e|%2f|%5c/i.test(decoded)) {
    return null;
  }
  const unified = decoded.replace(/\\/g, "/");
  const segments = unified.split("/").filter((segment) => segment.length > 0);
  if (segments.some((segment) => segment === ".." || segment === "." || segment.startsWith("."))) {
    return null;
  }
  return `/${segments.join("/")}`.toLowerCase();
}

function isBlockedStaticRequestPath(requestPath) {
  const normalized = normalizeStaticRequestPath(String(requestPath || "/").split("?")[0].split("#")[0]);
  if (!normalized) {
    return true;
  }
  if (PRIVATE_STATIC_FILES.includes(normalized)) {
    return true;
  }
  return PRIVATE_STATIC_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`)
  );
}

function resolveFile(requestPath, root) {
  const resolvedRoot = path.resolve(root);
  const rawPath = String(requestPath || "/").split("?")[0].split("#")[0];
  if (isBlockedStaticRequestPath(rawPath)) {
    return null;
  }
  let cleanPath;
  try {
    cleanPath = decodeURIComponent(rawPath);
  } catch (error) {
    return null;
  }
  const relativePath = cleanPath === "/" ? "/index.html" : cleanPath;
  const filePath = path.resolve(resolvedRoot, `.${relativePath}`);
  if (filePath !== resolvedRoot && !filePath.startsWith(`${resolvedRoot}${path.sep}`)) {
    return null;
  }
  if (!filePath.startsWith(`${resolvedRoot}${path.sep}`)) {
    // The root directory itself is never a file; `/` maps to index.html above.
    return null;
  }
  return filePath;
}

function computeEtag(stats) {
  return `W/"${stats.size.toString(16)}-${Math.round(stats.mtimeMs).toString(16)}"`;
}

/**
 * Phase 74: versioned assets (content-hashed filenames or `?v=` pointers) can
 * be cached for a year and marked immutable, while HTML shells keep the
 * revalidate-every-navigation `no-cache` policy.
 */
function isVersionedAssetPath(requestPath) {
  const raw = String(requestPath || "/");
  const pathname = raw.split("?")[0].split("#")[0].toLowerCase();
  if (!/\.(?:js|css|mjs|woff2?|ttf|otf|png|jpe?g|webp|avif|gif|svg|ico)$/i.test(pathname)) {
    return false;
  }
  if (/[.-][0-9a-f]{8,}\.(?:js|css|mjs|woff2?|png|jpe?g|webp|avif|svg)$/i.test(pathname)) {
    return true;
  }
  return /(?:^|[?&])(?:v|ver|version|build|hash)=[^&]+/i.test(raw);
}

function resolveCacheControl(requestPath, noCache) {
  if (noCache) return "no-store";
  if (isVersionedAssetPath(requestPath)) return "public, max-age=31536000, immutable";
  return "no-cache";
}

function pickEncoding(acceptEncoding) {
  const header = String(acceptEncoding || "").toLowerCase();
  if (/\bbr\b/.test(header)) {
    return "br";
  }
  if (/\bgzip\b/.test(header)) {
    return "gzip";
  }
  return null;
}

function createCompressor(encoding) {
  if (encoding === "br") {
    return zlib.createBrotliCompress({
      params: {
        [zlib.constants.BROTLI_PARAM_QUALITY]: 5,
        [zlib.constants.BROTLI_PARAM_SIZE_HINT]: 1 << 20
      }
    });
  }
  return zlib.createGzip({ level: 6 });
}

function resolveNoCache(options) {
  if (typeof options.noCache === "boolean") {
    return options.noCache;
  }
  return String(process.env.QA_NO_CACHE || "").trim() === "1";
}

function createStaticServer(options = {}) {
  const root = options.root || process.cwd();
  const backendPort = Number(options.backendPort || process.env.BACKEND_PORT || 4000);
  const noCache = resolveNoCache(options);

  return http.createServer((req, res) => {
    if (req.url && (req.url.startsWith("/api/") || req.url === "/api" || req.url.startsWith("/api?"))) {
      const proxyReq = http.request(
        {
          hostname: "127.0.0.1",
          port: backendPort,
          path: req.url,
          method: req.method,
          headers: {
            ...req.headers,
            host: `127.0.0.1:${backendPort}`
          }
        },
        (proxyRes) => {
          res.writeHead(proxyRes.statusCode, proxyRes.headers);
          proxyRes.pipe(res);
        }
      );
      proxyReq.on("error", (err) => {
        res.writeHead(502, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ error: "Backend proxy error", message: err.message }));
      });
      req.pipe(proxyReq);
      return;
    }

    const filePath = resolveFile(req.url || "/", root);
    if (!filePath) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }

    fs.stat(filePath, (statError, stats) => {
      if (statError || !stats.isFile()) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Not found");
        return;
      }

      const extension = path.extname(filePath).toLowerCase();
      const etag = computeEtag(stats);
      const cacheControl = resolveCacheControl(req.url || "/", noCache);

      if (!noCache && req.headers["if-none-match"] === etag) {
        res.writeHead(304, {
          "ETag": etag,
          "Cache-Control": cacheControl,
          "Vary": "Accept-Encoding"
        });
        res.end();
        return;
      }

      const baseHeaders = {
        "Content-Type": CONTENT_TYPES[extension] || "application/octet-stream",
        "Cache-Control": cacheControl,
        "ETag": etag,
        "Last-Modified": stats.mtime.toUTCString(),
        "Vary": "Accept-Encoding"
      };

      const encoding = COMPRESSIBLE_EXTENSIONS.has(extension)
        ? pickEncoding(req.headers["accept-encoding"])
        : null;

      if (!encoding) {
        res.writeHead(200, { ...baseHeaders, "Content-Length": stats.size });
        const stream = fs.createReadStream(filePath);
        stream.on("error", () => {
          res.destroy();
        });
        stream.pipe(res);
        return;
      }

      res.writeHead(200, { ...baseHeaders, "Content-Encoding": encoding });
      const compressor = createCompressor(encoding);
      compressor.on("error", () => {
        res.destroy();
      });
      const stream = fs.createReadStream(filePath);
      stream.on("error", () => {
        res.destroy();
      });
      stream.pipe(compressor).pipe(res);
    });
  });
}

if (require.main === module) {
  const PORT = Number(process.argv[2] || process.env.FRONTEND_PORT || 5500);
  const server = createStaticServer({ root: process.cwd() });
  server.listen(PORT, "127.0.0.1", () => {
    // eslint-disable-next-line no-console
    console.log(`qa-static-server listening on http://127.0.0.1:${PORT}`);
  });
}

module.exports = {
  PRIVATE_STATIC_FILES,
  PRIVATE_STATIC_PREFIXES,
  createStaticServer,
  computeEtag,
  isBlockedStaticRequestPath,
  isVersionedAssetPath,
  pickEncoding,
  resolveCacheControl,
  resolveFile
};
