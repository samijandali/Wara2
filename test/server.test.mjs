// Starts the real server on a free port with a temp data folder and checks the API.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");

function freePort() {
  return new Promise((resolve) => {
    const s = net.createServer().listen(0, () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

async function startServer(env = {}) {
  const port = await freePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "wara2-"));
  const proc = spawn(process.execPath, ["server.js"], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", DATA_DIR: dataDir, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(base + "/api/health")).ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  return { base, proc, dataDir };
}

const game = (rev) => ({ rev, game: "tarneeb", t: { rounds: [] }, l: { rounds: [] } });

let srv;
before(async () => { srv = await startServer(); });
after(() => srv.proc.kill());

test("health and config", async () => {
  assert.equal((await fetch(srv.base + "/api/health")).status, 200);
  assert.deepEqual(await (await fetch(srv.base + "/api/config")).json(), { pinRequired: false });
});

test("serves the app shell with security headers", async () => {
  const r = await fetch(srv.base + "/");
  assert.equal(r.status, 200);
  assert.match(await r.text(), /<title>Wara2<\/title>/);
  assert.match(r.headers.get("content-security-policy"), /default-src 'self'/);
  assert.equal((await fetch(srv.base + "/some/route")).status, 200, "unknown routes fall back to the app");
  assert.equal((await fetch(srv.base + "/missing.js")).status, 404);
  assert.equal((await fetch(srv.base + "/..%2fserver.js")).status, 403);
});

test("state: newer revision wins, older gets 409 with the current state", async () => {
  let r = await fetch(srv.base + "/api/state", { method: "PUT", body: JSON.stringify({ state: game(100) }) });
  assert.equal(r.status, 200);
  r = await fetch(srv.base + "/api/state", { method: "PUT", body: JSON.stringify({ state: game(50) }) });
  assert.equal(r.status, 409);
  assert.equal((await r.json()).rev, 100);
  const live = await (await fetch(srv.base + "/api/state")).json();
  assert.equal(live.rev, 100);
  r = await fetch(srv.base + "/api/state", { method: "PUT", body: JSON.stringify({ state: { rev: 200 } }) });
  assert.equal(r.status, 400, "rejects a state without games");
});

test("state survives a restart", async () => {
  await fetch(srv.base + "/api/state", { method: "PUT", body: JSON.stringify({ state: game(300) }) });
  await new Promise((r) => setTimeout(r, 100));
  srv.proc.kill();
  await new Promise((r) => srv.proc.once("exit", r));
  const again = await startServer({ DATA_DIR: srv.dataDir });
  srv = { ...again, dataDir: srv.dataDir };
  assert.equal((await (await fetch(srv.base + "/api/state")).json()).rev, 300);
});

test("archive: add, list, delete, wipe", async () => {
  const rec = { g: "t", at: 1, teams: ["A", "B"], players: [["a", "b"], ["c", "d"]], rounds: [], w: 0 };
  assert.equal((await fetch(srv.base + "/api/archive/g123abc", { method: "PUT", body: JSON.stringify(rec) })).status, 200);
  assert.equal((await fetch(srv.base + "/api/archive/bad%20id", { method: "PUT", body: JSON.stringify(rec) })).status, 400);
  assert.equal((await fetch(srv.base + "/api/archive/g999zzz", { method: "PUT", body: JSON.stringify({ g: "x" }) })).status, 400);
  let list = await (await fetch(srv.base + "/api/archive")).json();
  assert.equal(list.length, 1);
  assert.equal(list[0].id, "g123abc");
  await fetch(srv.base + "/api/archive/g123abc", { method: "DELETE" });
  assert.equal((await (await fetch(srv.base + "/api/archive")).json()).length, 0);
  await fetch(srv.base + "/api/archive/g1", { method: "PUT", body: JSON.stringify(rec) });
  await fetch(srv.base + "/api/archive/g2abc", { method: "PUT", body: JSON.stringify(rec) });
  await fetch(srv.base + "/api/archive", { method: "DELETE" });
  assert.equal((await (await fetch(srv.base + "/api/archive")).json()).length, 0);
});

test("events: a saved game reaches another open screen", async () => {
  const ctrl = new AbortController();
  const res = await fetch(srv.base + "/api/events", { signal: ctrl.signal });
  assert.equal(res.headers.get("content-type").split(";")[0], "text/event-stream");
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  const waitFor = async (needle) => {
    const until = Date.now() + 3000;
    while (Date.now() < until && !buf.includes(needle)) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value);
    }
    return buf.includes(needle);
  };
  assert.ok(await waitFor("event: state"), "sends the current state on connect");
  buf = "";
  await fetch(srv.base + "/api/state", { method: "PUT", body: JSON.stringify({ state: game(9e12) }) });
  assert.ok(await waitFor('"rev":9000000000000'), "pushes the new state");
  ctrl.abort();
});

test("PIN: API locked without it, open with it", async () => {
  const locked = await startServer({ APP_PIN: "4321" });
  try {
    assert.deepEqual(await (await fetch(locked.base + "/api/config")).json(), { pinRequired: true });
    assert.equal((await fetch(locked.base + "/api/state")).status, 401);
    assert.equal((await fetch(locked.base + "/api/state", { headers: { "X-Pin": "0000" } })).status, 401);
    assert.equal((await fetch(locked.base + "/api/state", { headers: { "X-Pin": "4321" } })).status, 200);
    assert.equal((await fetch(locked.base + "/")).status, 200, "the app shell itself stays public");
  } finally {
    locked.proc.kill();
  }
});
