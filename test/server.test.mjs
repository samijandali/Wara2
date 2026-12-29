// Starts the real server on a free port with a temp data folder and checks it.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const PASSWORD = "correct horse battery";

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
  const dataDir = env.DATA_DIR || fs.mkdtempSync(path.join(os.tmpdir(), "wara2-"));
  const proc = spawn(process.execPath, ["server.js"], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", DATA_DIR: dataDir, APP_PASSWORD: PASSWORD, ...env },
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

async function login(base, password = PASSWORD) {
  const r = await fetch(base + "/login", {
    method: "POST",
    redirect: "manual",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ password }),
  });
  const cookie = (r.headers.get("set-cookie") || "").split(";")[0];
  return { status: r.status, cookie };
}

const game = (rev) => ({ rev, game: "tarneeb", t: { rounds: [] }, l: { rounds: [] } });

let srv, cookie, call;
before(async () => {
  srv = await startServer({ SEED_PLAYERS: "Sami, David,Elie ,sami" });
  cookie = (await login(srv.base)).cookie;
  call = (p, opts = {}) => fetch(srv.base + p, { ...opts, headers: { Cookie: cookie, ...(opts.headers || {}) } });
});
after(() => srv.proc.kill());

test("everything but health, icons and the manifest needs a sign-in", async () => {
  assert.equal((await fetch(srv.base + "/api/health")).status, 200);
  const { version } = await (await fetch(srv.base + "/api/health")).json();
  const shown = fs.readFileSync(path.join(ROOT, "public/app.js"), "utf8").match(/const VERSION="([^"]+)"/)[1];
  assert.equal(version, shown, "package.json and the version under More should match");
  assert.equal((await fetch(srv.base + "/api/state")).status, 401);
  assert.equal((await fetch(srv.base + "/app.js")).status, 401);
  const page = await fetch(srv.base + "/", { redirect: "manual" });
  assert.equal(page.status, 303);
  assert.equal(page.headers.get("location"), "/login");
  assert.equal((await fetch(srv.base + "/manifest.webmanifest")).status, 200);
  assert.equal((await fetch(srv.base + "/icons/icon-192.png")).status, 200);
  assert.match(await (await fetch(srv.base + "/login")).text(), /type="password"/);
});

test("wrong password is refused, right one gives an HttpOnly session cookie", async () => {
  const bad = await login(srv.base, "nope");
  assert.equal(bad.status, 401);
  assert.equal(bad.cookie, "");
  const r = await fetch(srv.base + "/login", {
    method: "POST",
    redirect: "manual",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Forwarded-Proto": "https" },
    body: new URLSearchParams({ password: PASSWORD }),
  });
  assert.equal(r.status, 303);
  const set = r.headers.get("set-cookie");
  assert.match(set, /HttpOnly/);
  assert.match(set, /SameSite=Lax/);
  assert.match(set, /Secure/, "Secure flag behind HTTPS");
  const forged = cookie.replace(/.$/, (c) => (c === "A" ? "B" : "A"));
  assert.equal((await fetch(srv.base + "/api/state", { headers: { Cookie: forged } })).status, 401);
});

test("signed in: app shell and security headers", async () => {
  const r = await call("/");
  assert.equal(r.status, 200);
  assert.match(await r.text(), /<title>Wara2<\/title>/);
  assert.match(r.headers.get("content-security-policy"), /default-src 'self'/);
  assert.equal((await call("/some/route")).status, 200, "unknown routes fall back to the app");
  assert.equal((await call("/missing.js")).status, 404);
  assert.equal((await call("/..%2fserver.js")).status, 403);
});

test("players: seeded once, add, dedupe, rename, hide", async () => {
  let list = await (await call("/api/players")).json();
  assert.deepEqual(list.map((p) => p.name), ["Sami", "David", "Elie"], "seed list without the duplicate");
  const add = await call("/api/players", { method: "POST", body: JSON.stringify({ name: "  Rami  " }) });
  assert.equal(add.status, 201);
  const rami = await add.json();
  assert.match(rami.id, /^p_/);
  const again = await (await call("/api/players", { method: "POST", body: JSON.stringify({ name: "rami" }) })).json();
  assert.equal(again.id, rami.id, "same name in other case is the same person");
  const clash = await call(`/api/players/${rami.id}`, { method: "PATCH", body: JSON.stringify({ name: "sami" }) });
  assert.equal(clash.status, 409);
  const ren = await (await call(`/api/players/${rami.id}`, { method: "PATCH", body: JSON.stringify({ name: "Rami K" }) })).json();
  assert.equal(ren.name, "Rami K");
  const hid = await (await call(`/api/players/${rami.id}`, { method: "PATCH", body: JSON.stringify({ hidden: true }) })).json();
  assert.equal(hid.hidden, true);
  list = await (await call("/api/players")).json();
  assert.equal(list.length, 4, "hidden players stay on the list for stats");
});

test("writes from another site are blocked", async () => {
  const r = await call("/api/players", { method: "POST", headers: { Origin: "https://evil.example" }, body: JSON.stringify({ name: "X" }) });
  assert.equal(r.status, 403);
});

test("state: newer revision wins, older gets 409 with the current state", async () => {
  let r = await call("/api/state", { method: "PUT", body: JSON.stringify({ state: game(100) }) });
  assert.equal(r.status, 200);
  r = await call("/api/state", { method: "PUT", body: JSON.stringify({ state: game(50) }) });
  assert.equal(r.status, 409);
  assert.equal((await r.json()).rev, 100);
  r = await call("/api/state", { method: "PUT", body: JSON.stringify({ state: { rev: 200 } }) });
  assert.equal(r.status, 400, "rejects a state without games");
});

test("data and sessions survive a restart", async () => {
  await call("/api/state", { method: "PUT", body: JSON.stringify({ state: game(300) }) });
  await new Promise((r) => setTimeout(r, 100));
  srv.proc.kill();
  await new Promise((r) => srv.proc.once("exit", r));
  srv = await startServer({ DATA_DIR: srv.dataDir });
  assert.equal((await (await call("/api/state")).json()).rev, 300, "same cookie still works");
  assert.equal((await (await call("/api/players")).json()).length, 4, "players kept, not re-seeded");
});

test("several tables: separate games, old address is Table 1, closing moves people out", async () => {
  const made = await call("/api/tables", { method: "POST", body: "{}" });
  assert.equal(made.status, 201);
  const { id, name } = await made.json();
  assert.equal(name, "Table 2");
  const st = { ...game(5), t: { rounds: [{}], players: [["p_a", "p_b"], ["p_c", "p_d"]] } };
  assert.equal((await call(`/api/tables/${id}/state`, { method: "PUT", body: JSON.stringify({ state: st }) })).status, 200);
  assert.equal((await (await call("/api/state")).json()).rev, 300, "Table 1 is untouched");
  assert.equal((await (await call("/api/tables/main/state")).json()).rev, 300);
  const sum = (await (await call("/api/tables")).json()).find((x) => x.id === id);
  assert.equal(sum.active, true);
  assert.deepEqual(sum.players, ["p_a", "p_b", "p_c", "p_d"]);
  assert.equal((await call("/api/tables/main", { method: "DELETE" })).status, 400);
  assert.equal((await call(`/api/tables/${id}`, { method: "DELETE" })).status, 200);
  assert.equal((await call(`/api/tables/${id}/state`)).status, 404);
  assert.equal((await call("/api/tables/__proto__/state")).status, 404);
  assert.match(await (await call(`/api/events?table=${id}`)).text(), /event: gone/);
});

test("a game saved by the single-table version becomes Table 1", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wara2-old-"));
  fs.writeFileSync(path.join(dir, "state.json"), JSON.stringify({ rev: 77, state: game(77) }));
  const s2 = await startServer({ DATA_DIR: dir });
  try {
    const c = (await login(s2.base)).cookie;
    assert.equal((await (await fetch(s2.base + "/api/tables/main/state", { headers: { Cookie: c } })).json()).rev, 77);
  } finally {
    s2.proc.kill();
  }
});

test("sign-in goes back to the scanned table, never to another site", async () => {
  const r = await fetch(srv.base + "/?t=tabc", { redirect: "manual" });
  assert.equal(r.headers.get("location"), "/login?next=" + encodeURIComponent("/?t=tabc"));
  const go = async (next) => {
    const x = await fetch(srv.base + "/login", { method: "POST", redirect: "manual", body: new URLSearchParams({ password: PASSWORD, next }) });
    return x.headers.get("location");
  };
  assert.equal(await go("/?t=tabc"), "/?t=tabc");
  for (const bad of ["https://evil.example", "//evil.example", "/\\evil.example", "/\t/evil.example", "javascript:alert(1)", "/.//evil.example"]) {
    assert.match(await go(bad), /^\/(?!\/)/, bad);
    assert.equal(new URL(await go(bad), srv.base).host, new URL(srv.base).host, bad);
  }
});

test("changing the password signs everyone out", async () => {
  const other = await startServer({ DATA_DIR: srv.dataDir, APP_PASSWORD: "new password" });
  try {
    assert.equal((await fetch(other.base + "/api/state", { headers: { Cookie: cookie } })).status, 401);
  } finally {
    other.proc.kill();
  }
});

test("archive: add, list, delete, wipe", async () => {
  const rec = { g: "t", at: 1, teams: ["A", "B"], pids: [["p_a", "p_b"], ["p_c", "p_d"]], players: [["a", "b"], ["c", "d"]], rounds: [], w: 0 };
  assert.equal((await call("/api/archive/g123abc", { method: "PUT", body: JSON.stringify(rec) })).status, 200);
  assert.equal((await call("/api/archive/bad%20id", { method: "PUT", body: JSON.stringify(rec) })).status, 400);
  assert.equal((await call("/api/archive/g999zzz", { method: "PUT", body: JSON.stringify({ g: "z" }) })).status, 400);
  for (const g of ["f", "x"]) assert.equal((await call("/api/archive/gnew" + g, { method: "PUT", body: JSON.stringify({ g, rounds: [] }) })).status, 200, "400 and Trix games are kept");
  for (const g of ["f", "x"]) await call("/api/archive/gnew" + g, { method: "DELETE" });
  const list = await (await call("/api/archive")).json();
  assert.equal(list.length, 1);
  assert.deepEqual(list[0].pids, rec.pids);
  await call("/api/archive/g123abc", { method: "DELETE" });
  assert.equal((await (await call("/api/archive")).json()).length, 0);
  await call("/api/archive/g1x", { method: "PUT", body: JSON.stringify(rec) });
  await call("/api/archive", { method: "DELETE" });
  assert.equal((await (await call("/api/archive")).json()).length, 0);
});

test("game night and tournaments: saved, shared, and never overwritten by an older copy", async () => {
  assert.equal((await fetch(srv.base + "/api/events-state")).status, 401);
  const put = (key, base, data) => call(`/api/events-state/${key}`, { method: "PUT", body: JSON.stringify({ base, data }) });
  assert.equal((await put("night", 0, { id: "n1" })).status, 200);
  const late = await put("night", 0, { id: "n2" });
  assert.equal(late.status, 409);
  assert.deepEqual(await late.json(), { rev: 1, data: { id: "n1" } });
  assert.equal((await put("cups", 0, { list: [] })).status, 200, "tournaments have their own revision");
  assert.equal((await put("cups", 1, "x")).status, 400);
  assert.equal((await put("other", 0, {})).status, 404);
  assert.match(fs.readFileSync(path.join(srv.dataDir, "events.json"), "utf8"), /"n1"/);
  const st = { ...game(9e12 - 1), dealtAt: Date.now(), cup: { id: "c1", m: "r1m1" } };
  await call("/api/state", { method: "PUT", body: JSON.stringify({ state: st }) });
  assert.deepEqual((await (await call("/api/tables")).json())[0].cup, { id: "c1", m: "r1m1" }, "other screens can see which match is on");
});

test("events: players, state and who's online reach other screens", async () => {
  const ctrl = new AbortController();
  const res = await call("/api/events?me=p_test1", { signal: ctrl.signal });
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
  assert.ok(await waitFor("event: players"), "sends the player list on connect");
  assert.ok(await waitFor('"ids":["p_test1"]'), "says who's online");
  buf = "";
  await call("/api/state", { method: "PUT", body: JSON.stringify({ state: game(9e12) }) });
  assert.ok(await waitFor('"rev":9000000000000'), "pushes the new state");
  ctrl.abort();
  assert.equal((await fetch(srv.base + "/api/events")).status, 401, "no events without a sign-in");
});

test("login is rate limited", async () => {
  const s2 = await startServer();
  try {
    for (let i = 0; i < 10; i++) await login(s2.base, "wrong" + i);
    assert.equal((await login(s2.base, PASSWORD)).status, 429, "even the right password waits after 10 misses");
  } finally {
    s2.proc.kill();
  }
});

test("malformed requests get an answer and don't stop the server", async () => {
  const { hostname, port } = new URL(srv.base);
  const raw = await new Promise((resolve, reject) => {
    let out = "";
    const s = net.connect(Number(port), hostname, () => s.write("GET // HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n"));
    s.on("data", (c) => (out += c)).on("end", () => resolve(out)).on("error", reject);
  });
  assert.match(raw, /^HTTP\/1\.1 400 /);
  assert.equal((await fetch(srv.base + "/icons/%E0%A4%A")).status, 400);
  assert.equal((await fetch(srv.base + "/api/health")).status, 200);
});

test("a cookie from another site on the domain doesn't block signing in", async () => {
  assert.equal((await fetch(srv.base + "/login", { headers: { Cookie: "other=100%" } })).status, 200);
  assert.equal((await fetch(srv.base + "/api/players", { headers: { Cookie: "other=100%; " + cookie } })).status, 200);
});

test("a data file that can't be read is set aside, not overwritten", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wara2-bad-"));
  fs.writeFileSync(path.join(dir, "archive.json"), '{"g1":{"g":"t"');
  const s = await startServer({ DATA_DIR: dir });
  try {
    const { cookie } = await login(s.base);
    const r = await fetch(s.base + "/api/archive/g2", { method: "PUT", headers: { Cookie: cookie }, body: JSON.stringify({ g: "t", at: 1 }) });
    assert.equal(r.status, 200);
    const kept = fs.readdirSync(dir).filter((f) => f.startsWith("archive.json.unreadable"));
    assert.equal(kept.length, 1);
    assert.equal(fs.readFileSync(path.join(dir, kept[0]), "utf8"), '{"g1":{"g":"t"');
  } finally {
    s.proc.kill();
  }
});
