// Turns two backtests (tools/backtest.js) into docs/RESULTS.md, its charts, the
// results section of README.md, and data/benchmarks.js for the app's "Does it
// work?" section. Every figure in them is computed here from the backtest's
// rows or read from a file another tool wrote; none is typed in.
//   node --max-old-space-size=8000 tools/report.js <fresh.json> <later.json> [--look]
// fresh: --cut 2018, scored on 2019 to 2022. later: scored on 2024 onwards.
// --look prints the document without writing anything.
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const E = require('../engine.js');
const D = require('./lib/dataset.js');
const St = require('../intel/state.js');
const Plan = require('../intel/plan.js');

const files = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const LOOK = process.argv.includes('--look');
if (files.length < 2) { console.error('usage: node tools/report.js <fresh.json> <later.json> [--look]'); process.exit(1); }
const optional = (f) => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'lib', f), 'utf8')); } catch (e) { return null; } };
const outcomes = optional('outcomes-report.json');
const speed = optional('speed.json');
const studies = optional('studies.json') || {};
const study = optional('study.json');
const people = optional('people-report.json');
const manifest = optional('manifest.json');
const earlier = optional('earlier-runs.json') || []; // earlier scores on the fresh matches, before faults they brought to light were fixed
const short = optional('cut-short.json'); // matches cut to the same length for both sides, once scored as full ones
const BOOT = 1000;
const round = (x, d = 4) => +x.toFixed(d);
const tidy = (s, d) => ({ v: round(s.v, d), lo: round(s.lo, d), hi: round(s.hi, d) });

const SYSTEMS = [
  ['app', 'Dip In, the whole app'], ['planned', 'Its planner on its own'], ['asItWas', 'Its planner before this revision'], ['noSimulation', 'Planning from historical averages'], ['reactive', 'Best rules without forecasts'], ['classic', 'Dip In\'s classic pings'],
  ['ending', 'Just watch the end, no app'], ['conventional', 'Ordinary score app'], ['random', 'Random visits'],
];
const CARD = ['finish', 'wicket', 'cluster', 'milestone']; // moments read off the scorecard alone
const TIMES = { 1: 'twice', 2: 'three times', 3: 'four times' };
// The matches the whole app was run on in earlier runs: one in three, picked by this hash of the file's name (backtest-worker.js).
const wasRun = (file) => { let h = 7; for (const c of path.basename(file)) h = (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0; return h % 3 === 0; };
const got = (s, kinds, k) => kinds.reduce((a, q) => a + ((s.by[q] || [0, 0])[k]), 0);

// ---------- averages and 95% intervals, resampling whole matches ----------
function bootstrap(rows) {
  const N = rows.length;
  const rng = E.rngFrom(20240101);
  const draws = Array.from({ length: BOOT }, () => { const d = new Int32Array(N); for (let i = 0; i < N; i++) d[i] = Math.floor(rng() * N); return d; });
  // A ratio of two per-match sums (or a mean, with no bottom).
  const stat = (top, bottom) => {
    const a = Float64Array.from(rows, top);
    const b = bottom ? Float64Array.from(rows, bottom) : null;
    const of = (ix) => { let x = 0; let y = 0; for (let k = 0; k < N; k++) { const i = ix ? ix[k] : k; x += a[i]; y += b ? b[i] : 1; } return y ? x / y : 0; };
    const s = draws.map(of).sort((p, q) => p - q);
    return { v: of(null), lo: s[Math.floor(0.025 * BOOT)], hi: s[Math.floor(0.975 * BOOT)] };
  };
  return { stat, draws };
}
function system(stat, rows, b, id, limit) {
  const S = (r) => r.sys[b][id];
  return {
    gain: stat((r) => S(r).gain), ofBest: stat((r) => S(r).gain, (r) => r.best[b]), minutes: stat((r) => S(r).minutes), saved: stat((r) => r.length - S(r).minutes),
    perMinute: stat((r) => S(r).gain, (r) => S(r).minutes), used: stat((r) => S(r).minutes / b),
    finish: stat((r) => got(S(r), ['finish'], 0), (r) => got(S(r), ['finish'], 1)), recall: stat((r) => got(S(r), CARD, 0), (r) => got(S(r), CARD, 1)), swing: stat((r) => got(S(r), ['swing'], 0), (r) => got(S(r), ['swing'], 1)),
    pings: stat((r) => S(r).pings), precision: stat((r) => S(r).good, (r) => S(r).pings), dull: stat((r) => (r.oneSided && S(r).pings ? 1 : 0), (r) => r.oneSided),
    overBudget: rows.reduce((a, r) => a + S(r).over, 0), overPings: rows.filter((r) => (S(r).interruptions || S(r).pings) > limit).length, cutShort: rows.reduce((a, r) => a + (S(r).cutShort || 0), 0),
  };
}

// ---------- everything worked out from one backtest ----------
function analyse(file) {
  const R = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (R.dev) throw new Error(`${file} is the tuning year, not a test`);
  const { rows } = R;
  const N = rows.length;
  const { stat, draws } = bootstrap(rows);
  const has = (id) => rows.every((r) => r.sys[30][id]);
  const mine = has('app') ? 'app' : 'planned'; // what people would use, if it was run on every match
  const budgets = {};
  for (const b of R.rules.budgets) budgets[b] = SYSTEMS.filter(([id]) => has(id)).map(([id, label]) => Object.assign({ id, label, ours: id === mine }, system(stat, rows, b, id, R.rules.pings)));
  const row = (b, id) => budgets[b].find((x) => x.id === id);
  const versus = (b, other, pick, who = mine) => stat((r) => pick(r.sys[b][who]) - pick(r.sys[b][other])); // paired: the same resampled matches for both
  const finishVersus = (b, other, who = mine) => stat((r) => got(r.sys[b][who], ['finish'], 0) - got(r.sys[b][other], ['finish'], 0), (r) => r.close);

  // forecasts
  const F = rows.flatMap((r) => r.fc);
  const bins = (p, y) => {
    const b = Array.from({ length: 10 }, () => ({ n: 0, said: 0, real: 0 }));
    for (const f of F) { const k = Math.min(9, Math.floor(p(f) * 10)); b[k].n++; b[k].said += p(f); b[k].real += y(f); }
    return b.filter((x) => x.n >= 50).map((x) => ({ n: x.n, said: round(x.said / x.n), real: round(x.real / x.n) }));
  };
  const brier = (label, p, y, t) => {
    const rate = F.reduce((a, f) => a + y(f), 0) / F.length;
    const per = (q) => rows.map((r) => r.fc.reduce((a, f) => a + (q(f) - y(f)) ** 2, 0));
    const m = per(p);
    const of = (a) => a.reduce((x, v) => x + v, 0) / F.length;
    const base = t ? per(t) : per(() => rate);
    const skills = draws.map((ix) => { let a = 0; let b = 0; for (const i of ix) { a += m[i]; b += base[i]; } return 1 - a / b; }).sort((x, z) => x - z);
    const loss = F.reduce((a, f) => { const q = Math.min(0.999, Math.max(0.001, p(f))); return a - (y(f) ? Math.log(q) : Math.log(1 - q)); }, 0) / F.length;
    return { label, rate: round(rate), model: round(of(m), 5), table: round(of(base), 5), logLoss: round(loss), skill: round(1 - of(m) / of(base)), lo: round(skills[25]), hi: round(skills[974]), against: t ? 'history' : 'rate' };
  };
  const scores = [6, 12, 18].map((h, i) => brier(`Turns tense within ${h} balls`, (f) => f.reach[i], (f) => f.reachY[i], (f) => f.reachB[i]))
    .concat([3, 5, 10, 15].map((m, i) => brier(`Something missed in ${m} minutes`, (f) => f.miss[i], (f) => f.missY[i], (f) => f.missB[i])));
  const close = brier('Close finish', (f) => f.close, (f) => f.closeY, null);
  const cal = { miss: bins((f) => f.miss[2], (f) => f.missY[2]), reach: bins((f) => f.reach[2], (f) => f.reachY[2]), close: bins((f) => f.close, (f) => f.closeY), closeRaw: bins((f) => f.closeRaw, (f) => f.closeY), away: [3, 5, 10, 15].map((m, i) => ({ m, bins: bins((f) => f.miss[i], (f) => f.missY[i]) })) };
  const stages = [['First innings, overs 1 to 10', 1, 1], ['First innings, overs 11 to 20', 1, 11], ['Chase, overs 1 to 10', 2, 1], ['Chase, overs 11 to 20', 2, 11]].map(([label, inn, from]) => {
    const G = rows.flatMap((r) => { const n = [0, 0]; return r.fc.filter((f) => { const over = ++n[f.inn - 1]; return f.inn === inn && over >= from && over < from + 10; }); });
    const off = (p, y) => { const b = Array.from({ length: 10 }, () => [0, 0]); for (const f of G) { const k = Math.min(9, Math.floor(10 * p(f))); b[k][0] += p(f); b[k][1] += y(f); } return b.reduce((a, x) => a + Math.abs(x[0] - x[1]), 0) / G.length; };
    return { label, n: G.length, miss: off((f) => f.miss[2], (f) => f.missY[2]), reach: off((f) => f.reach[2], (f) => f.reachY[2]), close: off((f) => f.close, (f) => f.closeY) };
  });
  const share = (list, f) => list.reduce((a, x) => a + f(x), 0) / (list.length || 1);
  const safe = [0.05, 0.15, 0.35].map((t, i) => ({ tolerance: t, minutes: round(share(F, (f) => f.safe[i]), 2), missed: round(share(F, (f) => (f.first <= f.safe[i] ? 1 : 0))) }));
  const ended = F.filter((f) => f.end[0]);
  const relax = F.filter((f) => f.tension < 45);
  const wins = [1, 2].map((inn) => { let n = 0; let a = 0; let b = 0; for (const r of rows) for (const f of r.fc) if (f.inn === inn) { n++; a += (f.wp - r.chaseWon) ** 2; b += (f.win - r.chaseWon) ** 2; } return { inn, formula: a / n, raw: b / n }; });

  // notifications with no viewing budget
  const P = rows.map((r) => r.notify);
  const med = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
  const total = (f) => P.reduce((a, x) => a + f(x), 0);
  const notify = ['smart', 'classic'].map((k) => {
    const c = P.filter((x) => x.close);
    const o = P.filter((x) => x.oneSided);
    return { label: k === 'smart' ? 'Smart pings' : 'Classic pings', perMatch: total((x) => x[k].sent) / N, precision: total((x) => x[k].good) / total((x) => x[k].sent), close: c.filter((x) => x[k].lead != null).length / c.length, oneSided: o.filter((x) => x[k].lead != null).length / o.length, lead: med(c.map((x) => x[k].lead)) };
  });
  const heat = P.flatMap((x) => x.heat);

  // the whole app on some of the same matches
  const some = rows.filter((r) => r.app);
  let app = null;
  const simple = (L) => ({ n: L.length, close: L.filter((r) => r.close).length, at: Object.fromEntries(R.rules.budgets.map((b) => { const c = L.filter((r) => r.close); const see = (k) => c.reduce((a, r) => a + got(r.sys[b][k], ['finish'], 0), 0) / c.length; return [b, { finish: see('app'), planner: see('planned'), joy: L.reduce((a, r) => a + r.sys[b].app.gain, 0) / L.length }]; })) });
  const appSeen = some.length ? simple(some.filter((r) => wasRun(r.file))) : null;
  const appNew = some.some((r) => !wasRun(r.file)) ? simple(some.filter((r) => !wasRun(r.file))) : { n: 0, close: 0, at: {} };
  if (some.length) {
    const s = bootstrap(some).stat;
    app = { n: some.length, close: some.filter((r) => r.close).length, rows: R.rules.budgets.map((b) => ({ b, app: system(s, some, b, 'app', R.rules.pings), planned: system(s, some, b, 'planned', R.rules.pings), news: s((r) => r.sys[b].app.news), diff: s((r) => r.sys[b].app.gain - r.sys[b].planned.gain), seen: s((r) => got(r.sys[b].app, ['finish'], 0) - got(r.sys[b].planned, ['finish'], 0), (r) => got(r.sys[b].planned, ['finish'], 1)) })) };
  }

  // taking parts away, at 30 minutes
  const part = (id) => ({ gain: stat((r) => r.sys[30][id].gain).v, diff: stat((r) => r.sys[30][id].gain - r.sys[30].planned.gain), net: stat((r) => r.sys[30][id].net).v, finish: stat((r) => got(r.sys[30][id], ['finish'], 0), (r) => got(r.sys[30][id], ['finish'], 1)).v, moments: stat((r) => got(r.sys[30][id], CARD, 0), (r) => got(r.sys[30][id], CARD, 1)).v, minutes: stat((r) => r.sys[30][id].minutes).v, precision: stat((r) => r.sys[30][id].good, (r) => r.sys[30][id].pings).v });
  const ablation = [['planned', 'Everything']].concat((R.variants || []).filter((v) => v.ablation).map((v) => [v.name, v.label]), [['hybrid', 'Half this match, half historical averages'], ['noSimulation', 'No simulation of this match (historical averages instead)'], ['noPlanner', 'No planner (pings when it is likely to turn tense)'], ['noTension', 'No predicted tension in the plan'], ['reactive', 'No look ahead at all']])
    .filter(([id]) => has(id)).map(([id, label]) => Object.assign({ id, label, full: id === 'planned' }, part(id)));
  for (const a of ablation) a.change = a.gain / ablation[0].gain - 1;
  const fans = [['batting', 'Batting enthusiast'], ['bowling', 'Bowling enthusiast'], ['closefinish', 'Close-finish fan']].map(([p, label]) => {
    const g = stat((r) => r.sys[30].planned.fans[p]);
    const o = stat((r) => r.sys[30][`as:${p}`].fans[p]);
    const d = stat((r) => r.sys[30][`as:${p}`].fans[p] - r.sys[30].planned.fans[p]);
    return { label, generic: g.v, own: o.v, change: o.v / g.v - 1, lo: d.lo / g.v, hi: d.hi / g.v };
  });

  // the same viewings by other yardsticks, and stricter ideas of close
  const yard = ['app', 'planned', 'asItWas', 'noSimulation', 'reactive', 'classic', 'ending'].filter(has).map((id) => {
    const S = (r) => r.sys[30][id];
    const saw = (pick) => { const l = rows.filter(pick); return l.reduce((a, r) => a + got(S(r), ['finish'], 0), 0) / l.length; };
    return { id, label: SYSTEMS.find((x) => x[0] === id)[1], joy: stat((r) => S(r).gain).v, noEnding: stat((r) => S(r).noEnding).v, flat: stat((r) => S(r).flat).v, tension: stat((r) => S(r).tension / 100).v, minutes: stat((r) => S(r).minutes).v, close: saw((r) => r.close), tight: saw((r) => r.tight), lastBall: saw((r) => r.lastBall), late: stat((r) => got(S(r), ['late'], 0), (r) => got(S(r), ['late'], 1)).v };
  });
  const dates = rows.map((r) => r.date).sort();
  return {
    R, rows, N, mine, stat, budgets, stages, row, versus, finishVersus, F: F.length, scores, close, cal, safe, notify, app, appSeen, appNew, ablation, fans, yard, wins, dates,
    women: rows.filter((r) => r.gender === 'female').length, closeN: rows.filter((r) => r.close).length, tightN: rows.filter((r) => r.tight).length, lastN: rows.filter((r) => r.lastBall).length, dullN: rows.filter((r) => r.oneSided).length,
    balls: rows.reduce((a, r) => a + r.balls, 0), cover: share(F, (f) => f.inBand),
    kinds: St.EVENTS.map((e, i) => ({ kind: e, said: share(F, (f) => f.kinds[i][0]), real: share(F, (f) => f.kinds[i][1]) })),
    ended: { n: ended.length, said: share(ended, (f) => f.end[1]), missed: share(ended, (f) => (f.first < 999 ? 1 : 0)) },
    oldRule: [5, 10, 15].map((m) => ({ minutes: m, missed: share(relax, (f) => (f.first <= m ? 1 : 0)) })),
    bands: [['Low', 0, 0.15], ['Moderate', 0.15, 0.35], ['High', 0.35, 0.6], ['Very high', 0.6, 1.01]].map(([label, lo, hi]) => { const g = F.filter((f) => f.miss[2] >= lo && f.miss[2] < hi); return { label, n: g.length, said: share(g, (f) => f.miss[2]), real: share(g, (f) => f.missY[2]) }; }),
    warned: { n: heat.length, true: heat.reduce((a, h) => a + h.hit, 0) / (heat.length || 1), lead: med(heat.map((h) => h.lead)) },
  };
}
const gap = (list) => { const n = list.reduce((a, x) => a + x.n, 0); return round(list.reduce((a, x) => a + x.n * Math.abs(x.said - x.real), 0) / n, 6); };

const A = analyse(files[0]); // fresh: 2019 to 2022
const B = analyse(files[1]); // 2024 onwards
const BUD = A.R.rules.budgets;

// ---------- saying it ----------
const pc = (v, d = 0) => `${(100 * v).toFixed(d)}%`;
const signed = (v, d = 0) => { const r = +(100 * v).toFixed(d) || 0; return `${r > 0 ? '+' : ''}${r.toFixed(d)}`; };
const sg = (v, d = 0) => `${signed(v, d)}%`;
const size = (v, d = 0) => `${Math.abs(100 * v).toFixed(d)}%`;
const n2 = (v) => v.toFixed(2);
const pts = (s) => `${signed(s.v)} point${/^[+-]?1$/.test(signed(s.v)) ? '' : 's'} (${[s.lo, s.hi].map((v) => Math.round(100 * v) || 0).join(' to ')})`;
const ci = (s, f) => `${f(s.v)} (${f(s.lo)} to ${f(s.hi)})`;
const big = (v) => v.toLocaleString('en-US');
const table = (head, body) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...body.map((r) => `| ${r.join(' | ')} |`)].join('\n');
const list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
const verdict = (d, up, down, same) => (d.lo >= 0.005 ? up : d.hi <= -0.005 ? down : same); // clear of 0 at two decimals, or it's level
const us = A.row(30, A.mine);
const re = A.row(30, 'reactive');
const old = A.row(30, 'classic');
const end = A.row(30, 'ending');
const more = (a, b) => a.gain.v / b.gain.v - 1;
const ENDING = A.R.tuned.ending;
const endD = BUD.map((b) => ({ b, d: A.versus(b, 'ending', (s) => s.gain), us: A.row(b, A.mine), end: A.row(b, 'ending') }));
const habit = `Just watching the last ${ENDING[30]} overs, with no app, is the toughest rival. With 30 minutes Dip In captures ${verdict(endD[1].d, `more joy (${sg(more(us, end), 1)})`, `less joy (${sg(more(us, end), 1)})`, 'about as much joy')} in ${us.minutes.v.toFixed(0)} minutes instead of ${end.minutes.v.toFixed(0)}, and sees ${pc(us.finish.v)} of close finishes against ${pc(end.finish.v)}.`;
const others = endD.filter((x) => x.b !== 30).map((x) => `With ${x.b}, ${verdict(x.d, `Dip In captures more (${n2(x.us.gain.v)} against ${n2(x.end.gain.v)})`, `the habit captures more (${n2(x.end.gain.v)} against ${n2(x.us.gain.v)})`, 'they are level')}, and Dip In sees ${pc(x.us.finish.v)} of close finishes against ${pc(x.end.finish.v)}, in ${x.us.minutes.v.toFixed(0)} minutes against ${x.end.minutes.v.toFixed(0)}.`).join(' ');
const reading = `With 30 minutes, Dip In captures ${sg(more(us, old)).slice(1)} more joy than classic pings and sees ${pc(us.finish.v)} of close finishes against ${pc(old.finish.v)}. ${habit}`;
const was = BUD.map((b) => ({ b, joy: A.versus(b, 'asItWas', (s) => s.gain, 'planned'), finish: A.finishVersus(b, 'asItWas', 'planned'), was: A.row(b, 'asItWas'), now: A.row(b, 'planned'), joyL: B.versus(b, 'asItWas', (s) => s.gain, 'planned'), finishL: B.finishVersus(b, 'asItWas', 'planned'), wasL: B.row(b, 'asItWas'), nowL: B.row(b, 'planned') }));
const how = A.mine === 'app' ? 'The whole app was run, ball by ball, through the code the page uses, with a simulated viewer answering it' : 'Its planner was run with a simulated viewer answering it';
const hist = A.ablation.find((a) => a.id === 'noSimulation');
const ablationNote = `Planning from historical averages instead of simulating this match ${pc(hist.finish) === pc(A.ablation[0].finish) ? `sees as many close finishes (${pc(hist.finish)})` : `sees ${pc(hist.finish)} of close finishes against ${pc(A.ablation[0].finish)}`} and captures ${Math.abs(100 * hist.change).toFixed(0)}% ${hist.change < 0 ? 'less' : 'more'} joy. Planning with a fan's own weights instead of a generic fan's gives a ${A.fans[0].label.toLowerCase()} ${size(A.fans[0].change)} more of what they enjoy and a ${A.fans[1].label.toLowerCase()} ${size(A.fans[1].change)} more. For a ${A.fans[2].label.toLowerCase()} it makes ${A.fans[2].lo > 0.005 || A.fans[2].hi < -0.005 ? `${sg(A.fans[2].change, 1)}` : 'no real difference'}.`;

const bench = {
  matches: A.N, from: A.dates[0], to: A.dates[A.N - 1], runs: A.R.runs, when: A.R.when, fittedTo: A.R.cut, tunedOn: 2023,
  calibration: { miss10: A.cal.miss, reach18: A.cal.reach, miss10Error: gap(A.cal.miss), reach18Error: gap(A.cal.reach) }, safe: A.safe,
  budgets: Object.fromEntries(BUD.map((b) => [b, { budget: b, rows: A.budgets[b].map((x) => ({ id: x.id, label: x.label, ours: x.ours, gain: tidy(x.gain, 3), finish: tidy(x.finish), perMinute: tidy(x.perMinute), minutes: tidy(x.minutes, 2), recall: tidy(x.recall), precision: tidy(x.precision), pings: tidy(x.pings, 3), overBudget: x.overBudget })) }])),
  reading, ablation: A.ablation.map((a) => ({ label: a.label, full: a.full, gain: round(a.gain, 3), change: round(a.change), finish: round(a.finish) })), ablationNote,
  brier: A.scores.map((s) => ({ label: s.label, rate: s.rate, model: s.model, table: s.table, skill: s.skill })),
};

// ---------- charts ----------
const C = { ink: '#121214', muted: '#5e5d65', line: '#e4e1d9', ours: '#a3268f', rest: '#a9a6ad', bg: '#ffffff' };
const T = (x, y, s, o = {}) => `<text x="${x}" y="${y}" font-family="Segoe UI, system-ui, sans-serif" font-size="${o.size || 12}" fill="${o.fill || C.muted}" text-anchor="${o.at || 'start'}"${o.bold ? ' font-weight="700"' : ''}>${String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text>`;
function calChart() {
  const one = (x0, title, l) => {
    const P0 = 50, S = 230;
    const X = (p) => x0 + P0 + p * S;
    const Y = (p) => 50 + S - p * S;
    const top = Math.max(...l.map((b) => b.n));
    return [T(x0 + P0, 28, title, { bold: true, fill: C.ink, size: 14 }),
      ...[0, 0.25, 0.5, 0.75, 1].map((p) => `<line x1="${X(0)}" x2="${X(1)}" y1="${Y(p)}" y2="${Y(p)}" stroke="${C.line}"/>${T(X(0) - 8, Y(p) + 4, `${100 * p}%`, { at: 'end' })}${T(X(p), Y(0) + 18, `${100 * p}%`, { at: 'middle' })}`),
      `<line x1="${X(0)}" y1="${Y(0)}" x2="${X(1)}" y2="${Y(1)}" stroke="${C.muted}" stroke-dasharray="3 4"/>`,
      ...l.map((b) => `<circle cx="${X(b.said).toFixed(1)}" cy="${Y(b.real).toFixed(1)}" r="${(4 + 5 * Math.sqrt(b.n / top)).toFixed(1)}" fill="${C.ours}" stroke="${C.bg}" stroke-width="2"/>`),
      T(X(0.5), Y(0) + 38, 'chance Dip In gave', { at: 'middle' }), T(X(0.03), Y(0.94), 'how often it happened')].join('');
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 930 335" role="img" aria-label="Calibration of three forecasts"><rect width="930" height="335" rx="14" fill="${C.bg}"/>${one(0, 'Missing something in 10 minutes', A.cal.miss)}${one(310, 'Turning tense within 18 balls', A.cal.reach)}${one(620, 'A close finish', A.cal.close)}</svg>`;
}
function sysChart() {
  const rows = A.budgets[30];
  const blocks = [['Joy captured', 'gain', (v) => v.toFixed(2)], ['Close finishes seen', 'finish', (v) => pc(v)], ['Minutes watched, of 30', 'minutes', (v) => v.toFixed(1)]];
  const H = 40 + rows.length * 34;
  const W = 940;
  const L = 240;
  const w = (W - L) / 3;
  const body = blocks.map(([title, key, fmt], k) => {
    const x0 = L + k * w;
    const top = Math.max(...rows.map((s) => s[key].v));
    return T(x0, 22, title, { bold: true, fill: C.ink, size: 13 }) + rows.map((s, i) => {
      const y = 40 + i * 34;
      const len = (s[key].v / top) * (w - 70);
      return `<path d="M${x0} ${y}h${Math.max(0, len - 4).toFixed(1)}a4 4 0 0 1 4 4v10a4 4 0 0 1 -4 4h-${Math.max(0, len - 4).toFixed(1)}z" fill="${s.ours ? C.ours : C.rest}"/>${T(x0 + len + 7, y + 13, fmt(s[key].v), { fill: C.ink, bold: s.ours })}`;
    }).join('');
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${rows.length} ways of spending 30 minutes on a match, compared"><rect width="${W}" height="${H}" rx="14" fill="${C.bg}"/>${rows.map((s, i) => T(L - 12, 53 + i * 34, s.label, { at: 'end', fill: C.ink, bold: s.ours })).join('')}${body}</svg>`;
}

// ---------- matches to learn from ----------
const nameOf = (r) => { const i = D.read(r.file).info; const by = i.outcome.by || {}; return `${i.teams.join(' v ')}, ${i.dates[0]} (${(i.event && i.event.name) || 'T20'}): ${i.outcome.winner} won by ${by.runs ? `${by.runs} run${by.runs === 1 ? '' : 's'}` : `${by.wickets} wicket${by.wickets === 1 ? '' : 's'}`}`; };
const sawEnd = (s) => ((s.by.finish || [0])[0] > 0);
const finishOf = (r, s) => (!r.close ? '' : sawEnd(s) ? ', saw the finish' : ', missed the finish'); // only a close one has a finish to see
const ofEnd = (r, s) => (s.minutes ? `${s.minutes.toFixed(0)} minutes${finishOf(r, s)}, joy ${s.gain.toFixed(1)}` : `nothing, because the match was over before the last ${ENDING[30]} overs of the chase began`);
const story = (r) => { const s = r.sys[30]; return `${nameOf(r)}. Dip In: ${s[A.mine].minutes.toFixed(0)} minutes watched${finishOf(r, s[A.mine])}, joy ${s[A.mine].gain.toFixed(1)}. Watching the end: ${ofEnd(r, s.ending)}.`; };
const one = (n) => people.rows.find((p) => p.name === n); // one kind of viewer from the people test
const edge = (r) => r.sys[30][A.mine].gain - r.sys[30].ending.gain;
const best = A.rows.slice().sort((a, b) => edge(b) - edge(a)).slice(0, 3);
const worst = A.rows.slice().sort((a, b) => edge(a) - edge(b)).slice(0, 3);
const missed = A.rows.filter((r) => r.close && !sawEnd(r.sys[30][A.mine]));

// Where the revision gave something up, and who does best by each yardstick.
const before = A.yard.find((y) => y.id === 'asItWas');
const after = A.yard.find((y) => y.id === 'planned');
const YARDS = [['noEnding', 'joy without the last-ball bonus'], ['flat', 'plain value'], ['tension', 'tension × minutes']];
const lost = YARDS.map(([k, l]) => ({ l, d: after[k] / before[k] - 1 })).filter((x) => x.d < -0.005);
const top = YARDS.map(([k, l]) => ({ l, y: A.yard.slice().sort((a, b) => b[k] - a[k])[0] }));
const trade = `${lost.length ? `**The revision has a price.** Against the planner before it, ${list(lost.map((x) => `${x.l} is ${(100 * -x.d).toFixed(0)}% lower`))}. Minutes it used to spend on a tense middle are now kept for the end. ` : ''}${[...new Set(top.map((x) => x.y.id))].map((id) => { const mine = top.filter((x) => x.y.id === id); return `${{ ending: 'Just watching the end', asItWas: 'The earlier planner', app: 'Dip In', planned: 'Its planner on its own', noSimulation: 'Planning from historical averages', reactive: 'The best rules without forecasts', classic: 'Classic pings' }[id]} collects the most ${list(mine.map((x) => x.l))}.`; }).join(' ')}`;
const why = { never: missed.filter((r) => !r.sys[30][A.mine].visits).length, out: missed.filter((r) => r.sys[30][A.mine].minutes >= 29).length };

// ---------- the document ----------
const sysTable = (X, b) => table(['System', 'Joy captured', 'Share of the best possible', 'Minutes watched', 'Joy per minute', 'Close finishes seen', 'Moments seen', 'Big swings seen', 'Pings a match', 'Useful pings', 'One-sided games pinged'],
  X.budgets[b].map((s) => [s.ours ? `**${s.label}**` : s.label, ci(s.gain, n2), pc(s.ofBest.v), n2(s.minutes.v), n2(s.perMinute.v), ci(s.finish, pc), ci(s.recall, (v) => pc(v, 1)), pc(s.swing.v), n2(s.pings.v), s.pings.v ? pc(s.precision.v) : 'no pings', s.pings.v ? pc(s.dull.v) : 'no pings']));
const commit = (() => { try { return `${execSync('git rev-parse --short HEAD', { cwd: __dirname }).toString().trim()}${execSync('git status --porcelain', { cwd: __dirname }).toString().trim() ? ' plus changes not yet committed' : ''}`; } catch (e) { return 'unknown'; } })();
const both = (label, f) => [label, f(A), f(B)];
const learnt = (X) => optional(`outcomes-${X.R.cut}.json`).matches; // the ball model's matches; the historical averages leave out those cut short
const viol = (X) => BUD.map((b) => X.row(b, 'planned')).concat(X.app ? X.app.rows.map((x) => x.app) : []).reduce((a, s) => [a[0] + s.overBudget, a[1] + s.overPings, a[2] + s.cutShort], [0, 0, 0]);
const viewings = [A, B].reduce((a, X) => a + BUD.length * (X.N + (X.app ? X.app.n : 0)), 0);
const an = studies.anchor;
const ru = studies.runs;
const clock = optional('clock.json'); // how the short absences stood before the clock was put right
const sf = studies.safe;
const WAYS = { raw: 'Left alone', kept: 'Some thrown away (used)', weighted: 'Weighted instead', halfway: 'Weighted halfway to the formula' };

const md = `# Results

Written by \`tools/report.js\` from backtests run on ${A.R.when}${B.R.when !== A.R.when ? ` and ${B.R.when}` : ''}. Every figure is filled in from the saved results.

**In short**

- **The chances are honest.** On ${big(A.N)} matches used neither to fit its models nor to choose its settings, the chance of missing something in ten minutes was off by ${(100 * gap(A.cal.miss)).toFixed(1)} points on average. Told to keep the risk under 15%, its safe windows were interrupted ${pc(A.safe[1].missed, 1)} of the time.
- **Planning beats reacting.** With 30 minutes it captures ${sg(more(us, re)).slice(1)} more joy than the best rules without forecasts and ${sg(more(us, old)).slice(1)} more than classic pings, and sees ${pc(us.finish.v)} of close finishes against ${pc(re.finish.v)} and ${pc(old.finish.v)}.
- **The revision did what it was for.** With 30 minutes, the planner before it saw ${pc(was[1].was.finish.v)} of close finishes; now it sees ${pc(was[1].now.finish.v)}, for ${verdict(was[1].joy, `slightly more joy (${sg(more(was[1].now, was[1].was), 1)})`, `slightly less joy (${sg(more(was[1].now, was[1].was), 1)})`, 'the same joy')}.
- **No app at all is still hard to beat.** ${habit} ${others}
- ${how}. No real people were tested.

## What was tested

${table(['', 'Matches', 'Dates', 'Models fitted on', 'Standing'], [
    ['Tune', big(B.R.split.val), '2023', 'matches to 2022', 'every choice was made here'],
    ['**Fresh test**', `**${big(A.N)}**`, `${A.dates[0]} to ${A.dates[A.N - 1]}`, `${big(learnt(A))} matches to ${A.R.cut}`, earlier.length ? `No planner had been scored on these before this revision. Scored ${TIMES[earlier.length]}: see below` : 'No planner had been scored on these. Scored once, after every choice was fixed'],
    ['Second look', big(B.N), `${B.dates[0]} to ${B.dates[B.N - 1]}`, `${big(learnt(B))} matches to ${B.R.cut}`, '**Reused.** Scored before this revision, and what it showed (finishes being missed) is why the planner was revised']])}

The fresh matches used to be training data, so the ball model, the win formula, the scoring levels, the chasing edges and the historical averages were all fitted again without them. Two things about that test are not ideal. The planner's few settings were chosen on 2023, which is later than the matches they are tested on. And its models learnt from fewer matches than the app's. The main tables below are from the fresh matches.

${earlier.length ? `**Scored ${TIMES[earlier.length]}.** Reading each earlier run turned something up, which was fixed, with the fix settled on 2023, before everything was run again:

${earlier.map((r, k) => `${k + 1}. ${r.found}`).join('\n')}

So these matches are no longer a first look, though no setting was chosen by how it did on them. Every run, with the planner on all of them and the app on the ${big(earlier[0].appMatches)} it was first run on:

${table(['Minutes', ...earlier.map((_, k) => `Planner, run ${k + 1}`), 'Planner now', ...earlier.map((_, k) => `App, run ${k + 1}`), 'App now'], BUD.flatMap((b) => [[`${b}, close finishes seen`, ...earlier.map((r) => pc(r.at[b].finish, 1)), pc(A.row(b, 'planned').finish.v, 1), ...earlier.map((r) => pc(r.at[b].app.finish, 1)), pc(A.appSeen.at[b].finish, 1)], [`${b}, joy`, ...earlier.map((r) => n2(r.at[b].joy)), n2(A.row(b, 'planned').gain.v), ...earlier.map((r) => n2(r.at[b].app.joy)), n2(A.appSeen.at[b].joy)]]))}

${short ? `**And a fault in the scoring.** Reading the third run showed that ${short.fresh.matches} of its ${big(short.fresh.of)} matches had been cut by rain to the same shorter length for both sides. That needs no rain rule and the file still says 20 overs, so they had been scored as full matches. The rivals go by the over, so they turned up late or never, and Dip In looked better than it was. Those matches are now left out of every result on this page, the earlier runs' included, and the rivals were tuned again without them. It matters most against watching the end: with ${list(BUD)} minutes, Dip In had seemed ${list(BUD.map((b) => size(short.fresh.joy[b].app / short.fresh.joy[b].ending - 1, 1)))} behind on joy, and is ${list(BUD.map((b) => size(more(A.row(b, A.mine), A.row(b, 'ending')), 1)))} behind. The models still learn from those matches. Fitted without them, they did very slightly worse on 2023 (log loss ${short.models.without.toFixed(4)} a ball against ${short.models.with.toFixed(4)}).

` : ''}The cleanest check on the last fix is the ${big(A.appNew.n)} fresh matches the app had never been run on (${big(A.appNew.close)} close). With 15, 30 and 60 minutes it sees ${list(BUD.map((b) => pc(A.appNew.at[b].finish)))} of their close finishes; the planner alone sees ${list(BUD.map((b) => pc(A.appNew.at[b].planner)))}.

` : ''}The ${big(A.N)} fresh matches hold ${big(A.balls)} deliveries, ${big(A.women)} women's matches, ${big(A.closeN)} close finishes and ${big(A.dullN)} one-sided games. Each match was fed in one ball at a time, so no system could see past the current ball; tests check that a loaded replay and a live match give identical answers, and that changing later balls changes nothing.

${manifest ? `\`tools/audit-data.js\` checked all ${big(manifest.files)} files: no match appears twice under another name, none is in two groups, and scrambling every later match leaves the fitted edges and fallback levels as they were. One small overlap remains. A match's scoring level is the average of the season before, and for ${manifest.seasonsOverlapping.matches} of ${big(manifest.seasonsOverlapping.of)} matches that season had a few games still to play. Leaving those out would change the level by ${manifest.seasonsOverlapping.mostRuns.toFixed(1)} runs at most.\n` : ''}
Data: Cricsheet (cricsheet.org), Open Data Commons Attribution License. It has no clock times, so minutes are estimated at ${St.OVER_MIN} an over plus a minute for a wicket. It has no player ratings, so none are used. Left out: ${Object.entries(A.R.left).map(([k, v]) => `${k} (${v.train + v.val + v.test})`).join(', ')}.

## Are the chances right?

![Calibration](img/calibration.svg)

Each dot is a group of forecasts; on the dashed line is perfect. Scored at the end of every over, ${big(A.F)} forecasts of each kind.

${table(['Forecast', 'Happens', 'Brier score', 'To beat', 'Improvement (95% interval)', 'Log loss'], A.scores.concat(A.close).map((s) => [s.label, pc(s.rate, 1), s.model.toFixed(4), s.table.toFixed(4), `${pc(s.skill)} (${pc(s.lo)} to ${pc(s.hi)})`, s.logLoss.toFixed(3)]))}

Lower Brier scores and log losses are better. What there is to beat is how often it happened in training matches at the same over and tension, a strong guess without simulating anything. For a close finish it is simply how often one happens. The futures make finishes look closer than they turn out, so that chance is corrected, less and less as the match runs out, with two numbers fitted on 2023${studies.close ? ` (${big(studies.close.matches)} matches)` : ''}. That takes the average gap from ${(100 * gap(A.cal.closeRaw)).toFixed(1)} points to ${(100 * gap(A.cal.close)).toFixed(1)}. The need for it was noticed on the fresh matches, and so was a weakness in its first version, which said too little when a close finish was likely. So for this one forecast they are not quite a blind test. "Turns tense" is tension reaching 70 after at least one ball. A close finish is won by 8 runs or fewer, or with 4 balls or fewer to spare.

${table(['Average gap between chance given and how often it happened', 'Fresh, 2019 to 2022', 'Reused, 2024 onwards'], [
    ...[0, 1, 2, 3].map((i) => both(`Missing something in ${A.cal.away[i].m} minutes`, (X) => `${(100 * gap(X.cal.away[i].bins)).toFixed(1)} points`)), both('Turning tense within 18 balls', (X) => `${(100 * gap(X.cal.reach)).toFixed(1)} points`), both('A close finish', (X) => `${(100 * gap(X.cal.close)).toFixed(1)} points`),
    both('80% range for average tension over 18 balls held', (X) => pc(X.cover, 1))])}

${clock ? `The chances for short absences used to run high. Where an earlier version gave ${pc(clock.eg.said)} for ${clock.eg.minutes} minutes, ${pc(clock.eg.happened)} came true, and the average gap there was ${(100 * clock.gap[3]).toFixed(1)} points. The simulator's clock had left out the change of ends between overs, which is where every forecast on this page is made. It now keeps the same time as the matches do. Nothing was fitted to get there, and no plan or ping changed.

` : ''}**By stage of the match**, fresh matches, average gap:

${table(['After', 'Forecasts', 'Missing something in 10 minutes', 'Turning tense within 18 balls', 'A close finish'], A.stages.map((s) => [s.label, big(s.n), ...[s.miss, s.reach, s.close].map((v) => `${(100 * v).toFixed(1)} points`)]))}

**By kind of moment, ten minutes ahead**

${table(['Moment', 'Forecast', 'Happened'], A.kinds.map((k) => [k.kind, pc(k.said, 1), pc(k.real, 1)]))}

**Safe to step away**

${table(['Risk allowed', 'Average window', 'Something missed', 'On the reused matches'], A.safe.map((s, i) => [pc(s.tolerance), `${s.minutes.toFixed(1)} min`, pc(s.missed, 1), pc(B.safe[i].missed, 1)]))}

"Safe until the end" is said only when the whole rest of the match is within the limit, sampling error included. At the usual 15% it was said ${big(A.ended.n)} times; it expected something ${pc(A.ended.said, 1)} of the time, and something came ${pc(A.ended.missed, 1)} of the time. These are chances, not guarantees.

The old verdict said "safe to step away" whenever tension was under 45, with no time limit. Someone who took it at its word for ${list(A.oldRule.map((o) => o.minutes)).replace(' and ', ' or ')} minutes missed something ${list(A.oldRule.map((o) => pc(o.missed)))} of the time.

${table(['Risk band', 'Forecasts', 'Average chance given', 'Happened'], A.bands.map((b) => [b.label, big(b.n), pc(b.said), pc(b.real)]))}

## Does planning ahead help?

A simulated viewer has 15, 30 or 60 minutes for the match, accepts at most ${A.R.rules.pings} pings, turns up a minute after one, stays at least ${A.R.rules.minVisit} minutes and leaves at the innings break. The app keeps the same accounts with the same code (\`intel/session.js\`). ${A.mine === 'app' ? 'The first row is the whole app, deciding after every ball through the code the page runs, pings and all. Its planner on its own decides at the end of each over, at a wicket or when the meter jumps. ' : ''}Every system gets the same viewer, matches and limits. The rules without forecasts and the "watch the end" habit were tuned on 2023, like Dip In.

![Systems compared](img/systems.svg)

${BUD.map((b) => `### ${b} minutes\n\n${sysTable(A, b)}`).join('\n\n')}

- **Joy** is the viewing value squared, summed over the minutes watched, with extra for a close finish and for seeing its last ball (docs/METHOD.md). It is our own yardstick, the same for every system.
- **Moments seen** is not. It counts only what the scorecard shows: the end of a close finish, a batter out for 30 or more, three wickets in 15 balls, and fifties and hundreds.
- **Useful pings** were followed by one of those within five overs. The rest are false alarms.
- **One-sided games** were won by 30 runs, with four overs to spare, or by seven wickets. ${A.rows.filter((r) => r.close && r.oneSided).length} of the ${big(A.dullN)} were close finishes as well: won by seven wickets or more, but only in the last over.
- **Share of the best possible** is against a viewer who knew the whole match in advance.
- Brackets are 95% intervals from resampling whole matches ${big(BOOT)} times.

Paired on the same matches, joy captured by Dip In less joy captured by the other (positive favours Dip In):

${table(['Minutes', 'v best rules without forecasts', 'v classic pings', 'v historical averages', 'v just watching the end'], BUD.map((b) => [b, ...['reactive', 'classic', 'noSimulation', 'ending'].map((o) => ci(A.versus(b, o, (s) => s.gain), n2))]))}

Limits were kept. Of ${big(viewings)} viewings by the app and its planner on both sets of matches, ${viol(A)[0] + viol(B)[0]} went over the minutes, ${viol(A)[1] + viol(B)[1]} over the pings, and ${viol(A)[2] + viol(B)[2]} ended before the minimum visit with minutes in hand. On average Dip In uses ${us.minutes.v.toFixed(0)} of 30 minutes and saves ${us.saved.v.toFixed(0)} minutes against watching the whole match.

## Before and after this revision

The same planner with its old settings, on the same matches and under the same rules:

${table(['Minutes', 'Matches', 'Close finishes before', 'After', 'Change', 'Joy before', 'After', 'Change'], was.flatMap((w) => [
    [w.b, 'Fresh', pc(w.was.finish.v), `**${pc(w.now.finish.v)}**`, pts(w.finish), n2(w.was.gain.v), n2(w.now.gain.v), ci(w.joy, n2)],
    [w.b, 'Reused', pc(w.wasL.finish.v), `**${pc(w.nowL.finish.v)}**`, pts(w.finishL), n2(w.wasL.gain.v), n2(w.nowL.gain.v), ci(w.joyL, n2)]]))}

## By other yardsticks

The planner is built to collect something like joy, so joy alone can't show that it works. The same 30-minute viewings, by measures it was not built for:

${table(['System', 'Joy', 'Joy without the last-ball bonus', 'Plain value, not squared', 'Tension × minutes', 'Minutes'], A.yard.map((y) => [y.id === A.mine ? `**${y.label}**` : y.label, n2(y.joy), n2(y.noEnding), n2(y.flat), n2(y.tension), n2(y.minutes)]))}

${table(['Finishes seen', `Close (${big(A.closeN)})`, `Within 3 runs or a ball (${big(A.tightN)})`, `Decided on the last ball (${big(A.lastN)})`, 'Fours and sixes in the last 5 overs of close chases'], A.yard.map((y) => [y.id === A.mine ? `**${y.label}**` : y.label, pc(y.close), pc(y.tight), pc(y.lastBall), pc(y.late)]))}

${trade}

## Which parts matter?

With 30 minutes, taking one part away at a time from the planner on its own:

${table(['Version', 'Joy captured', 'Change (95% interval)', 'After the cost of time and pings', 'Close finishes seen', 'Moments seen', 'Useful pings', 'Minutes'], A.ablation.map((a) => [a.full ? `**${a.label}**` : a.label, n2(a.gain), a.full ? '' : ci(a.diff, n2), n2(a.net), pc(a.finish), pc(a.moments, 1), pc(a.precision), n2(a.minutes)]))}

**Knowing the fan.** The same planner, given each fan's own taste instead of a generic one, scored by that fan's taste:

${table(['Fan', 'Generic plan', 'Own plan', 'Change (95% interval)'], A.fans.map((f) => [f.label, n2(f.generic), n2(f.own), `${sg(f.change)} (${sg(f.lo)} to ${sg(f.hi)})`]))}

${ablationNote}

${study ? `## How the planner was chosen

On 2023 only. ${study.rule}

${study.rounds.map((r, k) => `**Round ${k + 1}. ${r.what}** ${big(r.matches)} matches, ${r.close} close, ${r.futures} futures a decision.

${table(['Version', ...BUD.map((b) => `Finishes, ${b} min`), ...BUD.map((b) => `Joy, ${b} min (change)`)], r.rows.map((x) => [x.name === r.against ? `${x.label} (starting point)` : (study.chosen || []).includes(x.name) ? `**${x.label}**` : x.label, ...BUD.map((b) => pc(x.at[b].finish)), ...BUD.map((b) => (x.name === r.against ? n2(x.at[b].joy) : `${n2(x.at[b].joy)} (${x.at[b].joyRange[0].toFixed(2)} to ${x.at[b].joyRange[1].toFixed(2)})`))]))}`).join('\n\n')}

Holding minutes back outright for the finish helped less than simply valuing the last ball more. Round 3 was read with the shortened matches still in, which put counting the last ball 6 times just out of bounds. Without them it is just inside. Round 5 tried it again, with finer steps, and it saw fewer finishes than 4 times. Round 4 came about because a test caught the solver and its own walk-through disagreeing: with 300 futures, smoothing had been hiding rare endings from the planner. Round 5 came after the first run on the fresh matches, when the advice was seen to wobble from ball to ball and a finer grid showed why. The planner took the two versions in bold together: steps of 20 seconds, for the most exact answer, and 0.3 to go, which does as well and changes its mind less. Rounds 6 and 7 came after the second run on the fresh matches, when the whole app was seen to run out of minutes in sight of the end. In round 6, taking every over as longer sees the most finishes, and the two changes together see about as many, but each gives up joy that can be measured, so the rule leaves them out. The fault had shown only in the whole app, so the two best that passed were put through that in round 7, beside the planner as it was. The one in bold sees the most there, and is the simpler of the two.
` : ''}
${A.app ? `## Does the app do what its planner does?

The app has more to contend with than its planner on its own. It decides after every ball, with fewer futures, and big wickets use up some of its pings. This is what it runs: \`Brain.react\`, the function \`app.js\` calls, on every ball, with 300 futures and the notification filter, with big wickets switched on as they are when the app opens. The viewer comes when called and goes when told they can. On ${A.app.n === A.N ? 'all' : ''} ${big(A.app.n)} ${A.app.n === A.N ? '' : 'of the '}fresh matches (${big(A.app.close)} close):

${table(['Minutes', 'Joy, the app', 'Joy, planner alone', 'Difference (95% interval)', 'Close finishes, the app', 'Planner alone', 'Difference (95% interval)', 'Minutes watched', 'Calls to watch', 'News pings', 'Useful calls', 'Over minutes, pings, or cut short'], A.app.rows.map((x) => [x.b, n2(x.app.gain.v), n2(x.planned.gain.v), ci(x.diff, n2), ci(x.app.finish, pc), pc(x.planned.finish.v), pts(x.seen), n2(x.app.minutes.v), n2(x.app.pings.v), n2(x.news.v), pc(x.app.precision.v), `${x.app.overBudget}, ${x.app.overPings}, ${x.app.cutShort}`]))}
` : ''}
${people ? `**With different people at the other end.** The app again, 30 minutes, on ${people.on}:

${table(['The fan', 'Joy, by their own taste', 'Close finishes seen', 'Minutes', 'Calls to watch', 'News pings', 'Useful calls', 'Over minutes, pings, or cut short'], people.rows.map((p) => [p.label, n2(p.joy), pc(p.finish), p.minutes.toFixed(1), n2(p.calls), n2(p.news), pc(p.useful), `${p.over}, ${p.past}, ${p.cutShort}`]))}

Joy can't be compared between different kinds of fan, only between the same fan behaving differently. A fan who takes 5 minutes to come still sees ${pc(one('slow').finish)} of the close finishes, with ${size(one('slow').joy / one('asAssumed').joy - 1)} less joy. One who ignores 6 pings in 10 sees ${pc(one('ignores6').finish)}: the advice only works if it is followed.
` : ''}
## Notifications, without a viewing budget

Someone away for the whole match, with only "the game gets tense" pings switched on:

${table(['', 'Pings a match', 'Useful', 'Close finishes pinged', 'One-sided games pinged', 'First ping before the end, close games'], A.notify.map((x) => [x.label, n2(x.perMatch), pc(x.precision), pc(x.close), pc(x.oneSided), `${x.lead} balls`]))}

${big(A.warned.n)} "likely to get tense soon" warnings were sent. ${pc(A.warned.true)} came true within 30 balls, a median ${A.warned.lead} balls later.

## The models underneath

${outcomes ? `**Ball outcomes**, on ${big(outcomes.valMatches)} matches from 2023 the model had not seen (log loss per ball, lower is better): one set of averages ${outcomes.logLoss.average}, averages by innings and over ${outcomes.logLoss.byOver}, the model ${outcomes.logLoss.model}. Adding recent momentum gave ${outcomes.logLoss.withMomentum}, too small a gain to be worth it, so it is left out.

${table(['Ball', ...outcomes.classes.map((c) => c.outcome)], [['Forecast', ...outcomes.classes.map((c) => pc(c.said, 1))], ['Happened', ...outcomes.classes.map((c) => pc(c.happened, 1))]])}
` : ''}
**Win chance** (Brier score): the win formula ${list(A.wins.map((w) => `${w.formula.toFixed(4)} in the ${w.inn === 1 ? 'first innings' : 'chase'}`))}; the simulator left to itself ${list(A.wins.map((w) => w.raw.toFixed(4)))}.

${an ? `**Keeping futures in step with the win formula.** The simulator on its own is too sure who will win. Four ways of handling that, on ${big(an.states)} states from ${an.matches} matches of 2023, 600 futures each (Brier scores, lower is better):

${table(['', 'Win', 'Win, log loss', 'Missing something, 3 min', '10 min', 'Turns tense', 'Set batter out', 'Fifty or hundred', 'Close finish', '80% range held', 'Futures it is worth'], Object.entries(an.all).map(([k, v]) => [WAYS[k], v.win.brier.toFixed(4), v.winLogLoss.toFixed(4), v.miss3.brier.toFixed(4), v.miss10.brier.toFixed(4), v.tense18.brier.toFixed(4), v.wicket10.brier.toFixed(4), v.milestone10.brier.toFixed(4), v.close.brier.toFixed(4), pc(v.in80, 1), `${pc(v.effective)}, ${pc(v.leastEffective)} at worst`]))}

Throwing futures away plays ${an.playedPerKept.toFixed(2)} for each one kept. In lopsided positions there are not always enough futures of the rarer kind: it was more than a point off its target in ${pc(an.missedTarget)} of states, by ${(100 * an.worstMiss).toFixed(0)} points at worst. Weighting always hits the target, but its forecasts are no better overall, every engine would have to carry the weights, and at worst only ${pc(an.all.weighted.leastEffective)} of the futures would be doing the work. So it is not used.
` : ''}
${ru ? `**How many futures?** Against a separate run of 5,000, on ${big(ru.states)} states from 2023. "More when it's close" starts with 300 and plays 1,000 more only when the decision is near its threshold or the risk near the limit, which was ${pc(ru.usedMore)} of the time.

${table(['Futures', 'Error in the chance of missing something', 'In the chance of turning tense', 'Safe window off by', 'Same call', 'Same stay or go', 'Average time', '95th percentile'], Object.entries(ru.by).map(([k, v]) => [k === 'adaptive' ? 'More when it\'s close' : big(Number(k)), `${(100 * v.missError).toFixed(1)} points`, `${(100 * v.tenseError).toFixed(1)} points`, `${v.safeMinutesOff.toFixed(1)} min`, pc(v.sameCall, 1), pc(v.sameStay, 1), `${v.meanMs} ms`, `${v.p95Ms} ms`]))}

Whether to call the fan hardly depends on the number, so 300 are played for each ball while they are away. Adding more only when it's close changes little and is not used. While they watch, 1,000 steady the figures on the page. Times here are from a machine running many of these at once; the ones under Speed are the ones to quote.
` : ''}
${sf ? `**Should sampling error shorten the safe window?** On ${big(sf.rows[0].states)} states from 2023. "Careful" gives the longest absence whose upper 95% limit, not its estimate, is within the tolerance.

${table(['Futures', 'Risk allowed', 'Window', 'Interrupted', 'Careful window', 'Interrupted', '"Until the end", said', 'and something came', 'Old rule, said', 'and something came'], sf.rows.map((r) => [big(r.futures), pc(r.tolerance), `${r.minutes.toFixed(1)} min`, pc(r.interrupted, 1), `${r.carefulMinutes.toFixed(1)} min`, pc(r.carefulInterrupted, 1), big(r.untilEnd), r.untilEnd ? pc(r.untilEndInterrupted, 1) : '', big(r.oldUntilEnd), r.oldUntilEnd ? pc(r.oldUntilEndInterrupted, 1) : '']))}

The plain window is interrupted about as often as the fan allows. With 15% allowed and 1,000 futures it was ${pc(sf.rows[4].interrupted, 1)} here, and on the test matches ${pc(A.safe[1].missed, 1)} and ${pc(B.safe[1].missed, 1)}. So it is kept, and the careful one would only send them back ${(sf.rows[4].minutes - sf.rows[4].carefulMinutes).toFixed(1)} minutes sooner. "Until the end" is the bigger claim and does allow for sampling error. The old rule for it broke the tightest limit, and at the others it was said in positions where the simulator itself put the risk well over.
` : ''}
${speed && speed.hard ? `## Speed

Measured by \`tools/speed.js\` on ${speed.machine}, over every ball of the three matches in the app, state to finished plan:

${table(['Futures per ball', 'Median', 'Mean', '95th percentile', '99th', 'Slowest'], speed.rows.map((r) => [big(r.runs), `${r.median} ms`, `${r.mean} ms`, `${r.p95} ms`, `${r.p99} ms`, `${r.max} ms`]))}

With the 300 futures used while the fan is away, and the settings that ask most of the planner:

${table(['', 'Median', '95th percentile', '99th', 'Slowest'], speed.hard.map((r) => [r.label, `${r.median} ms`, `${r.p95} ms`, `${r.p99} ms`, `${r.max} ms`]))}

While watching, 1,000 futures are played in slices of about 8 ms between frames. The longest the page was held up in one go was ${speed.held.median} ms for a typical ball, ${speed.held.p95} ms at the 95th percentile and ${speed.held.max} ms at worst; the last slice also solves the plan. Memory: ${speed.memoryMB} MB for the simulator's tables and one forecast of 2,000 futures. **Phones have not been timed.**
` : ''}
## Good and bad examples

Chosen by rule: where Dip In, with 30 minutes, did best against watching the end.

${best.map((r) => `- ${story(r)}`).join('\n')}

And worst:

${worst.map((r) => `- ${story(r)}`).join('\n')}

It missed ${missed.length} of ${big(A.closeN)} close finishes with 30 minutes. In ${why.out} the minutes had run out, in ${why.never} it never called the fan, and in the other ${missed.length - why.out - why.never} they had been let go, or saw too little of the last two overs to count.

## Limits of this evaluation

- The viewer is a set of assumptions. Real people linger, and have days that get in the way. The table of different people shows how much some of that matters. [USER-TEST.md](USER-TEST.md) is a plan for asking real ones.
- Joy is our definition. That is why the scorecard-only measures sit beside it.
- The settings were chosen on 2023 and tested on earlier matches, with models that stop before those. 2024 onwards is later than everything, but it had been looked at before. Only matches played from now on would be a test with neither problem.
- Match time is estimated, not recorded.
- Completed 20-over matches only. Rain-hit matches are forecast in the app but are not scored here.
- The app ships the same models refitted on every season up to now, which includes the two finals it replays. These numbers are for versions that stopped at ${A.R.cut} and ${B.R.cut}.
- "Historical averages" and the rules without forecasts are the strongest simple rivals we could build, not commercial products.

## Run it again

\`\`\`bash
R=<cricsheet root>                                                   # one folder per unzipped archive
for Y in 2019 2023; do node tools/calibrate.js $R/ipl --test-from $Y --save; done   # the win formula to 2018 and to 2022
node --max-old-space-size=8000 tools/make-outcomes.js $R --eval --report            # the ball model to 2022
node --max-old-space-size=8000 tools/make-outcomes.js $R --eval --cut 2018          # and to 2018
node --max-old-space-size=6000 tools/backtest.js $R --tune --sample 1127            # the rivals, on 2023
node --max-old-space-size=6000 tools/backtest.js $R --history --cut 2018
node --max-old-space-size=8000 tools/audit-data.js $R
node --max-old-space-size=6000 tools/backtest.js $R --study                         # planner versions, on 2023 (tools/lib/variants.json)
PEOPLE=tools/lib/round-7.json RESULTS=round-7.json node tools/backtest.js $R --people --sample 1127   # round 7, through the whole app
for S in anchor runs safe; do node tools/studies.js $R $S; done
node tools/studies.js $R close --sample 1127                                        # the correction to the close-finish chance, in intel/forecast.js
node --max-old-space-size=6000 tools/backtest.js $R --people --sample 300
RESULTS=fresh.json node --max-old-space-size=8000 tools/backtest.js $R --cut 2018 --app 1
RESULTS=later.json node --max-old-space-size=8000 tools/backtest.js $R --app 4
python tools/check-results.py fresh.json $R                                         # a second opinion, without the project's code
node --expose-gc tools/speed.js
node --max-old-space-size=8000 tools/report.js fresh.json later.json
\`\`\`

Archives from [cricsheet.org/downloads](https://cricsheet.org/downloads/): ipl, t20s, bbl, bpl, cpl, ilt, lpl, mlc, ntb, psl, sat, ssm, wbb and wpl.${manifest ? ` ${big(manifest.files)} files, SHA-256 of names and contents in order \`${manifest.sha256.slice(0, 16)}\` (tools/lib/manifest.json).` : ''} ${A.R.runs} futures a decision, seeded from each file's path and the ball number, so in another folder the last digits will differ a little. The fresh test took ${Math.round(A.R.seconds / 60)} minutes on ${A.R.threads} threads. Code: ${commit}. Planner settings: \`${JSON.stringify({ edge: Plan.DEFAULTS.edge, ending: Plan.DEFAULTS.ending, miss: Plan.DEFAULTS.miss, smoothing: Plan.COST.prior, pingCost: Plan.COST.ping, minuteCost: Plan.COST.minute })}\`.
`.replace(/\n{3,}/g, '\n\n');

if (LOOK) { console.log(md); process.exit(0); }
const root = path.join(__dirname, '..');
fs.mkdirSync(path.join(root, 'docs', 'img'), { recursive: true });
fs.writeFileSync(path.join(root, 'docs', 'img', 'calibration.svg'), calChart());
fs.writeFileSync(path.join(root, 'docs', 'img', 'systems.svg'), sysChart());
fs.writeFileSync(path.join(root, 'docs', 'RESULTS.md'), md);
fs.writeFileSync(path.join(root, 'data', 'benchmarks.js'), `// Generated by tools/report.js from a backtest on Cricsheet matches\n// (cricsheet.org, Open Data Commons Attribution License). Do not edit by hand.\nwindow.DIPIN_BENCH = ${JSON.stringify(bench)};\n`);
const summary = `Tested on **${big(A.N)} T20 matches** from ${A.dates[0].slice(0, 4)} to ${A.dates[A.N - 1].slice(0, 4)}, with every model fitted on earlier matches and every setting chosen on another year. ${how}:

- **Its chances are honest.** When it gave a chance of missing something in ten minutes, it was off by ${(100 * gap(A.cal.miss)).toFixed(1)} points on average. Safe windows set at 15% risk were interrupted ${pc(A.safe[1].missed, 1)} of the time.
- **Planning beats reacting.** With 30 minutes to spend, it captured ${sg(more(us, re)).slice(1)} more of what makes cricket worth watching than the best rules without forecasts, and saw ${pc(us.finish.v)} of close finishes against ${pc(re.finish.v)}.
- **The hardest rival needs no app.** Simply watching the last ${ENDING[30]} overs sees ${pc(end.finish.v)} of close finishes; Dip In sees ${pc(us.finish.v)}. Overall Dip In ${verdict(endD[1].d, `captures more (${sg(more(us, end), 1)})`, `captures a little less (${sg(more(us, end), 1)})`, 'captures about as much')}, in ${us.minutes.v.toFixed(0)} minutes instead of ${end.minutes.v.toFixed(0)}. With 15 or 60 minutes the gap is ${endD.filter((x) => x.b !== 30).map((x) => sg(more(x.us, x.end), 0)).join(' and ')}, again in less time${endD.every((x) => x.us.finish.v > x.end.finish.v) ? ' and with more close finishes seen' : ''}.

![${A.budgets[30].length} ways of spending 30 minutes on a match](docs/img/systems.svg)

[docs/RESULTS.md](docs/RESULTS.md) has every comparison, ${earlier.length ? 'the faults that earlier runs of this test brought to light, ' : ''}a second look at ${big(B.N)} later matches, what happens when parts are removed, examples of failures, and how to run it again.`;
const readme = path.join(root, 'README.md');
const [START, END] = ['<!-- results:start -->', '<!-- results:end -->'];
const text = fs.readFileSync(readme, 'utf8')
  .replace(/tested_on-[\d%C]+_held/, `tested_on-${big(A.N).replace(',', '%2C')}_held`).replace(/Tested on [\d,]+ held-out matches/, `Tested on ${big(A.N)} held-out matches`); // the badge
fs.writeFileSync(readme, `${text.slice(0, text.indexOf(START) + START.length)}\n${summary}\n${text.slice(text.indexOf(END))}`);
console.log(reading);
console.log('-> docs/RESULTS.md, docs/img, README.md, data/benchmarks.js');
