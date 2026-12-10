// Is the planner's answer really the best one? Small problems are solved twice:
// by intel/plan.js, and by trying every possible policy here. The search shares
// no code with the planner and keeps its own account of minutes and visits.
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../engine.js');
const St = require('../intel/state.js');
const Sim = require('../intel/simulate.js');
const Fan = require('../intel/fan.js');
const Plan = require('../intel/plan.js');
const { replay, chaseState, overEnd, FINAL_2024, FINAL_2019 } = require('./helpers.js');
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b} ± ${tol}, got ${a}`);

/* A made-up match of a few overs, each `length` minutes. Every over starts in
   one of two conditions, with its own reward, and moves at random to the next. */
const SLOTS = Sim.SLOTS;
function problem(rng, overs, length, first) {
  const X = 2;
  const from = first == null ? SLOTS - overs : first;
  const zero = (n) => new Float64Array(n);
  const ch = { X, fav: false, from, chaseOn: from >= 20, lastSlot: 39, n: zero(SLOTS * X), reward: zero(SLOTS * X), minutes: zero(SLOTS * X), val: zero(SLOTS * X), bonus: zero(SLOTS * X), go: zero(SLOTS * X * (X + 1)), jump: zero(SLOTS * X * (X + 1)) };
  const list = [];
  for (let k = 0; k < overs; k++) {
    const s = from + k;
    const over = { s, r: [], go: [], end: [] };
    for (let x = 0; x < X; x++) {
      const c = s * X + x;
      const r = -1 + 6 * rng();
      const stop = k === overs - 1 ? 1 : 0.15 * rng();
      const p = rng();
      ch.n[c] = 10; ch.minutes[c] = length; ch.reward[c] = r;
      ch.go[c * (X + 1)] = (1 - stop) * p;
      ch.go[c * (X + 1) + 1] = (1 - stop) * (1 - p);
      ch.go[c * (X + 1) + 2] = stop;
      over.r.push(r); over.go.push([(1 - stop) * p, (1 - stop) * (1 - p)]);
    }
    list.push(over);
  }
  return { ch, list, length };
}

/* Every policy: a yes or no for every situation the fan could be in, including
   how they got there. Returns the best expected reward over those that keep the
   rules: minutes, call-backs, and no visit left before its time. */
function bestByTrying(p, o) {
  // the tree of histories: one node per over and path of conditions
  const nodes = [];
  const grow = (k, x, prob) => {
    const id = nodes.length;
    const node = { k, x, kids: [] };
    nodes.push(node);
    if (k + 1 < p.list.length) for (let y = 0; y < 2; y++) node.kids.push({ p: p.list[k].go[x][y], to: grow(k + 1, y, prob) });
    return id;
  };
  grow(0, o.x, 1);
  assert.ok(nodes.length <= 15, 'small enough to try everything');
  let best = -Infinity;
  for (let policy = 0; policy < 2 ** nodes.length; policy++) {
    const walk = (id, left, pings, visit) => { // visit: minutes into this one, or null when away
      const n = nodes[id];
      const over = p.list[n.k];
      const onward = (l, q, v) => { let sum = 0; for (const kid of n.kids) { const crosses = p.list[n.k + 1].s === 20; sum += kid.p * walk(kid.to, l, q, crosses ? null : v); } return sum; };
      if (!((policy >> id) & 1)) {
        if (visit != null && visit < o.minSession - 1e-9 && left > 1e-9) return -Infinity; // left too soon
        return onward(left, pings, null);
      }
      if (left <= 1e-9) return -Infinity;
      let gain = 0;
      if (visit == null) { if (pings <= 0) return -Infinity; pings--; gain -= Plan.pingCost(o.patience); visit = 0; }
      const m = Math.min(left, p.length);
      gain += (m / p.length) * over.r[n.x];
      return gain + onward(left - m, pings, left - m > 1e-9 ? visit + m : null);
    };
    const v = walk(0, o.budget, o.pings, o.watching ? o.minSession : null);
    if (v > best) best = v;
  }
  return best;
}

test('the planner finds the same best value as trying every policy', () => {
  const rng = E.rngFrom(11);
  let cases = 0;
  for (let t = 0; t < 120; t++) {
    const overs = 2 + (t % 3);
    const length = 4.1;
    const p = problem(rng, overs, length);
    const x = t % 2;
    const o = { budget: length * (1 + Math.floor(rng() * overs)), pings: Math.floor(rng() * 3), watching: rng() < 0.4, minSession: rng() < 0.5 ? length : 2 * length, patience: rng(), x };
    // minutes left always fall on the grid here, so nothing is lost between its points
    const q = Plan.solve(p.ch, Object.assign({}, Plan.DEFAULTS, o, { delay: 0, grid: Math.round(o.budget / length) }));
    const got = q.V[q.ix(p.ch.from, x, q.G, q.Kp, o.watching ? 1 : 0)];
    near(got, Math.max(bestByTrying(p, o)), 1e-9, `case ${t} ${JSON.stringify(o)}`);
    cases++;
  }
  assert.equal(cases, 120);
});

test('the same holds across the innings break, where a visit has to end', () => {
  const rng = E.rngFrom(12);
  for (let t = 0; t < 60; t++) {
    const p = problem(rng, 4, 4.1, 18); // two overs, the break, two overs
    const o = { budget: 4.1 * (1 + (t % 4)), pings: t % 3, watching: t % 2 === 0, minSession: t % 5 ? 4.1 : 8.2, patience: 0.5, x: 0 };
    const q = Plan.solve(p.ch, Object.assign({}, Plan.DEFAULTS, o, { delay: 0, grid: Math.round(o.budget / 4.1) }));
    near(q.V[q.ix(18, 0, q.G, q.Kp, o.watching ? 1 : 0)], bestByTrying(p, o), 1e-9, `case ${t}`);
  }
});

/* Overs that are long or short. Here every choice is tried at every point of the
   match as it unfolds, knowing the minutes that are really left; visits are
   counted in overs, as the planner counts them. */
function bestAsItUnfolds(p, o) {
  const { short, long } = o;
  const from = (k, x, left, pings, visit) => { // visit: overs still owed, or null when away
    if (k >= p.list.length) return 0;
    const over = p.list[k];
    const onward = (l, q, v) => { let sum = 0; if (k + 1 < p.list.length) for (let y = 0; y < 2; y++) sum += over.go[x][y] * from(k + 1, y, l, q, p.list[k + 1].s === 20 ? null : v); return sum; };
    const options = [];
    if (!visit || left <= 1e-9) options.push(onward(left, pings, null));
    if (left > 1e-9 && (visit != null || pings > 0)) {
      let v = visit == null ? -Plan.pingCost(o.patience) : 0;
      const q = visit == null ? pings - 1 : pings;
      const owed = visit == null ? o.need - 1 : Math.max(0, visit - 1);
      for (const length of [short, long]) { const m = Math.min(left, length); v += 0.5 * ((m / length) * over.r[x] + onward(left - m, q, m < length || left - m <= 1e-9 ? null : owed)); }
      options.push(v);
    }
    return Math.max(...options);
  };
  return from(0, o.x, o.budget, o.pings, o.watching ? 0 : null);
}

test('with overs that are long or short, it still finds the best there is', () => {
  const rng = E.rngFrom(13);
  let differs = 0;
  for (let t = 0; t < 120; t++) {
    const p = problem(rng, 3 + (t % 3), 4, t % 4 === 3 ? 18 : null);
    for (let c = 0; c < p.ch.minutes.length; c++) if (p.ch.minutes[c]) { (p.ch.minutes2 || (p.ch.minutes2 = new Float64Array(p.ch.minutes.length)))[c] = 17; } // 3 or 5 minutes: mean 4, mean square 17
    const o = { budget: 2 + Math.floor(rng() * 14), pings: Math.floor(rng() * 3), watching: rng() < 0.4, need: 1 + (t % 2), patience: rng(), x: t % 2, short: 3, long: 5 };
    const solve = (how) => { const q = Plan.solve(p.ch, Object.assign({}, Plan.DEFAULTS, { budget: o.budget, pings: o.pings, patience: o.patience, minSession: o.need === 1 ? 4 : 8, delay: 0, grid: o.budget, vary: true }, how)); assert.equal(q.unit, 1); return q.V[q.ix(p.ch.from, o.x, q.G, q.Kp, o.watching ? 1 : 0)]; };
    near(solve(), bestAsItUnfolds(p, o), 1e-9, `case ${t} ${JSON.stringify(o)}`);
    if (Math.abs(solve({ vary: false }) - solve()) > 0.01) differs++;
  }
  assert.ok(differs > 60, `the length of an over matters in ${differs} of 120`);
});

test('the last ball comes when it comes, not at the end of an average over', () => {
  // Half the futures stop after a minute with nothing to see. The other half go to the fifth minute and a close finish.
  const p = problem(E.rngFrom(3), 1, 3);
  const c = 39 * 2;
  Object.assign(p.ch, { minutes2: new Float64Array(80), endAt: new Float64Array(80), endAt2: new Float64Array(80) });
  for (const k of [c, c + 1]) { p.ch.reward[k] = 0; p.ch.minutes2[k] = 13; p.ch.bonus[k] = 4; p.ch.endAt[k] = 20; p.ch.endAt2[k] = 100; }
  const worth = (budget, how) => { const q = Plan.solve(p.ch, Object.assign({}, Plan.DEFAULTS, { budget, delay: 0, ending: 1, grid: 20, timed: true }, how)); return q.V[q.ix(39, 0, q.G, q.Kp, 1)]; };
  near(worth(4), 0, 1e-9, 'four minutes are not enough for a fifth');
  near(worth(6), 4, 1e-9, 'six are');
  near(worth(4, { timed: false }), 4, 1e-9, 'the average over would have said so too soon');
  // Someone called now is a minute late, so five minutes of viewing cover the last ball with a minute over.
  const q = Plan.solve(p.ch, Object.assign({}, Plan.DEFAULTS, { budget: 5, delay: 1, ending: 1, grid: 20, pings: 1, timed: true }));
  near(q.Qa[q.ix(39, 0, q.G, 1, 0)], 4 - q.ping, 1e-9, 'called back');
});

test('someone watching is not sent away with a ball to go', () => {
  // 3 needed off the last ball, and half a minute over what it takes
  const b = Sim.run(chaseState({ total: 157, wkts: 6, legal: 119 }), { runs: 300 });
  for (const budget of [0.95, 0.7, 0.6]) assert.equal(Plan.decide(b, Fan.create(), { budget, watching: true }).action, 'WATCH_NOW', `${budget} minutes`);
  assert.equal(Plan.decide(b, Fan.create(), { budget: 0.7, watching: false }).why, 'budget'); // but nobody is called back for it
  assert.equal(Plan.decide(b, Fan.create(), { budget: 0, watching: true }).why, 'budget');
});

const chains = () => {
  const out = [];
  for (const id of [FINAL_2024, FINAL_2019]) { const m = replay(id); for (const i of [30, 100, overEnd(m, 2, 6), overEnd(m, 2, 12), overEnd(m, 2, 16) + 2]) { const b = Sim.run(St.at(m, i), { runs: 400 }); out.push({ b, ch: Plan.chainFrom(b, Fan.create()) }); } }
  return out;
};

test('where an over leads always adds up to one, and nothing in the chain is broken', () => {
  for (const { ch } of chains()) for (let s = ch.from; s < SLOTS; s++) for (let x = 0; x < ch.X; x++) {
    const c = s * ch.X + x;
    if (!ch.minutes[c]) continue;
    let sum = 0;
    for (let y = 0; y <= ch.X; y++) { const a = ch.go[c * (ch.X + 1) + y]; const j = ch.jump[c * (ch.X + 1) + y]; assert.ok(a >= 0 && j >= 0); sum += a + j; }
    near(sum, 1, 1e-9, `over ${s}, condition ${x}`);
    for (const k of ['reward', 'minutes', 'minutes2', 'bonus', 'endAt', 'endAt2', 'moment', 'close']) assert.ok(Number.isFinite(ch[k][c]), k);
    assert.ok(ch.minutes2[c] >= ch.minutes[c] ** 2 - 1e-9, 'no spread is negative');
    assert.ok(ch.close[c] >= 0 && ch.close[c] <= 1 + 1e-9);
  }
});

test('the steps in minutes are fine enough: a much finer grid gives the same advice', () => {
  // The advice turns on the difference between staying and going, so that is what has to be right, not just the total.
  for (const budget of [15, 30, 60]) {
    let off = 0;
    let n = 0;
    let other = 0;
    for (const id of [FINAL_2024, FINAL_2019]) {
      const m = replay(id);
      for (let i = 70; i < m.balls.length - 2; i += 7) {
        const b = Sim.run(St.at(m, i), { runs: 250 });
        const ch = Plan.chainFrom(b, Fan.create());
        for (const watching of [true, false]) {
          const go = (grid) => Plan.decide(b, Fan.create(), { budget, watching, brief: true, grid }, ch);
          const a = go(null);
          const z = go(400);
          off += Math.abs(a.advantage - z.advantage);
          if (a.action !== z.action) other++;
          n++;
        }
      }
    }
    assert.ok(off / n < 0.06, `${budget} minutes: the difference is off by ${(off / n).toFixed(3)} on average`);
    assert.ok(other / n < 0.05, `${budget} minutes: other advice in ${other} of ${n}`);
  }
});

test('leaving out call-backs that could never be used changes nothing', () => {
  for (const { ch } of chains().slice(0, 6)) for (const budget of [10, 30]) {
    const o = Object.assign({}, Plan.DEFAULTS, { budget, pings: 20, grid: 20 });
    const a = Plan.solve(ch, o);
    const b = Plan.solve(ch, Object.assign({ allPings: true }, o));
    assert.equal(b.Kp, 20);
    for (let x = 0; x < ch.X; x++) near(a.V[a.ix(ch.from, x, a.G, a.Kp, 0)], b.V[b.ix(ch.from, x, b.G, b.Kp, 0)], 1e-9, `${budget} minutes, condition ${x}`);
  }
});

test('more minutes or more call-backs never make the best plan worse', () => {
  for (const { ch } of chains()) {
    const v = (o) => { const q = Plan.solve(ch, Object.assign({}, Plan.DEFAULTS, o)); let x = 0; while (!ch.n[ch.from * ch.X + x]) x++; return q.V[q.ix(ch.from, x, q.G, q.Kp, 0)]; };
    let last = -1;
    for (const budget of [5, 10, 20, 30, 45, 60, 90]) { const now = v({ budget }); assert.ok(now >= last - 0.08, `${budget} minutes: ${now} after ${last}`); last = now; }
    last = -1;
    for (const pings of [0, 1, 2, 4, 8]) { const now = v({ pings }); assert.ok(now >= last - 1e-9); last = now; }
  }
});

test('the plan shown to the fan follows the same rules as the plan that was solved', () => {
  const m = replay(FINAL_2024);
  for (const i of [60, overEnd(m, 2, 8), overEnd(m, 2, 13)]) {
    const b = Sim.run(St.at(m, i), { runs: 400 });
    // no reluctance to switch, so the walk-through follows the solved policy exactly
    const p = Plan.decide(b, Fan.create(), { budget: 30, pings: 4, edge: { start: 0, leave: 0 } });
    const solved = Math.max(p.values.watch, p.values.skip);
    near(p.expected.gain, solved, Math.max(0.6, 0.2 * solved), `ball ${i}: walked through v solved`);
    assert.ok(p.expected.minutes <= 30 + 1e-6);
  }
});

test('a fan who has just sat down is not told to go, however often the plan is redone', () => {
  const dead = chaseState({ total: 40, wkts: 8, legal: 60 });
  const b = Sim.run(dead, { runs: 300 });
  const go = (owed) => Plan.decide(b, Fan.create(), { budget: 30, watching: true, minSession: 8, owed, edge: { start: 0.3, leave: 0 } });
  assert.equal(go(8).action, 'WATCH_NOW');
  assert.equal(go(8).why, 'session');
  assert.equal(go(0.4).action, 'WATCH_NOW');
  assert.equal(go(0).action, 'WAIT'); // the visit has had its minutes, and the match is gone
});

test('the planner runs on the settings that were chosen on 2023, and no others', () => {
  const { chosen } = require('../tools/lib/study.json');
  const v = require('../tools/lib/variants.json').find((x) => x.name === chosen[chosen.length - 1]).how;
  const d = Plan.DEFAULTS;
  assert.deepEqual([d.edge.start, d.edge.leave, d.ending, d.miss, d.timed, d.vary, d.reserve, d.finale, Plan.COST.prior, Plan.GRID.minutes], [v.edge.start, v.edge.leave, v.ending, v.miss, v.timed, v.vary, 1, null, v.prior, v.step]);
});

test('odd settings are brought into range, not passed on', () => {
  const b = Sim.run(chaseState({}), { runs: 150 });
  for (const bad of [{ budget: NaN }, { budget: Infinity }, { budget: -5 }, { pings: NaN }, { pings: 1e9 }, { pings: -1 }, { minSession: NaN }, { minSession: 500 }, { delay: -3 }, { patience: NaN }, { owed: 'x' }]) {
    const p = Plan.decide(b, Fan.create(), Object.assign({ watching: false }, bad));
    assert.ok(['WAIT', 'NOTIFY_AND_RETURN'].includes(p.action), JSON.stringify(bad));
    if (p.values) assert.ok(Number.isFinite(p.values.skip) && !Number.isNaN(p.values.watch), JSON.stringify(bad));
  }
});
