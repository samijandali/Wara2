// Scoring, stats and team balancing.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const L = vm.createContext({});
vm.runInContext(fs.readFileSync(new URL("../public/logic.js", import.meta.url), "utf8"), L);
const eq = (a, b, m) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b, m);
const S = { target: 41, mode: "tricks", opp: true, kaboot: "normal" };
const R = (b, p, bid, tr, s = S) => L.tRound({ b, p, bid, tr }, s);

test("tarneeb: made, set, and no bid entered", () => {
  eq(R(0, 1, 9, 10).d, [10, 0]);
  eq(R(0, 1, 9, 7).d, [-9, 6], "bidders lose the bid, the others score their tricks");
  eq(R(1, 0, null, 8), { b: 1, p: 0, bid: 8, tr: 8, auto: true, d: [0, 8] });
  assert.equal(R(0, 0, null, 5), null, "under 7 tricks needs the real bid");
  const r = R(1, 1, null, 8);
  eq(L.tRound(L.tEntryOf(r), S), JSON.parse(JSON.stringify(r)), "editing without changes changes nothing");
});

test("tarneeb: who wins", () => {
  const thirteen = R(0, 0, null, 13);
  assert.equal(L.tOutcome([], S), null);
  assert.equal(L.tOutcome([thirteen, thirteen, thirteen], S), null);
  eq(L.tOutcome([thirteen, thirteen, thirteen, R(0, 0, null, 7)], S), { w: 0 });
  const k = { ...S, kaboot: "wins" };
  eq(L.tOutcome([R(1, 0, 13, 13, k)], k), { w: 1 });
  assert.equal(L.tOutcome([R(1, 0, null, 13, k)], k), null, "13 tricks without bidding 13 isn't an instant win");
});

test("likha: points, editing round trip, who loses", () => {
  const e = { q: 1, qd: true, d: 1, dd: false, h: [3, 0, 10, 0] };
  const r = L.lRound(e);
  eq(r.p, [3, 36, 10, 0]);
  eq(L.lEntryOf(r), e);
  assert.equal(L.lRound({ ...e, h: [1, 0, 0, 0] }), null, "all 13 hearts have to be placed");
  eq(L.lOutcome([r, r, r], { target: 101 }), { lose: 1, win: 3 });
  eq(L.lOutcome([r, r, r], { target: 101, partners: true }), { partners: true, lose: 1, win: 0, tt: [39, 108] });
});

const T = (id, at, teams, w, rounds = []) => ({ id, g: "t", at, pids: teams, players: teams, w, rounds, final: w ? [10, 41] : [41, 10] });
const [A, B, C, D] = ["p_a", "p_b", "p_c", "p_d"];
const names = (p) => ({ p_a: "A", p_b: "B", p_c: "C", p_d: "D" })[p] || "";
const day = 864e5, t0 = new Date(2026, 11, 20, 22).getTime();

test("stats: a set only counts for the player who bid", () => {
  const st = L.computeStats([T("g1", t0, [[A, B], [C, D]], 1, [R(0, 1, 10, 7), { b: 0, bid: 8, tr: 8, d: [8, 0] }])], names);
  const by = Object.fromEntries(st.map((p) => [p.name, p]));
  assert.equal(by.B.t.set, 1);
  assert.equal(by.A.t.set, 0);
  assert.equal(by.A.t.bids, 1, "older rounds with no bidder count for both");
  assert.equal(by.B.t.bids, 2);
});

test("stats: head to head, partners and streaks", () => {
  const arch = [T("g3", t0 + 2 * day, [[A, C], [B, D]], 0), T("g1", t0, [[A, B], [C, D]], 1), T("g2", t0 + day, [[A, B], [C, D]], 0)];
  const a = L.computeStats(arch, names).find((p) => p.key === A);
  eq(a.t.vs[D], { key: D, g: 3, w: 2 });
  eq(a.t.vs[B], { key: B, g: 1, w: 1 });
  eq(a.t.partners[B], { key: B, g: 2, w: 1 });
  eq(L.streaks(a.recent), { now: 2, best: 2 }, "sorted by date, not by order saved");
  const lk = { id: "g4", g: "l", at: t0, pids: [A, B, C, D], players: [A, B, C, D], over: { lose: 1, win: 0 }, final: [10, 101, 30, 30], rounds: [] };
  const c = L.computeStats([lk], names).find((p) => p.key === C);
  eq(c.l.vs, { p_a: { key: A, g: 1, w: 0 }, p_b: { key: B, g: 1, w: 1 } }, "ties count for nobody");
});

test("fair teams: strongest plays with weakest", () => {
  const f = L.fairSplit([A, B, C, D], { p_a: 1200, p_b: 1100, p_c: 1000, p_d: 900 });
  eq(f.teams, [[A, D], [B, C]]);
  assert.equal(f.chance, 0.5);
  const r = L.ratings([T("g1", t0, [[A, B], [C, D]], 0)], "t");
  assert.ok(r[A] > 1000 && r[C] < 1000);
  assert.ok(Math.abs(r[A] + r[B] + r[C] + r[D] - 4000) < 1e-6);
});

test("a game after midnight belongs to the night before", () => {
  const late = new Date(2027, 0, 1, 1, 30).getTime();
  assert.equal(L.nightKey(late), "2026-12-31");
  assert.equal(L.monthKey(late), "2026-12");
});

test("night recap", () => {
  const rc = L.nightRecap([T("g1", t0, [[A, B], [C, D]], 0, [R(1, 1, 11, 7), R(0, 0, 13, 13)]), T("g2", t0 + 1, [[A, B], [C, D]], 0, [R(1, 0, 8, 6)])], names);
  assert.equal(rc.table[0].w, 2);
  eq(rc.pair, { names: ["A", "B"], w: 2, g: 2 });
  eq(rc.worst, { who: "D", bid: 11, tr: 7, miss: 4 });
  eq(rc.kaboot, { name: "A", n: 1 });
  assert.equal(rc.queen, null);
});
