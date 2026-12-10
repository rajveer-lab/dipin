/* Safe to leave: the chance of missing something if the fan looks away.

     miss risk(T) = runs with at least one moment worth seeing in the next T minutes / all runs

   Counted per run, never by adding up the kinds: a tense over with a big
   wicket in it is one missed moment, not two. Because that share is just the
   spread of first-moment times, the longest safe absence at a given tolerance
   falls straight out of it.

   "Until the end" is a bigger claim than any number of minutes, so it has its
   own test: the chance of any moment before the match is over, with the
   sampling error allowed for, must be within the tolerance. Minutes come from
   St.PACE unless the feed has real times; `estimated` says which. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./state.js'), require('./simulate.js'), require('./forecast.js'));
  else root.DipRisk = factory(root.DipState, root.DipSim, root.DipForecast);
})(typeof self !== 'undefined' ? self : globalThis, function (St, Sim, Fc) {
  'use strict';

  // First guesses at what counts as risky. docs/RESULTS.md shows how often
  // something really was missed in each band.
  const BANDS = [
    { id: 'low', upTo: 0.15, label: 'Low risk' },
    { id: 'moderate', upTo: 0.35, label: 'Moderate risk' },
    { id: 'high', upTo: 0.6, label: 'High risk' },
    { id: 'veryhigh', upTo: Infinity, label: 'Very high risk' },
  ];
  const band = (p) => BANDS.find((b) => p < b.upTo);
  const CHOICES = [1, 3, 5, 10, 15];
  const TOLERANCE = 0.15;
  const SURE = 1.645; // one-sided 95%, for "until the end"
  const allowed = (q) => (typeof q === 'number' && q >= 0 ? Math.min(1, q) : TOLERANCE);

  // Minutes the runs can speak for: all of them, if every run reaches the end of
  // the match; otherwise up to where the first unfinished run stops.
  function reachOf(bundle) {
    let t = Infinity;
    for (let i = 0; i < bundle.runs; i++) if (!bundle.finished[i]) t = Math.min(t, bundle.balls[i] ? bundle.time[i * bundle.horizon + bundle.balls[i] - 1] : 0);
    return t;
  }

  // Minutes to the first moment that counts, in each run.
  function firstMoment(bundle, kinds) {
    const use = kinds || St.EVENTS;
    const t = new Float32Array(bundle.runs).fill(Infinity);
    for (const k of use) { const a = bundle.first[Sim.EV[k]]; for (let i = 0; i < t.length; i++) if (a[i] < t[i]) t[i] = a[i]; }
    return t;
  }

  // Risk for one absence of `minutes`, overall and by kind of moment.
  function forMinutes(bundle, minutes, kinds) {
    const N = bundle.runs;
    const use = kinds || St.EVENTS;
    const share = (a) => { let n = 0; for (let i = 0; i < N; i++) if (a[i] <= minutes) n++; return n / N; };
    const by = Object.fromEntries(use.map((k) => [k, share(bundle.first[Sim.EV[k]])]));
    const any = share(firstMoment(bundle, use));
    // Where the match will be by then: the middle run, and the middle 80%.
    const gone = [];
    let ended = 0;
    for (let i = 0; i < N; i++) {
      let k = 0;
      while (k < bundle.balls[i] && bundle.time[i * bundle.horizon + k] <= minutes) k++;
      gone.push(k);
      if (bundle.finished[i] && k >= bundle.balls[i]) ended++;
    }
    gone.sort((a, b) => a - b);
    return {
      minutes, risk: any, error: Sim.mcError(any, N), band: band(any).id, by,
      likeliest: use.slice().sort((a, b) => by[b] - by[a])[0],
      balls: Fc.quantile(gone, 0.5), ballsLow: Fc.quantile(gone, 0.1), ballsHigh: Fc.quantile(gone, 0.9),
      matchEnds: ended / N, range: Sim.interval(any, N),
      covered: minutes <= reachOf(bundle), // false: the runs stop short of this, so the real risk is higher
    };
  }

  // The same for a number of legal balls rather than minutes.
  function forBalls(bundle, balls, kinds) {
    const N = bundle.runs;
    const use = kinds || St.EVENTS;
    let n = 0;
    const by = {};
    for (const k of use) { const a = bundle.firstBall[Sim.EV[k]]; let c = 0; for (let i = 0; i < N; i++) if (a[i] <= balls) c++; by[k] = c / N; }
    for (let i = 0; i < N; i++) if (use.some((k) => bundle.firstBall[Sim.EV[k]][i] <= balls)) n++;
    const p = n / N;
    return { balls, risk: p, error: Sim.mcError(p, N), band: band(p).id, by };
  }

  /* opts: tolerance (acceptable risk), kinds (moments that count), choices (minutes) */
  function assess(bundle, opts) {
    const o = Object.assign({ tolerance: TOLERANCE, kinds: St.EVENTS, choices: CHOICES }, opts);
    o.tolerance = allowed(o.tolerance);
    const st = bundle.state;
    if (bundle.empty) return { idx: st.idx, over: true, options: [], safe: null };
    const times = Array.from(firstMoment(bundle, o.kinds)).sort((a, b) => a - b);
    const N = times.length;
    // The longest absence whose risk stays within the tolerance: just before
    // the run that would take it over.
    const k = Math.floor(o.tolerance * N);
    const edge = k < N ? times[k] : Infinity;
    // The chance of any moment at all before the match is over.
    const reach = reachOf(bundle);
    let some = 0;
    while (some < N && times[some] < Infinity) some++;
    const whole = { risk: some / N, range: Sim.interval(some / N, N), limit: Sim.interval(some / N, N, SURE).high, complete: reach === Infinity };
    const spans = [];
    for (let i = 0; i < N; i++) spans.push(bundle.balls[i] ? bundle.time[i * bundle.horizon + bundle.balls[i] - 1] : 0);
    spans.sort((a, b) => a - b);
    const matchLeft = Fc.quantile(spans, 0.5);
    const latest = spans[N - 1]; // when the longest of the runs ends
    const minutes = Math.max(0, Math.min(edge, latest, reach) - 0.01);
    const safe = forMinutes(bundle, minutes, o.kinds);
    safe.untilEnd = whole.complete && bundle.fitted && whole.limit <= o.tolerance;
    safe.back = pointAfter(st, safe.balls);
    safe.anyBall = minutes < 1 || safe.balls < 1; // no window to speak of: the next ball alone could take them past it
    return {
      idx: st.idx, tolerance: o.tolerance, kinds: o.kinds, runs: N, fitted: bundle.fitted, matchLeft, whole, estimated: !st.realClock,
      options: o.choices.map((m) => forMinutes(bundle, m, o.kinds)),
      safe, times, // minutes to the first moment in each run, in order: the whole risk curve
    };
  }

  // Risk for any absence, read off an assessment after the fact.
  function at(assessment, minutes) {
    const { times } = assessment;
    if (!times || !times.length) return 0;
    let lo = 0;
    let hi = times.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (times[mid] <= minutes) lo = mid + 1; else hi = mid; }
    return lo / times.length;
  }

  // About how many minutes until the match gets to an over: the middle run that gets there.
  function minutesTo(bundle, place) {
    const st = bundle.state;
    const legal = place.inn === st.inn ? (place.over - 1) * 6 - st.legal : (st.inningsOver ? 0 : st.ballsLeft) + (place.over - 1) * 6;
    if (legal <= 0) return place.inn === st.inn ? 0 : St.PACE.innings;
    const t = [];
    for (let i = 0; i < bundle.runs; i++) if (bundle.balls[i] >= legal) t.push(bundle.time[i * bundle.horizon + legal - 1]);
    t.sort((a, b) => a - b);
    return t.length ? t[t.length >> 1] : (legal / 6) * St.OVER_MIN;
  }

  // The over the match will have reached after some legal balls, across the break if need be.
  function pointAfter(st, balls) {
    let inn = st.inn;
    let legal = st.legal + Math.round(balls);
    if (st.inn === 1 && (st.inningsOver || legal >= st.limits[0])) { legal = st.inningsOver ? Math.round(balls) : legal - st.limits[0]; inn = 2; }
    const max = st.limits[inn - 1];
    if (legal >= max) return { inn, over: Math.ceil(max / 6), ball: max, end: true };
    return { inn, over: Math.floor(legal / 6) + 1, ball: legal, end: false };
  }

  return { assess, at, forMinutes, forBalls, firstMoment, reachOf, minutesTo, pointAfter, band, BANDS, CHOICES, TOLERANCE };
});
