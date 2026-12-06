// Unit tests for the engines in intel/. Run everything with: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../engine.js');
const St = require('../intel/state.js');
const O = require('../intel/outcomes.js');
const Sim = require('../intel/simulate.js');
const Fc = require('../intel/forecast.js');
const Risk = require('../intel/risk.js');
const What = require('../intel/whatif.js');
const Fan = require('../intel/fan.js');
const Plan = require('../intel/plan.js');
const Notify = require('../intel/notify.js');
const { replay, demo, scorer, chaseState, overEnd, FINAL_2024 } = require('./helpers.js');
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b} ± ${tol}, got ${a}`);

// ---------- match state ----------
test('state: score, wickets, legal balls and the crease after each ball', () => {
  const { m, play } = scorer();
  play('1 4 . 2 W 6');
  const st = St.at(m, 5);
  assert.equal(st.total, 13);
  assert.equal(st.wkts, 1);
  assert.equal(st.legal, 6);
  assert.equal(st.ballsLeft, 114);
  // A2 took strike after the single, made 4 and 2, and was bowled; A3 hit the six, then the over ended
  assert.deepEqual(st.crease.map((b) => [b.id, b.runs]), [['A1', 1], ['A3', 6]]);
});

test('state: wides and no-balls add runs but use no ball; byes use one', () => {
  const { m, play } = scorer();
  play('w n b .');
  const st = St.at(m, 3);
  assert.equal(st.total, 3);
  assert.equal(st.legal, 2);
  assert.equal(St.at(m, 0).legal, 0);
});

test('state: a new batter is unknown until they face a ball', () => {
  const { m, play } = scorer();
  play('1 W');
  assert.equal(St.at(m, 1).crease[0].id, null);
  play('.');
  assert.equal(St.at(m, 2).crease[0].id, 'A3');
});

test('state: an all-out innings, a completed chase and an incomplete state are recognised', () => {
  const { m, play, chase } = scorer();
  play('WWWWWWWWWW');
  assert.equal(St.at(m, 9).inningsOver, true);
  assert.equal(St.at(m, 9).target, 1);
  chase();
  play('1');
  const end = St.at(m, 10);
  assert.equal(end.over, true);
  assert.match(St.problem(chaseState({ target: null })), /without a target/);
  assert.match(St.problem(chaseState({ wkts: 11 })), /wicket/);
  assert.equal(St.problem(chaseState({})), null);
});

test('state: real match pace is only learnt from a feed with real times', () => {
  const m = replay(FINAL_2024);
  assert.equal(St.at(m, 100).pace, 1);
  const slow = { info: { realClock: true }, balls: m.balls.map((d) => Object.assign({}, d, { t: d.t * 1.3 })) };
  near(St.paceOf(slow, 100), 1.3, 0.02, 'a match running 30% slow');
});

// ---------- win chance and tension ----------
test('win chance stays between 0 and 1 and is certain at the end of a chase', () => {
  for (let need = 1; need <= 200; need += 13) for (let b = 1; b <= 120; b += 17) for (let w = 0; w < 10; w++) {
    const p = E.chaseWinChance(2, 0, w, 120 - b, need, 165);
    assert.ok(p >= 0 && p <= 1);
  }
  assert.equal(E.chaseWinChance(2, 150, 3, 100, 150, 165), 1);
  assert.equal(E.chaseWinChance(2, 149, 3, 120, 150, 165), 0);
});

test('tension stays between 0 and 100, and is 0 once the chase is over', () => {
  for (let need = 1; need <= 220; need += 9) for (let b = 1; b <= 120; b += 11) for (let w = 0; w < 10; w += 3) {
    const { tension } = E.tensionOf(2, 0, w, 120 - b, need, true, 165);
    assert.ok(Number.isInteger(tension) && tension >= 0 && tension <= 100);
  }
  assert.equal(E.tensionOf(2, 160, 4, 110, 160, true, 165).tension, 0);
});

// ---------- outcomes ----------
test('outcomes: every situation gives chances that add to one, even rare ones', () => {
  const t = O.table(165, false);
  assert.equal(t.fitted, true);
  for (const inn of [1, 2]) for (let o = 0; o < 20; o += 3) for (let w = 1; w <= 10; w++) for (let f = 0; f < O.FB; f++) for (const pb of [0, 12, 24]) {
    const p = t.probs(inn, o, w, f, pb);
    assert.ok(p.every((x) => x >= 0));
    near(p.reduce((a, b) => a + b, 0), 1, 1e-3);
  }
});

test('outcomes: no fitted model means plain averages, and says so', () => {
  O.use(null);
  try {
    const t = O.table(165, false);
    assert.equal(t.fitted, false);
    near(t.probs(1, 3, 10, 0, 12).reduce((a, b) => a + b, 0), 1, 1e-3);
    assert.equal(Sim.run(chaseState({}), { runs: 20 }).fitted, false);
  } finally { O.use(undefined); }
});

test('outcomes: a side that needs more swings harder, and gets out more', () => {
  const t = O.table(165, false);
  const calm = t.probs(2, 16, 6, 3, 8);
  const wild = t.probs(2, 16, 6, 3, 18);
  assert.ok(wild[O.SIX] > calm[O.SIX]);
  assert.ok(wild[O.WKT] > calm[O.WKT]);
});

test('outcomes: real balls land in the right class', () => {
  const k = (d) => O.CLASSES[O.classOf(Object.assign({ runs: 0, extras: 0, extra: null, wicket: null }, d))];
  assert.equal(k({}), '0');
  assert.equal(k({ runs: 4 }), '4');
  assert.equal(k({ runs: 5 }), '4');
  assert.equal(k({ extra: 'wd', extras: 1 }), 'wd');
  assert.equal(k({ extra: 'lb', extras: 2 }), 'bye');
  assert.equal(k({ wicket: { kind: 'caught' } }), 'W');
  assert.equal(k({ runs: 1, wicket: { kind: 'retired' } }), '1');
});

// ---------- simulator ----------
test('simulator: the same seed gives the same futures, another seed does not', () => {
  const st = chaseState({});
  const a = Sim.run(st, { runs: 200, seed: 5 });
  const b = Sim.run(st, { runs: 200, seed: 5 });
  const c = Sim.run(st, { runs: 200, seed: 6 });
  assert.deepEqual(a.tension, b.tension);
  assert.deepEqual(a.first, b.first);
  assert.notDeepEqual(a.tension, c.tension);
});

test('simulator: draws balls as often as the model says', () => {
  const st = chaseState({ legal: 84, wkts: 4 });
  const n = 40000;
  const b = Sim.run(st, { runs: n, horizon: 1, seed: 1 });
  const t = O.table(165, false);
  const p = t.probs(2, O.overBin(st.ballsLeft), 6, O.facedBin(15), O.pressureBin(2, O.pressure(2, st.total, st.need, st.ballsLeft, 6, 165)));
  let w = 0;
  for (let i = 0; i < n; i++) w += b.wickets[i];
  // wides and no-balls are bowled again, so the first legal ball is a wicket a little more often
  const legal = 1 - p[O.WIDE] - p[O.NOBALL];
  near(w / n, p[O.WKT] / legal, 0.006, 'wicket share');
});

test('simulator: stops at the target, at ten wickets and at the last ball', () => {
  const b = Sim.run(chaseState({ total: 157, legal: 100, wkts: 8 }), { runs: 500, seed: 2 });
  assert.equal(b.horizon, 20);
  for (let i = 0; i < b.runs; i++) {
    assert.ok(b.balls[i] <= 20 && b.finished[i] === 1);
    if (!b.won[i]) assert.ok(b.wickets[i * 20 + b.balls[i] - 1] === 2 || b.balls[i] === 20);
    else if (b.balls[i] < 20) assert.ok(b.scored[i * 20 + b.balls[i]] >= 4); // the next slot, as a wide can win it
  }
});

test('simulator: a first innings runs on through the break into the chase', () => {
  const m = replay(FINAL_2024);
  const st = St.at(m, overEnd(m, 1, 18));
  const b = Sim.run(st, { runs: 100 });
  assert.equal(b.left, 12 + 120);
  assert.ok(b.finished.every((x) => x === 1));
  // the chase cannot start before the 20-minute break
  for (let i = 0; i < b.runs; i++) if (b.balls[i] > 12) assert.ok(b.time[i * b.horizon + 12] > 20);
});

test('simulator: a finished match has no future', () => {
  const m = demo();
  const b = Sim.run(St.at(m, m.balls.length - 1), { runs: 100 });
  assert.equal(b.empty, true);
  assert.equal(Fc.forecast(b).over, true);
  assert.equal(Risk.assess(b).over, true);
  assert.equal(Plan.decide(b, Fan.create(), { budget: 20 }).action, 'WAIT');
});

test('simulator: futures are kept in step with the win formula', () => {
  for (const total of [95, 110, 125]) {
    const st = chaseState({ total });
    const b = Sim.run(st, { runs: 1000 });
    near(b.won.reduce((a, v) => a + v, 0) / 1000, st.wp, 0.001, 'share of futures won');
    assert.ok(b.tries >= b.runs && b.tries <= 3 * b.runs);
    const raw = Sim.run(st, { runs: 1000, anchor: false });
    assert.equal(raw.tries, 1000);
  }
});

test('simulator: refuses a state it cannot play from', () => {
  assert.throws(() => Sim.run(chaseState({ target: null })), /without a target/);
});

test('simulator: can be run in slices and gives the same answer', () => {
  const st = chaseState({});
  const job = Sim.start(st, { runs: 300, seed: 9 });
  let turns = 0;
  while (!Sim.step(job, 0)) turns++;
  assert.ok(turns > 1);
  assert.deepEqual(job.bundle.tension, Sim.run(st, { runs: 300, seed: 9 }).tension);
});

// ---------- forecast ----------
test('forecast: chances are chances, and never fall as the horizon grows', () => {
  const m = replay(FINAL_2024);
  for (const i of [30, 100, 140, 180, 215, 240]) {
    const f = Fc.forecast(Sim.run(St.at(m, i), { runs: 300 }));
    let last = 0;
    for (const h of f.horizons) {
      assert.ok(h.reach >= last && h.reach <= 1 && h.critical <= h.reach);
      assert.ok(h.low <= h.median && h.median <= h.high && h.peak >= h.mean);
      last = h.reach;
    }
    for (let k = 1; k < f.within.length; k++) assert.ok(f.within[k] >= f.within[k - 1]);
    assert.equal(f.horizons[1].reach, f.within[Math.min(12, f.within.length - 1)]);
  }
});

test('forecast: counted by hand on a tiny example', () => {
  const st = chaseState({});
  const b = Sim.run(st, { runs: 4, horizon: 6, seed: 1 });
  b.balls.fill(6);
  b.finished.fill(0);
  b.tension.set([50, 72, 60, 60, 60, 60, /**/ 10, 10, 10, 10, 10, 10, /**/ 70, 71, 72, 73, 50, 40, /**/ 69, 69, 69, 69, 69, 69]);
  const f = Fc.forecast(b);
  assert.equal(f.horizons[0].reach, 0.5);     // runs 1 and 3
  assert.equal(f.horizons[0].critical, 0.25); // only run 3 stays there for three balls
  assert.deepEqual(f.within.map((x) => x), [0, 0.25, 0.5, 0.5, 0.5, 0.5, 0.5]);
});

test('forecast: a dead match stays quiet and a knife-edge does not', () => {
  const dead = Fc.forecast(Sim.run(chaseState({ total: 60, wkts: 8, legal: 90 }), { runs: 300 }));
  const live = Fc.forecast(Sim.run(chaseState({ total: 125, wkts: 5, legal: 98 }), { runs: 300 }));
  assert.ok(dead.horizons[2].reach < 0.05);
  assert.ok(live.horizons[2].reach > 0.9);
});

// ---------- safe to leave ----------
test('risk: grows with time away and counts a run once, however much happens in it', () => {
  const b = Sim.run(chaseState({}), { runs: 500 });
  const r = Risk.assess(b);
  let last = 0;
  for (const x of r.options) {
    assert.ok(x.risk >= last && x.risk <= 1);
    const kinds = Object.values(x.by);
    assert.ok(x.risk >= Math.max(...kinds) - 1e-9);
    assert.ok(x.risk <= kinds.reduce((a, v) => a + v, 0) + 1e-9);
    last = x.risk;
  }
  // union, not sum: when kinds overlap the total is below their sum
  const long = Risk.forMinutes(b, 20);
  assert.ok(long.risk < Object.values(long.by).reduce((a, v) => a + v, 0));
});

test('risk: the safe window really is the longest one within the tolerance', () => {
  const b = Sim.run(chaseState({ total: 80, legal: 60, target: 170 }), { runs: 800 });
  for (const tolerance of [0.05, 0.15, 0.35]) {
    const r = Risk.assess(b, { tolerance });
    assert.ok(Risk.at(r, r.safe.minutes) <= tolerance + 1e-9);
    if (!r.safe.untilEnd) assert.ok(Risk.at(r, r.safe.minutes + 0.75) > tolerance - 0.02);
  }
  const strict = Risk.assess(b, { tolerance: 0.05 }).safe.minutes;
  const loose = Risk.assess(b, { tolerance: 0.35 }).safe.minutes;
  assert.ok(loose > strict);
});

test('risk: bands, and moments the fan switched off', () => {
  assert.deepEqual([0, 0.1499, 0.15, 0.35, 0.6, 1].map((p) => Risk.band(p).id), ['low', 'low', 'moderate', 'high', 'veryhigh', 'veryhigh']);
  const b = Sim.run(chaseState({}), { runs: 300 });
  const all = Risk.forMinutes(b, 10);
  const one = Risk.forMinutes(b, 10, ['tense']);
  assert.ok(one.risk <= all.risk);
  assert.equal(one.risk, one.by.tense);
});

test('risk: the return point crosses the innings break', () => {
  const m = replay(FINAL_2024);
  const st = St.at(m, overEnd(m, 1, 19));
  assert.deepEqual(Risk.pointAfter(st, 3), { inn: 1, over: 20, ball: 117, end: false });
  assert.deepEqual(Risk.pointAfter(st, 18), { inn: 2, over: 3, ball: 12, end: false });
});

// ---------- what if ----------
test('what-if: a hypothetical changes a copy, never the match', () => {
  const m = replay(FINAL_2024);
  const i = overEnd(m, 2, 14);
  const st = St.at(m, i);
  const before = JSON.stringify(st);
  const x = What.compare(st, What.SCENARIOS.find((s) => s.id === 'six'), { runs: 200 });
  assert.equal(JSON.stringify(st), before);
  assert.equal(x.hypothetical, true);
  assert.equal(x.then.total, st.total + 6);
  assert.equal(x.then.legal, st.legal + 1);
  assert.ok(x.change.wp > 0);
  assert.equal(What.compare(St.at(m, m.balls.length - 1), What.SCENARIOS[0]).possible, false);
});

test('what-if: a wicket hurts the batting side, and runs to regain control do regain it', () => {
  const st = chaseState({ total: 90, legal: 84, wkts: 5 });
  const w = What.apply(st, What.SCENARIOS.find((s) => s.id === 'wicket'));
  assert.equal(w.wkts, 6);
  assert.ok(w.wp < st.wp);
  const r = What.runsToRegain(st, Sim.run(st, { runs: 300 }));
  assert.ok(What.apply(st, { balls: 6, runs: r.runs, wkts: 0 }).wp >= 0.5);
  assert.ok(What.apply(st, { balls: 6, runs: r.runs - 1, wkts: 0 }).wp < 0.5);
});

test('what-if: winning runs and a last wicket end the match', () => {
  assert.equal(What.apply(chaseState({ total: 157 }), What.SCENARIOS.find((s) => s.id === 'six')).over, true);
  assert.equal(What.apply(chaseState({ wkts: 9 }), What.SCENARIOS.find((s) => s.id === 'wicket')).over, true);
});

// ---------- the fan ----------
test('fan: weights move a little with feedback, never past the cap, and can be reset', () => {
  const f = Fan.create('casual');
  const w0 = Fan.weights(f).wickets;
  Fan.feedback(f, 'interesting', { wickets: 1 });
  const one = Fan.weights(f).wickets - w0;
  assert.ok(one > 0 && one < 0.15);
  for (let i = 0; i < 200; i++) Fan.feedback(f, 'interesting', { wickets: 1 });
  assert.ok(Fan.weights(f).wickets <= w0 + Fan.DRIFT + 1e-9);
  for (let i = 0; i < 500; i++) Fan.feedback(f, 'unnecessary', { wickets: 1 });
  assert.ok(Fan.weights(f).wickets >= 0);
  Fan.reset(f);
  assert.equal(Fan.weights(f).wickets, w0);
});

test('fan: an ignored ping is weak evidence, and saying so outweighs it', () => {
  const a = Fan.feedback(Fan.create(), 'ignored', { boundaries: 1 });
  const b = Fan.feedback(Fan.create(), 'unnecessary', { boundaries: 1 });
  assert.ok(Math.abs(a.drift.boundaries) < Math.abs(b.drift.boundaries) / 8);
  const f = Fan.create();
  Fan.feedback(f, 'unnecessary', { wickets: 1 });
  Fan.setWeight(f, 'wickets', 0.9);
  assert.equal(Fan.weights(f).wickets, 0.9);
});

test('fan: claims nothing until there is enough to go on, and learning can be switched off', () => {
  const f = Fan.create();
  for (let i = 0; i < 20; i++) Fan.feedback(f, 'ignored', { wickets: 1 });
  assert.equal(Fan.learnt(f).enough, false);
  for (let i = 0; i < Fan.ENOUGH; i++) Fan.feedback(f, 'opened', { wickets: 1 });
  assert.equal(Fan.learnt(f).enough, true);
  f.learn = false;
  assert.deepEqual(Fan.weights(f), f.base);
  const before = JSON.stringify(f.drift);
  Fan.feedback(f, 'interesting', { wickets: 1 });
  assert.equal(JSON.stringify(f.drift), before);
});

test('fan: a broken save falls back safely', () => {
  for (const bad of [null, 5, {}, { profile: 'nobody', base: { wickets: 'x', swings: 9 }, drift: { wickets: 4 }, players: 'me', patience: NaN }]) {
    const f = Fan.revive(bad);
    for (const v of Object.values(Fan.weights(f))) assert.ok(v >= 0 && v <= 1);
    assert.ok(Array.isArray(f.players));
  }
});

test('viewing value is personal; tension is not', () => {
  const m = replay(FINAL_2024);
  const st = St.at(m, overEnd(m, 2, 15)); // Klaasen 49*, approaching fifty
  const who = st.crease.find((b) => b.runs >= 40);
  const fan = Fan.create('player');
  const other = Fan.create('closefinish');
  fan.players = [who.id];
  const b1 = Sim.run(st, { runs: 400, favourites: fan.players });
  const b2 = Sim.run(st, { runs: 400 });
  assert.ok(Fan.valueNow(b1, fan).value > Fan.valueNow(b2, other).value + 15);
  assert.equal(b1.state.tension, b2.state.tension);
  assert.equal(Fan.valueNow(b1, fan).reasons[0].part, 'player');
});

// ---------- the planner ----------
test('planner: never plans past the budget or the call-back limit', () => {
  const m = replay(FINAL_2024);
  for (const budget of [5, 20, 45]) for (const pings of [0, 1, 4]) for (const i of [60, 130, 170, 210]) {
    const p = Plan.decide(Sim.run(St.at(m, i), { runs: 250 }), Fan.create(), { budget, pings, watching: false });
    assert.ok(p.expected.minutes <= budget + 1e-6);
    assert.ok(p.expected.visits <= pings + 1e-9);
    if (!pings) assert.equal(p.action, 'WAIT');
  }
});

test('planner: no minutes left means no calls', () => {
  const p = Plan.decide(Sim.run(chaseState({}), { runs: 100 }), Fan.create(), { budget: 0 });
  assert.equal(p.action, 'WAIT');
  assert.equal(p.why, 'budget');
});

test('planner: saves a small budget for the end, spends a large one sooner', () => {
  const m = replay(FINAL_2024);
  const b = Sim.run(St.at(m, overEnd(m, 2, 11)), { runs: 600 });
  const small = Plan.decide(b, Fan.create(), { budget: 15, watching: false });
  const large = Plan.decide(b, Fan.create(), { budget: 60, watching: false });
  assert.equal(small.action, 'WAIT');
  assert.ok(small.next.over >= 15);
  assert.equal(large.action, 'NOTIFY_AND_RETURN');
});

test('planner: calls no one back for a match that is gone', () => {
  const st = chaseState({ total: 60, wkts: 8, legal: 90 });
  assert.equal(Plan.decide(Sim.run(st, { runs: 300 }), Fan.create(), { budget: 30, watching: false }).action, 'WAIT');
});

// ---------- notifications ----------
function ctx(o) {
  const { m, i, fan } = o;
  const st = St.at(m, i);
  const b = Sim.run(st, { runs: 200, favourites: fan ? fan.players : [] });
  const f = fan || Fan.create();
  return Object.assign({ match: m, st, forecast: Fc.forecast(b), value: Fan.valueNow(b, f), plan: null, fan: f, mode: 'away', budget: null, groups: { tense: true, wickets: true, overs: true, breaks: true }, tolerance: 0.15 }, o.more);
}

test('notifications: respect the limit, keep one for the finish, and never repeat themselves', () => {
  const m = replay(FINAL_2024);
  const n = Notify.create({ limit: 3, sensitivity: 'high' });
  for (let i = overEnd(m, 2, 6); i < m.balls.length; i++) Notify.consider(n, ctx({ m, i }));
  const counted = n.history.filter((h) => !h.always);
  assert.ok(counted.length <= 3);
  assert.ok(counted.slice(0, 2).length === 2);
  assert.ok(['tense', 'lastover', 'return'].includes(counted[counted.length - 1].kind) || counted.length < 3);
  for (let k = 1; k < n.history.length; k++) {
    const a = n.history[k];
    const p = n.history.slice(0, k).reverse().find((h) => h.topic === a.topic);
    if (p && !a.always) assert.ok(a.t - p.t >= 3.9, `${a.title} too soon after ${p.title}`);
  }
  assert.equal(n.history[n.history.length - 1].kind, 'result');
});

test('notifications: one per ball at most, each with its reasons', () => {
  const m = replay(FINAL_2024);
  const n = Notify.create();
  for (let i = 180; i < m.balls.length; i++) {
    const { sent, held } = Notify.consider(n, ctx({ m, i }));
    if (sent) { assert.ok(sent.checks.length >= 7 && sent.checks.every((c) => c.ok && c.say)); }
    for (const h of held) assert.ok(h.stop && h.checks.some((c) => !c.ok));
  }
  assert.equal(new Set(n.history.map((h) => h.idx)).size, n.history.length);
});

test('notifications: "about to heat up" does not flicker around its threshold', () => {
  const m = replay(FINAL_2024);
  const i = overEnd(m, 2, 9);
  const n = Notify.create({ limit: 50 });
  const at = (p, dt) => { const c = ctx({ m, i }); c.st = Object.assign({}, c.st, { t: c.st.t + dt, tension: 50 }); c.forecast = Object.assign({}, c.forecast, { within: c.forecast.within.map(() => p), runs: 4000 }); return Notify.consider(n, c).sent; };
  assert.equal(at(0.8, 0).kind, 'heating');
  for (let k = 1; k <= 10; k++) assert.equal(at(k % 2 ? 0.65 : 0.8, 20 * k), null);
  assert.equal(at(0.2, 400), null);          // calmed down
  assert.equal(at(0.8, 420).kind, 'heating'); // so it may warn again
});

test('notifications: nothing to someone with no viewing time except breaks and the result', () => {
  const m = replay(FINAL_2024);
  const n = Notify.create({ sensitivity: 'high' });
  for (let i = 100; i < m.balls.length; i++) Notify.consider(n, ctx({ m, i, more: { budget: 0 } }));
  assert.deepEqual([...new Set(n.history.map((h) => h.kind))].sort(), ['innings', 'result']);
});

test('notifications: predictions are not shown to someone already watching', () => {
  const m = replay(FINAL_2024);
  const n = Notify.create({ sensitivity: 'high' });
  for (let i = 150; i < m.balls.length; i++) Notify.consider(n, ctx({ m, i, more: { mode: 'watching' } }));
  assert.ok(n.history.length > 0);
  assert.ok(n.history.every((h) => !h.predicted));
});

test('notifications: a favourite near a hundred gets through', () => {
  const m = replay(FINAL_2024);
  const i = m.balls.findIndex((d, k) => { if (d.inn !== 1) return false; const s = St.at(m, k); return s.crease.some((b) => b.id === 'V Kohli' && b.runs >= 40 && b.runs < 50); });
  const fan = Fan.create('player');
  fan.players = ['V Kohli'];
  const { sent } = Notify.consider(Notify.create(), ctx({ m, i, fan }));
  assert.equal(sent.kind, 'closein');
  assert.match(sent.title, /Kohli is \d+ away from 50/);
});
