/* What if? Puts a hypothetical into the match state and measures what changes.
   Everything here is conditional: "if a wicket falls", not "a wicket will
   fall". The numbers come from the same formulas and simulator as the rest;
   nothing is made up, and the real match is not touched.

   Every scenario says exactly what it means, and its chance is the chance of
   exactly that. One that cannot happen from here is refused, never trimmed
   until it fits:
     feasible      it can happen as stated
     ends early    the innings or the match would be over before it is complete
     impossible    not enough balls or wickets are left
     unsupported   it needs something the model does not play, such as more
                   than six an over off the bat */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../engine.js'), require('./state.js'), require('./outcomes.js'), require('./simulate.js'), require('./forecast.js'), require('./risk.js'));
  else root.DipWhatIf = factory(root.DipEngine, root.DipState, root.DipOutcomes, root.DipSim, root.DipForecast, root.DipRisk);
})(typeof self !== 'undefined' ? self : globalThis, function (E, St, O, Sim, Fc, Risk) {
  'use strict';

  /* One ball: \`out\` is the very next delivery. More than one: over the next
     \`balls\` legal balls, exactly \`runs\` (null: about what the situation brings)
     and exactly \`wkts\`. \`loose\` is the everyday reading of the same thing, so
     its chance can be given as well. */
  const SCENARIOS = [
    { id: 'six', label: 'Next ball is a six', balls: 1, runs: 6, wkts: 0, out: O.SIX },
    { id: 'four', label: 'Next ball is a four', balls: 1, runs: 4, wkts: 0, out: O.FOUR },
    { id: 'dot', label: 'Next ball is a dot', balls: 1, runs: 0, wkts: 0, out: O.DOT },
    { id: 'wicket', label: 'Next ball is a wicket', balls: 1, runs: 0, wkts: 1, out: O.WKT },
    { id: 'quiet', label: 'Exactly 4 off the next over', balls: 6, runs: 4, wkts: 0, loose: { label: '4 runs or fewer', test: (r) => r <= 4 } },
    { id: 'big', label: 'Exactly 18 off the next over', balls: 6, runs: 18, wkts: 0, loose: { label: '18 runs or more', test: (r) => r >= 18 } },
    { id: 'two', label: 'Two wickets in the next two overs', balls: 12, runs: null, wkts: 2, loose: { label: 'two wickets or more', test: (r, w) => w >= 2 } },
  ];
  const s = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

  // Can it happen from here? { kind, why }
  function check(st, sc) {
    if (st.over) return { kind: 'impossible', why: 'The match is over.' };
    if (st.invalid || St.problem(st)) return { kind: 'unsupported', why: 'This state cannot be simulated.' };
    if (st.inningsOver) return { kind: 'impossible', why: 'The innings is over.' };
    const whole = (v) => Number.isInteger(v) && v >= 0;
    if (!whole(sc.balls) || sc.balls < 1 || !whole(sc.wkts) || !(sc.runs == null || whole(sc.runs))) return { kind: 'unsupported', why: 'That is not a scenario Dip In can play.' };
    const inHand = 10 - st.wkts;
    if (sc.balls > st.ballsLeft) return { kind: 'impossible', why: `Only ${s(st.ballsLeft, 'ball')} ${st.ballsLeft === 1 ? 'is' : 'are'} left in the innings.` };
    if (sc.wkts > inHand) return { kind: 'impossible', why: `Only ${s(inHand, 'wicket')} ${inHand === 1 ? 'is' : 'are'} left, so ${sc.wkts} can't fall.` };
    if (sc.wkts > sc.balls) return { kind: 'impossible', why: `${s(sc.wkts, 'wicket')} can't fall in ${s(sc.balls, 'ball')}.` };
    if (sc.runs != null && sc.runs > 6 * (sc.balls - sc.wkts)) return { kind: 'unsupported', why: `${sc.runs} off ${s(sc.balls, 'ball')} would need more than sixes.` };
    // Over more than one ball, the runs or the last wicket may come before the end of it.
    if (sc.balls > 1 && st.inn === 2 && sc.runs != null && sc.runs >= st.need) return { kind: 'ends early', why: `They need only ${st.need}, so the chase would be won before that.` };
    if (sc.balls > 1 && sc.wkts === inHand) return { kind: 'ends early', why: `That is their last ${sc.wkts === 1 ? 'wicket' : s(sc.wkts, 'wicket')}, so the innings would end there.` };
    return { kind: 'feasible', why: null };
  }

  // Runs the situation usually brings while wickets are falling.
  const usual = (st, balls) => Math.round((E.expRuns(st.ballsLeft, 10 - st.wkts, st.level) - E.expRuns(st.ballsLeft - balls, 10 - st.wkts, st.level)) * 0.75);

  /* The state after a hypothetical, or null if it does not run to the end as
     stated. After one ball the strike and both batters' scores follow the laws.
     Over several, who scored what is not part of the question, so the runs and
     balls are split between the pair and strike is left as it was. */
  function apply(st, sc) {
    if (check(st, sc).kind !== 'feasible') return null;
    const { balls } = sc;
    let runs = sc.runs == null ? usual(st, balls) : sc.runs;
    if (sc.runs == null && st.inn === 2) runs = Math.min(runs, st.need - 1); // the question is about wickets, so the chase goes on
    const wkts = st.wkts + sc.wkts;
    const total = st.total + runs;
    const legal = st.legal + balls;
    const n = Object.assign({}, st, { total, wkts, legal, ballsLeft: st.ballsLeft - balls, afterExtra: false, justOut: sc.wkts > 0 && balls === 1, hypothetical: sc.id || true, assumedRuns: sc.runs == null ? runs : null });
    const crease = st.crease.map((b) => Object.assign({}, b));
    const fresh = () => ({ id: null, runs: 0, balls: 0 });
    if (balls === 1) {
      crease[0].runs += runs;
      crease[0].balls++;
      if (sc.wkts) crease[0] = fresh();
      if (runs % 2 === 1) crease.reverse();
      if (legal % 6 === 0) crease.reverse();
    } else {
      const half = [Math.ceil(runs / 2), Math.floor(runs / 2)];
      crease.forEach((b, i) => { b.runs += half[i]; b.balls += Math.round(balls / 2); });
      for (let k = 0; k < Math.min(2, sc.wkts); k++) crease[k] = fresh();
    }
    n.crease = crease;
    n.wicketAt = st.wicketAt.map((w) => w - balls).concat(Array(sc.wkts).fill(0)).slice(-2);
    if (st.inn === 2) n.need = Math.max(0, st.target - total);
    const done = wkts >= 10 || legal >= st.limits[st.inn - 1] || (st.inn === 2 && total >= st.target);
    if (done) { n.inningsOver = true; if (st.inn === 2) n.over = true; else n.target = total + 1; }
    const v = E.tensionOf(st.inn, total, wkts, legal, st.target, n.justOut, st.level, st.limits, st.edge);
    n.wp = v.wp;
    n.tension = v.tension;
    n.low = Math.min(st.low, v.wp);
    n.high = Math.max(st.high, v.wp);
    return n;
  }

  /* Compares the match as it is with the match after the hypothetical. Run by
     run, both sides meet the same luck for as long as they stay in step, which
     takes out much of the noise in the difference but not all of it: \`error\`
     is what is left. \`base\` is the bundle for the real state, to see how often
     the hypothetical comes up by itself. */
  function compare(st, sc, opts) {
    const o = opts || {};
    const can = check(st, sc);
    if (can.kind !== 'feasible') return { possible: false, kind: can.kind, scenario: sc, why: can.why };
    const next = apply(st, sc);
    const sim = { runs: o.runs || 600, seed: o.seed == null ? Sim.seedOf(st) : o.seed, favourites: o.favourites, paired: true };
    const before = Sim.run(st, sim);
    const after = Sim.run(next, sim);
    const side = (x, b) => {
      const f = Fc.forecast(b);
      const r = Risk.assess(b, { tolerance: o.tolerance, kinds: o.kinds });
      return { total: x.total, wkts: x.wkts, legal: x.legal, need: x.need, ballsLeft: x.ballsLeft, over: !!x.over, inningsOver: !!x.inningsOver, wp: x.wp, tension: x.tension, reach18: f.over ? 0 : f.horizons[2].reach, window: f.window, safe: r.safe };
    };
    const now = side(st, before);
    const then = side(next, after);
    const base = o.base && !o.base.empty ? o.base : before;
    return {
      possible: true, kind: 'feasible', scenario: sc, hypothetical: true, now, then, state: next, assumedRuns: next.assumedRuns,
      change: { wp: then.wp - now.wp, tension: then.tension - now.tension, reach18: then.reach18 - now.reach18, reach18Error: Math.sqrt(Sim.mcError(now.reach18, sim.runs) ** 2 + (then.over ? 0 : Sim.mcError(then.reach18, sim.runs) ** 2)), safeMinutes: now.safe && then.safe ? then.safe.minutes - now.safe.minutes : null },
      likelihood: likelihood(base, sc), loose: sc.loose ? { label: sc.loose.label, chance: likelihood(base, sc, true) } : null,
    };
  }

  // How often exactly this happens by itself in the simulated runs; with
  // \`loose\`, how often the everyday reading of it does. A run that ends first
  // counts by where it stood when it ended.
  function likelihood(bundle, sc, loose) {
    if (!bundle || bundle.empty || bundle.horizon < sc.balls) return null;
    let n = 0;
    for (let i = 0; i < bundle.runs; i++) {
      if (sc.out != null) { if (bundle.firstOut[i] === sc.out) n++; continue; }
      const j = i * bundle.horizon + sc.balls - 1;
      const w = bundle.wickets[j];
      const r = bundle.scored[j];
      const full = bundle.balls[i] >= sc.balls;
      if (loose ? sc.loose.test(r, w) : full && w === sc.wkts && (sc.runs == null || r === sc.runs)) n++;
    }
    return n / bundle.runs;
  }

  /* How many runs in the next over put the batting side back in front (a win
     chance of 50% or more), without losing a wicket? The chance given is of
     exactly that: at least this many, and no wicket. */
  function runsToRegain(st, bundle) {
    if (st.over || st.inningsOver || st.invalid) return { possible: false };
    const of = (wp) => (st.inn === 2 ? wp : 1 - wp);
    if (of(st.wp) >= 0.5) return { possible: true, ahead: true, chance: of(st.wp) };
    const balls = Math.min(6, st.ballsLeft);
    for (let runs = 0; runs <= 6 * balls; runs++) {
      const wins = st.inn === 2 && runs >= st.need;
      const wp = wins ? 1 : E.tensionOf(st.inn, st.total + runs, st.wkts, st.legal + balls, st.target, false, st.level, st.limits, st.edge).wp;
      if (of(wp) < 0.5) continue;
      let c = 0;
      const ready = bundle && !bundle.empty && bundle.horizon >= balls;
      if (ready) for (let i = 0; i < bundle.runs; i++) { const j = i * bundle.horizon + balls - 1; if (bundle.scored[j] >= runs && !bundle.wickets[j]) c++; }
      return { possible: true, ahead: false, runs, balls, chance: of(wp), likelihood: ready ? c / bundle.runs : null };
    }
    return { possible: true, ahead: false, runs: null, balls };
  }

  return { SCENARIOS, check, apply, compare, likelihood, runsToRegain };
});
