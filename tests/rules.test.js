// The promises Dip In makes: limits that mean one thing everywhere, risks that
// are worked out over the whole absence, and hypotheticals that could happen.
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
const Session = require('../intel/session.js');
const Brain = require('../intel/brain.js');
const X = require('../intel/explain.js');
const Ask = require('../intel/ask.js');
const { replay, demo, scorer, chaseState, overEnd, FINAL_2019, FINAL_2024 } = require('./helpers.js');
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b} ± ${tol}, got ${a}`);
const ball = (inn, t) => ({ inn, t });
const sc = (id) => What.SCENARIOS.find((s) => s.id === id);

// ---------- minutes ----------
test('session: only minutes watched count, and the break is free', () => {
  const s = Session.create({ budget: 30 }, 'watching');
  Session.pass(s, ball(1, 0), ball(1, 4));
  Session.pass(s, ball(1, 4), ball(2, 24));
  assert.equal(s.spent, 4);
  Session.leave(s);
  Session.pass(s, ball(2, 24), ball(2, 40));
  assert.equal(Session.left(s), 26);
});

test('session: a real fan can run over, and it is counted; a simulated one stops on the minute', () => {
  const real = Session.create({ budget: 5 }, 'watching');
  const sim = Session.create({ budget: 5 }, 'watching');
  let t = 0;
  const seen = [];
  for (let k = 0; k < 10; k++) { const a = ball(1, t); t += 0.8; Session.pass(real, a, ball(1, t)); if (Session.pass(sim, a, ball(1, t), true)) seen.push(k); }
  near(Session.over(real), 3, 1e-9);
  assert.equal(Session.left(real), 0);
  assert.equal(sim.spent, 5);
  assert.equal(Session.over(sim), 0);
  assert.equal(sim.mode, 'away');
  assert.equal(seen.length, 6); // six whole balls; the seventh was cut off part-way
});

test('session: extending and starting again', () => {
  const s = Session.create({ budget: 10 }, 'watching');
  Session.pass(s, ball(1, 0), ball(1, 12));
  assert.equal(Session.usedUp(s), true);
  Session.extend(s, 10);
  assert.equal(Session.left(s), 8);
  assert.equal(Session.over(s), 0);
  Session.refill(s, { budget: 15 });
  assert.equal(Session.left(s), 15);
  const free = Session.create({ budget: null }, 'watching');
  Session.pass(free, ball(1, 0), ball(1, 500));
  assert.deepEqual([Session.left(free), Session.over(free), Session.usedUp(free)], [null, 0, false]);
});

test('session: under a minute is used up for someone away, and still theirs for someone watching', () => {
  const s = Session.create({ budget: 10, strict: true }, 'watching');
  Session.pass(s, ball(1, 0), ball(1, 9.4), true);
  near(Session.left(s), 0.6, 1e-9);
  assert.equal(Session.usedUp(s), false);
  assert.equal(Session.pass(s, ball(1, 9.4), ball(1, 10), true), true); // the ball it takes to the end is seen
  assert.equal(Session.usedUp(s), true);
  const away = Session.create({ budget: 10 }, 'watching');
  Session.pass(away, ball(1, 0), ball(1, 9.4));
  Session.leave(away);
  assert.equal(Session.usedUp(away), true); // nobody is called back for 36 seconds
});

test('session: a visit owes its minimum, less what has been watched, and nothing once time is up', () => {
  const s = Session.create({ budget: 30, minSession: 8 }, 'away');
  assert.equal(Session.owed(s), 0);
  Session.watch(s);
  assert.equal(Session.owed(s), 8);
  Session.pass(s, ball(1, 0), ball(1, 5));
  assert.equal(Session.owed(s), 3);
  Session.pass(s, ball(1, 5), ball(1, 10));
  assert.equal(Session.owed(s), 0);
  Session.leave(s);
  Session.watch(s, false);
  assert.equal(Session.owed(s), 0, 'nobody called them');
  Session.leave(s);
  Session.watch(s);
  assert.equal(Session.owed(s), 8);
  Session.pass(s, ball(1, 10), ball(1, 30));
  assert.equal(Session.owed(s), 0);
});

test('session: whatever the settings are, the limits come out usable', () => {
  for (const v of [NaN, Infinity, -Infinity, -1, 1e12, 'x', {}, undefined]) {
    const r = Session.rules({ budget: v, minSession: v, pings: v, delay: v });
    for (const k of ['budget', 'minSession', 'pings', 'delay']) { const [lo, hi] = Session.RANGE[k]; assert.ok(Number.isFinite(r[k]) && r[k] >= lo && r[k] <= hi, `${k} from ${String(v)}`); }
  }
  assert.equal(Session.rules({ budget: null }).budget, null);
});

// ---------- interruptions ----------
// A whole match for someone who never comes back, through the same policy the app runs.
function away(m, opts, from = 0) {
  const o = Object.assign({ budget: 30, pings: 6, strict: true }, opts);
  const c = { session: Session.create(o, 'away'), notifier: Notify.create({ limit: o.pings, sensitivity: o.sensitivity || 'normal' }), fan: o.fan || Fan.create(), tolerance: 0.15, runs: 60, groups: { tense: true, wickets: true, overs: true, breaks: true } };
  for (let i = from; i < m.balls.length; i++) Brain.react(m, i, c);
  return c;
}

test('limits: never more interruptions than allowed, at any setting, and the two counts agree', () => {
  const m = replay(FINAL_2024);
  for (const pings of [1, 2, 4, 6, 10, 20]) for (const budget of [15, null]) {
    const c = away(m, { pings, budget, sensitivity: 'high' }, 60);
    const n = c.notifier.history.filter((h) => !h.always).length;
    assert.ok(n <= pings, `${n} sent with a limit of ${pings}`);
    assert.equal(c.session.used, n);
    assert.equal(Session.pingsLeft(c.session), pings - n);
  }
});

test('limits: the planner can use as many calls as the settings allow', () => {
  const m = replay(FINAL_2024);
  const b = Sim.run(St.at(m, 5), { runs: 200 });
  const ch = Plan.chainFrom(b, Fan.create());
  for (const pings of [7, 10, 20]) assert.equal(Plan.solve(ch, Object.assign({}, Plan.DEFAULTS, { pings, budget: 120 })).Kp, pings);
});

test('limits: news cannot use up the calls the plan still needs, nor the last ping', () => {
  const m = replay(FINAL_2024);
  const i = m.balls.findIndex((d, k) => k > 30 && d.alerts.some((a) => a.kind === 'bigwicket'));
  const st = St.at(m, i);
  const b = Sim.run(st, { runs: 200 });
  const ask = (limit, visits) => { const n = Notify.create({ limit, sensitivity: 'high' }); const r = Notify.consider(n, { match: m, st, forecast: Fc.forecast(b), value: { value: 60 }, plan: { idx: i, action: 'WAIT', windows: [], expected: { visits } }, fan: Fan.create('bowling'), mode: 'away', budget: 30, groups: {}, tolerance: 0.15 }); const w = (r.sent && r.sent.kind === 'bigwicket' ? r.sent : r.held.find((h) => h.kind === 'bigwicket')); return w.stop || 'sent'; };
  assert.equal(ask(1, 0.1), 'limit');
  assert.equal(ask(2, 1), 'sent');
  assert.equal(ask(2, 2), 'limit');
  assert.equal(ask(3, 2), 'sent');
});

test('limits: the break, the result and notes on screen are not interruptions', () => {
  for (const [k, x] of Object.entries(Notify.KINDS)) { assert.ok(['call', 'info', 'break', 'result'].includes(x.role), k); assert.equal(!!x.always, x.role === 'break' || x.role === 'result', k); }
  const m = replay(FINAL_2024);
  const c = away(m, { pings: 1 });
  assert.ok(c.notifier.history.some((h) => h.kind === 'innings') && c.notifier.history.some((h) => h.kind === 'result'));
  const w = { session: Session.create({ budget: 240, pings: 1 }, 'watching'), notifier: Notify.create({ limit: 1, sensitivity: 'high' }), fan: Fan.create(), tolerance: 0.15, groups: {} };
  for (let i = 0; i < m.balls.length; i++) Brain.react(m, i, w);
  assert.ok(w.notifier.history.length > 2);
  assert.equal(w.session.used, 0);
});

test('a used-up budget: strict means the break and the result only; advice may add a live last over', () => {
  const m = replay(FINAL_2024);
  const kinds = (strict) => {
    const c = { session: Session.create({ budget: 5, strict }, 'away'), notifier: Notify.create({ sensitivity: 'high' }), fan: Fan.create(), tolerance: 0.15, runs: 60, groups: {} };
    c.session.spent = 5;
    for (let i = 100; i < m.balls.length; i++) { const { view } = Brain.react(m, i, c); if (!view.st.over) { assert.equal(view.plan.action, 'WAIT'); assert.equal(view.plan.why, 'budget'); } }
    return c.notifier.history;
  };
  assert.deepEqual([...new Set(kinds(true).map((h) => h.kind))].sort(), ['innings', 'result']);
  const soft = kinds(false);
  assert.deepEqual([...new Set(soft.map((h) => h.kind))].sort(), ['innings', 'lastover', 'result']);
  assert.match(soft.find((h) => h.kind === 'lastover').body, /over your limit/);
});

test('a budget in its last seconds: someone watching still gets their notes', () => {
  const m = replay(FINAL_2024);
  const notes = (spent) => {
    const c = { session: Session.create({ budget: 5, strict: true }, 'watching'), notifier: Notify.create({ sensitivity: 'high' }), fan: Fan.create(), tolerance: 0.15, runs: 60, groups: {} };
    c.session.spent = spent;
    for (let i = 100; i < m.balls.length; i++) Brain.react(m, i, c);
    return c.notifier.history.filter((h) => !h.always).length;
  };
  assert.ok(notes(4.4) > 0); // 36 seconds left
  assert.equal(notes(5), 0);
});

test('pings: a follower hears that their player is out, even though the next overs are worth less', () => {
  const m = replay(FINAL_2024);
  const i = m.balls.findIndex((d) => d.wicket && d.wicket.out === 'V Kohli');
  const fan = Fan.create('player');
  fan.players = ['V Kohli'];
  const c = { session: Session.create({ budget: null }, 'away'), notifier: Notify.create(), fan, tolerance: 0.15, runs: 300, groups: {} };
  assert.equal(Brain.react(m, i, c).sent.kind, 'bigwicket');
});

test('pings: a forecast for another ball is ignored', () => {
  const m = replay(FINAL_2024);
  const i = overEnd(m, 2, 12);
  const old = Brain.think(m, i - 20, { runs: 100, budget: 30, watching: false });
  const n = Notify.create({ sensitivity: 'high' });
  const r = Notify.consider(n, { match: m, st: St.at(m, i), forecast: old.forecast, plan: Object.assign({}, old.plan, { action: 'NOTIFY_AND_RETURN' }), value: old.value, fan: Fan.create(), mode: 'away', budget: 30, groups: {}, tolerance: 0.15 });
  for (const a of [r.sent].concat(r.held).filter(Boolean)) assert.ok(!['return', 'heating'].includes(a.kind));
});

test('pings: without a fitted model, nothing is predicted but everything that happened is still told', () => {
  const m = replay(FINAL_2024);
  O.use(null);
  try {
    const c = away(m, { budget: null, sensitivity: 'high' }, 120);
    assert.ok(c.notifier.history.some((h) => h.kind === 'result') && c.notifier.history.some((h) => ['bigwicket', 'tense', 'lastover'].includes(h.kind)));
    assert.ok(c.notifier.history.every((h) => h.kind !== 'heating'));
  } finally { O.use(undefined); }
});

// ---------- safe to leave ----------
test('risk: "until the end" only when the whole rest of the match is within the tolerance', () => {
  let said = 0;
  for (let need = 5; need < 120; need += 7) for (const legal of [60, 78, 96, 111]) for (const wkts of [2, 5, 8]) for (const tolerance of [0.05, 0.15, 0.35]) {
    const b = Sim.run(chaseState({ target: 100 + need, legal, wkts }), { runs: 300 });
    const r = Risk.assess(b, { tolerance });
    const whole = r.times.filter((t) => t < Infinity).length / r.times.length;
    near(r.whole.risk, whole, 1e-12);
    if (!r.safe.untilEnd) continue;
    said++;
    assert.ok(whole < tolerance && r.whole.limit <= tolerance, `${whole} said to be within ${tolerance}`);
  }
  assert.ok(said > 20, 'and it does get said');
});

test('risk: futures cut short can neither say "until the end" nor speak for minutes they did not play', () => {
  const st = chaseState({ total: 60, target: 200, legal: 60 });
  const r = Risk.assess(Sim.run(st, { runs: 200, horizon: 12 }));
  assert.equal(r.safe.untilEnd, false);
  assert.equal(r.whole.complete, false);
  assert.ok(r.safe.minutes <= 12 * (St.PACE.ball + St.PACE.wicket) + 2 * St.PACE.over + 5);
  assert.equal(Risk.forMinutes(Sim.run(st, { runs: 200, horizon: 12 }), 60).covered, false);
  assert.equal(Risk.forMinutes(Sim.run(st, { runs: 200 }), 60).covered, true);
});

test('risk: between 0 and 1, never falling with time, and each future counted once', () => {
  const m = replay(FINAL_2024);
  const rng = E.rngFrom(4);
  for (let t = 0; t < 25; t++) {
    const b = Sim.run(St.at(m, Math.floor(rng() * (m.balls.length - 2))), { runs: 120 });
    let last = 0;
    for (let mins = 0; mins <= 200; mins += 7) {
      const x = Risk.forMinutes(b, mins);
      assert.ok(x.risk >= last - 1e-12 && x.risk <= 1);
      near(x.risk * b.runs, Math.round(x.risk * b.runs), 1e-9, 'a whole number of futures');
      assert.ok(x.range.low <= x.risk + 1e-9 && x.range.high >= x.risk - 1e-9);
      last = x.risk;
    }
  }
});

test('risk: odd tolerances are handled, and no futures at all is not "safe"', () => {
  const b = Sim.run(chaseState({}), { runs: 100 });
  const usual = Risk.assess(b).safe.minutes;
  for (const tolerance of [NaN, -1, 'x', undefined, null]) assert.equal(Risk.assess(b, { tolerance }).safe.minutes, usual);
  for (const tolerance of [0, 1, 7, Infinity]) assert.ok(Number.isFinite(Risk.assess(b, { tolerance }).safe.minutes));
  assert.equal(Risk.assess(b, { tolerance: 0 }).safe.risk, 0);
});

test('risk: something never seen in the futures is not called impossible', () => {
  assert.ok(Sim.interval(0, 300).high > 0.01 && Sim.interval(1, 300).low < 0.99);
  assert.deepEqual(Sim.interval(0.5, 0), { low: 0, high: 1 });
  // the interval does what it says: a fair coin, 400 futures, 2,000 times
  const rng = E.rngFrom(8);
  for (const p of [0.02, 0.5]) { let held = 0; for (let k = 0; k < 2000; k++) { let n = 0; for (let i = 0; i < 400; i++) n += rng() < p; const r = Sim.interval(n / 400, 400); if (r.low <= p && p <= r.high) held++; } assert.ok(held / 2000 > 0.93 && held / 2000 < 0.98, `${p}: ${held / 2000}`); }
});

test('risk: the chance of missing something is for the absence the plan recommends', () => {
  const m = replay(FINAL_2024);
  const v = Brain.think(m, overEnd(m, 2, 10), { runs: 400, budget: 12, watching: false });
  assert.equal(v.plan.action, 'WAIT');
  const a = v.plan.absence;
  assert.ok(a.risk >= 0 && a.risk <= 1 && a.minutes > 0);
  near(a.risk, Risk.at(v.risk, a.minutes), 0.25, 'in line with the risk curve at the typical return');
  assert.ok(a.risk > v.risk.tolerance);
  assert.match(X.back(m, v).text, /over the 15% you're happy with/);
});

// ---------- what if ----------
test('what-if: what cannot happen is refused, with the reason, and never trimmed to fit', () => {
  const k = (st, id) => What.check(chaseState(st), sc(id));
  assert.deepEqual(k({ wkts: 9 }, 'two'), { kind: 'impossible', why: "Only 1 wicket is left, so 2 can't fall." });
  assert.equal(k({ legal: 118, total: 130 }, 'big').kind, 'impossible');
  assert.equal(k({ legal: 110 }, 'two').kind, 'impossible');
  assert.equal(k({ total: 156 }, 'big').kind, 'ends early');
  assert.equal(k({ total: 157 }, 'quiet').kind, 'ends early');
  assert.equal(k({ wkts: 8 }, 'two').kind, 'ends early');
  assert.equal(What.check(chaseState({}), { balls: 6, runs: 40, wkts: 0 }).kind, 'unsupported');
  assert.equal(What.check(chaseState({}), { balls: 1, runs: 0, wkts: 2 }).kind, 'impossible');
  assert.equal(What.check(chaseState({ target: null }), sc('six')).kind, 'unsupported');
  assert.equal(k({}, 'big').kind, 'feasible');
  for (const id of ['two', 'big']) { const x = What.compare(chaseState({ wkts: 9, legal: 118, total: 130 }), sc(id), { runs: 50 }); assert.equal(x.possible, false); assert.equal(x.then, undefined); assert.ok(x.why.length > 10); }
});

test('what-if: no feasible scenario ever leads to a state that could not exist', () => {
  const rng = E.rngFrom(21);
  const pick = (a, b) => a + Math.floor(rng() * (b - a + 1));
  let tried = 0;
  for (let t = 0; t < 1500; t++) {
    const legal = pick(0, 119);
    const st = chaseState(rng() < 0.5 ? { legal, wkts: pick(0, 9), total: pick(0, 159), target: 160 } : { inn: 1, target: null, legal, wkts: pick(0, 9), total: pick(0, 200) });
    const before = JSON.stringify(st);
    for (const s of What.SCENARIOS) {
      const n = What.apply(st, s);
      if (!n) { assert.notEqual(What.check(st, s).kind, 'feasible'); continue; }
      tried++;
      assert.equal(n.legal, st.legal + s.balls);
      assert.equal(n.wkts, st.wkts + s.wkts);
      if (s.runs != null) assert.equal(n.total, st.total + s.runs);
      assert.equal(St.problem(Object.assign({}, n, n.inn === 1 ? { target: null } : {})), null);
      assert.ok(n.wp >= 0 && n.wp <= 1 && n.tension >= 0 && n.tension <= 100);
      if (!n.over && n.inn === 2) assert.ok(n.need > 0 && n.ballsLeft > 0 && n.wkts < 10);
    }
    assert.equal(JSON.stringify(st), before);
  }
  assert.ok(tried > 5000);
});

test('what-if: the chance shown is the chance of exactly that', () => {
  const st = chaseState({ total: 70, legal: 60 });
  const n = 20000;
  const b = Sim.run(st, { runs: n, seed: 3, anchor: false });
  const p = O.table(165, false).probs(2, O.overBin(st.ballsLeft), 6, O.facedBin(15), O.pressureBin(2, O.pressure(2, st.total, st.need, st.ballsLeft, 6, 165)));
  for (const [id, k] of [['six', O.SIX], ['four', O.FOUR], ['dot', O.DOT], ['wicket', O.WKT]]) near(What.likelihood(b, sc(id)), p[k], 0.012, id);
  // counted again here, straight from the futures
  const at = (i, k) => i * b.horizon + k - 1;
  let four = 0, few = 0, two = 0;
  for (let i = 0; i < n; i++) { if (b.balls[i] >= 6 && b.scored[at(i, 6)] === 4 && !b.wickets[at(i, 6)]) four++; if (b.scored[at(i, 6)] <= 4) few++; if (b.balls[i] >= 12 && b.wickets[at(i, 12)] === 2) two++; }
  near(What.likelihood(b, sc('quiet')), four / n, 1e-12);
  near(What.likelihood(b, sc('quiet'), true), few / n, 1e-12);
  near(What.likelihood(b, sc('two')), two / n, 1e-12);
  assert.ok(few > four);
});

test('what-if: strike and scores after one ball follow the laws', () => {
  const st = chaseState({ legal: 84 }); // x on 20 is facing, y on 10 is not; an over has just begun
  assert.deepEqual(What.apply(st, sc('four')).crease.map((b) => [b.id, b.runs]), [['x', 24], ['y', 10]]);
  assert.deepEqual(What.apply(st, { balls: 1, runs: 1, wkts: 0 }).crease.map((b) => [b.id, b.runs]), [['y', 10], ['x', 21]]);
  const last = chaseState({ legal: 89 }); // last ball of the over: the ends change
  assert.deepEqual(What.apply(last, sc('dot')).crease.map((b) => b.id), ['y', 'x']);
  assert.deepEqual(What.apply(last, { balls: 1, runs: 1, wkts: 0 }).crease.map((b) => b.id), ['x', 'y']);
  assert.deepEqual(What.apply(st, sc('wicket')).crease.map((b) => [b.id, b.runs]), [[null, 0], ['y', 10]]);
});

test('what-if: paired futures steady the comparison', () => {
  const st = chaseState({ total: 88, legal: 72 });
  const next = What.apply(st, sc('four'));
  const reach = (s, seed, paired) => Fc.forecast(Sim.run(s, { runs: 300, seed, paired })).horizons[2].reach;
  const spread = (f) => { const d = Array.from({ length: 60 }, (_, k) => f(k)); const m = d.reduce((a, b) => a + b) / d.length; return Math.sqrt(d.reduce((a, b) => a + (b - m) ** 2, 0) / d.length); };
  const paired = spread((k) => reach(next, 100 + k, true) - reach(st, 100 + k, true));
  const apart = spread((k) => reach(next, 5000 + k, false) - reach(st, 9000 + k, false));
  assert.ok(paired < apart, `paired ${paired.toFixed(4)}, separate ${apart.toFixed(4)}`);
});

// ---------- definitions ----------
test('forecast: touching 70, a phase starting, a phase completing and the two averages, by hand', () => {
  const b = Sim.run(chaseState({ legal: 110 }), { runs: 4, horizon: 8, seed: 1 });
  b.balls.set([8, 8, 8, 4]);
  b.finished.set([0, 0, 0, 1]); // the last run ends on its fourth ball
  b.tension.set([
    10, 75, 10, 10, 10, 10, 10, 10, // touches 70 once
    10, 10, 10, 10, 10, 80, 80, 80, // a phase starts on ball 6 and completes on ball 8
    80, 80, 80, 10, 10, 10, 10, 10, // starts on 1, completes on 3
    60, 60, 60, 0, 0, 0, 0, 0,
  ]);
  const h = Fc.forecast(b).horizons[0]; // six balls
  assert.equal(h.reach, 0.75);
  assert.equal(h.phaseStarts, 0.5);
  assert.equal(h.phaseCompletes, 0.25);
  near(h.mean, (125 / 6 + 130 / 6 + 270 / 6 + 180 / 6) / 4, 1e-9, 'zeros after the end count');
  near(h.meanPlayed, (125 / 6 + 130 / 6 + 270 / 6 + 60) / 4, 1e-9, 'zeros after the end do not');
});

test('time: the simulator keeps the same clock as the match, between overs too', () => {
  const P = St.PACE;
  // when the next ball comes, for every ball of both finals
  for (const f of [FINAL_2019, FINAL_2024]) {
    const m = replay(f);
    for (let i = 0; i < m.balls.length - 1; i++) {
      const d = m.balls[i + 1];
      const st = St.at(m, i);
      near(d.t - m.balls[i].t, St.endsToCome(st) + (d.inn !== st.inn ? P.innings : 0) + (d.legal ? P.ball : P.extra) + (d.wicket ? P.wicket : 0), 0.011, `${f}, ball ${i}`);
    }
  }
  // a feed with no times in it gets the same clock
  const timed = replay(FINAL_2024);
  const untimed = replay(FINAL_2024, null, (item) => { const x = Object.assign({}, item); delete x.t; return x; });
  timed.balls.forEach((d, i) => near(untimed.balls[i].t, d.t, 0.011, `without times, ball ${i}`));
  // the futures agree: a dot or a single straight after an over, in the middle of one, and once an extra has begun the next
  const next = (o) => { const b = Sim.run(chaseState(o), { runs: 300 }); return b.time[Array.from(b.firstOut).findIndex((x) => x < 2) * b.horizon]; };
  near(next({ legal: 84 }), P.over + P.ball, 1e-6);
  near(next({ legal: 85 }), P.ball, 1e-6);
  near(next({ legal: 84, afterExtra: true }), P.ball, 1e-6);
  near(next({ legal: 83 }), P.ball, 1e-6); // the last of an over comes before the change of ends, not after it
  // so ten minutes takes in as many balls as it does in a match with no extras or wickets
  const left = (o) => { const b = Sim.run(chaseState(o), { runs: 600 }); let n = 0; for (let i = 0; i < b.runs; i++) if (b.balls[i] > 14 && b.wickets[i * b.horizon + 14] === 0) n = Math.max(n, b.time.subarray(i * b.horizon, i * b.horizon + 15).filter((t) => t <= 10).length); return n; };
  assert.equal(left({ legal: 60, total: 80 }), 14);
});

test('forecast: the chance of a close finish uses the same margins as the scorecard test', () => {
  const b = Sim.run(chaseState({ total: 120, legal: 96 }), { runs: 2000 });
  let n = 0;
  for (let i = 0; i < b.runs; i++) {
    const end = i * b.horizon + b.horizon - 1;
    const total = 120 + b.scored[end];
    const left = 24 - b.balls[i];
    if (b.won[i] ? left <= 4 : 160 - total <= 8) n++;
    assert.equal(b.won[i] === 1, total >= 161);
    assert.equal(b.tied[i] === 1, total === 160);
  }
  const c = Fc.forecast(b).closeFinish;
  near(c.inFutures, n / b.runs, 1e-12);
  // the chance shown is that share, corrected the way 2023 says it should be: in order, inside 0 and 1, and certain stays certain
  assert.equal(Fc.toCome(b.state), 24 / 240);
  assert.equal(c.chance, Fc.finishChance(c.inFutures, 24 / 240));
  for (const left of [0, 0.1, 0.5, 1]) {
    let last = 0;
    for (let p = 0; p <= 1.0001; p += 0.01) { const q = Fc.finishChance(Math.min(1, p), left); assert.ok(q >= last && q <= 1); last = q; }
    assert.deepEqual([Fc.finishChance(0, left), Fc.finishChance(1, left)], [0, 1]);
  }
  // it makes up for sides that are better than average, so it fades as there is less left for them to do
  const moved = [1, 0.5, 0.1, 0].map((left) => 0.8 - Fc.finishChance(0.8, left));
  assert.ok(moved[0] > moved[1] && moved[1] > moved[2] && moved[2] > 0);
  near(moved[3], 0, 1e-12);
  // between the innings only the chase is left, however the first one ended
  const m = replay(FINAL_2024);
  const end = m.balls.findIndex((d) => d.inn === 2) - 1;
  assert.equal(Fc.toCome(St.at(m, end)), 0.5);
  assert.equal(Fc.toCome(Object.assign(St.at(m, end), { legal: 90, ballsLeft: 30 })), 0.5);
  assert.equal(Fc.toCome(St.at(m, overEnd(m, 1, 5))), (120 - 30 + 120) / 240);
  assert.ok(c.range.low <= c.chance && c.chance <= c.range.high);
  assert.equal(Fc.forecast(Sim.run(chaseState({}), { runs: 50, horizon: 6 })).closeFinish, null, 'not from futures cut short');
});

test('wording: the change of ends is never offered as a break from a tense finish', () => {
  let between = 0;
  for (const f of [FINAL_2019, FINAL_2024]) {
    const m = replay(f);
    for (let over = 12; over < 20; over++) {
      const v = Brain.think(m, overEnd(m, 2, over), { runs: 300 });
      const { safe } = v.risk;
      if (safe.balls >= 1) continue;
      assert.ok(safe.anyBall);
      // and the chance given is for minutes that matter, not for the seconds before the next ball
      assert.ok(X.leave(m, v).text.startsWith(`Not a good time to leave. There is ${X.aPct(v.risk.options.find((o) => o.minutes === 5).risk)} chance of missing something in the next 5 minutes`), X.leave(m, v).text);
      assert.ok(!/would keep it under/.test(X.leave(m, v, 10).text));
      if (safe.minutes >= 1) between++;
    }
  }
  assert.ok(between > 3, `only ${between} to try it on`);
});

test('wording: a single tense ball is never called a phase', () => {
  const m = replay(FINAL_2024);
  for (const t of [X.MOMENT.tense, X.SHORT.tense]) assert.ok(!/phase/i.test(t));
  const i = overEnd(m, 2, 12);
  const n = Notify.create({ sensitivity: 'high' });
  const v = Brain.think(m, i, { runs: 200, budget: null, watching: false });
  const all = Notify.candidates({ match: m, st: v.st, forecast: v.forecast, plan: null, fan: Fan.create() }).concat(n.history);
  for (const a of all.filter((x) => x.kind === 'heating')) assert.ok(/reaches 70/.test(a.body) && !/phase/.test(a.body));
  assert.match(Ask.answer('What are the chances of a close finish?', { match: m, view: v }).text, /won by 8 runs or fewer/);
});

// ---------- cricket and numbers at the edges ----------
test('edges: one run, one wicket, one ball, and nothing left', () => {
  const cases = [{ total: 160 }, { wkts: 9 }, { legal: 119, total: 158 }, { legal: 119, wkts: 9, total: 160 }, { legal: 0, wkts: 0, total: 0 }, { limits: [120, 30], legal: 24, total: 40, target: 52 }, { limits: [120, 30], legal: 29, total: 50, target: 52 }];
  for (const c of cases) {
    const st = chaseState(c);
    const b = Sim.run(st, { runs: 200 });
    const f = Fc.forecast(b);
    const r = Risk.assess(b);
    const p = Plan.decide(b, Fan.create(), { budget: 10 });
    assert.ok(b.finished.every((x) => x === 1));
    for (const v of [f.horizons[2].reach, f.closeFinish.chance, r.whole.risk, r.safe.risk]) assert.ok(v >= 0 && v <= 1, JSON.stringify(c));
    assert.ok(Number.isFinite(r.safe.minutes) && (p.values ? Number.isFinite(p.values.skip) : true));
  }
});

test('edges: abandoned, tied, all out, rain-shortened and won off a wide', () => {
  const run = (m) => { for (const i of [0, m.balls.length >> 1, m.balls.length - 1]) { const v = Brain.think(m, i, { runs: 40, budget: 20, watching: i % 2 === 0 }); for (const t of [X.back, X.leave, X.plan]) if (!v.unavailable) assert.ok(!/NaN|undefined|Infinity/.test(t(m, v).text)); } return Brain.think(m, m.balls.length - 1, { runs: 40, budget: 20 }); };
  const gone = scorer(); gone.play('1'.repeat(40)); E.push(gone.m, { status: 'end', result: { winner: null, text: 'No result' } });
  assert.equal(run(gone.m).st.over, true);
  const tie = scorer(); tie.play('1'.repeat(120)); tie.chase(); tie.play('1'.repeat(120));
  assert.equal(run(tie.m).st.over, true);
  const out = scorer(); out.play('4W'.repeat(10)); out.chase(); out.play('6666'); out.play('666');
  assert.equal(run(out.m).st.over, true);
  const wide = scorer(); wide.play('1'.repeat(120)); wide.chase(); wide.play('6'.repeat(20)); wide.play('w');
  const end = run(wide.m);
  assert.equal(end.st.over, true);
  assert.equal(end.st.legal, 20);
  const rain = scorer(); rain.play('1'.repeat(60)); E.push(rain.m, { status: 'limit', inn: 1, overs: 10 }); E.push(rain.m, { status: 'limit', inn: 2, overs: 10, target: 75 }); rain.chase(); rain.play('1'.repeat(30));
  const v = run(rain.m);
  assert.equal(v.st.over, false);
  assert.equal(v.st.need, 45);
  assert.equal(v.bundle.horizon, 30);
});

test('numbers: no setting makes an engine crash or answer NaN', () => {
  const st = chaseState({});
  for (const runs of [0, 1, -3, NaN, Infinity, 2.7, undefined, 'x']) { const b = Sim.run(st, { runs, horizon: 12 }); assert.ok(Number.isInteger(b.runs) && b.runs >= 1); assert.ok(Number.isFinite(Fc.forecast(b).horizons[0].mean)); }
  for (const horizon of [0, -1, NaN, 1e9]) assert.ok(Sim.run(st, { runs: 5, horizon }).horizon >= 1);
  for (const bad of [{ total: NaN }, { total: -1 }, { wkts: 1.5 }, { legal: 121 }, { level: NaN }, { level: 0 }, { limits: [120, 0] }, { limits: null }, { target: Infinity }]) assert.throws(() => Sim.run(Object.assign(chaseState({}), bad), { runs: 5 }), /cannot simulate/, JSON.stringify(bad));
  const one = Brain.think(demo(), 180, { runs: 1, budget: 30, watching: false });
  assert.ok(one.plan.action && Number.isFinite(one.risk.safe.minutes));
  assert.equal(one.risk.safe.untilEnd, false, 'one future proves nothing');
});

test('tension is the same for every fan; what it is worth to them is not', () => {
  const m = replay(FINAL_2024);
  const i = overEnd(m, 2, 15);
  const views = Object.keys(Fan.PROFILES).map((p) => Brain.think(m, i, { fan: Fan.create(p), runs: 200, budget: 30 }));
  assert.equal(new Set(views.map((v) => v.st.tension)).size, 1);
  assert.equal(new Set(views.map((v) => v.forecast.horizons[2].reach)).size, 1);
  assert.ok(new Set(views.map((v) => v.value.value)).size > 3);
});

test('rivals: the habit of watching the end turns up even where an over was miscounted', () => {
  const V = require('../tools/lib/viewer.js');
  const m = replay(FINAL_2024);
  const at = m.balls.findIndex((d) => d.inn === 2 && d.legalBalls === 84 && d.legal);
  const odd = Object.assign({}, m, { balls: m.balls.map((d, i) => (i === at ? Object.assign({}, d, { legalBalls: 83 }) : d)) });
  for (const x of [m, odd]) {
    const v = V.viewer(30);
    const go = V.SYSTEMS.ending(30, null, { ending: { 30: 6 } });
    for (let i = 0; i < x.balls.length; i++) { V.pass(v, x, i); go(x, i, v, null); }
    assert.equal(v.visits, 1);
    assert.ok(v.minutes > 15);
  }
});

test('rivals: a match rain cut to the same length for both sides is not scored as a full one', () => {
  const D = require('../tools/lib/dataset.js');
  const innings = (team, balls, out, target) => ({ team, target, overs: Array.from({ length: Math.ceil(balls / 6) }, (_, o) => ({ over: o, deliveries: Array.from({ length: Math.min(6, balls - 6 * o) }, (_, b) => Object.assign({ runs: { batter: 1, extras: 0, total: 1 } }, 6 * o + b < out ? { wickets: [{ kind: 'bowled' }] } : {})) })) });
  const file = (first, chase, target) => ({ info: { match_type: 'T20', overs: 20, outcome: { winner: 'A', by: { runs: 5 } } }, innings: [innings('A', ...first), innings('B', ...chase, target)] });
  const cut = 'cut short, the same for both sides';
  // balls and wickets in each innings, and the target as the file gives it
  assert.equal(D.unscored(file([120, 4], [120, 6], { overs: 20, runs: 121 })), null);
  assert.equal(D.unscored(file([66, 3], [66, 6], { overs: 11, runs: 67 })), cut);
  assert.equal(D.unscored(file([60, 10], [50, 3], { overs: 20, runs: 61 })), null, 'all out early is still a full match');
  assert.equal(D.unscored(file([60, 10], [50, 3], { overs: 12, runs: 61 })), cut, 'all out in a short one is not');
  assert.equal(D.unscored(file([60, 2], [55, 3])), cut, 'no target given');
  assert.equal(D.unscored(file([110, 9], [80, 2])), null, 'nine out, and one who could not bat');
  assert.equal(D.excluded(file([66, 3], [66, 6], { overs: 11, runs: 67 })), null, 'the models still learn from it');
});

test('advice to someone watching does not flip back and forth from ball to ball', () => {
  const m = replay(FINAL_2024);
  const flips = (remember) => {
    const c = { session: Session.create({ budget: 60 }, 'watching'), fan: Fan.create(), tolerance: 0.15, runs: 400 };
    const said = [];
    for (let i = overEnd(m, 2, 7); i < overEnd(m, 2, 17); i++) { const v = Brain.think(m, i, Object.assign(Brain.settingsOf(c), { budget: 30 })); said.push(v.plan.action); if (remember) Session.shown(c.session, v.plan); }
    return said.filter((a, k) => k && a !== said[k - 1]).length;
  };
  const changes = flips(true);
  assert.ok(changes <= 5 && changes <= flips(false), `${changes} changes of mind in ten overs; one every two overs is plenty`);
  // once told they can go, staying has to be clearly better before that is taken back
  const b = Sim.run(chaseState({ total: 108, legal: 84 }), { runs: 300 });
  const say = (toldToGo, gap) => Plan.decide(b, Fan.create(), { budget: 20, watching: true, toldToGo, brief: true, edge: gap }).action;
  const adv = Plan.decide(b, Fan.create(), { budget: 20, watching: true, brief: true }).advantage;
  const gap = { start: 0.3, leave: 0.01 - Math.min(0, adv), back: adv + 0.01 };
  assert.deepEqual([say(false, gap), say(true, gap), say(true, Object.assign({}, gap, { back: adv - 0.01 }))], ['WATCH_NOW', 'WAIT', 'WATCH_NOW']);
  // the memory belongs to the visit
  const s = Session.create({}, 'watching');
  Session.shown(s, { action: 'WAIT', why: 'value' });
  assert.equal(Session.forPlan(s).toldToGo, true);
  Session.leave(s);
  Session.watch(s);
  assert.equal(Session.forPlan(s).toldToGo, false);
});

test('wording: what is needed is said as a rate early on, and in balls at the end', () => {
  const m = replay(FINAL_2024);
  const said = (i) => X.back(m, Brain.think(m, i, { runs: 60, budget: 30, watching: true })).text;
  assert.match(said(overEnd(m, 2, 10)), /need \d+\.\d an over/);
  assert.match(said(overEnd(m, 2, 19)), /need 16 off 6 balls/);
  assert.match(said(m.balls.length - 2), /need 9 off the last ball/);
});

test('wording: no chance counted from futures is ever called certain or impossible', () => {
  assert.deepEqual([0, 0.002, 0.5, 0.994, 199 / 200, 0.998, 1].map(X.chance), ['<1%', '<1%', '50%', '99%', '>99%', '>99%', '>99%']);
  for (const m of [demo(), replay(FINAL_2024)]) for (let i = 130; i < m.balls.length - 1; i += 4) {
    const v = Brain.think(m, i, { runs: 60, budget: 20, watching: false });
    for (const t of [X.back(m, v), X.leave(m, v), X.leave(m, v, 10), X.leave(m, v, 45), X.plan(m, v)]) assert.ok(!/\b(a|an) (100|0)% chance|\((100|0)%\)/.test(t.text), t.text);
    for (const a of Notify.candidates({ match: m, st: v.st, forecast: v.forecast, plan: v.plan, fan: v.fan, tolerance: 0.15 })) assert.ok(!/(?<!\d)(100|0)% chance/.test(a.body), a.body);
  }
});

test('wording: one wicket left is one wicket, in the ping and under the meter', () => {
  const s = scorer();
  s.play('1'.repeat(120));
  s.chase();
  s.play(`${'W'.repeat(9)}${'1'.repeat(98)}${'2'.repeat(7)}`); // 112/9 after 19 overs, chasing 121
  const i = s.m.balls.length - 1;
  assert.match(s.m.balls[i].alerts.find((a) => a.kind === 'lastover').body, /need 9 off 6 with 1 wicket left/);
  assert.match(E.tensionReason(E.stateAt(s.m, i)), /only 1 wicket left/);
});

test('wording: a catch by someone the feed does not name still reads as one', () => {
  const s = scorer();
  s.play('1111');
  E.push(s.m, { inn: 1, over: 0, striker: 'A1', nonStriker: 'A2', bowler: 'B7', runs: 0, extras: 0, extra: null, wicket: { kind: 'caught', out: 'A1', fielder: null } });
  assert.equal(E.stateAt(s.m, 4).lastWicket.how, 'caught b B7');
});

test('wording: the chance of a close finish is given as a chance, not as a share of the futures it was corrected from', () => {
  const m = replay(FINAL_2024);
  const v = Brain.think(m, overEnd(m, 2, 10), { runs: 300 });
  const c = v.forecast.closeFinish;
  assert.notEqual(X.pct(c.chance), X.pct(c.inFutures));
  const said = Ask.answer('What are the chances of a close finish?', { match: m, view: v }).text;
  assert.ok(said.startsWith(`There is ${X.aPct(c.chance)} chance of a close finish`), said);
});
