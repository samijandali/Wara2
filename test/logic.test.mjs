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

test("ratings: first games move fast, later ones settle, and the last change is kept", () => {
  const one = L.ratingTable([T("g1", t0, [[A, B], [C, D]], 0)], "t");
  eq(one[A], { r: 1020, g: 1, last: 20 });
  eq(one[C], { r: 980, g: 1, last: -20 });
  // A and B swap wins with C and D for 20 games: nobody pulls away, and a late game moves less
  const many = Array.from({ length: 20 }, (_, i) => T("g" + i, t0 + i, [[A, B], [C, D]], i % 2));
  const last = L.ratingTable(many, "t")[A];
  assert.equal(last.g, 20);
  assert.ok(Math.abs(last.last) < 12, "a settled rating moves about half as much");
});

test("ratings: carrying a weak partner or riding a strong one is told apart", () => {
  // A wins with everyone. B only wins next to A. Same record for B and C on paper would hide that.
  const arch = [
    [[A, B], [C, D], 0], [[A, C], [B, D], 0], [[A, D], [B, C], 0], [[A, B], [C, D], 0], [[A, B], [C, D], 0], [[C, D], [B, "p_e"], 0],
  ].map(([x, y, w], i) => T("g" + i, t0 + i, [x, y], w));
  const r = L.ratings(arch, "t"), st = L.computeStats(arch, names), rate = (k) => { const p = st.find((x) => x.key === k); return p.t.w / p.t.g; };
  assert.equal(rate(B), 0.5);
  assert.ok(r[A] > r[B] + 50);
  // beating a stronger pair earns more than beating an even one
  const upset = L.ratingTable([...arch, T("z", t0 + 99, [[A, C], [B, D]], 1)], "t")[B].last;
  assert.ok(upset > 20);
});

test("ratings: tarneeb and likha are kept apart", () => {
  const lk = { id: "l1", g: "l", at: t0, pids: [A, B, C, D], players: [A, B, C, D], over: { lose: 1, win: 0 }, final: [10, 101, 30, 30], rounds: [] };
  assert.deepEqual(Object.keys(L.ratingTable([lk], "t")), []);
  const r = L.ratingTable([lk], "l");
  eq([r[A].last, r[B].last, r[C].last, r[D].last], [20, -20, 0, 0]);
});

const bids = (rounds) => L.bidding([T("g1", t0, [[A, B], [C, D]], 0, rounds)], names);
test("bidding: only rounds that name the bidder, average only from bids entered", () => {
  const b = bids([
    R(0, 0, 8, 10), R(0, 0, 9, 9), R(0, 0, 10, 7), R(0, 0, null, 11), // A: two made with a bid, one set, one with no bid
    { b: 0, bid: 9, tr: 9, d: [9, 0] }, // from before bidders were saved
    R(1, 1, 7, 5),
  ]);
  eq(b.find((x) => x.key === A), { key: A, pid: A, name: "A", n: 4, made: 3, set: 1, entered: 3, avg: 9, spare: 1, short: 3, unnamed: 1, style: null });
  const d = b.find((x) => x.key === D);
  eq([d.n, d.made, d.avg, d.spare, d.short], [1, 0, 7, null, 2]);
  eq(b.map((x) => x.key), [A, D], "people who never bid aren't listed");
});

test("bidding: too high, too safe, about right", () => {
  const rep = (n, r) => Array.from({ length: n }, () => r);
  const style = (rounds) => bids(rounds).find((x) => x.key === A).style;
  assert.equal(style([...rep(5, R(0, 0, 10, 8)), ...rep(4, R(0, 0, null, 9))]), null, "nine bids is too few to say");
  assert.equal(style([...rep(4, R(0, 0, 10, 8)), ...rep(6, R(0, 0, null, 9))]), "high");
  assert.equal(style([R(0, 0, 10, 8), ...rep(9, R(0, 0, 7, 10))]), "safe");
  assert.equal(style([...rep(2, R(0, 0, 10, 8)), ...rep(8, R(0, 0, 8, 9))]), "right");
  assert.equal(style(rep(10, R(0, 0, null, 11))), "unsure", "never set, but no bids entered to tell how much was to spare");
});

const M = (arch, k) => L.milestones(L.computeStats(arch, names).find((p) => p.key === k));
const row = (list, k) => list.find((m) => m.k === k);
test("milestones: reached on the game that got there, with the next one to go", () => {
  const arch = Array.from({ length: 12 }, (_, i) => T("g" + i, t0 + i, [[A, B], [C, D]], i === 5 ? 1 : 0));
  const m = M(arch, A);
  const wins = row(m, "wins");
  assert.equal(wins.have, 11);
  assert.equal(wins.next, 50);
  eq(wins.got.map((x) => [x.n, x.id]), [[1, "g0"], [10, "g10"]]);
  eq(row(m, "streak").got.map((x) => [x.n, x.id]), [[5, "g4"]]);
  assert.equal(row(m, "streak").have, 6, "the best run, not the current one");
  eq(row(m, "games").got.map((x) => x.id), ["g9"]);
  eq(row(m, "partners").have, 1);
  assert.equal(L.milestoneName("wins", 1), "First win");
  assert.equal(L.milestoneName("wins", 50), "50 wins");
  assert.equal(L.milestoneName("streak", 5), "5 wins in a row");
});

test("milestones: kaboots and bidding 13", () => {
  const m = M([T("g1", t0, [[A, B], [C, D]], 0, [R(0, 0, null, 13), R(0, 1, 13, 13)]), T("g2", t0 + 1, [[A, B], [C, D]], 0, [R(0, 0, 13, 13)])], A);
  eq(row(m, "kaboots").got.map((x) => [x.n, x.id]), [[1, "g1"]]);
  assert.equal(row(m, "kaboots").have, 2);
  eq(row(m, "bid13").got.map((x) => x.id), ["g2"], "the bid has to be entered, and be theirs");
});

test("milestones: the ones a game brought, for the win screen", () => {
  const arch = Array.from({ length: 5 }, (_, i) => T("g" + i, t0 + i, [[A, B], [C, D]], 0));
  eq(L.newMilestones(arch, "g4", names), [{ key: A, name: "A", labels: ["5 wins in a row"] }, { key: B, name: "B", labels: ["5 wins in a row"] }]);
  eq(L.newMilestones(arch, "g2", names), []);
});

const F = { target: 41, miss: "worth" };
const fr = (b, m = [1, 1, 1, 1], scores = [0, 0, 0, 0], s = F) => L.fRound({ b, m }, s, scores);

test("400: what bids are worth, made and missed", () => {
  eq([2, 3, 4, 5, 6, 7, 8, 9, 10, 13].map((b) => L.fWorth(b, 0)), [2, 3, 4, 10, 12, 14, 16, 27, 40, 40]);
  eq([4, 5, 6, 7].map((b) => L.fWorth(b, 30)), [4, 5, 6, 14], "fives and sixes count single from 30");
  eq(fr([5, 2, 2, 4], [0, 1, 1, 1]).d, [-10, 2, 2, 4]);
  eq(fr([5, 2, 2, 4], [0, 1, 1, 1], [0, 0, 0, 0], { ...F, miss: "bid" }).d, [-5, 2, 2, 4]);
});

test("400: bids that can't be right are refused", () => {
  assert.equal(L.fProblem({ b: [null, null, null, null], m: [1, 1, 1, 1] }, [0, 0, 0, 0]), "low", "untouched bids are 2 each");
  assert.equal(L.fProblem({ b: [5, 5, 2, 2], m: [1, 1, 1, 1] }, [0, 0, 0, 0]), "many", "14 made tricks out of 13");
  assert.equal(L.fProblem({ b: [3, 3, 3, 3], m: [0, 0, 0, 0] }, [0, 0, 0, 0]), "none");
  assert.equal(L.fProblem({ b: [3, 3, 3, 2], m: [1, 1, 1, 1] }, [0, 0, 0, 0]), null);
  assert.equal(L.fProblem({ b: [3, 3, 3, 2], m: [1, 1, 1, 1] }, [31, 0, 0, 0]), "low", "12 needed once someone has 30");
  eq(L.fBids({ b: [null, null, null, null] }, [50, 40, 30, 29]), [5, 4, 3, 2]);
});

test("400: who wins, and fixing an early round changes later ones", () => {
  const at = (a, b, c, d) => [{ b: [], m: [], d: [a, b, c, d] }];
  assert.equal(L.fOutcome(at(45, 0, 3, 3), F), null, "partner has to be above zero");
  eq(L.fOutcome(at(45, 1, 3, 3), F), { w: 0 });
  assert.equal(L.fOutcome(at(45, 1, 42, 3), F), null, "both there: on to 51");
  eq(L.fOutcome(at(45, 1, 52, 3), F), { w: 1 });
  const rounds = [fr([9, 2, 2, 2], [1, 0, 1, 1]), fr([5, 2, 2, 2])];
  eq(L.fSum(L.fReplay(rounds)), [37, 0, 4, 4]);
  const later = [{ ...rounds[0], b: [10, 2, 2, 2] }, rounds[1]];
  eq(L.fReplay(later)[1].d, [5, 2, 2, 2], "at 40 a five is worth 5");
});

const X = (o) => L.xRound({ ...L.xBlank(), k: 0, ...o });
test("trix: every contract", () => {
  eq(X({ c: "k", kt: 2 }).p, [0, 0, -75, 0]);
  eq(X({ c: "k", kt: 2, kb: 1 }).p, [0, 75, -150, 0]);
  eq(X({ c: "k", kt: 2, kb: 2 }).p, [0, 0, -75, 0], "taking your own doubled king");
  eq(X({ c: "q", qt: [0, 0, 1, 3], qb: [null, 2, null, null] }).p, [-75, -25, 25, -25]);
  eq(X({ c: "d", n: [13, 0, 0, 0] }).p, [-130, 0, 0, 0]);
  eq(X({ c: "t", n: [4, 4, 5, 0] }).p, [-60, -60, -75, 0]);
  eq(X({ c: "x", o: [3, 1, 0, 2] }).p, [100, 150, 50, 200]);
  for (const bad of [{ c: "k" }, { c: "q", qt: [0, 0, 1, null] }, { c: "k", kt: 1, kb: -1 }, { c: "d", n: [1, 0, 0, 0] }, { c: "x", o: [1, 2] }, { c: null }]) assert.equal(X(bad), null);
  const r = X({ c: "q", qt: [0, 0, 1, 3], qb: [null, 2, null, null] });
  eq(L.xRound(L.xEntryOf(r)), JSON.parse(JSON.stringify(r)), "editing without changes changes nothing");
});

test("trix: kingdoms pass on, a deleted round comes back, highest wins", () => {
  const full = (k) => [X({ k, c: "k", kt: 0 }), X({ k, c: "q", qt: [0, 0, 0, 0] }), X({ k, c: "d", n: [13, 0, 0, 0] }), X({ k, c: "t", n: [13, 0, 0, 0] }), X({ k, c: "x", o: [1, 2, 3, 0] })];
  const all = [2, 3, 0, 1].flatMap(full);
  eq(L.xNext([]), { k: null, left: ["k", "q", "d", "t", "x"] });
  eq(L.xNext(all.slice(0, 2)), { k: 2, left: ["d", "t", "x"] });
  assert.equal(L.xNext(all.slice(0, 5)).k, 3);
  eq(L.xNext(all.slice(0, 8).filter((_, i) => i !== 1)), { k: 2, left: ["q"] });
  assert.equal(L.xSum(all).reduce((a, b) => a + b), 0, "a full game adds up to zero");
  assert.equal(L.xOutcome(all.slice(1), {}), null);
  eq(L.xOutcome(all, {}), { win: [1], lose: [0] });
  eq(L.xOutcome(all, { partners: true }).win, [1, 3]);
});

test("stats, fair teams and the recap count 400 and trix", () => {
  const f = { id: "g5", g: "f", at: t0, pids: [[A, B], [C, D]], players: [["A", "B"], ["C", "D"]], w: 0, final: [41, 3, 8, 9], rounds: [fr([5, 2, 2, 2], [1, 0, 1, 1])] };
  const x = { id: "g6", g: "x", at: t0 + 1, pids: [A, B, C, D], players: ["A", "B", "C", "D"], over: { win: [0], lose: [3] }, final: [300, 50, 50, -400], rounds: [X({ c: "k", kt: 3 }), X({ c: "x", o: [0, 1, 2, 3] })] };
  const by = Object.fromEntries(L.computeStats([f, x], names).map((p) => [p.name, p]));
  eq(L.played(by.A), { g: 2, w: 2 });
  eq([by.B.f.bids, by.B.f.made, by.A.f.best], [1, 0, 5]);
  eq([by.D.x.k, by.A.x.first, by.D.x.lo], [1, 1, 1]);
  assert.ok(L.ratings([x], "x")[A] > 1000 && L.ratings([f], "f")[C] < 1000);
  const rc = L.nightRecap([f, x], names);
  assert.equal(rc.table[0].name, "A");
  eq(rc.pair.names, ["A", "B"]);
});
