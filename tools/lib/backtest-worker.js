// One thread of tools/backtest.js. Plays each match it is given ball by ball,
// as live, with models fitted on earlier matches only (to the end of the year
// in opts.cut, 2022 unless told otherwise), and returns small per-match records
// for the main thread to add up.
const { parentPort, workerData } = require('worker_threads');
const CUT = (workerData.opts && workerData.opts.cut) || 2022;
const E = require('../../engine.js');
for (const [k, v] of Object.entries(require(`./win-model-${CUT}.json`))) if (k in E.MODEL) E.MODEL[k] = v;
const O = require('../../intel/outcomes.js');
O.use(require(`./outcomes-${CUT}.json`));
const St = require('../../intel/state.js');
const Sim = require('../../intel/simulate.js');
const Fc = require('../../intel/forecast.js');
const Risk = require('../../intel/risk.js');
const Fan = require('../../intel/fan.js');
const Plan = require('../../intel/plan.js');
const Session = require('../../intel/session.js');
const Notify = require('../../intel/notify.js');
const Brain = require('../../intel/brain.js');
const D = require('./dataset.js');
const V = require('./viewer.js');
const LEVELS = require(`./levels-${CUT}.json`);

const HORIZONS = [6, 12, 18];
const ABSENCES = [3, 5, 10, 15];
const PROFILES = ['batting', 'bowling', 'closefinish'];
const casual = Fan.create('casual');
const blind = Fan.create('casual'); // the same fan with every tension-based ingredient removed
blind.base.competitive = 0;
blind.base.finale = 0;

const marginOf = (cs) => (cs.info.outcome && cs.info.outcome.by) || {};
const seedFor = (file) => { let h = 7; for (const c of file) h = (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0; return h; };

// What really followed each over: did tension reach 70 within H balls, did something worth seeing come within T minutes?
function truth(m, i) {
  const B = m.balls;
  const st = { legal: B[i].legalBalls, inn: B[i].inn };
  const reach = HORIZONS.map(() => 0);
  let k = 0;
  for (let j = i + 1; j < B.length && k < 18; j++) {
    if (B[j].legal) k++;
    if (B[j].legal && B[j].tension >= 70) HORIZONS.forEach((h, q) => { if (k <= h) reach[q] = 1; });
  }
  // Moments, by the same rules the forecast counts.
  const last = B.length - 1;
  let j = i;
  while (j < last && B[j + 1].t - B[i].t <= 30) j++;
  const what = St.happened(m, i, j);
  const NEVER = 999;
  const by = Object.fromEntries(St.EVENTS.map((e) => [e, what[e] == null ? NEVER : B[what[e]].t - B[i].t]));
  const first = Math.min(...Object.values(by));
  return { reach, miss: ABSENCES.map((a) => (first <= a ? 1 : 0)), first, by, st };
}

// ---------- 1. training matches: the averages a system without simulation would use ----------
const HISTORY = ['n', 'reward', 'minutes', 'minutes2', 'val', 'bonus', 'endAt', 'endAt2']; // as in Plan.chainFrom
function prepare(files) {
  const X = Plan.XT;
  const size = 40 * X;
  const c = { go: new Array(size * (X + 1)).fill(0), jump: new Array(size * (X + 1)).fill(0) };
  for (const k of HISTORY) c[k] = new Array(size).fill(0);
  const ref = {}; // "slot|bin" at the end of an over: how often each thing followed
  let matches = 0;
  for (const f of files) {
    const cs = D.read(f);
    if (D.excluded(cs)) continue;
    const m = D.play(cs, LEVELS);
    matches++;
    const slots = V.realSlots(m);
    const value = V.worth(slots, Fan.weights(casual));
    for (let s = 0; s < 40; s++) {
      const x = slots[s];
      if (!x.n) continue;
      const i = s * X + Plan.tensionBin(x.open);
      c.n[i]++;
      c.minutes[i] += x.minutes;
      c.minutes2[i] += x.minutes * x.minutes;
      c.reward[i] += x.minutes * (value[s] - Plan.COST.minute);
      c.val[i] += value[s];
      if (s === V.slotOf(m.balls[m.balls.length - 1])) {
        const b = V.endBonus(m, slots, Fan.weights(casual));
        c.bonus[i] += b;
        c.endAt[i] += b * x.minutes;
        c.endAt2[i] += b * x.minutes * x.minutes;
      }
      if (s + 1 < 40 && slots[s + 1].n) c.go[i * (X + 1) + Plan.tensionBin(slots[s + 1].open)]++;
      else if (s < 19 && slots[20].n) c.jump[i * (X + 1) + Plan.tensionBin(slots[20].open)]++;
      else c.go[i * (X + 1) + X]++;
    }
    m.balls.forEach((d, i) => {
      if (!V.legalEnd(d) || i === m.balls.length - 1) return;
      const t = truth(m, i);
      const key = `${V.slotOf(d)}|${Plan.tensionBin(d.tension)}`;
      const r = ref[key] || (ref[key] = { n: 0, reach: [0, 0, 0], miss: [0, 0, 0, 0] });
      r.n++;
      t.reach.forEach((y, q) => { r.reach[q] += y; });
      t.miss.forEach((y, q) => { r.miss[q] += y; });
    });
  }
  return { matches, chain: c, ref };
}

// ---------- 2. tuning matches: choose thresholds ----------
const net = (s) => s.gain - Plan.COST.minute * s.minutes - Plan.pingCost(casual.patience) * s.pings;
function tune(files, o) {
  const R = {}; // reactive rules
  const H = {}; // forecast-only trigger
  const N = {}; // how many overs of the ending to watch
  let matches = 0;
  for (const f of files) {
    const cs = D.read(f);
    if (D.excluded(cs)) continue;
    matches++;
    const runs = [];
    for (const b of V.RULES.budgets) {
      for (const after of [0, 4, 8, 10, 12, 14, 16]) for (const start of [25, 35, 45, 55, 62, 70]) for (const leave of [15, 30, 45]) {
        runs.push({ at: R, key: `${b}|${after}|${start}|${leave}`, v: V.viewer(b), go: V.SYSTEMS.reactive(b, null, { reactive: { [b]: { after, start, leave } } }) });
      }
      for (let overs = Math.max(1, Math.floor(b / 6)); overs <= Math.min(20, Math.ceil(b / 4)); overs++) runs.push({ at: N, key: `${b}|${overs}`, v: V.viewer(b), go: V.SYSTEMS.ending(b, null, { ending: { [b]: overs } }) });
      for (const heat of [0.3, 0.45, 0.6, 0.75]) runs.push({ at: H, key: `${b}|${heat}`, v: V.viewer(b), go: V.forecastOnly(heat) });
    }
    const m = follow(cs, f, o, runs, { plan: true });
    const slots = V.realSlots(m);
    const value = V.worth(slots, Fan.weights(casual));
    const mo = V.moments(m, marginOf(cs));
    const bonus = V.endBonus(m, slots, Fan.weights(casual));
    for (const r of runs) r.at[r.key] = (r.at[r.key] || 0) + net(V.score(m, r.v, slots, value, mo, bonus));
  }
  return { matches, R, H, N };
}

/* Plays a match live and lets every viewer in `runs` react after each ball.
   Simulations are run at the end of each over, after a wicket, and when the
   meter jumps, and shared by every system that uses them. */
function follow(cs, f, o, runs, use, each) {
  let lastT = 0;
  return D.play(cs, LEVELS, (m, i) => {
    const d = m.balls[i];
    for (const r of runs) V.pass(r.v, m, i);
    const ended = (d.inn === 2 && (d.total >= d.target || d.wkts >= 10 || d.legalBalls >= d.limits[1]));
    const decide = !ended && (V.legalEnd(d) || d.wicket || Math.abs(d.tension - lastT) >= 12);
    let ctx = null;
    if (decide && use.plan) {
      lastT = d.tension;
      const st = St.at(m, i);
      const t0 = performance.now();
      const bundle = Sim.run(st, { runs: o.runs, seed: seedFor(f) + i });
      const simMs = performance.now() - t0;
      ctx = { reach: Fc.forecast(bundle).horizons[2].reach };
      ctx.sim = { bundle, fan: casual, chain: Plan.chainFrom(bundle, casual) };
      if (use.mix) for (const w of use.mix) ctx[`mix${w}`] = { bundle, fan: casual, chain: blend(ctx.sim.chain, o.fixed, w) };
      if (use.ablate) {
        ctx.fixed = { bundle, fan: casual, chain: Object.assign({}, o.fixed, { from: bundle.slot.from, fav: false, X: Plan.XT }) };
        ctx.blind = { bundle, fan: blind, chain: Plan.chainFrom(bundle, blind) };
        for (const p of PROFILES) { const fan = Fan.create(p); ctx[p] = { bundle, fan, chain: Plan.chainFrom(bundle, fan) }; }
      }
      if (each) each(m, i, st, bundle, simMs);
    }
    for (const r of runs) r.go(m, i, r.v, ctx);
  });
}

// Part this match's own futures, part what history says about such overs.
function blend(a, h, w) {
  const out = Object.assign({}, a);
  const parts = ['reward', 'minutes', 'minutes2', 'val', 'bonus', 'endAt', 'endAt2'];
  for (const k of parts.concat('go', 'jump')) { out[k] = new Float64Array(a[k].length); for (let j = 0; j < out[k].length; j++) out[k][j] = (1 - w) * a[k][j] + w * h[k][j]; }
  for (let c = 0; c < a.minutes.length; c++) if (!a.minutes[c] || !h.minutes[c]) { // an over only one of them knows
    for (const k of parts) out[k][c] = a[k][c];
    for (let y = 0; y <= a.X; y++) for (const k of ['go', 'jump']) out[k][c * (a.X + 1) + y] = a[k][c * (a.X + 1) + y];
  }
  // a part-over now in progress is this match's alone
  for (let x = 0; x < a.X; x++) { const c = a.from * a.X + x; for (const k of parts) out[k][c] = a[k][c]; }
  return out;
}

// ---------- 2b. the same tuning matches: planner variants, side by side ----------
function study(files, o) {
  const out = [];
  for (const f of files) {
    const cs = D.read(f);
    if (D.excluded(cs)) continue;
    const runs = [];
    for (const b of V.RULES.budgets) {
      for (const x of o.variants) runs.push({ name: x.name, b, v: V.viewer(b), go: V.planned(x.mix ? `mix${x.mix}` : x.history ? 'fixed' : 'sim', x.how) });
      runs.push({ name: 'ending', b, v: V.viewer(b), go: V.SYSTEMS.ending(b, null, o.tuned) });
    }
    const m = follow(cs, f, o, runs, { plan: true, ablate: o.variants.some((x) => x.history), mix: [...new Set(o.variants.map((x) => x.mix).filter(Boolean))] });
    const mo = V.moments(m, marginOf(cs));
    const slots = V.realSlots(m);
    const value = V.worth(slots, Fan.weights(casual));
    const bonus = V.endBonus(m, slots, Fan.weights(casual));
    const row = { date: cs.info.dates[0], close: mo.close ? 1 : 0, sys: {} };
    for (const r of runs) {
      const s = V.score(m, r.v, slots, value, mo, bonus);
      const card = ['finish', 'wicket', 'cluster', 'milestone'].reduce((a, k) => (s.by[k] ? [a[0] + s.by[k][0], a[1] + s.by[k][1]] : a), [0, 0]);
      row.sys[`${r.name}|${r.b}`] = [s.gain, net(s), s.minutes, s.by.finish ? s.by.finish[0] : 0, card[0], card[1], s.pings, s.good, s.over, s.cutShort].map((v) => +v.toFixed(4));
    }
    out.push(row);
    parentPort.postMessage({ tick: 1 });
  }
  return out;
}

// ---------- the app itself, with someone at the other end ----------
/* Not the planner on its own but everything the app does with a ball:
   Brain.react, the same function app.js calls, at the number of futures it uses
   while the fan is away, with its notification filter and its default pings
   switched on. The fan comes when called (after `delay` minutes, or not at all
   with chance `ignore`), and goes when the plan says they can. */
const APP_GROUPS = { tense: true, wickets: true, overs: false, breaks: true };
function appFan(budget, how) {
  const h = Object.assign({ name: 'app', delay: V.RULES.delay, ignore: 0, pings: V.RULES.pings, minVisit: V.RULES.minVisit, profile: 'casual' }, how);
  const v = V.viewer(budget, { pings: h.pings, minVisit: h.minVisit });
  return { h, b: budget, v, fan: Fan.create(h.profile), notifier: Notify.create({ limit: h.pings }), news: 0, calls: 0, ignored: 0 };
}
function appBall(a, m, i, st, bundle, rng) {
  const { v, h, fan } = a;
  const c = { session: v.s, notifier: a.notifier, fan, tolerance: Risk.TOLERANCE, runs: bundle.runs, groups: APP_GROUPS, planner: h.planner };
  c.view = Object.assign({ idx: i, st, bundle, fan }, Brain.read(bundle, Object.assign({}, Brain.SETTINGS, Brain.settingsOf(c)), fan));
  const away = !v.watching;
  const { sent } = Brain.react(m, i, c);
  if (away && sent && !sent.always) {
    if (sent.role === 'info') a.news++;
    else {
      a.calls++;
      v.pings.push({ at: i, why: sent.kind });
      if (rng() < h.ignore) a.ignored++;
      else if (v.s.arrives == null) v.s.arrives = m.balls[i].t + h.delay;
    }
  }
  if (v.watching && c.view.plan && c.view.plan.action === 'WAIT') V.go(v);
}
function appMatch(cs, f, o, list) {
  const rng = E.rngFrom(seedFor(f) ^ 0x2f6e2b1);
  return D.play(cs, LEVELS, (mm, i) => {
    for (const a of list) V.pass(a.v, mm, i);
    const d = mm.balls[i];
    if (d.inn === 2 && (d.total >= d.target || d.wkts >= 10 || d.legalBalls >= d.limits[1])) return;
    const st = St.at(mm, i);
    const bundle = Sim.run(st, { runs: o.appRuns || Brain.AWAY_RUNS, seed: seedFor(f) + i });
    for (const a of list) appBall(a, mm, i, st, bundle, rng);
  });
}
const appScore = (a, m, slots, value, mo, bonus, flat) => Object.assign(V.score(m, a.v, slots, value, mo, bonus, flat), { news: a.news, calls: a.calls, ignored: a.ignored, interruptions: Notify.used(a.notifier), limit: a.h.pings });

// Different people, same app: how much does it lean on the fan doing as assumed?
function people(files, o) {
  const out = [];
  for (const f of files) {
    const cs = D.read(f);
    if (D.excluded(cs)) continue;
    const list = o.people.map((h) => appFan(h.budget || 30, h));
    const m = appMatch(cs, f, o, list);
    const mo = V.moments(m, marginOf(cs));
    const slots = V.realSlots(m);
    const row = { close: mo.close ? 1 : 0, oneSided: mo.oneSided ? 1 : 0, sys: {} };
    for (const a of list) {
      const w = Fan.weights(a.fan);
      const s = appScore(a, m, slots, V.worth(slots, w), mo, V.endBonus(m, slots, w));
      row.sys[a.h.name] = { gain: s.gain, minutes: s.minutes, finish: s.by.finish ? s.by.finish[0] : 0, calls: s.calls, news: s.news, good: s.good, over: s.over, cutShort: s.cutShort, past: s.interruptions > s.limit ? 1 : 0 };
    }
    out.push(row);
    parentPort.postMessage({ tick: 1 });
  }
  return out;
}

// ---------- 3. test matches ----------
function test(files, o) {
  const out = [];
  for (const f of files) {
    const cs = D.read(f);
    if (D.excluded(cs)) continue;
    const rng = E.rngFrom(seedFor(f));
    const runs = [];
    for (const b of V.RULES.budgets) {
      for (const s of ['random', 'conventional', 'ending', 'classic', 'reactive']) runs.push({ name: s, b, v: V.viewer(b), go: V.SYSTEMS[s](b, rng, o.tuned) });
      runs.push({ name: 'planned', b, v: V.viewer(b), go: V.planned('sim') });
      runs.push({ name: 'noSimulation', b, v: V.viewer(b), go: V.planned('fixed', { ending: 1, miss: 0 }) });
      for (const x of o.variants || []) if (b === 30 || !x.ablation) runs.push({ name: x.name, b, v: V.viewer(b), go: V.planned(x.mix ? `mix${x.mix}` : 'sim', x.how) });
      if (b === 30) {
        runs.push({ name: 'noPlanner', b, v: V.viewer(b), go: V.forecastOnly(o.tuned.heat[b]) });
        runs.push({ name: 'noTension', b, v: V.viewer(b), go: V.planned('blind') });
        for (const p of PROFILES) runs.push({ name: `as:${p}`, b, v: V.viewer(b), go: V.planned(p) });
      }
    }
    const says = []; // forecasts at the end of each over, to check later
    const times = [];
    const m = follow(cs, f, o, runs, { plan: true, ablate: true, mix: [...new Set((o.variants || []).map((x) => x.mix).filter(Boolean))] }, (mm, i, st, bundle, ms) => {
      times.push(ms);
      if (!V.legalEnd(mm.balls[i])) return;
      const fc = Fc.forecast(bundle);
      const r = Risk.assess(bundle, { choices: ABSENCES });
      says.push({ i, reach: fc.horizons.map((h) => h.reach), miss: r.options.map((x) => x.risk), by: r.options[2].by, low: fc.horizons[2].low, high: fc.horizons[2].high,
        safe: [0.05, 0.15, 0.35].map((q) => Math.min(30, r.times[Math.floor(q * r.times.length)] - 0.01)), win: bundle.rawWin, wp: st.wp, inn: st.inn, close: fc.closeFinish.chance, closeRaw: fc.closeFinish.inFutures, end: [r.safe.untilEnd ? 1 : 0, r.whole.risk] });
    });
    const mo = V.moments(m, marginOf(cs));
    const slots = V.realSlots(m);
    const value = V.worth(slots, Fan.weights(casual));
    const bonus = V.endBonus(m, slots, Fan.weights(casual));
    const last = m.balls[m.balls.length - 1];
    const res = { file: f, date: cs.info.dates[0], gender: cs.info.gender, balls: m.balls.length, length: last.t, close: mo.close ? 1 : 0, tight: mo.tight ? 1 : 0, lastBall: mo.lastBall ? 1 : 0, oneSided: mo.oneSided ? 1 : 0, chaseWon: m.result.winner === m.chase ? 1 : 0, best: {}, sys: {}, total: {}, simMs: times };
    for (const x of mo.list) res.total[x.kind] = (res.total[x.kind] || 0) + 1;
    for (const b of V.RULES.budgets) res.best[b] = V.oracle(slots, value, b, bonus, V.slotOf(last));
    const flat = V.others(slots, Fan.weights(casual));
    for (const r of runs) {
      const s = V.score(m, r.v, slots, value, mo, bonus, flat);
      s.net = net(s);
      // How the plan would have served each kind of fan, with and without knowing who they are.
      if (r.b === 30 && (r.name === 'planned' || r.name.startsWith('as:'))) {
        s.fans = {};
        for (const p of PROFILES) {
          if (r.name !== 'planned' && r.name !== `as:${p}`) continue;
          const w = Fan.weights(Fan.create(p));
          s.fans[p] = V.score(m, r.v, slots, V.worth(slots, w), mo, V.endBonus(m, slots, w)).gain;
        }
      }
      (res.sys[r.b] || (res.sys[r.b] = {}))[r.name] = s;
    }
    if (o.app && (o.app === 1 || seedFor(f.split(/[\\/]/).pop()) % o.app === 0)) {
      const list = V.RULES.budgets.map((b) => appFan(b));
      appMatch(cs, f, o, list);
      for (const a of list) { const s = appScore(a, m, slots, value, mo, bonus, flat); s.net = net(s); res.sys[a.b].app = s; }
      res.app = 1;
    }
    // Score the forecasts against what followed.
    res.fc = [];
    for (const s of says) {
      if (s.i >= m.balls.length - 1) continue;
      const t = truth(m, s.i);
      const d = m.balls[s.i];
      const key = `${V.slotOf(d)}|${Plan.tensionBin(d.tension)}`;
      const g = o.ref[key];
      const base = (a, q) => (g ? (a[q] + 0.5) / (g.n + 1) : 0.1);
      let sum = 0;
      let k = 0;
      for (let j = s.i + 1; j < m.balls.length && k < 18; j++) if (m.balls[j].legal) { sum += m.balls[j].tension; k++; }
      const ahead = Math.min(18, d.inn === 1 ? 18 : 120 - d.legalBalls); // the balls the forecast covers; after the match ends they count as 0, as they do in it
      res.fc.push({
        inn: s.inn, reach: s.reach, reachY: t.reach, reachB: HORIZONS.map((_, q) => base(g ? g.reach : [], q)),
        miss: s.miss, missY: t.miss, missB: ABSENCES.map((_, q) => base(g ? g.miss : [], q)),
        kinds: St.EVENTS.map((e) => [s.by[e], t.by[e] <= 10 ? 1 : 0]),
        inBand: sum / ahead >= s.low - 0.5 && sum / ahead <= s.high + 0.5 ? 1 : 0,
        close: s.close, closeRaw: s.closeRaw, closeY: mo.close ? 1 : 0, end: s.end,
        safe: s.safe, first: t.first, tension: d.tension, left: last.t - d.t, win: s.win, wp: s.wp,
      });
    }
    if (o.pings) res.notify = pings(cs, f, o);
    out.push(res);
    parentPort.postMessage({ tick: 1 });
  }
  return out;
}

// ---------- 4. the notification engine, ball by ball, for someone away all match ----------
function pings(cs, f, o) {
  const n = Notify.create({ limit: 6 });
  const classic = [];
  const groups = { tense: true, wickets: false, overs: false, breaks: false };
  const m = D.play(cs, LEVELS, (mm, i) => {
    const d = mm.balls[i];
    if (d.alerts.some((a) => a.group === 'tense')) classic.push(i);
    const st = St.at(mm, i);
    if (st.over || (d.inn === 2 && (d.total >= d.target || d.wkts >= 10))) return;
    const bundle = Sim.run(st, { runs: 200, horizon: Notify.RULES.ahead, seed: seedFor(f) + i });
    Notify.consider(n, { match: mm, st, forecast: Fc.forecast(bundle), value: Fan.valueNow(bundle, casual), plan: null, fan: casual, mode: 'away', budget: null, groups, tolerance: 0.15 });
  });
  const B = m.balls;
  const mo = V.moments(m, marginOf(cs));
  const after = (i, legal) => { let j = i; while (j + 1 < B.length && B[j + 1].inn === B[i].inn && B[j + 1].legalBalls <= B[i].legalBalls + legal) j++; return j; };
  const tenseWithin = (i, legal) => { const e = after(i, legal); for (let j = i; j <= e; j++) if (B[j].tension >= 70) return j; return -1; };
  const moment = (i) => { const e = after(i, 30); return mo.list.some((x) => x.kind !== 'swing' && x.kind !== 'late' && x.at > i && x.at <= e) ? 1 : 0; };
  const sent = n.history.filter((h) => !h.always);
  const heat = sent.filter((h) => h.kind === 'heating').map((h) => { const j = tenseWithin(h.idx, Notify.RULES.ahead); return { hit: j >= 0 ? 1 : 0, lead: j >= 0 ? B[j].legalBalls - B[h.idx].legalBalls : null }; });
  const firstIn = (list) => { const k = list.find((i) => B[i].inn === 2); return k == null ? null : B[B.length - 1].legalBalls - B[k].legalBalls; };
  return {
    close: mo.close ? 1 : 0, oneSided: mo.oneSided ? 1 : 0, heat,
    smart: { sent: sent.length, good: sent.reduce((a, h) => a + moment(h.idx), 0), lead: firstIn(sent.map((h) => h.idx)), kinds: sent.map((h) => h.kind) },
    classic: { sent: classic.length, good: classic.reduce((a, i) => a + moment(i), 0), lead: firstIn(classic) },
  };
}

const { mode, files, opts } = workerData;
parentPort.postMessage({ result: { prepare, tune, study, test, people }[mode](files, opts) });
