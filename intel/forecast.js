/* Predictive tension: where the meter is heading, from the simulated runs.

     P(tension reaches 70 within H balls) = runs that reach it within H / all runs

   The bands are predictive: the middle 80% of simulated futures. They say how
   differently the match could go, not how sure we are of the model. The
   Monte Carlo error beside each chance says only how much a rerun would
   wobble. Neither is a confidence interval; the backtest has those. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../engine.js'), require('./state.js'), require('./simulate.js'));
  else root.DipForecast = factory(root.DipEngine, root.DipState, root.DipSim);
})(typeof self !== 'undefined' ? self : globalThis, function (E, St, Sim) {
  'use strict';

  const HORIZONS = [6, 12, 18];
  const HOLD = 3;       // a critical phase: 70 or more for three legal balls running
  const LIKELY = 0.15;  // an over must be at 70+ in this share of runs to be called a likely window

  function quantile(sorted, q) {
    if (!sorted.length) return null;
    const i = (sorted.length - 1) * q;
    const lo = Math.floor(i);
    return sorted[lo] + (sorted[Math.min(sorted.length - 1, lo + 1)] - sorted[lo]) * (i - lo);
  }
  const asc = (a) => a.sort((x, y) => x - y);

  function forecast(bundle) {
    const st = bundle.state;
    const N = bundle.runs;
    const H = bundle.horizon;
    const T = bundle.tension;
    const out = { idx: st.idx, now: st.tension, runs: N, seed: bundle.seed, fitted: bundle.fitted, horizons: [], path: [], critical: null, window: null };
    if (bundle.empty) return Object.assign(out, { over: true });

    // First legal ball at 70+, and first ball of a critical phase, in each run.
    const cross = new Float32Array(N).fill(Infinity);
    const crit = new Float32Array(N).fill(Infinity);
    for (let i = 0; i < N; i++) {
      let held = 0;
      for (let k = 0; k < bundle.balls[i]; k++) {
        if (T[i * H + k] >= St.RULES.tense) {
          if (cross[i] === Infinity) cross[i] = k + 1;
          if (++held === HOLD) { crit[i] = k + 2 - HOLD; break; }
        } else held = 0;
      }
    }
    // Chance of reaching 70 within k balls, for every k.
    const by = new Float64Array(Math.min(H, 60) + 1);
    for (let i = 0; i < N; i++) if (cross[i] < by.length) by[cross[i]]++;
    for (let k = 1; k < by.length; k++) by[k] += by[k - 1];
    out.within = Array.from(by, (n) => n / N);
    for (const h of HORIZONS) {
      const n = Math.min(h, H);
      const means = [];
      const peaks = [];
      let hit = 0;
      let phase = 0;
      let alive = 0;
      for (let i = 0; i < N; i++) {
        let s = 0;
        let top = 0;
        for (let k = 0; k < n; k++) { const v = T[i * H + k]; s += v; if (v > top) top = v; }
        means.push(s / n); // a run that ends early scores 0 once it is over
        peaks.push(top);
        if (cross[i] <= n) hit++;
        if (crit[i] <= n) phase++;
        if (bundle.balls[i] >= n && !(bundle.finished[i] && bundle.balls[i] === n)) alive++;
      }
      const p = hit / N;
      const c = phase / N;
      const m = means.reduce((a, b) => a + b, 0) / N;
      asc(means);
      asc(peaks);
      out.horizons.push({
        balls: h, covered: n, mean: m, median: quantile(means, 0.5), low: quantile(means, 0.1), high: quantile(means, 0.9),
        peak: peaks.reduce((a, b) => a + b, 0) / N, peakHigh: quantile(peaks, 0.9),
        reach: p, reachError: Sim.mcError(p, N), critical: c, criticalError: Sim.mcError(c, N), alive: alive / N,
      });
    }

    // Ball-by-ball path for the chart, over the runs still going at that ball.
    const col = new Uint16Array(101);
    for (let k = 0; k < Math.min(H, 72); k++) {
      col.fill(0);
      let n = 0;
      let s = 0;
      let hot = 0;
      for (let i = 0; i < N; i++) {
        if (bundle.balls[i] <= k || (bundle.finished[i] && bundle.balls[i] === k + 1)) continue;
        const v = T[i * H + k];
        col[v]++; n++; s += v;
        if (v >= St.RULES.tense) hot++;
      }
      if (n < Math.max(20, N * 0.1)) break; // too few futures left to draw
      const q = (p) => { let c = 0; for (let v = 0; v <= 100; v++) { c += col[v]; if (c >= p * n) return v; } return 100; };
      out.path.push({ ball: k + 1, mean: s / n, median: q(0.5), low: q(0.1), high: q(0.9), hot: hot / N, alive: n / N });
    }

    // When the next critical phase starts, among runs that have one at all.
    const when = asc(Array.from(crit).filter((v) => v < Infinity));
    const share = when.length / N;
    out.critical = { chance: share, error: Sim.mcError(share, N), never: 1 - share, balls: when.length >= 20 ? { early: quantile(when, 0.1), median: quantile(when, 0.5), late: quantile(when, 0.9) } : null };
    out.window = likelyWindow(bundle);
    return out;
  }

  /* The run of overs most likely to be at 70 or more: start from the best over
     and take in its neighbours while they are at least half as likely. */
  function likelyWindow(bundle) {
    const S = bundle.slot;
    const N = bundle.runs;
    const hot = new Array(Sim.SLOTS).fill(0);
    const ten = new Array(Sim.SLOTS).fill(0);
    const on = new Array(Sim.SLOTS).fill(0);
    for (let i = 0; i < N; i++) for (let s = S.from; s < Sim.SLOTS; s++) {
      const x = i * Sim.SLOTS + s;
      if (!S.n[x]) continue;
      const m = S.tension[x] / S.n[x];
      on[s]++; ten[s] += m;
      if (m >= St.RULES.tense) hot[s]++;
    }
    const p = hot.map((h) => h / N);
    let best = -1;
    for (let s = S.from; s < Sim.SLOTS; s++) if (best < 0 || p[s] > p[best]) best = s;
    const overs = p.map((v, s) => ({ slot: s, hot: v, tension: on[s] ? ten[s] / on[s] : 0, played: on[s] / N })).slice(S.from);
    if (best < 0 || p[best] < LIKELY) return { found: false, best: best < 0 ? null : place(best), chance: best < 0 ? 0 : p[best], overs };
    let a = best;
    let b = best;
    while (a > S.from && p[a - 1] >= p[best] / 2) a--;
    while (b < Sim.SLOTS - 1 && p[b + 1] >= p[best] / 2) b++;
    return { found: true, from: place(a), to: place(b), best: place(best), chance: p[best], overs };
  }
  const place = (slot) => ({ slot, inn: slot < 20 ? 1 : 2, over: (slot % 20) + 1 }); // overs as fans count them, from 1

  return { forecast, likelyWindow, place, quantile, HORIZONS, HOLD, LIKELY };
});
