// Wara2 server: serves the app, stores the live game and finished games,
// and pushes changes to every open screen with Server-Sent Events.
// No dependencies; needs Node 20+.

import http from "node:http";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, "public");
const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || "0.0.0.0";
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, "data"));
const APP_PIN = (process.env.APP_PIN || "").trim();
const LOG_REQUESTS = process.env.LOG_REQUESTS === "1";

const MAX_BODY = 1024 * 1024; // 1 MiB
const MAX_ARCHIVE = 5000;
const HEARTBEAT_MS = 20000;
const ID_RE = /^[A-Za-z0-9_-]{4,64}$/;

const STATE_FILE = path.join(DATA_DIR, "state.json");
const ARCHIVE_FILE = path.join(DATA_DIR, "archive.json");

/* ---------- Storage ---------- */

let live = { rev: 0, state: null }; // state: the whole shared game object from the app
let archive = {}; // id -> finished game record

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    if (err.code !== "ENOENT") console.error(`[wara2] could not read ${file}: ${err.message}`);
    return fallback;
  }
}

function loadData() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const s = readJson(STATE_FILE, null);
  if (s && typeof s === "object" && s.state && typeof s.state === "object") {
    live = { rev: Number(s.rev) || 0, state: s.state };
  }
  const a = readJson(ARCHIVE_FILE, {});
  if (a && typeof a === "object" && !Array.isArray(a)) archive = a;
}

// Writes go one at a time, each to a temp file that is then renamed over the
// real one, so a crash mid-write never leaves a half-written file.
let writeChain = Promise.resolve();
function persist(file, data) {
  const body = JSON.stringify(data);
  writeChain = writeChain
    .then(async () => {
      const tmp = `${file}.${process.pid}.tmp`;
      await fsp.writeFile(tmp, body);
      await fsp.rename(tmp, file);
    })
    .catch((err) => console.error(`[wara2] write failed for ${file}: ${err.message}`));
  return writeChain;
}

/* ---------- Live updates (SSE) ---------- */

const clients = new Set();

function sendEvent(res, event, data) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function broadcast(event, data) {
  for (const res of clients) {
    try {
      sendEvent(res, event, data);
    } catch {
      clients.delete(res);
    }
  }
}

setInterval(() => {
  for (const res of clients) {
    try {
      res.write(`: ping\n\n`);
    } catch {
      clients.delete(res);
    }
  }
}, HEARTBEAT_MS).unref();

/* ---------- Helpers ---------- */

function securityHeaders(res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  res.setHeader(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' data:",
      "connect-src 'self' https://fonts.googleapis.com https://fonts.gstatic.com",
      "manifest-src 'self'",
      "worker-src 'self'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join("; ")
  );
}

function json(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error("Body too large"), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(Object.assign(new Error("Body is not valid JSON"), { status: 400 }));
      }
    });
    req.on("error", reject);
  });
}

function pinOk(req, url) {
  if (!APP_PIN) return true;
  const given = String(req.headers["x-pin"] || url.searchParams.get("pin") || "");
  const a = crypto.createHash("sha256").update(given).digest();
  const b = crypto.createHash("sha256").update(APP_PIN).digest();
  return crypto.timingSafeEqual(a, b);
}

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);

function archiveList() {
  return Object.values(archive).sort((x, y) => (x.at || 0) - (y.at || 0));
}

/* ---------- API ---------- */

async function handleApi(req, res, url) {
  const p = url.pathname;

  if (p === "/api/health") return json(res, 200, { ok: true, uptime: Math.round(process.uptime()) });
  if (p === "/api/config") return json(res, 200, { pinRequired: Boolean(APP_PIN) });

  if (!pinOk(req, url)) {
    await new Promise((r) => setTimeout(r, 400)); // slows down guessing
    return json(res, 401, { error: "Wrong or missing PIN" });
  }

  if (p === "/api/events" && req.method === "GET") {
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.write("retry: 3000\n\n");
    sendEvent(res, "state", live);
    clients.add(res);
    req.on("close", () => clients.delete(res));
    return;
  }

  if (p === "/api/state") {
    if (req.method === "GET") return json(res, 200, live);
    if (req.method === "PUT") {
      const body = await readBody(req);
      const state = body.state;
      if (!isObj(state) || !isObj(state.t) || !isObj(state.l)) {
        return json(res, 400, { error: "Expected { state } with t and l games" });
      }
      const rev = Number(state.rev) || 0;
      if (rev <= live.rev) return json(res, 409, live); // someone saved a newer game first
      live = { rev, state };
      await persist(STATE_FILE, live);
      broadcast("state", live);
      return json(res, 200, { rev });
    }
  }

  if (p === "/api/archive") {
    if (req.method === "GET") return json(res, 200, archiveList());
    if (req.method === "DELETE") {
      archive = {};
      await persist(ARCHIVE_FILE, archive);
      broadcast("archive", { count: 0 });
      return json(res, 200, { ok: true });
    }
  }

  const m = p.match(/^\/api\/archive\/([^/]+)$/);
  if (m) {
    const id = decodeURIComponent(m[1]);
    if (!ID_RE.test(id)) return json(res, 400, { error: "Bad game id" });
    if (req.method === "PUT") {
      const rec = await readBody(req);
      if (!isObj(rec) || (rec.g !== "t" && rec.g !== "l")) {
        return json(res, 400, { error: "Expected a finished game record" });
      }
      if (!archive[id] && Object.keys(archive).length >= MAX_ARCHIVE) {
        return json(res, 507, { error: "Archive is full" });
      }
      archive[id] = { ...rec, id };
      await persist(ARCHIVE_FILE, archive);
      broadcast("archive", { count: Object.keys(archive).length });
      return json(res, 200, { ok: true });
    }
    if (req.method === "DELETE") {
      delete archive[id];
      await persist(ARCHIVE_FILE, archive);
      broadcast("archive", { count: Object.keys(archive).length });
      return json(res, 200, { ok: true });
    }
  }

  return json(res, 404, { error: "Not found" });
}

/* ---------- Static files ---------- */

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};

async function serveStatic(req, res, url) {
  let rel = decodeURIComponent(url.pathname);
  if (rel.endsWith("/")) rel += "index.html";
  let file = path.resolve(PUBLIC_DIR, "." + rel);
  if (!file.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403).end();
    return;
  }
  let stat;
  try {
    stat = await fsp.stat(file);
    if (stat.isDirectory()) throw Object.assign(new Error(), { code: "ENOENT" });
  } catch {
    // Unknown paths without a file extension get the app (single-page routing).
    if (path.extname(rel)) {
      res.writeHead(404, { "Content-Type": "text/plain" }).end("Not found");
      return;
    }
    file = path.join(PUBLIC_DIR, "index.html");
    stat = await fsp.stat(file);
  }
  const etag = `"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
  const headers = {
    "Content-Type": TYPES[path.extname(file)] || "application/octet-stream",
    // Files are not fingerprinted, so browsers re-check them; unchanged files answer 304.
    "Cache-Control": "no-cache",
    ETag: etag,
  };
  if (path.basename(file) === "sw.js") headers["Service-Worker-Allowed"] = "/";
  if (req.headers["if-none-match"] === etag) {
    res.writeHead(304, headers).end();
    return;
  }
  headers["Content-Length"] = stat.size;
  res.writeHead(200, headers);
  if (req.method === "HEAD") return res.end();
  fs.createReadStream(file).pipe(res);
}

/* ---------- Server ---------- */

const server = http.createServer(async (req, res) => {
  const started = Date.now();
  const url = new URL(req.url, "http://localhost");
  securityHeaders(res);
  try {
    if (url.pathname.startsWith("/api/")) await handleApi(req, res, url);
    else if (req.method === "GET" || req.method === "HEAD") await serveStatic(req, res, url);
    else json(res, 405, { error: "Method not allowed" });
  } catch (err) {
    const status = err.status || 500;
    if (status === 500) console.error(`[wara2] ${req.method} ${url.pathname}: ${err.stack || err}`);
    if (!res.headersSent) json(res, status, { error: status === 500 ? "Server error" : err.message });
    else res.end();
  } finally {
    if (LOG_REQUESTS && url.pathname !== "/api/events") {
      res.on("finish", () =>
        console.log(`${req.method} ${url.pathname} ${res.statusCode} ${Date.now() - started}ms`)
      );
    }
  }
});

function shutdown(signal) {
  console.log(`[wara2] ${signal}, shutting down`);
  for (const res of clients) res.end();
  server.close(() => writeChain.finally(() => process.exit(0)));
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

loadData();
server.listen(PORT, HOST, () => {
  console.log(
    `[wara2] listening on http://${HOST}:${PORT} (data: ${DATA_DIR}, pin: ${APP_PIN ? "on" : "off"})`
  );
});
