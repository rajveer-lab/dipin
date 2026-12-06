/* What if? Puts a hypothetical into the match state and measures what changes.
   Everything here is conditional: "if a wicket falls", not "a wicket will
   fall". The numbers come from the same formulas and simulator as the rest;
   nothing is made up, and the real match is not touched. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../engine.js'), require('./state.js'), require('./simulate.js'), require('./forecast.js'), require('./risk.js'));
  else root.DipWhatIf = factory(root.DipEngine, root.DipState, root.DipSim, root.DipForecast, root.DipRisk);
})(typeof self !== 'undefined' ? self : globalThis, function (E, St, Sim, Fc, Risk) {
  'use strict';

  // `runs` and `wkts` over the next `balls` legal balls.
  const SCENARIOS = [
    { id: 'six', label: 'Next ball is a six', balls: 1, runs: 6, wkts: 0 },
    { id: 'four', label: 'Next ball is a four', balls: 1, runs: 4, wkts: 0 },
    { id: 'dot', label: 'Next ball is a dot', balls: 1, runs: 0, wkts: 0 },
    { id: 'wicket', label: 'Next ball is a wicket', balls: 1, runs: 0, wkts: 1 },
    { id: 'quiet', label: 'Only 4 runs off the next over', balls: 6, runs: 4, wkts: 0 },
    { id: 'big', label: '18 runs off the next over', balls: 6, runs: 18, wkts: 0 },
    { id: 'two', label: 'Two wickets in the next two overs', balls: 12, runs: null, wkts: 2 },
  ];

  // The state after a hypothetical, or null if it cannot happen from here.
  function apply(st, sc) {
    if (st.over || st.inningsOver || st.invalid) return null;
    const balls = Math.min(sc.balls, st.ballsLeft);
    const runs = sc.runs == null ? Math.round((E.expRuns(st.ballsLeft, 10 - st.wkts, st.level) - E.expRuns(st.ballsLeft - balls, 10 - st.wkts, st.level)) * 0.75) : sc.runs;
    const wkts = Math.min(10, st.wkts + sc.wkts);
    const total = st.total + runs;
    const legal = st.legal + balls;
    const n = Object.assign({}, st, { total, wkts, legal, ballsLeft: st.ballsLeft - balls, justOut: sc.wkts > 0 && sc.balls === 1, hypothetical: sc.id || true });
    const crease = st.crease.map((b) => Object.assign({}, b));
    if (sc.balls === 1) { crease[0].runs += runs; crease[0].balls++; }
    for (let k = 0; k < sc.wkts; k++) crease[k % 2] = { id: null, runs: 0, balls: 0 }; // the batter on strike goes first
    if (runs % 2 === 1) crease.reverse();
    if (legal % 6 === 0) crease.reverse();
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

  /* Compares the match as it is with the match after the hypothetical. Both
     are simulated from the same seed, so the difference is the scenario and
     not luck. `base` is the bundle for the real state, to see how often the
     hypothetical comes up by itself. */
  function compare(st, sc, opts) {
    const o = opts || {};
    const next = apply(st, sc);
    if (!next) return { possible: false, scenario: sc, why: st.over ? 'The match is over.' : st.inningsOver ? 'The innings is over.' : 'This state cannot be simulated.' };
    const simOpts = { runs: o.runs || 600, seed: o.seed == null ? Sim.seedOf(st) : o.seed, favourites: o.favourites };
    const base = o.base || Sim.run(st, simOpts);
    const after = Sim.run(next, Object.assign({}, simOpts, { seed: base.seed }));
    const side = (s, b) => {
      const f = Fc.forecast(b);
      const r = Risk.assess(b, { tolerance: o.tolerance, kinds: o.kinds });
      return { total: s.total, wkts: s.wkts, legal: s.legal, need: s.need, ballsLeft: s.ballsLeft, over: !!s.over, inningsOver: !!s.inningsOver, wp: s.wp, tension: s.tension, reach18: f.over ? 0 : f.horizons[2].reach, window: f.window, safe: r.safe };
    };
    const now = side(st, base);
    const then = side(next, after);
    return {
      possible: true, scenario: sc, hypothetical: true, now, then, state: next,
      change: { wp: then.wp - now.wp, tension: then.tension - now.tension, reach18: then.reach18 - now.reach18, safeMinutes: now.safe && then.safe ? then.safe.minutes - now.safe.minutes : null },
      likelihood: likelihood(base, sc),
    };
  }

  // How often the hypothetical happens by itself in the simulated runs.
  function likelihood(bundle, sc) {
    if (bundle.empty || bundle.horizon < sc.balls) return null;
    const x = sc.balls - 1;
    let n = 0;
    for (let i = 0; i < bundle.runs; i++) {
      const j = i * bundle.horizon + x;
      const w = bundle.wickets[j];
      const r = bundle.scored[j];
      if (sc.runs == null ? w >= sc.wkts : sc.balls === 1 ? (w === sc.wkts && (sc.wkts > 0 || r === sc.runs)) : sc.runs <= 6 ? (r <= sc.runs && w >= sc.wkts) : r >= sc.runs) n++;
    }
    return n / bundle.runs;
  }

  /* How many runs in the next over put the batting side back in front (a win
     chance of 50% or more), without losing a wicket? */
  function runsToRegain(st, bundle) {
    if (st.over || st.inningsOver || st.invalid) return { possible: false };
    const side = (wp) => (st.inn === 2 ? wp : 1 - wp);
    if (side(st.wp) >= 0.5) return { possible: true, ahead: true, chance: side(st.wp) };
    const balls = Math.min(6, st.ballsLeft);
    for (let runs = 0; runs <= 36; runs++) {
      const n = apply(st, { balls, runs, wkts: 0 });
      if (side(n.wp) >= 0.5) {
        let c = 0;
        if (bundle && !bundle.empty && bundle.horizon >= balls) for (let i = 0; i < bundle.runs; i++) if (bundle.scored[i * bundle.horizon + balls - 1] >= runs) c++;
        return { possible: true, ahead: false, runs, balls, chance: side(n.wp), likelihood: bundle ? c / bundle.runs : null };
      }
    }
    return { possible: true, ahead: false, runs: null, balls };
  }

  return { SCENARIOS, apply, compare, likelihood, runsToRegain };
});
