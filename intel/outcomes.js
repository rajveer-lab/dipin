/* What can the next ball be? The chance of a dot, 1, 2, 3, 4, 6, a wicket, a
   wide, a no-ball or a bye, given the match situation.

   A softmax (multinomial logistic) model, fitted by tools/make-outcomes.js on
   real deliveries from Cricsheet. It sees the over, the innings, wickets in
   hand, how long the striker has been in, how far the side is ahead of or
   behind the rate it needs, the competition's scoring level, and men's or
   women's cricket. A softmax pools all situations, so one that is rare in the
   data (nine down in the third over) still gets a sensible answer from its
   parts instead of an empty cell.

   Player ratings are not in it: the feeds carry none, and it would be wrong to
   make them up. Wickets in hand stands in for how good the batters left are.

   Without data/outcomes.js it falls back on FLAT, plain T20 averages, and says
   so through `fitted: false`. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../engine.js'), loadModel);
  else root.DipOutcomes = factory(root.DipEngine, () => root.DIPIN_OUTCOMES || null);
  function loadModel() { try { return require('../data/outcomes.js'); } catch (e) { return null; } }
})(typeof self !== 'undefined' ? self : globalThis, function (E, load) {
  'use strict';

  const CLASSES = ['0', '1', '2', '3', '4', '6', 'W', 'wd', 'nb', 'bye'];
  const K = CLASSES.length;
  const DOT = 0, ONE = 1, TWO = 2, THREE = 3, FOUR = 4, SIX = 5, WKT = 6, WIDE = 7, NOBALL = 8, BYE = 9;

  // ---------- which class a real ball belongs to ----------
  function classOf(d) {
    if (d.wicket && d.wicket.kind !== 'retired') return WKT;
    if (d.extra === 'wd') return WIDE;
    if (d.extra === 'nb') return NOBALL;
    if (d.extra === 'b' || d.extra === 'lb') return BYE;
    if (d.runs >= 6) return SIX;
    return [DOT, ONE, TWO, THREE, FOUR, FOUR][d.runs];
  }

  // ---------- the situation, as a short list of active features ----------
  const FACED = [1, 4, 10, 20]; // balls the striker has faced: 0, 1-3, 4-9, 10-19, 20+
  function facedBin(balls) { let i = 0; while (i < FACED.length && balls >= FACED[i]) i++; return i; }
  const FB = FACED.length + 1;
  /* How hard the side is being pushed. Chasing: runs needed against the runs
     this position usually brings, in logs, so +0.4 is needing half as much
     again. Batting first: where they are heading against a typical total. */
  const PB = 25;
  const SPAN = { 1: 0.6, 2: 1.5 };
  function pressure(inn, total, need, b, wih, L) {
    const x = inn === 2 ? Math.log(Math.max(1, need) / Math.max(0.3, E.expRuns(b, wih, L)))
      : Math.log(Math.max(30, total + E.expRuns(b, wih, L)) / L);
    return Math.max(-SPAN[inn], Math.min(SPAN[inn], x));
  }
  const pressureBin = (inn, x) => Math.min(PB - 1, Math.floor(((x + SPAN[inn]) / (2 * SPAN[inn])) * PB));
  const binCentre = (inn, i) => -SPAN[inn] + ((i + 0.5) / PB) * 2 * SPAN[inn];
  // Overs are counted back from the end of the innings, so a match cut to
  // eight overs is batted like the last eight of twenty.
  const overBin = (b) => 19 - Math.min(19, Math.floor((b - 1) / 6));
  const phaseOf = (o) => (o < 6 ? 0 : o < 15 ? 1 : 2);

  const NAMES = [];
  const IX = {};
  function feature(name) { IX[name] = NAMES.length; NAMES.push(name); }
  feature('bias');
  for (let i = 1; i <= 2; i++) for (let o = 0; o < 20; o++) feature(`inn${i}.over${o}`);
  for (let w = 1; w <= 10; w++) feature(`wih${w}`);
  for (let p = 0; p < 3; p++) feature(`wih.phase${p}`);
  for (let f = 0; f < FB; f++) feature(`faced${f}`);
  for (let p = 0; p < 3; p++) feature(`level.phase${p}`);
  for (let p = 0; p < 3; p++) feature(`women.phase${p}`);
  for (let p = 0; p < 3; p++) for (const k of ['lin', 'up', 'up2', 'down']) feature(`chase.${k}.phase${p}`);
  feature('chase.up.last');
  feature('chase.down.last');
  for (let p = 0; p < 3; p++) feature(`first.phase${p}`);
  const F = NAMES.length;

  // Writes the active features of a situation into ix and val; returns how many.
  function encode(inn, over, wih, faced, x, level, women, ix, val) {
    const p = phaseOf(over);
    let n = 0;
    const put = (i, v) => { ix[n] = i; val[n] = v; n++; };
    put(0, 1);
    put(1 + (inn - 1) * 20 + over, 1);
    put(41 + wih - 1, 1);
    put(IX['wih.phase0'] + p, (wih - 6) / 4);
    put(IX.faced0 + faced, 1);
    put(IX['level.phase0'] + p, Math.log(level / 165) * 4);
    if (women) put(IX['women.phase0'] + p, 1);
    if (inn === 2) {
      const c = IX['chase.lin.phase0'] + p * 4;
      put(c, x);
      if (x > 0) { put(c + 1, x); if (x > 0.5) put(c + 2, x - 0.5); if (over === 19) put(IX['chase.up.last'], x); }
      else { put(c + 3, Math.max(0, -x - 0.4)); if (over === 19) put(IX['chase.down.last'], -x); }
    } else put(IX['first.phase0'] + p, x * 2);
    return n;
  }

  // Plain T20 averages by phase, used only when no fitted model is loaded.
  const FLAT = [
    [0.430, 0.285, 0.050, 0.006, 0.125, 0.035, 0.040, 0.033, 0.004, 0.012],
    [0.330, 0.405, 0.070, 0.005, 0.070, 0.040, 0.044, 0.026, 0.004, 0.014],
    [0.265, 0.355, 0.085, 0.006, 0.090, 0.075, 0.080, 0.032, 0.006, 0.016],
  ];
  // Runs on a wide, off the bat on a no-ball, and on a bye: [runs, chance].
  const EXTRAS = { wd: [[1, 0.93], [2, 0.03], [3, 0.01], [5, 0.03]], nb: [[0, 0.4], [1, 0.3], [2, 0.06], [4, 0.14], [6, 0.1]], bye: [[1, 0.85], [2, 0.06], [3, 0.01], [4, 0.08]] };

  // Every table built after this uses the given model; undefined goes back to data/outcomes.js.
  let chosen;
  let epoch = 0;
  function use(model) { chosen = model; epoch++; }

  /* The model for one scoring level, as a lookup table of cumulative chances,
     filled in as situations come up. cell() says where a situation lives;
     row(cell) makes sure it is there. */
  function table(level, women) {
    const m = chosen === undefined ? load() : chosen;
    const W = m && m.weights;
    if (W && (W.length !== F || W[0].length !== K)) throw new Error('data/outcomes.js does not match intel/outcomes.js; rebuild it with tools/make-outcomes.js');
    const cells = 2 * 20 * 10 * FB * PB;
    const cum = new Float32Array(cells * K);
    const done = new Uint8Array(cells);
    const ix = new Int32Array(24);
    const val = new Float64Array(24);
    const z = new Float64Array(K);
    const cell = (inn, over, wih, faced, pb) => ((((inn - 1) * 20 + over) * 10 + wih - 1) * FB + faced) * PB + pb;
    function fill(c, inn, over, wih, faced, pb) {
      let sum = 0;
      if (W) {
        const n = encode(inn, over, wih, faced, binCentre(inn, pb), level, women, ix, val);
        let top = -Infinity;
        for (let k = 0; k < K; k++) { let s = 0; for (let j = 0; j < n; j++) s += W[ix[j]][k] * val[j]; z[k] = s; if (s > top) top = s; }
        for (let k = 0; k < K; k++) { z[k] = Math.exp(z[k] - top); sum += z[k]; }
      } else for (let k = 0; k < K; k++) { z[k] = FLAT[phaseOf(over)][k]; sum += z[k]; }
      let acc = 0;
      for (let k = 0; k < K; k++) { acc += z[k] / sum; cum[c * K + k] = acc; }
      cum[c * K + K - 1] = 1.0001; // rounding can never fall off the end
      done[c] = 1;
    }
    function probs(inn, over, wih, faced, pb) {
      const c = cell(inn, over, wih, faced, pb);
      if (!done[c]) fill(c, inn, over, wih, faced, pb);
      return CLASSES.map((_, k) => Math.min(1, cum[c * K + k]) - (k ? cum[c * K + k - 1] : 0));
    }
    return { cum, done, cell, fill, probs, fitted: !!W, extras: (m && m.extras) || EXTRAS, nonStrikerOut: (m && m.nonStrikerOut) || 0.03, trainedTo: m ? m.trainedTo : null };
  }

  return { CLASSES, K, F, NAMES, FB, PB, DOT, ONE, TWO, THREE, FOUR, SIX, WKT, WIDE, NOBALL, BYE, classOf, facedBin, pressure, pressureBin, binCentre, overBin, phaseOf, encode, table, use, epoch: () => epoch, EXTRAS };
});
