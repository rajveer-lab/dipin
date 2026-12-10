// The backtest's simulated viewer, the systems it compares, and the yardsticks.
//
// The viewer (an assumption, the same for every system; no real people were
// tested): has B minutes for the match, accepts at most PINGS call-backs,
// turns up one minute after a ping, watches for at least MIN_VISIT minutes,
// and never watches the innings break. Minutes, visits and call-backs are kept
// by intel/session.js, the same rules the app runs on, with the budget strict.
//
// Every system decides after a ball from balls up to that ball only.
const St = require('../../intel/state.js');
const Fan = require('../../intel/fan.js');
const Plan = require('../../intel/plan.js');
const Session = require('../../intel/session.js');
const E = require('../../engine.js');

const RULES = { pings: 4, delay: 1, minVisit: 4, budgets: [15, 30, 60] };
const SLOTS = 40;
const slotOf = (d) => (d.inn - 1) * 20 + Math.min(19, d.over);

// ---------- what really happened, over by over ----------
// The same ingredients the simulator records, read off the real match.
function realSlots(m) {
  const S = Array.from({ length: SLOTS }, () => ({ n: 0, tension: 0, boundaries: 0, wickets: 0, milestone: 0, favourite: 0, teamBats: 0, swing: 0, comeback: 0, finale: 0, minutes: 0, open: 0 }));
  let bat = {};
  let inn = 0;
  let low = 1;
  let high = 0;
  let wpOpen = 0.5;
  let prev = null;
  let slot = -1;
  for (const d of m.balls) {
    if (d.inn !== inn) { inn = d.inn; bat = {}; }
    const s = slotOf(d);
    const x = S[s];
    if (s !== slot) { slot = s; wpOpen = prev ? prev.wp : 0.5; x.open = prev && prev.inn === d.inn ? prev.tension : E.tensionOf(d.inn, 0, 0, 0, d.target, false, E.levelOf(m), d.limits, E.edgeOf(m)).tension; }
    x.n++;
    x.tension += d.tension;
    x.minutes += prev && prev.inn === d.inn ? d.t - prev.t : St.PACE.ball;
    if (d.runs === 4 || d.runs >= 6) x.boundaries++;
    if (d.wicket && d.wicket.kind !== 'retired') x.wickets++;
    const before = bat[d.striker] || 0;
    bat[d.striker] = before + d.runs;
    if ((before < 50 && bat[d.striker] >= 50) || (before < 100 && bat[d.striker] >= 100)) x.milestone = 1;
    x.swing = Math.max(x.swing, Math.abs(d.wp - wpOpen));
    low = Math.min(low, d.wp);
    high = Math.max(high, d.wp);
    if ((low <= 0.2 && d.wp >= 0.4) || (high >= 0.8 && d.wp <= 0.6)) x.comeback = 1;
    const over = d.inn === 2 && (d.total >= d.target || d.wkts >= 10 || d.legalBalls >= 120);
    if (d.inn === 2 && 120 - d.legalBalls < 18 && !over) x.finale = Math.max(x.finale, 1 - Math.abs(2 * d.wp - 1));
    prev = d;
  }
  return S;
}
// Joy per minute of each over, for a fan with these weights (Fan.joy).
function endBonus(m, slots, weights) { const s = slots[slotOf(m.balls[m.balls.length - 1])]; return Fan.ending(s.finale, weights.finale); }
function worth(slots, weights) {
  const w = Fan.vector(weights);
  w[4] = 0; w[5] = 0; // no favourites in the backtest
  const a = new Float64Array(Fan.PARTS.length);
  return slots.map((x) => (x.n ? Fan.joy(Fan.join(w, Fan.amounts(x, a), -1), x.finale, w[8]) : 0));
}

/* ---------- moments that matter ----------
   Fixed before the test matches were scored. The first four use only the
   scorecard, so a system cannot look good just by agreeing with our own
   tension formula. The last is from the win model and is reported apart.
     finish     the last 12 balls of a match won by 8 runs or fewer, or with 4
                balls or fewer to spare
     wicket     a batter on 30 or more is out
     cluster    three wickets inside 15 deliveries
     milestone  a fifty or a hundred
     late       a four or six in the last five overs of one of those close finishes
     swing      an over that moves the win chance by 15 points or more */
function moments(m, margin) {
  const B = m.balls;
  const out = [];
  let bat = {};
  let inn = 0;
  let falls = [];
  let lastCluster = -99;
  const last = B[B.length - 1];
  const ballsLeft = 120 - last.legalBalls;
  const close = (margin.runs && margin.runs <= 8) || (margin.wickets && ballsLeft <= 4);
  B.forEach((d, i) => {
    if (d.inn !== inn) { inn = d.inn; bat = {}; falls = []; }
    const before = bat[d.striker] || 0;
    bat[d.striker] = before + d.runs;
    if ((before < 50 && bat[d.striker] >= 50) || (before < 100 && bat[d.striker] >= 100)) out.push({ kind: 'milestone', at: i });
    if (d.wicket && d.wicket.kind !== 'retired') {
      falls.push(i);
      if ((bat[d.wicket.out] || 0) >= 30) out.push({ kind: 'wicket', at: i });
      const third = falls[falls.length - 3];
      if (third != null && i - third <= 14 && i - lastCluster > 14) { out.push({ kind: 'cluster', at: i }); lastCluster = i; }
    }
  });
  if (close) {
    out.push({ kind: 'finish', at: B.length - 1, from: Math.max(0, B.length - 12) });
    B.forEach((d, i) => { if (d.inn === 2 && d.legalBalls > 90 && (d.runs === 4 || d.runs === 6)) out.push({ kind: 'late', at: i }); });
  }
  let start = 0;
  for (let i = 1; i <= B.length; i++) {
    if (i === B.length || slotOf(B[i]) !== slotOf(B[start])) {
      const a = start > 0 ? B[start - 1].wp : 0.5;
      if (Math.abs(B[i - 1].wp - a) >= 0.15) out.push({ kind: 'swing', at: i - 1, from: start });
      start = i;
    }
  }
  // tight: closer still, by 3 runs or fewer or with a ball or none to spare. Down to the last ball.
  return { list: out, close, tight: (margin.runs && margin.runs <= 3) || (margin.wickets && ballsLeft <= 1), lastBall: close && (ballsLeft === 0 && (margin.wickets || (margin.runs && margin.runs <= 6))), oneSided: (margin.runs && margin.runs >= 30) || (margin.wickets && (ballsLeft >= 24 || margin.wickets >= 7)) };
}

// ---------- the viewer ----------
function viewer(budget, opts) {
  const o = Object.assign({}, RULES, opts);
  const s = Session.create({ budget, strict: true, minSession: o.minVisit, pings: o.pings, delay: o.delay }, 'away');
  return {
    s, budget, seen: [], pings: [], cutShort: 0,
    get left() { return Session.left(s); }, get watching() { return s.mode === 'watching'; }, get pingsLeft() { return Session.pingsLeft(s); },
    get minVisit() { return s.rules.minSession; }, get arrives() { return s.arrives; }, get minutes() { return s.spent; }, get visits() { return s.visits; },
  };
}
// The viewer goes. Counted if the visit was shorter than the minimum with minutes still in hand.
function go(v) { if (!v.watching) return; if (Session.owed(v.s) > 0.01) v.cutShort++; Session.leave(v.s); }
// Time passes: ball i of match m has just been bowled.
function pass(v, m, i) {
  const d = m.balls[i];
  const p = i > 0 ? m.balls[i - 1] : null;
  if (Session.pass(v.s, p, d, true)) v.seen.push(i);
  if (d.inn === 1 && (d.wkts >= 10 || d.legalBalls >= (d.limits || [120])[0])) Session.leave(v.s); // off at the break
  if (v.s.arrives != null && d.t >= v.s.arrives) { v.s.arrives = null; if (!Session.usedUp(v.s)) Session.watch(v.s); }
}
function call(v, m, i, why) {
  if (v.watching || v.s.arrives != null || Session.usedUp(v.s) || v.pingsLeft <= 0) return false;
  v.s.used++;
  v.pings.push({ at: i, why });
  v.s.arrives = m.balls[i].t + v.s.rules.delay;
  return true;
}
// Turning up unprompted costs no ping.
function open(v) { if (!v.watching && !Session.usedUp(v.s)) Session.watch(v.s, false); }
const free = (v) => v.watching && Session.owed(v.s) <= 0.01;

// ---------- the systems ----------
/* Each is (m, i, v, ctx): ball i has been bowled; maybe call the viewer or let
   them go. ctx carries what the predictive systems worked out at this ball. */
const legalEnd = (d) => d.legal && d.legalBalls % 6 === 0;
const SYSTEMS = {
  // A: the same minutes at random through a scheduled 200-minute match, in four equal visits
  random(budget, rng) {
    const each = budget / RULES.pings;
    const starts = Array.from({ length: RULES.pings }, () => rng() * 200).sort((a, b) => a - b);
    let k = 0;
    return (mm, i, v) => {
      const t = mm.balls[i].t;
      if (v.watching && v.s.sat >= each) Session.leave(v.s);
      if (k < starts.length && t >= starts[k]) { k++; open(v); }
    };
  },
  // B: an ordinary score app: a ping for every wicket, fifty or hundred and the start of each innings; one over each
  conventional() {
    let bat = {};
    let inn = 0;
    return (m, i, v) => {
      const d = m.balls[i];
      if (free(v)) go(v);
      let hit = null;
      if (d.inn !== inn) { inn = d.inn; bat = {}; hit = 'start'; }
      const b = bat[d.striker] || 0;
      bat[d.striker] = b + d.runs;
      if ((b < 50 && bat[d.striker] >= 50) || (b < 100 && bat[d.striker] >= 100)) hit = 'milestone';
      if (d.wicket && d.wicket.kind !== 'retired') hit = 'wicket';
      if (hit) call(v, m, i, hit);
    };
  },
  // C: Dip In as it was: its own tense and last-over pings; stay while the verdict is better than "safe to step away"
  classic() {
    return (m, i, v) => {
      const d = m.balls[i];
      if (free(v) && d.tension < 45) go(v);
      if (d.alerts.some((a) => a.group === 'tense')) call(v, m, i, 'tense');
    };
  },
  // No app at all, the habit many fans already have: turn up for the last few overs of the chase
  ending(budget, rng, tuned) {
    const overs = tuned.ending[budget];
    let come = false; // at that point or, where an over was miscounted, the first ball after it
    return (m, i, v) => { const d = m.balls[i]; if (!come && d.inn === 2 && d.legalBalls >= 120 - overs * 6) { come = true; open(v); } };
  },
  // D: tuned rules on the match as it stands, no look ahead: not before an over, and only above a tension
  reactive(budget, rng, tuned) {
    const p = tuned.reactive[budget];
    return (mm, i, v) => {
      const d = mm.balls[i];
      if (free(v) && d.tension < p.leave) go(v);
      if (d.inn === 2 && d.legalBalls >= p.after * 6 && d.tension >= p.start) call(v, mm, i, 'tension');
    };
  },
};
/* The planner, given a chain per decision (simulated, or the historical one for
   the ablation). `how` are its settings, if not the ones the app uses. */
function planned(key, how) {
  return (m, i, v, ctx) => {
    const c = ctx && ctx[key];
    if (!c || v.arrives != null) return;
    let { chain } = c;
    if (how && how.prior && key === 'sim') { c.by = c.by || {}; chain = c.by[how.prior] || (c.by[how.prior] = Plan.chainFrom(c.bundle, c.fan, how.prior)); }
    const p = Plan.decide(c.bundle, c.fan, Object.assign(Session.forPlan(v.s), { patience: c.fan.patience, brief: true }, how), chain);
    if (v.watching) { if (p.action === 'WAIT') go(v); } else if (p.action === 'NOTIFY_AND_RETURN') call(v, m, i, 'plan');
  };
}
// Forecast without the planner: call when a tense phase is likely, stay while it is
function forecastOnly(heat) {
  return (m, i, v, ctx) => {
    const r = ctx && ctx.reach;
    if (r == null) return;
    const d = m.balls[i];
    if (free(v) && d.tension < 45 && r < 0.35) go(v);
    if (r >= heat) call(v, m, i, 'forecast');
  };
}

/* ---------- other yardsticks ----------
   Joy is our own definition, and the planner is built to collect something like
   it. So the same viewings are also scored by measures it was not built for:
     flat      the same value for the fan, but not squared and with nothing extra for a finish
     noEnding  joy without the bonus for the last ball
     tension   tension times minutes, nothing personal in it at all */
function others(slots, weights) {
  const w = Fan.vector(weights);
  w[4] = 0; w[5] = 0;
  const a = new Float64Array(Fan.PARTS.length);
  return slots.map((x) => (x.n ? Fan.join(w, Fan.amounts(x, a), 8) : 0));
}

// ---------- scoring one viewing ----------
// value: joy per minute by over; bonus: for seeing the last ball (both from intel/fan.js)
function score(m, v, slots, value, mo, bonus, flatValue) {
  const seen = new Set(v.seen);
  let gain = 0;
  let flat = 0;
  let tension = 0;
  for (const i of v.seen) {
    const d = m.balls[i];
    const dt = d.t - m.balls[i - 1].t;
    gain += dt * value[slotOf(d)];
    if (flatValue) flat += dt * flatValue[slotOf(d)];
    tension += dt * d.tension;
  }
  const noEnding = gain;
  if (seen.has(m.balls.length - 1)) gain += bonus;
  const saw = (x) => (x.from == null ? seen.has(x.at) : seen.has(x.at) && count(seen, x.from, x.at) >= (x.at - x.from + 1) / 2);
  const by = {};
  for (const x of mo.list) { const b = by[x.kind] || (by[x.kind] = [0, 0]); b[1]++; if (saw(x)) b[0]++; }
  // A ping was worth it if a moment from the scorecard came in the next five overs.
  let good = 0;
  let lead = null;
  for (const p of v.pings) {
    const d = m.balls[p.at];
    const until = (j) => m.balls[j].inn === d.inn && m.balls[j].legalBalls <= d.legalBalls + 30;
    if (mo.list.some((x) => x.kind !== 'swing' && x.kind !== 'late' && x.at > p.at && until(x.at))) good++;
  }
  if (mo.close && v.pings.length) { const inChase = v.pings.find((p) => m.balls[p.at].inn === 2); if (inChase) lead = m.balls[m.balls.length - 1].legalBalls - m.balls[inChase.at].legalBalls; }
  return { minutes: v.minutes, gain, flat, noEnding, tension, pings: v.pings.length, good, visits: v.visits, by, lead, over: v.minutes > v.budget + 1e-6 ? 1 : 0, cutShort: v.cutShort, close: mo.close ? 1 : 0, oneSided: mo.oneSided ? 1 : 0 };
}
const count = (set, a, b) => { let n = 0; for (let i = a; i <= b; i++) if (set.has(i)) n++; return n; };

// The most any system could have captured with hindsight: the best whole overs, in at most four visits.
function oracle(slots, value, budget, bonus, lastSlot) {
  const G = 60;
  const unit = budget / G;
  let V = new Float64Array((G + 1) * (RULES.pings + 1) * 2).fill(0);
  const ix = (g, k, w) => (g * (RULES.pings + 1) + k) * 2 + w;
  for (let s = SLOTS - 1; s >= 0; s--) {
    const N = new Float64Array(V.length);
    const x = slots[s];
    for (let g = 0; g <= G; g++) for (let k = 0; k <= RULES.pings; k++) for (let w = 0; w < 2; w++) {
      const wOpen = s === 20 ? 0 : w; // nobody stays through the break
      let best = V[ix(g, k, 0)];
      if (x.n && (wOpen || k > 0)) {
        const have = g * unit;
        const part = Math.min(1, have / x.minutes);
        const left = Math.max(0, Math.floor((have - x.minutes) / unit + 1e-9));
        best = Math.max(best, part * x.minutes * value[s] + (s === lastSlot && part === 1 ? bonus : 0) + V[ix(left, wOpen ? k : k - 1, 1)]);
      }
      N[ix(g, k, w)] = best;
    }
    V = N;
  }
  return V[ix(G, RULES.pings, 0)];
}

module.exports = { RULES, SLOTS, slotOf, realSlots, worth, others, endBonus, moments, viewer, pass, call, go, open, SYSTEMS, planned, forecastOnly, score, oracle, legalEnd };
