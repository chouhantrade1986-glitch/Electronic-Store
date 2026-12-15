/* ==========================================================================
   ElectroMart — dependency-free response compression (Phase 74)
   --------------------------------------------------------------------------
   Express has no compression enabled out of the box. Instead of pulling in an
   extra npm dependency for launch, this middleware uses Node's built-in zlib
   to negotiate `br` / `gzip` / `deflate` for JSON API responses and any
   compressible asset the backend does serve.

   Design notes
     • Streaming responses are buffered until `res.end()` so the middleware can
       decide on the *actual* byte length (avoids compressing 200-byte JSON).
     • `br` is preferred over gzip when the client advertises it.
     • `Vary: Accept-Encoding` is always emitted for cache correctness.
     • Already-encoded responses, `HEAD` requests and non-text mime types are
       passed through untouched.
     • The compression level is bounded (brotli quality 4 / gzip level 6) so a
       large catalog payload cannot stall the event loop for long.
   ========================================================================== */
"use strict";

const zlib = require("zlib");

const MIN_COMPRESS_BYTES = 1024;

const COMPRESSIBLE_CONTENT_TYPE = /^(?:text\/|application\/(?:json|javascript|xml|xhtml\+xml|manifest\+json|ld\+json)|image\/svg\+xml)/i;

function toBuffer(chunk, encoding) {
  if (Buffer.isBuffer(chunk)) return chunk;
  if (typeof chunk === "string") return Buffer.from(chunk, encoding || "utf8");
  if (chunk instanceof Uint8Array) return Buffer.from(chunk);
  return Buffer.from(String(chunk), "utf8");
}

/**
 * Parse an Accept-Encoding header. Brotli wins over gzip, then deflate.
 * `q=0` entries are ignored so a client can explicitly opt out.
 */
function pickEncoding(acceptEncoding) {
  const header = String(acceptEncoding || "").toLowerCase();
  if (!header) return "identity";

  const qualities = new Map();
  for (const part of header.split(",")) {
    const [rawName, ...params] = part.trim().split(";");
    const name = rawName.trim();
    if (!name) continue;
    let q = 1;
    for (const param of params) {
      const match = /^\s*q\s*=\s*(0(?:\.\d+)?|1(?:\.0+)?)\s*$/i.exec(param);
      if (match) q = Number(match[1]);
    }
    qualities.set(name === "x-gzip" ? "gzip" : name, q);
  }

  const supported = [
    ["br", qualities.get("br")],
    ["gzip", qualities.get("gzip")],
    ["deflate", qualities.get("deflate")]
  ];
  let best = "identity";
  let bestQuality = 0;
  for (const [name, quality] of supported) {
    if (quality === undefined || !(quality > bestQuality)) continue;
    best = name;
    bestQuality = quality;
  }
  return bestQuality > 0 ? best : "identity";
}

function isCompressibleContentType(contentType) {
  if (!contentType) return false;
  return COMPRESSIBLE_CONTENT_TYPE.test(String(contentType).split(";")[0].trim());
}

function appendVary(existing, token) {
  const current = String(existing || "").trim();
  if (!current) return token;
  const values = current.split(",").map((value) => value.trim().toLowerCase());
  if (values.includes(token.toLowerCase())) return current;
  return `${current}, ${token}`;
}

function compressBuffer(buffer, encoding, callback) {
  if (encoding === "br") {
    return zlib.brotliCompress(buffer, {
      params: {
        [zlib.constants.BROTLI_PARAM_QUALITY]: 4,
        [zlib.constants.BROTLI_PARAM_SIZE_HINT]: buffer.length
      }
    }, callback);
  }
  if (encoding === "gzip") {
    return zlib.gzip(buffer, { level: 6 }, callback);
  }
  if (encoding === "deflate") {
    return zlib.deflate(buffer, { level: 6 }, callback);
  }
  return callback(null, buffer);
}

function normalizeArgs(chunk, encoding, callback) {
  if (typeof chunk === "function") {
    return { chunk: null, encoding: undefined, callback: chunk };
  }
  if (typeof encoding === "function") {
    return { chunk, encoding: undefined, callback: encoding };
  }
  return { chunk, encoding, callback };
}

function compressionMiddleware(options = {}) {
  const threshold = Number.isFinite(options.threshold) && options.threshold >= 0
    ? options.threshold
    : MIN_COMPRESS_BYTES;
  const force = options.force === true;

  return function compression(req, res, next) {
    const encoding = pickEncoding(req.headers["accept-encoding"]);
    if (encoding === "identity" && !force) return next();

    const originalWrite = res.write;
    const originalEnd = res.end;
    const chunks = [];
    let finished = false;

    res.write = function write(chunk, writeEncoding, callback) {
      const args = normalizeArgs(chunk, writeEncoding, callback);
      if (args.chunk !== null && args.chunk !== undefined) {
        chunks.push(toBuffer(args.chunk, args.encoding));
      }
      if (args.callback) process.nextTick(args.callback);
      return true;
    };

    res.end = function end(chunk, endEncoding, callback) {
      if (finished) return res;
      finished = true;
      const args = normalizeArgs(chunk, endEncoding, callback);
      if (args.chunk !== null && args.chunk !== undefined) {
        chunks.push(toBuffer(args.chunk, args.encoding));
      }

      const body = Buffer.concat(chunks);
      const contentType = res.getHeader("Content-Type");
      const compressible = isCompressibleContentType(contentType);
      if (compressible) {
        res.setHeader("Vary", appendVary(res.getHeader("Vary"), "Accept-Encoding"));
      }

      const alreadyEncoded = Boolean(res.getHeader("Content-Encoding"));
      const skip = alreadyEncoded
        || req.method === "HEAD"
        || !compressible
        || body.length < threshold
        || encoding === "identity";

      // Restore the real implementation before writing the final body.
      res.write = originalWrite;
      res.end = originalEnd;

      if (skip) {
        if (!alreadyEncoded && body.length > 0 && !res.getHeader("Content-Length")) {
          res.setHeader("Content-Length", body.length);
        }
        originalEnd.call(res, body);
        if (args.callback) process.nextTick(args.callback);
        return res;
      }

      compressBuffer(body, encoding, (error, compressed) => {
        if (error || !compressed) {
          if (body.length > 0) res.setHeader("Content-Length", body.length);
          originalEnd.call(res, body);
          if (args.callback) process.nextTick(args.callback);
          return;
        }
        res.setHeader("Content-Encoding", encoding);
        res.setHeader("Content-Length", compressed.length);
        originalEnd.call(res, compressed);
        if (args.callback) process.nextTick(args.callback);
      });
      return res;
    };

    return next();
  };
}

module.exports = {
  MIN_COMPRESS_BYTES,
  appendVary,
  compressBuffer,
  compressionMiddleware,
  isCompressibleContentType,
  pickEncoding
};
