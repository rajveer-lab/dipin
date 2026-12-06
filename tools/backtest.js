// The backtest: does planning ahead beat reacting, on matches the models never saw?
//   node tools/backtest.js <cricsheet root> --tune     choose thresholds on 2023 -> tools/lib/tuned.json
//   node tools/backtest.js <cricsheet root>            score 2024 onwards -> tools/lib/results.json
//   node tools/backtest.js <cricsheet root> --dev      score 2023 instead, while developing, so the test years stay unseen
//   options: --sample N (only N matches, for a quick look), --runs N (simulations per forecast, default 400), --threads N
// Run tools/make-outcomes.js --eval first; then tools/report.js turns the
// results into docs/RESULTS.md and data/benchmarks.js.
//
// Everything fitted (win model, ball outcomes, chasing edges, historical
// averages) uses matches up to 2022. Thresholds are chosen on 2023. The test
// matches are scored once, with those choices fixed.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Worker } = require('worker_threads');
const D = require('./lib/dataset.js');
const V = require('./lib/viewer.js');
const Plan = require('../intel/plan.js');

const args = process.argv.slice(2);
const flag = (n, d) => { const i = args.indexOf(`--${n}`); return i < 0 ? d : Number(args[i + 1]); };
const roots = args.filter((a, i) => !a.startsWith('--') && !['--sample', '--runs', '--threads'].includes(args[i - 1]));
if (!roots.length) { console.error('usage: node tools/backtest.js <cricsheet root> [--tune] [--sample N] [--runs N] [--threads N]'); process.exit(1); }
const THREADS = flag('threads', Math.max(1, os.cpus().length - 2));
const SAMPLE = flag('sample', 0);
const RUNS = flag('runs', 400);
const lib = (f) => path.join(__dirname, 'lib', f);

function spread(mode, files, opts, label) {
  const parts = Array.from({ length: THREADS }, () => []);
  files.forEach((f, i) => parts[i % THREADS].push(f));
  let done = 0;
  const t0 = Date.now();
  return Promise.all(parts.filter((p) => p.length).map((p) => new Promise((ok, no) => {
    const w = new Worker(lib('backtest-worker.js'), { workerData: { mode, files: p, opts }, resourceLimits: { maxOldGenerationSizeMb: 3000 } });
    w.on('message', (x) => {
      if (x.tick) { done += x.tick; if (done % 250 === 0) console.log(`  ${label}: ${done}/${files.length} (${Math.round((Date.now() - t0) / 1000)}s)`); } else ok(x.result);
    });
    w.on('error', no);
  })));
}
const sample = (list, n) => { if (!n || n >= list.length) return list; const step = list.length / n; return Array.from({ length: n }, (_, i) => list[Math.floor(i * step)]); };

(async () => {
  const split = { train: [], val: [], test: [] };
  const left = {};
  for (const f of D.files(roots)) {
    const cs = D.read(f);
    const k = D.splitOf(cs.info.dates[0]);
    const why = D.excluded(cs);
    if (why) { left[why] = left[why] || { train: 0, val: 0, test: 0 }; left[why][k]++; } else split[k].push({ f, date: cs.info.dates[0] });
  }
  for (const k of Object.keys(split)) split[k] = split[k].sort((a, b) => a.date.localeCompare(b.date) || a.f.localeCompare(b.f)).map((x) => x.f);
  console.log(`matches: train ${split.train.length} (to ${D.SPLIT.trainTo}), tune ${split.val.length} (2023), test ${split.test.length} (2024 on)`);
  const overlap = split.test.filter((f) => split.train.includes(f) || split.val.includes(f)).length;
  if (overlap) throw new Error(`${overlap} test matches are also in training`);

  if (args.includes('--tune')) {
    // Historical averages from the training matches.
    const parts = await spread('prepare', split.train, {}, 'training averages');
    const sum = (pick) => parts.map(pick).reduce((a, b) => a.map((v, i) => v + b[i]));
    const X = Plan.XT;
    const chain = { X, n: sum((p) => p.chain.n), reward: sum((p) => p.chain.reward), minutes: sum((p) => p.chain.minutes), val: sum((p) => p.chain.val), bonus: sum((p) => p.chain.bonus), go: sum((p) => p.chain.go), jump: sum((p) => p.chain.jump) };
    Plan.smooth(chain);
    const ref = {};
    for (const p of parts) for (const [k, r] of Object.entries(p.ref)) {
      const q = ref[k] || (ref[k] = { n: 0, reach: [0, 0, 0], miss: [0, 0, 0, 0] });
      q.n += r.n;
      r.reach.forEach((v, i) => { q.reach[i] += v; });
      r.miss.forEach((v, i) => { q.miss[i] += v; });
    }
    const round = (a) => a.map((v) => +v.toFixed(4));
    fs.writeFileSync(lib('history-2022.json'), JSON.stringify({ matches: parts.reduce((a, p) => a + p.matches, 0), chain: { X, n: chain.n, reward: round(chain.reward), minutes: round(chain.minutes), val: round(chain.val), bonus: round(chain.bonus), go: round(chain.go), jump: round(chain.jump) }, ref }) + '\n');

    const files = sample(split.val, SAMPLE || 600);
    const t = await spread('tune', files, { runs: Math.min(RUNS, 250), edge: Plan.DEFAULTS.edge }, 'tuning');
    const n = t.reduce((a, p) => a + p.matches, 0);
    const add = (k) => { const o = {}; for (const p of t) for (const [q, v] of Object.entries(p[k])) o[q] = (o[q] || 0) + v; return o; };
    const best = (o, b) => Object.entries(o).filter(([k]) => k.startsWith(`${b}|`)).sort((x, y) => y[1] - x[1])[0];
    const R = add('R');
    const H = add('H');
    const N = add('N');
    const P = add('P');
    const tuned = { on: `${n} matches from 2023`, reactive: {}, heat: {}, ending: {} };
    for (const b of V.RULES.budgets) {
      const [, after, start, leave] = best(R, b)[0].split('|').map(Number);
      tuned.reactive[b] = { after, start, leave };
      tuned.heat[b] = Number(best(H, b)[0].split('|')[1]);
      tuned.ending[b] = Number(best(N, b)[0].split('|')[1]);
    }
    // One setting for the planner across budgets, as the app has.
    const edges = {};
    for (const [k, v] of Object.entries(P)) { const e = k.split('|').slice(1).join('|'); edges[e] = (edges[e] || 0) + v; }
    const [es, el, er] = Object.entries(edges).sort((a, b) => b[1] - a[1])[0][0].split('|').map(Number);
    tuned.edge = { start: es, leave: el, reserve: er };
    tuned.scores = { ending: Object.fromEntries(V.RULES.budgets.map((b) => [b, +(best(N, b)[1] / n).toFixed(3)])), reactive: Object.fromEntries(V.RULES.budgets.map((b) => [b, +(best(R, b)[1] / n).toFixed(3)])), planned: Object.fromEntries(V.RULES.budgets.map((b) => [b, +(P[`${b}|${es}|${el}|${er}`] / n).toFixed(3)])), forecastOnly: Object.fromEntries(V.RULES.budgets.map((b) => [b, +(best(H, b)[1] / n).toFixed(3)])) };
    tuned.edges = Object.fromEntries(Object.entries(edges).map(([k, v]) => [k, +(v / n / 3).toFixed(3)]));
    fs.writeFileSync(lib('tuned.json'), JSON.stringify(tuned, null, 1) + '\n');
    console.log(JSON.stringify(tuned, null, 1));
    return;
  }

  const tuned = JSON.parse(fs.readFileSync(lib('tuned.json'), 'utf8'));
  const hist = JSON.parse(fs.readFileSync(lib('history-2022.json'), 'utf8'));
  const DEV = args.includes('--dev');
  const files = sample(DEV ? split.val : split.test, SAMPLE);
  const t0 = Date.now();
  const rows = (await spread('test', files, { runs: RUNS, tuned, edge: tuned.edge, fixed: hist.chain, ref: hist.ref, pings: true }, 'test')).flat();
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.file.localeCompare(b.file));
  const out = { when: new Date().toISOString().slice(0, 10), seconds: Math.round((Date.now() - t0) / 1000), threads: THREADS, runs: RUNS, split: { train: split.train.length, val: split.val.length, test: split.test.length }, left, dev: DEV, sampled: files.length, rules: V.RULES, tuned, rows };
  const dest = process.env.RESULTS || path.join(os.tmpdir(), DEV ? 'dipin-backtest-dev.json' : 'dipin-backtest.json');
  fs.writeFileSync(dest, JSON.stringify(out));
  console.log(`${rows.length} test matches in ${out.seconds}s -> ${dest} (${(fs.statSync(dest).size / 1e6).toFixed(0)} MB). Now run tools/report.js.`);
})().catch((e) => { console.error(e); process.exit(1); });
