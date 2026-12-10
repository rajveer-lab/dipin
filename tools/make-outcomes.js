// Fits the ball-outcome model in intel/outcomes.js on real deliveries: the
// chance of a dot, 1, 2, 3, 4, 6, wicket, wide, no-ball or bye in any
// situation. Softmax regression, by L-BFGS, with a light pull towards zero.
//   node tools/make-outcomes.js <cricsheet root>          every season -> data/outcomes.js, for the app
//   node tools/make-outcomes.js <cricsheet root> --eval   matches to 2022 only -> tools/lib/outcomes-2022.json, for the backtest
//   ... --eval --report     also score it on 2023 against simpler models, and test whether momentum helps
//   ... --eval --cut 2018   matches to 2018 only -> tools/lib/outcomes-2018.json, for the test on 2019 to 2022
const fs = require('fs');
const path = require('path');
const E = require('../engine.js');
const O = require('../intel/outcomes.js');
const D = require('./lib/dataset.js');
const Lv = require('./lib/levels.js');

const args = process.argv.slice(2);
const EVAL = args.includes('--eval');
const REPORT = args.includes('--report');
const CUT = args.includes('--cut') ? Number(args[args.indexOf('--cut') + 1]) : 2022;
const roots = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--cut');
if (!roots.length) { console.error('usage: node tools/make-outcomes.js <cricsheet root> [--eval [--report]]'); process.exit(1); }
if (EVAL) { const m = require(`./lib/win-model-${CUT}.json`); for (const k of Object.keys(E.MODEL)) E.MODEL[k] = m[k]; }

const all = D.files(roots).map(D.read);
const levels = Lv.build(all.map(Lv.summary).filter(Boolean), EVAL ? { until: `${CUT}-12-31` } : null);
const until = EVAL ? `${CUT}-12-31` : '9999';

/* ---------- deliveries, grouped ----------
   Balls in the same situation share their features, so count outcomes per
   situation instead of keeping two and a half million rows. */
const MOM = 5; // runs off the last 12 legal balls against what the position expected
function collect(use, momentum, skip = D.excluded) {
  const groups = new Map();
  const ex = { wd: {}, nb: {}, bye: {} };
  let balls = 0, matches = 0, runOuts = 0, nsOut = 0, last = '';
  for (const cs of all) {
    const date = cs.info.dates[0];
    if (!use(date) || skip(cs)) continue;
    matches++;
    if (date > last) last = date;
    const m = D.play(cs, levels);
    const L = E.levelOf(m);
    const women = cs.info.gender === 'female' ? 1 : 0;
    let inn = 0, faced = {}, recent = [];
    let total = 0, wkts = 0, legal = 0;
    for (const d of m.balls) {
      if (d.inn !== inn) { inn = d.inn; faced = {}; recent = []; total = 0; wkts = 0; legal = 0; }
      const b = 120 - legal;
      const wih = 10 - wkts;
      if (b > 0 && wih > 0) {
        const over = O.overBin(b);
        const pb = O.pressureBin(inn, O.pressure(inn, total, m.target - total, b, wih, L));
        const fb = O.facedBin(faced[d.striker] || 0);
        let mom = 2;
        if (recent.length === 12) {
          const r = recent.reduce((a, x) => a + x, 0);
          const exp = (E.expRuns(Math.min(120, b + 12), wih, L) - E.expRuns(b, wih, L));
          const q = r / Math.max(6, exp);
          mom = q < 0.55 ? 0 : q < 0.85 ? 1 : q < 1.2 ? 2 : q < 1.6 ? 3 : 4;
        }
        const key = `${inn},${over},${wih},${fb},${pb},${L},${women}${momentum ? `,${mom}` : ''}`;
        let g = groups.get(key);
        if (!g) groups.set(key, (g = new Uint32Array(O.K)));
        const c = O.classOf(d);
        g[c]++;
        balls++;
        if (c === O.WIDE) ex.wd[d.extras] = (ex.wd[d.extras] || 0) + 1;
        if (c === O.NOBALL) ex.nb[d.runs] = (ex.nb[d.runs] || 0) + 1;
        if (c === O.BYE) ex.bye[d.extras] = (ex.bye[d.extras] || 0) + 1;
        if (c === O.WKT) { runOuts++; if (d.wicket.out === d.nonStriker) nsOut++; }
      }
      if (d.legal || d.extra === 'nb') faced[d.striker] = (faced[d.striker] || 0) + 1;
      if (d.legal) { recent.push(d.runs + d.extras); if (recent.length > 12) recent.shift(); }
      total = d.total; wkts = d.wkts; legal = d.legalBalls;
    }
  }
  return { groups, balls, matches, last, ex, nonStrikerOut: nsOut / runOuts };
}

// Groups as flat arrays of active features, ready to fit.
function design(groups, momentum) {
  const n = groups.size;
  const width = 14;
  const ix = new Int16Array(n * width);
  const val = new Float32Array(n * width);
  const cnt = new Uint8Array(n);
  const y = new Float32Array(n * O.K);
  const tot = new Float32Array(n);
  const ti = new Int32Array(24);
  const tv = new Float64Array(24);
  let r = 0;
  for (const [key, g] of groups) {
    const [inn, over, wih, fb, pb, L, women, mom] = key.split(',').map(Number);
    let k = O.encode(inn, over, wih, fb, O.binCentre(inn, pb), L, women, ti, tv);
    if (momentum) { ti[k] = O.F + mom; tv[k] = 1; k++; }
    for (let j = 0; j < k; j++) { ix[r * width + j] = ti[j]; val[r * width + j] = tv[j]; }
    cnt[r] = k;
    for (let c = 0; c < O.K; c++) { y[r * O.K + c] = g[c]; tot[r] += g[c]; }
    r++;
  }
  return { n, width, ix, val, cnt, y, tot, F: O.F + (momentum ? MOM : 0), balls: tot.reduce((a, b) => a + b, 0) };
}

// Average log loss per ball, and its gradient if asked.
function loss(X, w, grad, l2) {
  const K = O.K;
  const z = new Float64Array(K);
  let f = 0;
  if (grad) grad.fill(0);
  for (let r = 0; r < X.n; r++) {
    const at = r * X.width;
    z.fill(0);
    for (let j = 0; j < X.cnt[r]; j++) { const o = X.ix[at + j] * K; const v = X.val[at + j]; for (let k = 0; k < K; k++) z[k] += w[o + k] * v; }
    let top = -Infinity;
    for (let k = 0; k < K; k++) if (z[k] > top) top = z[k];
    let s = 0;
    for (let k = 0; k < K; k++) { z[k] = Math.exp(z[k] - top); s += z[k]; }
    const n = X.tot[r];
    for (let k = 0; k < K; k++) { const p = z[k] / s; const c = X.y[r * K + k]; if (c) f -= c * Math.log(p); z[k] = n * p - c; }
    if (grad) for (let j = 0; j < X.cnt[r]; j++) { const o = X.ix[at + j] * K; const v = X.val[at + j]; for (let k = 0; k < K; k++) grad[o + k] += z[k] * v; }
  }
  f /= X.balls;
  if (grad) for (let i = 0; i < w.length; i++) { grad[i] = grad[i] / X.balls + l2 * w[i]; }
  if (l2) { let q = 0; for (const v of w) q += v * v; f += 0.5 * l2 * q; }
  return f;
}
function lbfgs(X, l2, iters = 250) {
  const N = X.F * O.K;
  let w = new Float64Array(N);
  let g = new Float64Array(N);
  let f = loss(X, w, g, l2);
  const S = [], Y = [];
  const dot = (a, b) => { let s = 0; for (let i = 0; i < N; i++) s += a[i] * b[i]; return s; };
  for (let it = 0; it < iters; it++) {
    const q = Float64Array.from(g);
    const al = [];
    for (let i = S.length - 1; i >= 0; i--) { const rho = 1 / dot(Y[i], S[i]); const a = rho * dot(S[i], q); al[i] = a; for (let j = 0; j < N; j++) q[j] -= a * Y[i][j]; }
    const h = S.length ? dot(S[S.length - 1], Y[Y.length - 1]) / dot(Y[Y.length - 1], Y[Y.length - 1]) : 1;
    for (let j = 0; j < N; j++) q[j] *= h;
    for (let i = 0; i < S.length; i++) { const rho = 1 / dot(Y[i], S[i]); const b = rho * dot(Y[i], q); for (let j = 0; j < N; j++) q[j] += S[i][j] * (al[i] - b); }
    const slope = -dot(g, q);
    let step = 1;
    let w2, g2, f2;
    for (;;) {
      w2 = new Float64Array(N);
      for (let j = 0; j < N; j++) w2[j] = w[j] - step * q[j];
      g2 = new Float64Array(N);
      f2 = loss(X, w2, g2, l2);
      if (f2 <= f + 1e-4 * step * slope || step < 1e-6) break;
      step /= 2;
    }
    const s = w2.map((v, j) => v - w[j]);
    const y = g2.map((v, j) => v - g[j]);
    if (dot(s, y) > 1e-14) { S.push(s); Y.push(y); if (S.length > 12) { S.shift(); Y.shift(); } }
    const gain = f - f2;
    w = w2; g = g2; f = f2;
    if (gain < 1e-8) break;
  }
  return w;
}
const share = (o) => { const n = Object.values(o).reduce((a, b) => a + b, 0); return Object.entries(o).map(([r, c]) => [Number(r), +(c / n).toFixed(4)]).filter(([, p]) => p >= 0.002).sort((a, b) => b[1] - a[1]); };

const L2 = 2e-6;
const train = collect((date) => date <= until);
const X = design(train.groups);
console.log(`${train.matches} matches to ${train.last}, ${train.balls} deliveries, ${X.n} distinct situations`);
const w = lbfgs(X, L2);
console.log(`fitted: log loss ${loss(X, w).toFixed(4)} per ball`);

const weights = Array.from({ length: O.F }, (_, i) => Array.from({ length: O.K }, (_, k) => +w[i * O.K + k].toFixed(3)));
const model = {
  trainedTo: train.last, matches: train.matches, balls: train.balls, weights,
  extras: { wd: share(train.ex.wd), nb: share(train.ex.nb), bye: share(train.ex.bye) },
  nonStrikerOut: +train.nonStrikerOut.toFixed(4),
};
if (EVAL) {
  const out = path.join(__dirname, 'lib', `outcomes-${CUT}.json`);
  fs.writeFileSync(out, JSON.stringify(model) + '\n');
  fs.writeFileSync(path.join(__dirname, 'lib', `levels-${CUT}.json`), JSON.stringify(levels) + '\n');
  console.log(`-> ${path.relative(process.cwd(), out)} (${(fs.statSync(out).size / 1024).toFixed(1)} KB)`);
} else {
  const out = path.join(__dirname, '..', 'data', 'outcomes.js');
  fs.writeFileSync(out, `// Generated by tools/make-outcomes.js from Cricsheet match files (cricsheet.org,
// Open Data Commons Attribution License): how likely each kind of ball is in
// any situation, for intel/outcomes.js. Do not edit by hand.
(function (root, model) {
  if (typeof module === 'object' && module.exports) module.exports = model;
  else root.DIPIN_OUTCOMES = model;
})(typeof self !== 'undefined' ? self : globalThis, ${JSON.stringify(model)});
`);
  console.log(`-> data/outcomes.js (${(fs.statSync(out).size / 1024).toFixed(1)} KB)`);
}

if (REPORT && EVAL) {
  const isVal = (date) => D.splitOf(date) === 'val';
  const val = collect(isVal, false, D.unscored); // scored on full matches only
  const V = design(val.groups);
  const full = loss(V, w);
  // Two simpler models to beat: one set of averages, and averages by innings and over.
  const by = (keyOf) => {
    const t = new Map();
    for (const [k, g] of train.groups) { const q = keyOf(k.split(',')); let a = t.get(q); if (!a) t.set(q, (a = new Float64Array(O.K).fill(1))); for (let c = 0; c < O.K; c++) a[c] += g[c]; }
    let f = 0;
    for (const [k, g] of val.groups) { const a = t.get(keyOf(k.split(','))); const s = a.reduce((x, y) => x + y, 0); for (let c = 0; c < O.K; c++) f -= g[c] * Math.log(a[c] / s); }
    return f / val.balls;
  };
  const one = by(() => 'all');
  const overs = by((k) => `${k[0]},${k[1]}`);
  const momTrain = design(collect((date) => date <= until, true).groups, true);
  const momVal = design(collect(isVal, true, D.unscored).groups, true);
  const momentum = loss(momVal, lbfgs(momTrain, L2));
  // Is it calibrated, class by class?
  const said = new Float64Array(O.K), real = new Float64Array(O.K);
  for (let r = 0; r < V.n; r++) {
    const z = new Float64Array(O.K);
    for (let j = 0; j < V.cnt[r]; j++) for (let k = 0; k < O.K; k++) z[k] += w[V.ix[r * V.width + j] * O.K + k] * V.val[r * V.width + j];
    const s = z.reduce((a, v) => a + Math.exp(v), 0);
    for (let k = 0; k < O.K; k++) { said[k] += V.tot[r] * Math.exp(z[k]) / s; real[k] += V.y[r * O.K + k]; }
  }
  const report = {
    valMatches: val.matches, valBalls: val.balls,
    logLoss: { average: +one.toFixed(4), byOver: +overs.toFixed(4), model: +full.toFixed(4), withMomentum: +momentum.toFixed(4) },
    classes: O.CLASSES.map((c, k) => ({ outcome: c, said: +(said[k] / val.balls).toFixed(4), happened: +(real[k] / val.balls).toFixed(4) })),
  };
  fs.writeFileSync(path.join(__dirname, 'lib', 'outcomes-report.json'), JSON.stringify(report, null, 1) + '\n');
  console.log(`\n2023, ${val.matches} matches and ${val.balls} balls it never saw. Log loss per ball, lower is better:`);
  console.log(`  one set of averages        ${one.toFixed(4)}\n  averages by innings, over  ${overs.toFixed(4)}\n  the model                  ${full.toFixed(4)}\n  the model plus momentum    ${momentum.toFixed(4)}`);
  for (const c of report.classes) console.log(`  ${c.outcome.padEnd(4)} said ${(100 * c.said).toFixed(2).padStart(6)}%   happened ${(100 * c.happened).toFixed(2).padStart(6)}%`);
}
