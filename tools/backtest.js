// The backtest: does planning ahead beat reacting, on matches the models never saw?
//   node tools/backtest.js <cricsheet root> --tune     choose the rivals' thresholds on 2023 -> tools/lib/tuned.json
//   node tools/backtest.js <cricsheet root>            score 2024 onwards -> tools/lib/results.json
//   node tools/backtest.js <cricsheet root> --dev      score 2023 instead, while developing, so the test years stay unseen
//   node tools/backtest.js <cricsheet root> --study    compare planner variants (tools/lib/variants.json) on 2023
//   node tools/backtest.js <cricsheet root> --people   the whole app with different people at the other end, on 2023
//                                                      (or with other planner settings: PEOPLE=tools/lib/round-7.json)
//   --cut 2018     with --history, or on its own: everything fitted on matches to 2018, scored on 2019 to 2022
//   options: --sample N (only N matches, for a quick look), --runs N (simulations per forecast, default 400), --threads N,
//            --app N (also run the app's own pipeline, ball by ball, on one match in N; 1 for all, 0 for none)
// Run tools/make-outcomes.js --eval first; then tools/report.js turns the
// results into docs/RESULTS.md and data/benchmarks.js.
//
// Everything fitted (win model, ball outcomes, chasing edges, historical
// averages) uses matches up to the cut-off. Every choice is made on 2023.
//   2024 onwards   models to 2022. Scored before the planner was last changed,
//                  and what it showed prompted the change, so it is no longer
//                  an untouched test: read it as a check, not a verdict.
//   2019 to 2022   models to 2018. No planner had been scored on these before
//                  this revision. Earlier runs brought faults to light, which
//                  were reproduced and fixed on 2023 before running again:
//                  tools/lib/earlier-runs.json has what each run showed.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Worker } = require('worker_threads');
const D = require('./lib/dataset.js');
const V = require('./lib/viewer.js');
const Plan = require('../intel/plan.js');

const args = process.argv.slice(2);
const flag = (n, d) => { const i = args.indexOf(`--${n}`); return i < 0 ? d : Number(args[i + 1]); };
const roots = args.filter((a, i) => !a.startsWith('--') && !['--sample', '--runs', '--threads', '--cut', '--app'].includes(args[i - 1]));
if (!roots.length) { console.error('usage: node tools/backtest.js <cricsheet root> [--tune] [--sample N] [--runs N] [--threads N]'); process.exit(1); }
const THREADS = flag('threads', Math.max(1, os.cpus().length - 2));
const SAMPLE = flag('sample', 0);
const RUNS = flag('runs', 400);
const CUT = flag('cut', 2022);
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
    const why = D.unscored(cs);
    if (why) { left[why] = left[why] || { train: 0, val: 0, test: 0 }; left[why][k]++; } else split[k].push({ f, date: cs.info.dates[0] });
  }
  for (const k of Object.keys(split)) split[k] = split[k].sort((a, b) => a.date.localeCompare(b.date) || a.f.localeCompare(b.f)).map((x) => x.f);
  console.log(`matches: train ${split.train.length} (to ${D.SPLIT.trainTo}), tune ${split.val.length} (2023), test ${split.test.length} (2024 on)`);
  if (CUT !== 2022) {
    if (CUT !== 2018) throw new Error('--cut can be 2018 or 2022');
    const year = (f) => D.read(f).info.dates[0].slice(0, 4);
    split.test = split.train.filter((f) => year(f) > '2018');
    split.train = split.train.filter((f) => year(f) <= '2018');
    split.val = [];
    console.log(`cut at ${CUT}: train ${split.train.length}, test ${split.test.length} (2019 to 2022)`);
  }
  const overlap = split.test.filter((f) => split.train.includes(f) || split.val.includes(f)).length;
  if (overlap) throw new Error(`${overlap} test matches are also in training`);

  if (args.includes('--tune') || args.includes('--history')) {
    // Historical averages from the training matches.
    const parts = await spread('prepare', split.train, { cut: CUT }, 'training averages');
    const sum = (pick) => parts.map(pick).reduce((a, b) => a.map((v, i) => v + b[i]));
    const X = Plan.XT;
    const keys = Object.keys(parts[0].chain);
    const chain = Object.assign({ X }, Object.fromEntries(keys.map((k) => [k, sum((p) => p.chain[k])])));
    Plan.smooth(chain);
    const ref = {};
    for (const p of parts) for (const [k, r] of Object.entries(p.ref)) {
      const q = ref[k] || (ref[k] = { n: 0, reach: [0, 0, 0], miss: [0, 0, 0, 0] });
      q.n += r.n;
      r.reach.forEach((v, i) => { q.reach[i] += v; });
      r.miss.forEach((v, i) => { q.miss[i] += v; });
    }
    const round = (a) => a.map((v) => +v.toFixed(5));
    fs.writeFileSync(lib(`history-${CUT}.json`), JSON.stringify({ matches: parts.reduce((a, p) => a + p.matches, 0), chain: Object.assign({ X }, Object.fromEntries(keys.map((k) => [k, k === 'n' ? chain.n : round(chain[k])]))), ref }) + '\n');

    if (!args.includes('--tune')) return;

    const files = sample(split.val, SAMPLE || 600);
    const t = await spread('tune', files, { runs: Math.min(RUNS, 250) }, 'tuning');
    const n = t.reduce((a, p) => a + p.matches, 0);
    const add = (k) => { const o = {}; for (const p of t) for (const [q, v] of Object.entries(p[k])) o[q] = (o[q] || 0) + v; return o; };
    const best = (o, b) => Object.entries(o).filter(([k]) => k.startsWith(`${b}|`)).sort((x, y) => y[1] - x[1])[0];
    const R = add('R');
    const H = add('H');
    const N = add('N');
    const tuned = { on: `${n} matches from 2023`, reactive: {}, heat: {}, ending: {} };
    for (const b of V.RULES.budgets) {
      const [, after, start, leave] = best(R, b)[0].split('|').map(Number);
      tuned.reactive[b] = { after, start, leave };
      tuned.heat[b] = Number(best(H, b)[0].split('|')[1]);
      tuned.ending[b] = Number(best(N, b)[0].split('|')[1]);
    }
    // The planner's own settings come from --study.
    tuned.scores = { ending: Object.fromEntries(V.RULES.budgets.map((b) => [b, +(best(N, b)[1] / n).toFixed(3)])), reactive: Object.fromEntries(V.RULES.budgets.map((b) => [b, +(best(R, b)[1] / n).toFixed(3)])), forecastOnly: Object.fromEntries(V.RULES.budgets.map((b) => [b, +(best(H, b)[1] / n).toFixed(3)])) };
    fs.writeFileSync(lib('tuned.json'), JSON.stringify(tuned, null, 1) + '\n');
    console.log(JSON.stringify(tuned, null, 1));
    return;
  }

  if (args.includes('--study')) {
    // Planner variants on 2023 only. Choices are made here, before any later match is scored.
    const tuned = JSON.parse(fs.readFileSync(lib('tuned.json'), 'utf8'));
    const hist = JSON.parse(fs.readFileSync(lib('history-2022.json'), 'utf8'));
    const variants = require(path.resolve(process.env.VARIANTS || lib('variants.json')));
    const rows = (await spread('study', sample(split.val, SAMPLE), { runs: RUNS, variants, tuned, fixed: hist.chain }, 'study')).flat();
    const dest = process.env.RESULTS || path.join(os.tmpdir(), 'dipin-study.json');
    fs.writeFileSync(dest, JSON.stringify({ when: new Date().toISOString().slice(0, 10), runs: RUNS, variants, rows }));
    console.log(`${rows.length} matches -> ${dest}`);
    return;
  }

  if (args.includes('--people')) {
    const people = require(path.resolve(process.env.PEOPLE || lib('people.json')));
    const files = sample(split.val, SAMPLE || 300);
    const rows = (await spread('people', files, { people }, 'people')).flat();
    const sum = (n, k) => rows.reduce((a, r) => a + r.sys[n][k], 0);
    const close = rows.filter((r) => r.close).length;
    const out = { on: `${rows.length} matches from 2023, ${close} close`, rows: people.map((p) => ({ name: p.name, label: p.label, joy: +(sum(p.name, 'gain') / rows.length).toFixed(2), minutes: +(sum(p.name, 'minutes') / rows.length).toFixed(1), finish: +(sum(p.name, 'finish') / close).toFixed(3), calls: +(sum(p.name, 'calls') / rows.length).toFixed(2), news: +(sum(p.name, 'news') / rows.length).toFixed(2), useful: +(sum(p.name, 'good') / Math.max(1, sum(p.name, 'calls'))).toFixed(3), over: sum(p.name, 'over'), past: sum(p.name, 'past'), cutShort: sum(p.name, 'cutShort') })) };
    fs.writeFileSync(process.env.RESULTS || lib('people-report.json'), `${JSON.stringify(out, null, 1)}\n`);
    console.log(JSON.stringify(out, null, 1));
    return;
  }

  const tuned = JSON.parse(fs.readFileSync(lib('tuned.json'), 'utf8'));
  const hist = JSON.parse(fs.readFileSync(lib(`history-${CUT}.json`), 'utf8'));
  const variants = JSON.parse(fs.readFileSync(lib('variants.json'), 'utf8')).filter((v) => v.final && (CUT !== 2022 || v.name === 'asItWas')); // the parts are taken away one by one on the fresh matches only
  const DEV = args.includes('--dev');
  const files = sample(DEV ? split.val : split.test, SAMPLE);
  const t0 = Date.now();
  const rows = (await spread('test', files, { cut: CUT, runs: RUNS, tuned, variants, fixed: hist.chain, ref: hist.ref, pings: true, app: flag('app', 3) }, 'test')).flat();
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.file.localeCompare(b.file));
  const out = { when: new Date().toISOString().slice(0, 10), cut: CUT, variants, planner: Plan.DEFAULTS, seconds: Math.round((Date.now() - t0) / 1000), threads: THREADS, runs: RUNS, split: { train: split.train.length, val: split.val.length, test: split.test.length }, left, dev: DEV, sampled: files.length, rules: V.RULES, tuned, rows };
  const dest = process.env.RESULTS || path.join(os.tmpdir(), DEV ? 'dipin-backtest-dev.json' : `dipin-backtest${CUT === 2022 ? '' : `-${CUT}`}.json`);
  fs.writeFileSync(dest, JSON.stringify(out));
  console.log(`${rows.length} test matches in ${out.seconds}s -> ${dest} (${(fs.statSync(dest).size / 1e6).toFixed(0)} MB). Now run tools/report.js.`);
})().catch((e) => { console.error(e); process.exit(1); });
