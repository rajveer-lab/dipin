// Four questions about the simulator, answered on 2023 matches (the tuning
// year) with models fitted to 2022. Results go to tools/lib/studies.json.
//   node tools/studies.js <cricsheet root> anchor   keep futures in step with the win formula: not at all, by throwing some away, or by weighting them?
//   node tools/studies.js <cricsheet root> runs     how many futures are enough, and does using more only when it is close help?
//   node tools/studies.js <cricsheet root> safe     are "safe for T minutes" and "safe until the end" kept, and should sampling error be allowed for?
//   node tools/studies.js <cricsheet root> close    does a close finish come as often as the futures say, and what puts it right? (for intel/forecast.js)
//   options: --sample N (matches, default 300), --threads N
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const E = require('../engine.js');
const lib = (f) => path.join(__dirname, 'lib', f);

function main() {
  const D = require('./lib/dataset.js');
  const args = process.argv.slice(2);
  const flag = (n, d) => { const i = args.indexOf(`--${n}`); return i < 0 ? d : Number(args[i + 1]); };
  const [root, what] = args;
  if (!root || !['anchor', 'runs', 'safe', 'close'].includes(what)) { console.error('usage: node tools/studies.js <cricsheet root> anchor|runs|safe|close [--sample N] [--threads N]'); process.exit(1); }
  const list = D.files([root]).filter((f) => { const cs = D.read(f); return D.splitOf(cs.info.dates[0]) === 'val' && !D.unscored(cs); }).sort((a, b) => path.basename(a).localeCompare(path.basename(b)));
  const n = Math.min(list.length, flag('sample', 300));
  const files = Array.from({ length: n }, (_, i) => list[Math.floor((i * list.length) / n)]);
  const threads = flag('threads', Math.max(1, os.cpus().length - 2));
  const parts = Array.from({ length: threads }, (_, t) => files.filter((_, i) => i % threads === t)).filter((p) => p.length);
  Promise.all(parts.map((p) => new Promise((ok, no) => { const w = new Worker(__filename, { workerData: { what, files: p } }); w.on('message', ok); w.on('error', no); }))).then((r) => {
    const rows = r.flat();
    const out = { anchor: sumAnchor, runs: sumRuns, safe: sumSafe, close: sumClose }[what](rows, n);
    const all = fs.existsSync(lib('studies.json')) ? JSON.parse(fs.readFileSync(lib('studies.json'), 'utf8')) : {};
    all[what] = Object.assign({ matches: n, when: new Date().toISOString().slice(0, 10) }, out);
    fs.writeFileSync(lib('studies.json'), `${JSON.stringify(all, null, 1)}\n`);
    console.log(JSON.stringify(all[what], null, 1));
  });
}

function work() {
  for (const [k, v] of Object.entries(require('./lib/win-model-2022.json'))) if (k in E.MODEL) E.MODEL[k] = v;
  require('../intel/outcomes.js').use(require('./lib/outcomes-2022.json'));
  const D = require('./lib/dataset.js');
  const LEVELS = require('./lib/levels-2022.json');
  const out = [];
  for (const f of workerData.files) {
    const cs = D.read(f);
    const m = D.play(cs, LEVELS);
    let seed = 7;
    for (const c of path.basename(f)) seed = (Math.imul(seed, 31) + c.charCodeAt(0)) >>> 0;
    ({ anchor, runs, safe, close })[workerData.what](cs, m, seed, out);
  }
  parentPort.postMessage(out);
}
const overEnds = (m, every) => m.balls.map((d, i) => i).filter((i) => { const d = m.balls[i]; return d.legal && d.legalBalls % (6 * every) === 0 && i < m.balls.length - 1; });
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const r4 = (v) => +v.toFixed(4);

// ---------- anchoring ----------
const ASKS = ['win', 'miss3', 'miss10', 'tense18', 'wicket10', 'milestone10', 'close'];
function truthAt(cs, m, i) {
  const St = require('../intel/state.js');
  const B = m.balls;
  const till = (mins) => { let j = i; while (j + 1 < B.length && B[j + 1].t - B[i].t <= mins) j++; return St.happened(m, i, j); };
  const a = till(3);
  const b = till(10);
  let k = 0;
  let tense = 0;
  let sum = 0;
  for (let j = i + 1; j < B.length && k < 18; j++) if (B[j].legal) { k++; sum += B[j].tension; if (B[j].tension >= 70) tense = 1; }
  const by = cs.info.outcome.by || {};
  const left = 120 - B[B.length - 1].legalBalls;
  return { y: [m.result.winner === m.chase ? 1 : 0, Object.keys(a).length ? 1 : 0, Object.keys(b).length ? 1 : 0, tense, b.wicket != null ? 1 : 0, b.milestone != null ? 1 : 0, (by.runs && by.runs <= 8) || (by.wickets && left <= 4) ? 1 : 0], mean18: sum / 18 };
}
// Each question as a weighted share of the futures, and the middle 80% of average tension.
function ask(b, w) {
  const Sim = require('../intel/simulate.js');
  const Risk = require('../intel/risk.js');
  const first = Risk.firstMoment(b);
  const p = new Array(ASKS.length).fill(0);
  const H = Math.min(18, b.horizon);
  const av = [];
  let tw = 0;
  let t2 = 0;
  for (let i = 0; i < b.runs; i++) {
    const q = w ? w[b.won[i]] : 1;
    tw += q; t2 += q * q;
    let hot = 0;
    let s = 0;
    for (let k = 0; k < H; k++) { const v = b.tension[i * b.horizon + k]; s += v; if (v >= 70) hot = 1; }
    const yes = [b.won[i], first[i] <= 3, first[i] <= 10, hot, b.first[Sim.EV.wicket][i] <= 10, b.first[Sim.EV.milestone][i] <= 10, b.close[i]];
    for (let k = 0; k < yes.length; k++) if (yes[k]) p[k] += q;
    av.push([s / 18, q]);
  }
  av.sort((x, y) => x[0] - y[0]);
  const at = (g) => { let c = 0; for (const [v, q] of av) { c += q; if (c >= g * tw) return v; } return av[av.length - 1][0]; };
  return { p: p.map((v) => v / tw), low: at(0.1), high: at(0.9), ess: (tw * tw) / t2 / b.runs };
}
function anchor(cs, m, seed, out) {
  const St = require('../intel/state.js');
  const Sim = require('../intel/simulate.js');
  for (const i of overEnds(m, 2)) {
    const st = St.at(m, i);
    const t = truthAt(cs, m, i);
    const raw = Sim.run(st, { runs: 600, seed: seed + i, anchor: false });
    const kept = Sim.run(st, { runs: 600, seed: seed + i });
    const share = (target) => { const r = Math.min(1 - 1 / 600, Math.max(1 / 600, raw.rawWin)); return [(1 - target) / (1 - r), target / r]; };
    const mid = (a, b) => { const l = (p) => Math.log(p / (1 - p)); const c = (p) => Math.min(0.999, Math.max(0.001, p)); return 1 / (1 + Math.exp(-(l(c(a)) + l(c(b))) / 2)); };
    const four = { raw: ask(raw), kept: ask(kept), weighted: ask(raw, share(st.wp)), halfway: ask(raw, share(mid(st.wp, raw.rawWin))) };
    out.push({ inn: st.inn, y: t.y, mean18: t.mean18, x: Object.fromEntries(Object.entries(four).map(([k, v]) => [k, { p: v.p, in: t.mean18 >= v.low - 0.5 && t.mean18 <= v.high + 0.5 ? 1 : 0, ess: v.ess }])), off: Math.abs(kept.anchored.got - kept.anchored.target), tries: kept.tries / kept.runs });
  }
}
function sumAnchor(rows) {
  const ways = Object.keys(rows[0].x);
  const scores = (list) => Object.fromEntries(ways.map((w) => [w, Object.assign(Object.fromEntries(ASKS.map((a, k) => [a, { brier: r4(mean(list.map((r) => (r.x[w].p[k] - r.y[k]) ** 2))), said: r4(mean(list.map((r) => r.x[w].p[k]))), happened: r4(mean(list.map((r) => r.y[k]))) }])), { winLogLoss: r4(mean(list.map((r) => { const p = Math.min(1 - 1e-4, Math.max(1e-4, r.x[w].p[0])); return -(r.y[0] ? Math.log(p) : Math.log(1 - p)); }))), in80: r4(mean(list.map((r) => r.x[w].in))), effective: r4(mean(list.map((r) => r.x[w].ess))), leastEffective: r4(Math.min(...list.map((r) => r.x[w].ess))) })]));
  return { states: rows.length, all: scores(rows), chase: scores(rows.filter((r) => r.inn === 2)), missedTarget: r4(mean(rows.map((r) => (r.off > 0.01 ? 1 : 0)))), worstMiss: r4(Math.max(...rows.map((r) => r.off))), playedPerKept: r4(mean(rows.map((r) => r.tries))) };
}

// ---------- how many futures ----------
const COUNTS = [100, 300, 500, 1000, 2000];
function runs(cs, m, seed, out) {
  const St = require('../intel/state.js');
  const Sim = require('../intel/simulate.js');
  const Fan = require('../intel/fan.js');
  const Plan = require('../intel/plan.js');
  const Brain = require('../intel/brain.js');
  const fan = Fan.create();
  const look = (st, n, s) => {
    const t0 = performance.now();
    const b = Sim.run(st, { runs: n, seed: s });
    const v = Brain.read(b, Object.assign({}, Brain.SETTINGS, { budget: 30, pings: 4, watching: false }), fan);
    const ms = performance.now() - t0;
    const w = Plan.decide(b, fan, { budget: 30, pings: 4, watching: true, brief: true });
    return { miss: v.risk.options[3].risk, reach: v.forecast.horizons[2].reach, safe: Math.min(60, v.risk.safe.minutes), call: v.plan.action, stay: w.action, adv: v.plan.advantage, ms };
  };
  const pick = overEnds(m, 1).filter((i, k) => k % 4 === (seed % 4));
  for (const i of pick) {
    const st = St.at(m, i);
    const truth = look(st, 5000, (seed ^ 0x5bd1e995) + i);
    const row = { by: {}, away: truth.call === 'WAIT' ? 1 : 0 };
    const seen = {};
    for (const n of COUNTS) { const x = look(st, n, seed + i); seen[n] = x; row.by[n] = cell(x, truth); }
    // Start with 300; play 1,000 more only if the decision is close or the risk is near the tolerance.
    const x = seen[300];
    const tight = Math.abs(x.adv - Plan.DEFAULTS.edge.start) < 0.35 || Math.abs(x.miss - 0.15) < 0.04;
    const y = tight ? seen[1000] : x;
    row.by.adaptive = Object.assign(cell(y, truth), { ms: tight ? x.ms + y.ms : x.ms });
    row.tight = tight ? 1 : 0;
    out.push(row);
  }
  function cell(x, t) { return { miss: (x.miss - t.miss) ** 2, reach: (x.reach - t.reach) ** 2, safe: Math.abs(x.safe - t.safe), call: x.call === t.call ? 1 : 0, stay: x.stay === t.stay ? 1 : 0, ms: x.ms }; }
}
function sumRuns(rows) {
  const q = (a, p) => a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(p * a.length))];
  return { states: rows.length, against: 'a separate run of 5,000 futures', usedMore: r4(mean(rows.map((r) => r.tight))), by: Object.fromEntries(Object.keys(rows[0].by).map((n) => { const c = rows.map((r) => r.by[n]); return [n, { missError: r4(Math.sqrt(mean(c.map((x) => x.miss)))), tenseError: r4(Math.sqrt(mean(c.map((x) => x.reach)))), safeMinutesOff: +mean(c.map((x) => x.safe)).toFixed(2), sameCall: r4(mean(c.map((x) => x.call))), sameStay: r4(mean(c.map((x) => x.stay))), meanMs: +mean(c.map((x) => x.ms)).toFixed(1), p95Ms: +q(c.map((x) => x.ms), 0.95).toFixed(1) }]; })) };
}

// ---------- does it finish as close as the futures say? ----------
function close(cs, m, seed, out) {
  const St = require('../intel/state.js');
  const Sim = require('../intel/simulate.js');
  const { toCome } = require('../intel/forecast.js');
  const at = overEnds(m, 1);
  for (const i of at) {
    const st = St.at(m, i);
    const b = Sim.run(st, { runs: 400, seed: seed + i });
    let k = 0;
    for (let j = 0; j < b.runs; j++) k += b.close[j];
    out.push([k / b.runs, truthAt(cs, m, i).y[6], 1 / at.length, toCome(st)]);
  }
}
// Logistic regression of what happened on the log-odds of what the futures said, each match counting once.
// The correction, a shift and a change of slope, is in proportion to how much of the match is still to come.
function sumClose(rows) {
  const x = rows.map(([p]) => { const q = Math.min(0.9975, Math.max(0.0025, p)); return Math.log(q / (1 - q)); });
  const put = (p, x, left) => (p <= 0 || p >= 1 ? p : 1 / (1 + Math.exp(-(x + left * (a + b * x)))));
  let a = 0;
  let b = 0;
  for (let it = 0; it < 50; it++) {
    let ga = 0, gb = 0, haa = 0, hab = 0, hbb = 0;
    rows.forEach(([, y, w, left], i) => { const p = put(0.5, x[i], left); const u = left; const z = left * x[i]; const v = w * p * (1 - p); ga += w * (y - p) * u; gb += w * (y - p) * z; haa += v * u * u; hab += v * u * z; hbb += v * z * z; });
    const det = haa * hbb - hab * hab;
    a += (hbb * ga - hab * gb) / det;
    b += (haa * gb - hab * ga) / det;
  }
  const now = rows.map(([p, , , left], i) => put(p, x[i], left));
  const group = (keep) => { const k = rows.map((r, i) => i).filter((i) => keep(rows[i][0])); return { states: k.length, said: r4(mean(k.map((i) => rows[i][0]))), corrected: r4(mean(k.map((i) => now[i]))), happened: r4(mean(k.map((i) => rows[i][1]))) }; };
  return { shift: +a.toFixed(3), slope: +b.toFixed(3), brier: r4(mean(rows.map(([p, y]) => (p - y) ** 2))), brierAfter: r4(mean(rows.map(([, y], i) => (now[i] - y) ** 2))), all: group(() => true), likely: group((p) => p >= 0.6) };
}

// ---------- is "safe" safe? ----------
function safe(cs, m, seed, out) {
  const St = require('../intel/state.js');
  const Sim = require('../intel/simulate.js');
  const Risk = require('../intel/risk.js');
  const B = m.balls;
  for (const i of overEnds(m, 1)) {
    const what = St.happened(m, i, B.length - 1);
    const first = Math.min(Infinity, ...Object.values(what).map((j) => B[j].t - B[i].t));
    for (const n of [300, 1000]) {
      const b = Sim.run(St.at(m, i), { runs: n, seed: seed + i });
      for (const q of [0.05, 0.15, 0.35]) {
        const r = Risk.assess(b, { tolerance: q });
        // the careful version: the longest absence whose upper limit, not its estimate, is within the tolerance
        let k = 0;
        while (k < n && Sim.interval(k / n, n, 1.645).high <= q) k++;
        const careful = k ? Math.max(0, r.times[k - 1] - 0.01) : 0; // just before the future that would take it over, like the plain one
        const left = B[B.length - 1].t - B[i].t;
        const plain = Math.min(r.safe.minutes, left);
        out.push({ n, q, plain, plainHit: first <= r.safe.minutes ? 1 : 0, careful: Math.min(left, careful), carefulHit: first < Infinity && first <= careful ? 1 : 0, end: r.safe.untilEnd ? 1 : 0, endHit: first < Infinity ? 1 : 0, old: r.safe.minutes + 0.01 >= r.matchLeft ? 1 : 0, whole: r.whole.risk });
      }
    }
  }
}
function sumSafe(rows) {
  const out = [];
  for (const n of [300, 1000]) for (const q of [0.05, 0.15, 0.35]) {
    const c = rows.filter((r) => r.n === n && r.q === q);
    const end = c.filter((r) => r.end);
    const old = c.filter((r) => r.old);
    out.push({ futures: n, tolerance: q, states: c.length, minutes: +mean(c.map((r) => r.plain)).toFixed(2), interrupted: r4(mean(c.map((r) => r.plainHit))), carefulMinutes: +mean(c.map((r) => r.careful)).toFixed(2), carefulInterrupted: r4(mean(c.map((r) => r.carefulHit))),
      untilEnd: end.length, untilEndInterrupted: end.length ? r4(mean(end.map((r) => r.endHit))) : null, oldUntilEnd: old.length, oldUntilEndInterrupted: old.length ? r4(mean(old.map((r) => r.endHit))) : null });
  }
  return { rows: out };
}

if (isMainThread) main(); else work();
