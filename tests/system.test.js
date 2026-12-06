// Integration tests: the engines working together on whole matches.
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../engine.js');
const St = require('../intel/state.js');
const Sim = require('../intel/simulate.js');
const Brain = require('../intel/brain.js');
const Fan = require('../intel/fan.js');
const Notify = require('../intel/notify.js');
const X = require('../intel/explain.js');
const Ask = require('../intel/ask.js');
const V = require('../tools/lib/viewer.js');
const D = require('../tools/lib/dataset.js');
const { replay, demo, scorer, overEnd, FINAL_2024, FINAL_2019 } = require('./helpers.js');

const think = (m, i, o) => Brain.think(m, i, Object.assign({ fan: Fan.create(), runs: 200, budget: 30, watching: false }, o));
const plain = (v) => JSON.parse(JSON.stringify({ f: v.forecast, r: Object.assign({}, v.risk, { times: null }), p: v.plan, x: v.value, st: v.st }));

test('no peeking: a loaded replay gives the same answers as a match still being played', () => {
  for (const id of [FINAL_2024, FINAL_2019]) {
    const whole = replay(id);
    for (const i of [20, 77, 125, 140, 190, 222, 240]) {
      const live = replay(id, i);
      assert.equal(live.balls.length, i + 1);
      assert.deepEqual(plain(think(whole, i)), plain(think(live, i)), `${id} ball ${i}`);
    }
  }
});

test('no peeking: changing what happens next changes nothing now', () => {
  const m = replay(FINAL_2024);
  const i = overEnd(m, 2, 12);
  const before = plain(think(m, i));
  for (let k = i + 1; k < m.balls.length; k++) { m.balls[k].tension = 99; m.balls[k].wp = 0.5; m.balls[k].runs = 6; }
  assert.deepEqual(plain(think(m, i)), before);
});

test('thinking never changes the match', () => {
  const m = replay(FINAL_2024);
  const before = JSON.stringify(m);
  for (const i of [10, 125, 170, 230, m.balls.length - 1]) think(m, i);
  assert.equal(JSON.stringify(m), before);
});

test('every ball of three matches produces a full, sensible view', () => {
  for (const m of [demo(), replay(FINAL_2024), replay(FINAL_2019)]) {
    for (let i = 0; i < m.balls.length; i += 1) {
      const v = think(m, i, { runs: 40 });
      assert.equal(v.idx, i);
      assert.equal(v.unavailable, undefined);
      if (v.st.over) continue;
      assert.ok(v.forecast.horizons.every((h) => Number.isFinite(h.mean) && h.reach >= 0 && h.reach <= 1));
      assert.ok(Number.isFinite(v.risk.safe.minutes) && v.risk.safe.minutes >= 0);
      assert.ok(v.value.value >= 0 && v.value.value <= 100);
      assert.ok(['WAIT', 'WATCH_NOW', 'NOTIFY_AND_RETURN'].includes(v.plan.action));
      for (const x of [X.tension(m, v.st), X.back(m, v), X.leave(m, v), X.leave(m, v, 10), X.plan(m, v), X.value(m, v)]) {
        assert.ok(x.text.length > 10 && !/undefined|NaN|null|Infinity/.test(x.text), x.text);
      }
    }
  }
});

test('a new ball changes the forecast', () => {
  const m = replay(FINAL_2024);
  const k = m.balls.findIndex((d) => d.inn === 2 && d.wicket && d.legalBalls > 90);
  const a = think(m, k - 1, { runs: 800 });
  const b = think(m, k, { runs: 800 });
  assert.notEqual(a.forecast.horizons[2].reach, b.forecast.horizons[2].reach);
  assert.notEqual(a.st.wp, b.st.wp);
});

test('a state that cannot be forecast is reported, not guessed', () => {
  const m = replay(FINAL_2024);
  const v = Brain.think(m, 9999);
  assert.match(v.unavailable, /no ball/);
  const i = overEnd(m, 2, 5);
  m.balls[i].target = null;
  assert.match(Brain.think(m, i).unavailable, /without a target/);
});

test('a simulated viewer never goes over budget or past the call-back limit', () => {
  const tuned = { reactive: { 20: { after: 8, start: 45, leave: 30 } }, ending: { 20: 5 } };
  for (const id of [FINAL_2024, FINAL_2019]) {
    const m = replay(id);
    for (const s of ['random', 'conventional', 'classic', 'ending', 'reactive']) {
      const v = V.viewer(20);
      const go = V.SYSTEMS[s](20, E.rngFrom(1), tuned);
      for (let i = 0; i < m.balls.length; i++) { V.pass(v, m, i); go(m, i, v, null); }
      assert.ok(v.minutes <= 20 + 1e-6 && v.pings.length <= V.RULES.pings, s);
    }
    const v = V.viewer(20);
    const go = V.planned('sim');
    const fan = Fan.create();
    for (let i = 0; i < m.balls.length; i++) {
      V.pass(v, m, i);
      const d = m.balls[i];
      if (!V.legalEnd(d) || St.at(m, i).over) continue;
      go(m, i, v, { sim: { bundle: Sim.run(St.at(m, i), { runs: 150 }), fan }, edge: { start: 0.1, leave: 0.5, reserve: 1.1 } });
    }
    assert.ok(v.minutes > 0 && v.minutes <= 20 + 1e-6);
    assert.ok(v.pings.length >= 1 && v.pings.length <= V.RULES.pings);
  }
});

test('the backtest keeps its training, tuning and test matches apart by date', () => {
  assert.equal(D.splitOf('2022-12-31'), 'train');
  assert.equal(D.splitOf('2023-01-01'), 'val');
  assert.equal(D.splitOf('2023-12-31'), 'val');
  assert.equal(D.splitOf('2024-01-01'), 'test');
  for (const f of ['outcomes-2022.json']) assert.ok(require(`../tools/lib/${f}`).trainedTo <= D.SPLIT.trainTo);
});

test('looking back compares the advice with what happened, using only observed balls', () => {
  const m = replay(FINAL_2024);
  const from = overEnd(m, 2, 8);
  const to = overEnd(m, 2, 14);
  const r = X.review(m, from, to, think(m, from, { runs: 500 }));
  assert.ok(r.missed.length > 0 && r.missed.every((e) => e.idx > from && e.idx <= to));
  assert.equal(typeof r.held, 'boolean');
  assert.match(r.text, /When you left, Dip In/);
  const facts = E.windowFacts(m, from, to);
  const top = X.rankMoments(m, facts, from, to, Fan.create());
  assert.ok(top.length && top.every((e) => e.idx > from && e.idx <= to));
  assert.equal(X.review(m, from, to, null).said, null);
});

test('common questions are answered without any AI', () => {
  const m = replay(FINAL_2024);
  const i = overEnd(m, 2, 14);
  const view = think(m, i, { runs: 400 });
  const c = { match: m, view, pings: [], replan: (b) => think(m, i, { budget: b }) };
  const ask = (q) => Ask.answer(q, c);
  const want = {
    'Can India still win?': 'win', 'Can I leave for ten minutes?': 'leave', 'When should I return?': 'return',
    'What are the chances of a close finish?': 'finish', 'What happens if the next ball is a wicket?': 'what-if',
    'What happens if the next ball is a six?': 'what-if', 'Which upcoming over is likely to be most exciting?': 'best-over',
    'How should I use my remaining ten minutes?': 'budget', 'Why did I receive this notification?': 'why-ping',
    'What important events did I miss?': 'missed', 'Why is the match tension increasing?': 'why-tension',
    'How confident is this prediction?': 'confidence', 'How many runs are needed in the next over to regain control?': 'regain',
    'What if two wickets fall in the next two overs?': 'what-if', 'Why did the win chance change?': 'why-win',
  };
  for (const [q, intent] of Object.entries(want)) {
    const a = ask(q);
    assert.equal(a && a.intent, intent, q);
    assert.ok(!/undefined|NaN|null|Infinity/.test(a.text), a.text);
  }
  assert.equal(ask('Who is the umpire?'), null);
  assert.equal(ask('What is a free hit?'), null);
  // the figures in the answer are the engine's
  assert.equal(ask('Can I leave for ten minutes?').data.risk, view.risk.options.find((o) => o.minutes === 10).risk);
});

test('one-sided games, collapses and early wins all run to the end', () => {
  const s = scorer();
  s.play('6'.repeat(120));
  s.chase();
  s.play('W.W.W.W.W.W.W.W.W.W');
  const t = scorer();
  t.play('.'.repeat(119) + '1');
  t.chase();
  t.play('2');
  for (const m of [s.m, t.m]) {
    const n = Notify.create();
    for (let i = 0; i < m.balls.length; i += 1) {
      const v = think(m, i, { runs: 30 });
      Notify.consider(n, { match: m, st: v.st, forecast: v.forecast, value: v.value, plan: v.plan, fan: v.fan, mode: 'away', budget: 30, groups: {}, tolerance: 0.15 });
    }
    assert.equal(n.history[n.history.length - 1].kind, 'result');
    assert.equal(St.at(m, m.balls.length - 1).over, true);
  }
});

test('a rain-shortened chase is forecast with its own length and target', () => {
  const s = scorer();
  s.play('1'.repeat(120));
  E.push(s.m, { status: 'limit', inn: 2, overs: 8, target: 60 });
  s.chase();
  s.play('1'.repeat(12));
  const v = think(s.m, s.m.balls.length - 1);
  assert.equal(v.st.ballsLeft, 36);
  assert.equal(v.st.need, 48);
  assert.equal(v.forecast.horizons[2].covered, 18);
  assert.ok(v.bundle.horizon === 36);
});

test('a job can be dropped when a newer ball arrives, and its view says which ball it was for', () => {
  const m = replay(FINAL_2024);
  const old = Brain.begin(m, 150, { runs: 3000 });
  assert.equal(old.step(0), false);
  assert.equal(old.view, null);
  const now = Brain.think(m, 151, { runs: 50 });
  assert.equal(now.idx, 151);
  old.step(null);
  assert.equal(old.view.idx, 150);
});
