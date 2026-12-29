// Game nights and tournaments: rotation, brackets, round robins.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const L = vm.createContext({});
for (const f of ["logic.js", "event-logic.js"]) vm.runInContext(fs.readFileSync(new URL("../public/" + f, import.meta.url), "utf8"), L);
const eq = (a, b, m) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b, m);
const P = (n) => Array.from({ length: n }, (_, i) => "p_" + i);
const t0 = new Date(2026, 11, 20, 20).getTime(), min = 60e3;
const T = (at, teams, w = 0, extra = {}) => ({ id: "g" + at, g: "t", at, pids: teams, players: teams, w, rounds: [], final: w ? [10, 41] : [41, 10], ...extra });

test("night: everyone plays about the same, nobody sits twice in a row in a small group", () => {
  for (let n = 4; n <= 11; n++) {
    const here = P(n).map((id) => ({ id, at: t0 })), games = [], count = {}, sat = {};
    for (let k = 0; k < 40; k++) {
      const { teams, out } = L.nightNext(here, games, [], {}, "n1");
      assert.equal(new Set([...teams.flat(), ...out]).size, n);
      teams.flat().forEach((id) => { count[id] = (count[id] || 0) + 1; sat[id] = 0; });
      out.forEach((id) => { sat[id] = (sat[id] || 0) + 1; assert.ok(sat[id] <= Math.ceil((n - 4) / 4), `${n} people: ${id} sat ${sat[id]} in a row`); });
      games.push(T(t0 + (k + 1) * min, JSON.parse(JSON.stringify(teams))));
    }
    const c = Object.values(count);
    assert.ok(Math.max(...c) - Math.min(...c) <= 2, `${n} people: ${c}`);
  }
});

test("night: partners change, late arrivals go in, busy people are left alone", () => {
  const here = P(4).map((id) => ({ id, at: t0 })), games = [], pairs = new Set();
  for (let k = 0; k < 3; k++) {
    const n = L.nightNext(here, games, [], { p_0: 1300 }, "x");
    n.teams.forEach((t) => pairs.add(L.pairKey(t)));
    games.push(T(t0 + (k + 1) * min, n.teams));
  }
  assert.equal(pairs.size, 6, "three games, six different pairs");
  const late = [...here, { id: "p_9", at: t0 + 10 * min }];
  assert.ok(L.nightNext(late, games, [], {}, "x").teams.flat().includes("p_9"));
  assert.equal(L.nightNext(late, games, ["p_0", "p_1"], {}, "x"), null);
  eq(L.nightNext(late, games, [], {}, "x"), JSON.parse(JSON.stringify(L.nightNext(late, games, [], {}, "x"))), "every screen gets the same answer");
});

test("night: closes at 6 in the morning and only counts its own games", () => {
  const n = { id: "n", at: t0, end: null, here: [] };
  assert.equal(L.nightOn(n, t0 + 9 * 60 * min), true);
  assert.equal(L.nightOn(n, t0 + 11 * 60 * min), false);
  assert.equal(L.nightOn({ ...n, end: t0 + 1 }, t0 + 2), false);
  assert.equal(L.nightGames(n, [T(t0 - 1, [[], []]), T(t0 + 1, [[], []]), T(t0 + 864e5, [[], []])]).length, 1);
});

const cup = (kind, n) => ({ id: "c1", at: t0, g: "tarneeb", kind, s: {}, walk: {}, teams: Array.from({ length: n }, (_, i) => ({ n: "T" + i, p: [`p_${i}a`, `p_${i}b`] })) });
const play = (c, m, w, at, id = c.id) => T(at, [c.teams[m.b].p.slice().reverse(), c.teams[m.a].p], w === m.b ? 0 : 1, { cup: { id, m: m.id } });
const open = (b) => b.rounds.flatMap((r) => r.matches).filter((m) => m.w == null && m.a != null && m.b != null);

test("knockout: every size from 3 to 16 finishes in one game fewer than teams", () => {
  for (let n = 3; n <= 16; n++) {
    const c = cup("ko", n), arch = [];
    for (let b; (b = L.cupBoard(c, arch)).champ == null; ) {
      const m = open(b)[0];
      assert.ok(m, `${n} teams: always something to play`);
      arch.push(play(c, m, Math.max(m.a, m.b), t0 + arch.length));
    }
    assert.equal(arch.length, L.matchCount("ko", n));
    assert.equal(L.cupBoard(c, arch).champ, n - 1);
  }
});

test("round robin: everyone meets once, nobody plays twice in a round", () => {
  for (let n = 3; n <= 8; n++) {
    const met = new Set();
    for (const r of L.rrRounds(n)) {
      assert.equal(new Set(r.flat()).size, r.length * 2);
      r.forEach((m) => met.add(L.pairKey(m.map(String))));
    }
    assert.equal(met.size, L.matchCount("rr", n));
  }
  const c = cup("rr", 3), arch = [];
  for (let b; (b = L.cupBoard(c, arch)).champ == null; ) { const m = open(b)[0]; arch.push(play(c, m, Math.min(m.a, m.b), t0 + arch.length)); }
  const b = L.cupBoard(c, arch);
  eq(b.table, [{ i: 0, g: 2, w: 2, diff: 62 }, { i: 1, g: 2, w: 1, diff: 0 }, { i: 2, g: 2, w: 0, diff: -62 }]);
  assert.equal(b.champ, 0);
});

test("tournament: walkovers, replays, corrections and other people's games", () => {
  const c = cup("ko", 4), semi = L.cupBoard(c, []).rounds[0].matches[0];
  const board = (arch, walk = {}) => L.cupBoard({ ...c, walk }, arch);
  assert.equal(board([], { [semi.id]: semi.b }).rounds[1].matches[0].a, semi.b, "walkover moves them on");
  const first = play(c, semi, semi.a, t0 + 1), again = play(c, semi, semi.b, t0 + 2);
  assert.equal(board([again, first]).rounds[0].matches[0].w, semi.a, "the first finished game counts");
  assert.equal(board([first], { [semi.id]: semi.b }).rounds[0].matches[0].w, semi.a, "a played game beats a walkover");
  assert.equal(board([play(c, semi, semi.a, t0, "other")]).rounds[0].matches[0].w, null, "another tournament");
  const final = play(c, { id: "r2m1", a: semi.a, b: board([]).rounds[0].matches[1].a }, semi.a, t0 + 9);
  const other = board([]).rounds[0].matches[1];
  assert.equal(board([first, play(c, other, other.a, t0 + 3), final]).champ, semi.a);
  assert.equal(board([again, play(c, other, other.a, t0 + 3), final]).champ, null, "a corrected semi-final reopens the final");
});

test("tournament: Likha partners sit across from each other", () => {
  const c = { ...cup("ko", 4), g: "likha" }, m = L.cupBoard(c, []).rounds[0].matches[0], [a, b] = [c.teams[m.a].p, c.teams[m.b].p];
  const g = { id: "g", g: "l", at: t0, cup: { id: "c1", m: m.id }, pids: [a[0], b[0], a[1], b[1]], players: [], rounds: [], over: { partners: true, win: 1, lose: 0 }, final: [60, 10, 50, 20] };
  const r = L.cupBoard(c, [g]).rounds[0].matches[0];
  assert.equal(r.w, m.b);
  eq(r.score, [110, 30]);
});

test("sides: 400 and Trix partners count in tournaments, a Trix draw is played again", () => {
  const f = { g: "f", at: t0, pids: [["p_a", "p_b"], ["p_c", "p_d"]], players: [["a", "b"], ["c", "d"]], w: 0, final: [41, 1, 30, 20] };
  eq(L.sidesOf(f), { teams: [["p_a", "p_b"], ["p_c", "p_d"]], w: 0, score: [42, 50], margin: -8 });
  const x = (win, final) => ({ g: "x", at: t0, pids: ["p_a", "p_b", "p_c", "p_d"], players: ["a", "b", "c", "d"], final, over: { partners: true, win, lose: [] } });
  eq(L.sidesOf(x([1, 3], [-100, 50, 0, 50])), { teams: [["p_a", "p_c"], ["p_b", "p_d"]], w: 1, score: [-100, 100], margin: 200 });
  assert.equal(L.sidesOf(x([], [0, 0, 0, 0])), null);
});
