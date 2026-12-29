// Wara2 server: serves the app behind a password, stores the player list, the
// live game and finished games, and pushes changes to every open screen with
// Server-Sent Events. No dependencies; needs Node 20+.

import http from "node:http";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).version;
const PUBLIC_DIR = path.join(ROOT, "public");
const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || "0.0.0.0";
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, "data"));
const APP_PASSWORD = process.env.APP_PASSWORD || "";
const SEED_PLAYERS = (process.env.SEED_PLAYERS || "").split(",").map((s) => s.trim()).filter(Boolean);
const LOG_REQUESTS = process.env.LOG_REQUESTS === "1";

const MAX_BODY = 1024 * 1024; // 1 MiB
const MAX_ARCHIVE = 5000;
const MAX_PLAYERS = 200;
const MAX_TABLES = 12;
const STALE_TABLE_MS = 14 * 864e5; // an extra table nobody touched for two weeks is dropped
const HEARTBEAT_MS = 20000;
const SESSION_DAYS = 180;
const COOKIE = "wara2_session";
const ID_RE = /^[A-Za-z0-9_-]{2,64}$/;

const TABLES_FILE = path.join(DATA_DIR, "tables.json");
const OLD_STATE_FILE = path.join(DATA_DIR, "state.json"); // from before there were several tables
const ARCHIVE_FILE = path.join(DATA_DIR, "archive.json");
const PLAYERS_FILE = path.join(DATA_DIR, "players.json");
const EVENTS_FILE = path.join(DATA_DIR, "events.json");
const SECRET_FILE = path.join(DATA_DIR, "session-secret");

/* ---------- Storage ---------- */

// Each table is one game being played: id -> { id, name, rev, state, updatedAt }.
// state is the whole shared game object from the app. "main" always exists.
const newTable = (id, name) => ({ id, name, rev: 0, state: null, updatedAt: Date.now() });
let tables = { main: newTable("main", "Table 1") };
let archive = {}; // id -> finished game record
let players = []; // [{ id, name, hidden, createdAt }]
// Tonight's game night and the tournaments, shared by every table. Each has its own
// rev, and a save has to name the one it started from, so two phones can't undo each other.
const EVENT_KEYS = ["night", "cups"];
const MAX_EVENT_BYTES = 256 * 1024;
let events = { night: { rev: 0, data: null }, cups: { rev: 0, data: null } };
let sessionKey = null;

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    if (err.code !== "ENOENT") {
      console.error(`[wara2] could not read ${file}: ${err.message}`);
      // keep it: the next save would write over whatever could still be rescued
      try {
        fs.copyFileSync(file, `${file}.unreadable-${Date.now()}`);
      } catch {}
    }
    return fallback;
  }
}

const newPlayerId = () => "p_" + crypto.randomBytes(6).toString("base64url");
const cleanName = (s) => String(s || "").replace(/\s+/g, " ").trim().slice(0, 24);

function loadData() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const t = readJson(TABLES_FILE, null);
  if (isObj(t) && isObj(t.main)) {
    tables = t;
  } else {
    // First start with several tables: the old single game becomes Table 1.
    const s = readJson(OLD_STATE_FILE, null);
    if (isObj(s) && isObj(s.state)) Object.assign(tables.main, { rev: Number(s.rev) || 0, state: s.state });
  }
  const a = readJson(ARCHIVE_FILE, {});
  if (a && typeof a === "object" && !Array.isArray(a)) archive = a;
  const ev = readJson(EVENTS_FILE, null);
  if (isObj(ev)) for (const k of EVENT_KEYS) if (isObj(ev[k])) events[k] = { rev: Number(ev[k].rev) || 0, data: isObj(ev[k].data) ? ev[k].data : null };
  const p = readJson(PLAYERS_FILE, null);
  if (Array.isArray(p)) {
    players = p;
  } else if (SEED_PLAYERS.length) {
    // First start: create the players listed in SEED_PLAYERS.
    const seen = new Set();
    for (const raw of SEED_PLAYERS) {
      const name = cleanName(raw);
      if (!name || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      players.push({ id: newPlayerId(), name, hidden: false, createdAt: Date.now() });
    }
    persist(PLAYERS_FILE, players);
  }

  // Session cookies are signed with a random secret kept in the data folder,
  // mixed with the password so changing APP_PASSWORD signs everyone out.
  let secret;
  try {
    secret = fs.readFileSync(SECRET_FILE, "utf8").trim();
  } catch {
    secret = crypto.randomBytes(32).toString("hex");
    fs.writeFileSync(SECRET_FILE, secret, { mode: 0o600 });
  }
  sessionKey = crypto.createHmac("sha256", secret).update("pw:" + APP_PASSWORD).digest();
}

// Writes go one at a time, each to a temp file that is then renamed over the
// real one, so a crash or power cut mid-write never leaves a half-written file.
let writeChain = Promise.resolve();
function persist(file, data) {
  const body = JSON.stringify(data);
  writeChain = writeChain
    .then(async () => {
      const tmp = `${file}.${process.pid}.tmp`;
      await fsp.writeFile(tmp, body, { flush: true });
      await fsp.rename(tmp, file);
    })
    .catch((err) => console.error(`[wara2] write failed for ${file}: ${err.message}`));
  return writeChain;
}

/* ---------- Password and sessions ---------- */

function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

function sign(payload) {
  return crypto.createHmac("sha256", sessionKey).update(payload).digest("base64url");
}

function makeSession() {
  const payload = Buffer.from(JSON.stringify({ v: 1, exp: Date.now() + SESSION_DAYS * 864e5 })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

function sessionOk(req) {
  if (!APP_PASSWORD) return true;
  const token = parseCookies(req)[COOKIE];
  if (!token) return false;
  const [payload, mac] = token.split(".");
  if (!payload || !mac) return false;
  const want = Buffer.from(sign(payload));
  const got = Buffer.from(mac);
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return false;
  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString()).exp > Date.now();
  } catch {
    return false;
  }
}

function passwordOk(given) {
  const a = crypto.createHash("sha256").update(String(given || "")).digest();
  const b = crypto.createHash("sha256").update(APP_PASSWORD).digest();
  return crypto.timingSafeEqual(a, b);
}

const isHttps = (req) => String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim() === "https";

function sessionCookie(req, value, maxAgeSec) {
  return [
    `${COOKIE}=${value}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSec}`,
    isHttps(req) ? "Secure" : "",
  ].filter(Boolean).join("; ");
}

// Login attempts: at most 10 failures per address per 15 minutes.
const attempts = new Map();
function clientIp(req) {
  return String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket.remoteAddress || "?";
}
function tooManyAttempts(ip) {
  const a = attempts.get(ip);
  if (!a || a.until < Date.now()) return false;
  return a.count >= 10;
}
function noteFailure(ip) {
  const a = attempts.get(ip);
  if (!a || a.until < Date.now()) attempts.set(ip, { count: 1, until: Date.now() + 15 * 60e3 });
  else a.count++;
}
setInterval(() => {
  const now = Date.now();
  for (const [ip, a] of attempts) if (a.until < now) attempts.delete(ip);
}, 60e3).unref();

// Where to go after signing in. Only paths on this site, never another host.
function safeNext(value) {
  const v = String(value || "");
  if (!v.startsWith("/") || v.length > 200 || /[\\\s\x00-\x1f]/.test(v)) return "/";
  try {
    const u = new URL(v, "http://wara2.invalid");
    return u.host === "wara2.invalid" ? u.pathname.replace(/^\/+/, "/") + u.search : "/";
  } catch {
    return "/";
  }
}
const escAttr = (v) => v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

// The form has no action, so it posts to the address it's on and keeps #tv or #remote.
const LOGIN_PAGE = (error, next = "/") => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0c2225"><meta name="color-scheme" content="dark">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<link rel="manifest" href="/manifest.webmanifest"><link rel="icon" href="/icons/icon-192.png"><link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<title>Wara2 · Sign in</title>
<style>
*{box-sizing:border-box}html,body{height:100%;margin:0}
body{background:#0c2225;color:#f6ead1;font:600 17px/1.4 system-ui,sans-serif;display:grid;place-items:center;padding:24px max(24px,env(safe-area-inset-right)) max(24px,env(safe-area-inset-bottom)) max(24px,env(safe-area-inset-left))}
main{width:min(360px,100%);display:flex;flex-direction:column;gap:16px}
img{width:72px;height:72px;border-radius:16px}
h1{margin:0;font:800 2.4rem/1 system-ui,sans-serif;letter-spacing:-.02em}
h1 span{color:#a6c2bb;font-size:.6em;margin-left:8px}
p{margin:0;color:#a6c2bb}
form{display:flex;flex-direction:column;gap:16px;margin-top:8px}
label{display:flex;flex-direction:column;gap:6px}
input{font:600 1.15rem system-ui,sans-serif;padding:14px 16px;border-radius:12px;border:2px solid #43706f;background:#16373a;color:#f6ead1;width:100%}
input:focus-visible,button:focus-visible{outline:3px solid #f4b23e;outline-offset:2px}
button{font:800 1.15rem system-ui,sans-serif;background:#f6ead1;color:#0c2225;border:0;border-radius:12px;padding:16px;min-height:56px;cursor:pointer}
button:active{background:#e3d5b8}
.err{background:#4a1d17;color:#ffd6cf;border-radius:12px;padding:12px 14px}
</style></head><body><main>
<img src="/icons/icon-192.png" alt="">
<h1>Wara2 <span>ورق</span></h1>
<p>Scores for Tarneeb, Likha, 400 and Trix.</p>
${error ? `<div class="err" role="alert">${error}</div>` : ""}
<form method="post"><input type="hidden" name="next" value="${escAttr(next)}">
<label>Password<input type="password" name="password" autocomplete="current-password" required autofocus></label>
<button type="submit">Sign in</button>
</form>
</main></body></html>`;

function readForm(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (c) => {
      body += c;
      if (body.length > 4096) req.destroy();
    });
    req.on("end", () => resolve(new URLSearchParams(body)));
    req.on("error", reject);
  });
}

async function handleLogin(req, res, url) {
  if (req.method === "GET") {
    const next = safeNext(url.searchParams.get("next"));
    if (sessionOk(req)) return redirect(res, next);
    return html(res, 200, LOGIN_PAGE("", next));
  }
  if (req.method !== "POST") return json(res, 405, { error: "Method not allowed" });
  const ip = clientIp(req);
  if (tooManyAttempts(ip)) {
    return html(res, 429, LOGIN_PAGE("Too many wrong tries. Wait 15 minutes and try again."));
  }
  const form = await readForm(req);
  const next = safeNext(form.get("next"));
  if (APP_PASSWORD && passwordOk(form.get("password"))) {
    attempts.delete(ip);
    res.setHeader("Set-Cookie", sessionCookie(req, makeSession(), SESSION_DAYS * 86400));
    return redirect(res, next);
  }
  noteFailure(ip);
  await new Promise((r) => setTimeout(r, 500)); // slows down guessing
  return html(res, 401, LOGIN_PAGE("That password didn't work.", next));
}

/* ---------- Live updates (SSE) ---------- */

const clients = new Map(); // res -> { me: player id this screen picked (or ""), table }

function sendEvent(res, event, data) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function broadcast(event, data, table) {
  for (const [res, c] of clients) {
    if (table && c.table !== table) continue;
    try {
      sendEvent(res, event, data);
    } catch {
      clients.delete(res);
    }
  }
}

const presence = () => ({ ids: [...new Set([...clients.values()].map((c) => c.me).filter(Boolean))] });

/* ---------- Tables ---------- */

// Where each game keeps its state. Finished games are saved with the same letter.
const STATE_KEY = { tarneeb: "t", likha: "l", tarneeb400: "f", trix: "x" };

// What other screens need to know about a table without loading its whole game.
function tableSummary(t) {
  const s = t.state;
  const g = s ? s[STATE_KEY[s.game] || "t"] : null;
  const rounds = g && Array.isArray(g.rounds) ? g.rounds : [];
  const open = Boolean(g) && !g.over;
  return {
    id: t.id,
    name: t.name,
    game: s ? s.game : null,
    rounds: rounds.length,
    // dealt (or played) and not finished, the same rule the app uses
    active: open && (rounds.length > 0 || Date.now() - (Number(s.dealtAt) || 0) < 6 * 3600e3),
    cup: open && isObj(s.cup) ? { id: String(s.cup.id), m: String(s.cup.m) } : null, // the tournament match being played
    players: g && Array.isArray(g.players) ? g.players.flat().filter((x) => typeof x === "string" && x) : [],
  };
}
const tableList = () => Object.values(tables).map(tableSummary);
let lastTables = "";
function announceTables() {
  const list = tableList();
  const key = JSON.stringify(list);
  if (key === lastTables) return;
  lastTables = key;
  broadcast("tables", list);
}
const liveOf = (t) => ({ rev: t.rev, state: t.state });

setInterval(() => {
  for (const res of clients.keys()) {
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
      "style-src 'self' 'unsafe-inline'",
      "font-src 'self'",
      "img-src 'self' data:",
      "connect-src 'self'",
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

function html(res, status, body) {
  res.writeHead(status, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
  res.end(body);
}

function redirect(res, to) {
  res.writeHead(303, { Location: to, "Cache-Control": "no-store" });
  res.end();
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

// Writes must come from this site's own pages: a cross-site form or script
// can't change scores even if someone is signed in.
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // same-origin fetches from older browsers, curl, tests
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

function isObj(v) {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

function archiveList() {
  return Object.values(archive).sort((x, y) => (x.at || 0) - (y.at || 0));
}

/* ---------- API ---------- */

async function handleApi(req, res, url) {
  const p = url.pathname;

  if (p === "/api/health") return json(res, 200, { ok: true, version: VERSION, uptime: Math.round(process.uptime()) });
  if (!sessionOk(req)) return json(res, 401, { error: "Sign in first", login: "/login" });
  if (p === "/api/config") return json(res, 200, { auth: Boolean(APP_PASSWORD) });
  if (req.method !== "GET" && !sameOrigin(req)) return json(res, 403, { error: "Cross-site request blocked" });

  if (p === "/api/events" && req.method === "GET") {
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.write("retry: 3000\n\n");
    const me = String(url.searchParams.get("me") || "");
    const want = String(url.searchParams.get("table") || "main");
    const table = Object.hasOwn(tables, want) ? tables[want] : null;
    sendEvent(res, "players", players);
    sendEvent(res, "tables", tableList());
    sendEvent(res, "events", events);
    if (!table) {
      sendEvent(res, "gone", {}); // closed while this screen was away; it moves to Table 1
      return res.end();
    }
    clients.set(res, { me: ID_RE.test(me) ? me : "", table: table.id });
    sendEvent(res, "state", liveOf(table));
    broadcast("presence", presence());
    req.on("close", () => {
      clients.delete(res);
      broadcast("presence", presence());
    });
    return;
  }

  if (p === "/api/tables") {
    if (req.method === "GET") return json(res, 200, tableList());
    if (req.method === "POST") {
      const cutoff = Date.now() - STALE_TABLE_MS;
      for (const t of Object.values(tables)) if (t.id !== "main" && t.updatedAt < cutoff) delete tables[t.id];
      if (Object.keys(tables).length >= MAX_TABLES) return json(res, 507, { error: "That's a lot of tables. Close one first." });
      const names = new Set(Object.values(tables).map((t) => t.name));
      let n = 2;
      while (names.has(`Table ${n}`)) n++;
      const t = newTable("t" + crypto.randomBytes(5).toString("hex"), `Table ${n}`);
      tables[t.id] = t;
      await persist(TABLES_FILE, tables);
      announceTables();
      return json(res, 201, { id: t.id, name: t.name });
    }
  }

  const td = p.match(/^\/api\/tables\/([^/]+)$/);
  if (td && req.method === "DELETE") {
    const id = decodeURIComponent(td[1]);
    if (id === "main") return json(res, 400, { error: "Table 1 always stays open" });
    if (Object.hasOwn(tables, id)) {
      delete tables[id];
      await persist(TABLES_FILE, tables);
      broadcast("gone", {}, id);
      announceTables();
    }
    return json(res, 200, { ok: true });
  }

  // /api/state is Table 1, for screens still running the previous version.
  const ts = p === "/api/state" ? [p, "main"] : p.match(/^\/api\/tables\/([^/]+)\/state$/);
  if (ts) {
    const id = decodeURIComponent(ts[1]);
    const table = Object.hasOwn(tables, id) ? tables[id] : null;
    if (!table) return json(res, 404, { error: "That table was closed" });
    if (req.method === "GET") return json(res, 200, liveOf(table));
    if (req.method === "PUT") {
      const body = await readBody(req);
      const state = body.state;
      if (!isObj(state) || !isObj(state.t) || !isObj(state.l)) {
        return json(res, 400, { error: "Expected { state } with t and l games" });
      }
      const rev = Number(state.rev) || 0;
      if (rev <= table.rev) return json(res, 409, liveOf(table)); // someone saved a newer game first
      Object.assign(table, { rev, state, updatedAt: Date.now() });
      await persist(TABLES_FILE, tables);
      broadcast("state", liveOf(table), id);
      announceTables();
      return json(res, 200, { rev });
    }
  }

  if (p === "/api/events-state" && req.method === "GET") return json(res, 200, events);
  const ek = p.match(/^\/api\/events-state\/(night|cups)$/);
  if (ek && req.method === "PUT") {
    const key = ek[1];
    const body = await readBody(req);
    if (!isObj(body.data)) return json(res, 400, { error: "Expected { base, data }" });
    if (JSON.stringify(body.data).length > MAX_EVENT_BYTES) return json(res, 413, { error: "Too much to save" });
    if (Number(body.base) !== events[key].rev) return json(res, 409, events[key]); // changed on another screen first
    events[key] = { rev: events[key].rev + 1, data: body.data };
    const saved = events[key];
    await persist(EVENTS_FILE, events);
    broadcast("events", events);
    return json(res, 200, { rev: saved.rev });
  }

  if (p === "/api/players") {
    if (req.method === "GET") return json(res, 200, players);
    if (req.method === "POST") {
      const name = cleanName((await readBody(req)).name);
      if (!name) return json(res, 400, { error: "Give the player a name" });
      const existing = players.find((x) => x.name.toLowerCase() === name.toLowerCase());
      if (existing) {
        if (existing.hidden) {
          existing.hidden = false;
          await persist(PLAYERS_FILE, players);
          broadcast("players", players);
        }
        return json(res, 200, existing);
      }
      if (players.length >= MAX_PLAYERS) return json(res, 507, { error: "Player list is full" });
      const player = { id: newPlayerId(), name, hidden: false, createdAt: Date.now() };
      players.push(player);
      await persist(PLAYERS_FILE, players);
      broadcast("players", players);
      return json(res, 201, player);
    }
  }

  const pm = p.match(/^\/api\/players\/([^/]+)$/);
  if (pm && req.method === "PATCH") {
    const player = players.find((x) => x.id === decodeURIComponent(pm[1]));
    if (!player) return json(res, 404, { error: "No such player" });
    const body = await readBody(req);
    if (body.name !== undefined) {
      const name = cleanName(body.name);
      if (!name) return json(res, 400, { error: "Give the player a name" });
      if (players.some((x) => x !== player && x.name.toLowerCase() === name.toLowerCase())) {
        return json(res, 409, { error: `There's already a player called ${name}` });
      }
      player.name = name;
    }
    if (body.hidden !== undefined) player.hidden = Boolean(body.hidden);
    await persist(PLAYERS_FILE, players);
    broadcast("players", players);
    return json(res, 200, player);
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
      if (!isObj(rec) || !Object.values(STATE_KEY).includes(rec.g)) {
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
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};

// Needed before sign-in: the install manifest and icons (browsers fetch them
// without cookies) and the login page's own logo.
const PUBLIC_PATHS = new Set(["/manifest.webmanifest", "/robots.txt", "/favicon.ico"]);
const isPublicFile = (p) => PUBLIC_PATHS.has(p) || p.startsWith("/icons/");

async function serveStatic(req, res, url) {
  let rel = decodeURIComponent(url.pathname);
  if (!isPublicFile(rel) && !sessionOk(req)) {
    // Pages go to the login screen; anything else just gets refused.
    if (!path.extname(rel) || rel.endsWith(".html")) return redirect(res, "/login" + (url.search ? "?next=" + encodeURIComponent(rel + url.search) : ""));
    res.writeHead(401, { "Content-Type": "text/plain", "Cache-Control": "no-store" }).end("Sign in first");
    return;
  }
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
    // "private" keeps shared caches from storing pages that sit behind the password.
    "Cache-Control": isPublicFile(rel) ? "no-cache" : "private, no-cache",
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
  securityHeaders(res);
  let url;
  try {
    url = new URL(req.url, "http://localhost");
  } catch {
    return json(res, 400, { error: "Bad address" }); // "//" and the like, sent by bots
  }
  if (LOG_REQUESTS && url.pathname !== "/api/events") {
    res.on("finish", () => console.log(`${req.method} ${url.pathname} ${res.statusCode} ${Date.now() - started}ms`));
  }
  try {
    if (url.pathname === "/login") await handleLogin(req, res, url);
    else if (url.pathname === "/logout" && req.method === "POST") {
      res.setHeader("Set-Cookie", sessionCookie(req, "", 0));
      redirect(res, "/login");
    } else if (url.pathname.startsWith("/api/")) await handleApi(req, res, url);
    else if (req.method === "GET" || req.method === "HEAD") await serveStatic(req, res, url);
    else json(res, 405, { error: "Method not allowed" });
  } catch (err) {
    const status = err.status || (err instanceof URIError ? 400 : 500);
    if (status === 500) console.error(`[wara2] ${req.method} ${url.pathname}: ${err.stack || err}`);
    if (!res.headersSent) json(res, status, { error: status === 500 ? "Server error" : err.message });
    else res.end();
  }
});

function shutdown(signal) {
  console.log(`[wara2] ${signal}, shutting down`);
  for (const res of clients.keys()) res.end();
  server.close(() => writeChain.finally(() => process.exit(0)));
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

loadData();
if (!APP_PASSWORD) {
  console.warn("[wara2] APP_PASSWORD is not set: anyone who can reach this server can use it.");
}
server.listen(PORT, HOST, () => {
  console.log(
    `[wara2] listening on http://${HOST}:${PORT} (data: ${DATA_DIR}, password: ${APP_PASSWORD ? "on" : "OFF"}, players: ${players.length})`
  );
});
