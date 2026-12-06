// Turns a backtest (tools/backtest.js) into docs/RESULTS.md, its charts, the
// results section of README.md, and data/benchmarks.js for the app's "Does it
// work?" section. Every figure in
// them is computed here from the backtest's rows; none is typed in.
//   node tools/report.js [results.json]
const fs = require('fs');
const os = require('os');
const path = require('path');
const E = require('../engine.js');
const D = require('./lib/dataset.js');
const St = require('../intel/state.js');

const src = process.argv[2] || path.join(os.tmpdir(), 'dipin-backtest.json');
const R = JSON.parse(fs.readFileSync(src, 'utf8'));
if (R.dev && !process.argv.includes('--dev')) { console.error('These are development results on the tuning year, not the test. Add --dev to look at them anyway (nothing is written).'); process.exit(1); }
const rows = R.rows;
const N = rows.length;
const optional = (f) => { try { return require(f); } catch (e) { return null; } };
const outcomes = optional('./lib/outcomes-report.json');
const speed = optional('./lib/speed.json');

// ---------- bootstrap over whole matches ----------
const BOOT = 1000;
const rng = E.rngFrom(20240101);
const draws = Array.from({ length: BOOT }, () => { const d = new Int32Array(N); for (let i = 0; i < N; i++) d[i] = Math.floor(rng() * N); return d; });
// A ratio of two per-match sums (or a mean, with no bottom), and its 95% interval.
function stat(top, bottom) {
  const a = Float64Array.from(rows, top);
  const b = bottom ? Float64Array.from(rows, bottom) : null;
  const of = (ix) => { let x = 0; let y = 0; for (let k = 0; k < N; k++) { const i = ix ? ix[k] : k; x += a[i]; y += b ? b[i] : 1; } return y ? x / y : 0; };
  const s = draws.map(of).sort((p, q) => p - q);
  return { v: of(null), lo: s[Math.floor(0.025 * BOOT)], hi: s[Math.floor(0.975 * BOOT)] };
}
const round = (x, d = 4) => +x.toFixed(d);
const tidy = (s, d) => ({ v: round(s.v, d), lo: round(s.lo, d), hi: round(s.hi, d) });

// ---------- the systems ----------
const SYSTEMS = [
  ['planned', 'Dip In, planning ahead'], ['reactive', 'Best rules without forecasts'], ['classic', 'Dip In before this upgrade'],
  ['ending', 'Just watch the end, no app'], ['conventional', 'Ordinary score app'], ['random', 'Random visits'],
];
const CARD = ['finish', 'wicket', 'cluster', 'milestone']; // moments read off the scorecard alone
const got = (s, kinds, k) => kinds.reduce((a, q) => a + ((s.by[q] || [0, 0])[k]), 0);
function system(b, id) {
  const S = (r) => r.sys[b][id];
  return {
    gain: stat((r) => S(r).gain), ofBest: stat((r) => S(r).gain, (r) => r.best[b]), minutes: stat((r) => S(r).minutes),
    saved: stat((r) => r.length - S(r).minutes), perMinute: stat((r) => S(r).gain, (r) => S(r).minutes), tensionPerMinute: stat((r) => S(r).tension, (r) => S(r).minutes),
    finish: stat((r) => got(S(r), ['finish'], 0), (r) => got(S(r), ['finish'], 1)), recall: stat((r) => got(S(r), CARD, 0), (r) => got(S(r), CARD, 1)),
    swing: stat((r) => got(S(r), ['swing'], 0), (r) => got(S(r), ['swing'], 1)),
    pings: stat((r) => S(r).pings), precision: stat((r) => S(r).good, (r) => S(r).pings),
    overBudget: rows.reduce((a, r) => a + S(r).over, 0), overPings: rows.filter((r) => S(r).pings > R.rules.pings).length,
  };
}
const budgets = {};
for (const b of R.rules.budgets) budgets[b] = SYSTEMS.map(([id, label]) => Object.assign({ id, label, ours: id === 'planned' }, system(b, id)));
const row = (b, id) => budgets[b].find((x) => x.id === id);
// Paired: the same resampled matches for both systems.
const versus = (b, other, pick) => stat((r) => pick(r.sys[b].planned) - pick(r.sys[b][other]));

// ---------- forecasts ----------
const F = rows.flatMap((r) => r.fc);
function bins(p, y) {
  const b = Array.from({ length: 10 }, () => ({ n: 0, said: 0, real: 0 }));
  for (const f of F) { const k = Math.min(9, Math.floor(p(f) * 10)); b[k].n++; b[k].said += p(f); b[k].real += y(f); }
  return b.filter((x) => x.n >= 50).map((x) => ({ n: x.n, said: round(x.said / x.n), real: round(x.real / x.n) }));
}
const gap = (list) => { const n = list.reduce((a, x) => a + x.n, 0); return round(list.reduce((a, x) => a + x.n * Math.abs(x.said - x.real), 0) / n); };
const perMatch = (p, y) => rows.map((r) => r.fc.reduce((a, f) => a + (p(f) - y(f)) ** 2, 0));
function brier(label, p, y, t) {
  const rate = F.reduce((a, f) => a + y(f), 0) / F.length;
  const m = perMatch(p, y);
  const q = perMatch(t, y);
  const of = (a) => a.reduce((x, v) => x + v, 0) / F.length;
  const skills = draws.map((ix) => { let a = 0; let b = 0; for (const i of ix) { a += m[i]; b += q[i]; } return 1 - a / b; }).sort((x, z) => x - z);
  return { label, rate: round(rate), model: round(of(m), 5), table: round(of(q), 5), climate: round(rate * (1 - rate), 5), skill: round(1 - of(m) / of(q)), lo: round(skills[25]), hi: round(skills[974]) };
}
const HORIZONS = [6, 12, 18];
const ABSENCES = [3, 5, 10, 15];
const scores = HORIZONS.map((h, i) => brier(`Turns tense within ${h} balls`, (f) => f.reach[i], (f) => f.reachY[i], (f) => f.reachB[i]))
  .concat(ABSENCES.map((m, i) => brier(`Something missed in ${m} minutes`, (f) => f.miss[i], (f) => f.missY[i], (f) => f.missB[i])));
const calReach = bins((f) => f.reach[2], (f) => f.reachY[2]);
const calMiss = bins((f) => f.miss[2], (f) => f.missY[2]);
const kinds = St.EVENTS.map((e, i) => ({ kind: e, said: round(F.reduce((a, f) => a + f.kinds[i][0], 0) / F.length), real: round(F.reduce((a, f) => a + f.kinds[i][1], 0) / F.length) }));
const banded = F.filter((f) => f.inBand != null);
const cover = banded.reduce((a, f) => a + f.inBand, 0) / banded.length;
const TOL = [0.05, 0.15, 0.35];
const safe = TOL.map((t, i) => ({ tolerance: t, minutes: round(F.reduce((a, f) => a + f.safe[i], 0) / F.length, 2), missed: round(F.reduce((a, f) => a + (f.first <= f.safe[i] ? 1 : 0), 0) / F.length) }));
// The old verdict's version of the same advice: "safe to step away" whenever tension is under 45.
const relax = F.filter((f) => f.tension < 45);
const oldRule = [5, 10, 15].map((m) => ({ minutes: m, missed: round(relax.reduce((a, f) => a + (f.first <= m ? 1 : 0), 0) / relax.length) }));
// Risk bands: how often something was really missed in each.
const BANDS = [['Low', 0, 0.15], ['Moderate', 0.15, 0.35], ['High', 0.35, 0.6], ['Very high', 0.6, 1.01]];
const bandRows = BANDS.map(([label, lo, hi]) => { const g = F.filter((f) => f.miss[2] >= lo && f.miss[2] < hi); return { label, n: g.length, said: g.reduce((a, f) => a + f.miss[2], 0) / g.length, real: g.reduce((a, f) => a + f.missY[2], 0) / g.length }; });
const winners = [1, 2].map((inn) => { let n = 0; let a = 0; let b = 0; for (const r of rows) for (const f of r.fc) if (f.inn === inn) { n++; a += (f.wp - r.chaseWon) ** 2; b += (f.win - r.chaseWon) ** 2; } return { inn, formula: a / n, raw: b / n }; });

// ---------- notifications ----------
const P = rows.map((r) => r.notify);
const med = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
const sumP = (f) => P.reduce((a, x) => a + f(x), 0);
const notify = ['smart', 'classic'].map((k) => {
  const c = P.filter((x) => x.close);
  const o = P.filter((x) => x.oneSided);
  return { id: k, label: k === 'smart' ? 'New notification engine' : 'Classic pings', perMatch: sumP((x) => x[k].sent) / N, precision: sumP((x) => x[k].good) / sumP((x) => x[k].sent), close: c.filter((x) => x[k].lead != null).length / c.length, oneSided: o.filter((x) => x[k].lead != null).length / o.length, lead: med(c.map((x) => x[k].lead)), over: P.filter((x) => x[k].sent > 6).length };
});
const heat = P.flatMap((x) => x.heat);
const warned = { n: heat.length, true: heat.reduce((a, h) => a + h.hit, 0) / heat.length, lead: med(heat.map((h) => h.lead)) };

// ---------- taking parts away ----------
const A = (id) => ({ gain: stat((r) => r.sys[30][id].gain).v, net: stat((r) => r.sys[30][id].net).v, finish: stat((r) => got(r.sys[30][id], ['finish'], 0), (r) => got(r.sys[30][id], ['finish'], 1)).v, minutes: stat((r) => r.sys[30][id].minutes).v });
const ablation = [
  ['planned', 'Everything'], ['noSimulation', 'No simulation of this match (historical averages instead)'], ['noPlanner', 'No planner (pings when a tense phase is likely)'],
  ['noTension', 'No predicted tension in the plan'], ['reactive', 'No look ahead at all'],
].map(([id, label]) => Object.assign({ id, label, full: id === 'planned' }, A(id)));
for (const a of ablation) a.change = a.gain / ablation[0].gain - 1;
const fans = [['batting', 'Batting enthusiast'], ['bowling', 'Bowling enthusiast'], ['closefinish', 'Close-finish fan']].map(([p, label]) => {
  const g = stat((r) => r.sys[30].planned.fans[p]);
  const o = stat((r) => r.sys[30][`as:${p}`].fans[p]);
  const d = stat((r) => r.sys[30][`as:${p}`].fans[p] - r.sys[30].planned.fans[p]);
  return { label, generic: g.v, own: o.v, change: o.v / g.v - 1, lo: d.lo / g.v, hi: d.hi / g.v };
});

// ---------- matches to learn from ----------
const infoOf = (f) => D.read(f).info;
const nameOf = (r) => { const i = infoOf(r.file); const by = i.outcome.by || {}; return `${i.teams.join(' v ')}, ${i.dates[0]} (${(i.event && i.event.name) || 'T20'}): ${i.outcome.winner} won by ${by.runs ? `${by.runs} runs` : `${by.wickets} wickets`}`; };
const delta = (r) => r.sys[30].planned.gain - r.sys[30].classic.gain;
const sawEnd = (s) => ((s.by.finish || [0])[0] > 0);
const men = rows.filter((r) => r.close);
const wins = men.filter((r) => sawEnd(r.sys[30].planned) && !sawEnd(r.sys[30].classic) && !sawEnd(r.sys[30].ending)).sort((a, b) => delta(b) - delta(a)).slice(0, 3);
const losses = men.filter((r) => !sawEnd(r.sys[30].planned)).sort((a, b) => delta(a) - delta(b)).slice(0, 3);
const story = (r) => { const s = r.sys[30]; return `${nameOf(r)}. Planned: ${s.planned.minutes.toFixed(0)} minutes watched, ${sawEnd(s.planned) ? 'saw the finish' : 'missed the finish'}, joy ${s.planned.gain.toFixed(1)}. Before: ${s.classic.minutes.toFixed(0)} minutes, ${sawEnd(s.classic) ? 'saw the finish' : 'missed the finish'}, joy ${s.classic.gain.toFixed(1)}.`; };

// ---------- what it says, in words, from the numbers ----------
const pc = (v, d = 0) => `${(100 * v).toFixed(d)}%`;
const sg = (v, d = 0) => `${v >= 0 ? '+' : ''}${(100 * v).toFixed(d)}%`;
const b30 = { us: row(30, 'planned'), old: row(30, 'classic'), end: row(30, 'ending'), re: row(30, 'reactive') };
const more = (a, b) => a.gain.v / b.gain.v - 1;
const endDiff = versus(30, 'ending', (s) => s.gain);
// The habit of watching the end, at the other budgets: say so if it wins there.
const habit = R.rules.budgets.filter((b) => b !== 30).map((b) => { const d = versus(b, 'ending', (s) => s.gain); return { b, d, by: row(b, 'ending').gain.v / row(b, 'planned').gain.v - 1, more: row(b, 'ending').minutes.v / row(b, 'planned').minutes.v }; });
const habitWins = habit.filter((h) => h.d.hi < 0);
const habitLine = habitWins.length ? `With ${habitWins.map((h) => h.b).join(' or ')} minutes, that habit captures slightly more (${habitWins.map((h) => `${Math.round(100 * h.by)}%`).join(' and ')}), for ${habitWins.map((h) => h.more.toFixed(1)).join(' and ')} times the viewing.` : '';
const endWord = endDiff.lo > 0 ? `captures more joy than (${sg(more(b30.us, b30.end))})` : endDiff.hi < 0 ? `captures a little less joy than (${sg(more(b30.us, b30.end))})` : 'captures about as much joy as';
const reading = `With 30 minutes, planning ahead captures ${sg(more(b30.us, b30.old))} more joy than the old pings and sees ${pc(b30.us.finish.v)} of close finishes against ${pc(b30.old.finish.v)}. The toughest rival is no app at all: planning ${endWord} simply watching the last ${R.tuned.ending[30]} overs, in ${b30.us.minutes.v.toFixed(0)} minutes instead of ${b30.end.minutes.v.toFixed(0)}, and sees ${pc(b30.us.finish.v)} of close finishes against ${pc(b30.end.finish.v)}.`.replace('captures +', 'captures ') + (habitLine ? ` ${habitLine}` : '');
const avg = ablation.find((a) => a.id === 'noSimulation');
const simNote = `Planning from historical averages instead of simulating this match captures ${Math.abs(Math.round(100 * avg.change))}% ${avg.change < 0 ? 'less' : 'more'} joy but sees ${pc(avg.finish)} of close finishes against ${pc(ablation[0].finish)}: it nearly always waits for the last overs, while the simulated plan sometimes starts earlier, for a tense middle, and runs out.`;
const ablationNote = `${simNote} Safe-to-leave advice does not steer the plan, so removing it changes nothing here; its test is whether the risks it quotes come true. Personal taste is tested on its own: planning with the fan's own weights captures ${fans.map((f) => `${sg(f.change)} (${f.label.toLowerCase()})`).join(', ')} of what they enjoy, against a generic plan.`;

const dates = rows.map((r) => r.date).sort();
const bench = {
  matches: N, from: dates[0], to: dates[N - 1], runs: R.runs, when: R.when,
  calibration: { miss10: calMiss, reach18: calReach, miss10Error: gap(calMiss), reach18Error: gap(calReach) }, safe,
  budgets: Object.fromEntries(R.rules.budgets.map((b) => [b, { budget: b, rows: budgets[b].map((x) => ({ id: x.id, label: x.label, ours: x.ours, gain: tidy(x.gain, 3), finish: tidy(x.finish), perMinute: tidy(x.perMinute), minutes: tidy(x.minutes, 2), recall: tidy(x.recall), precision: tidy(x.precision), pings: tidy(x.pings, 3), overBudget: x.overBudget })) }])),
  reading, ablation: ablation.map((a) => ({ label: a.label, full: a.full, gain: round(a.gain, 3), change: round(a.change), finish: round(a.finish) })), ablationNote,
  brier: scores,
};

// ---------- charts for the documents ----------
const C = { ink: '#121214', muted: '#5e5d65', line: '#e4e1d9', ours: '#a3268f', rest: '#a9a6ad', bg: '#ffffff' };
const T = (x, y, s, o = {}) => `<text x="${x}" y="${y}" font-family="Segoe UI, system-ui, sans-serif" font-size="${o.size || 12}" fill="${o.fill || C.muted}" text-anchor="${o.at || 'start'}"${o.bold ? ' font-weight="700"' : ''}>${String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text>`;
function calChart() {
  const one = (x0, title, list) => {
    const P0 = 50, S = 260;
    const X = (p) => x0 + P0 + p * S;
    const Y = (p) => 50 + S - p * S;
    const top = Math.max(...list.map((b) => b.n));
    return [T(x0 + P0, 28, title, { bold: true, fill: C.ink, size: 14 }),
      ...[0, 0.25, 0.5, 0.75, 1].map((p) => `<line x1="${X(0)}" x2="${X(1)}" y1="${Y(p)}" y2="${Y(p)}" stroke="${C.line}"/>${T(X(0) - 8, Y(p) + 4, `${100 * p}%`, { at: 'end' })}${T(X(p), Y(0) + 18, `${100 * p}%`, { at: 'middle' })}`),
      `<line x1="${X(0)}" y1="${Y(0)}" x2="${X(1)}" y2="${Y(1)}" stroke="${C.muted}" stroke-dasharray="3 4"/>`,
      ...list.map((b) => `<circle cx="${X(b.said).toFixed(1)}" cy="${Y(b.real).toFixed(1)}" r="${(4 + 5 * Math.sqrt(b.n / top)).toFixed(1)}" fill="${C.ours}" stroke="${C.bg}" stroke-width="2"/>`),
      T(X(0.5), Y(0) + 38, 'chance Dip In gave', { at: 'middle' }), T(X(0.03), Y(0.94), 'how often it happened')].join('');
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 370" role="img" aria-label="Calibration of two forecasts"><rect width="720" height="370" rx="14" fill="${C.bg}"/>${one(0, 'Missing something in 10 minutes', calMiss)}${one(360, 'Turning tense within 18 balls', calReach)}</svg>`;
}
function sysChart() {
  const blocks = [['Joy captured', 'gain', (v) => v.toFixed(2)], ['Close finishes seen', 'finish', (v) => pc(v)], ['Minutes watched, of 30', 'minutes', (v) => v.toFixed(1)]];
  const H = 40 + SYSTEMS.length * 34;
  const W = 900;
  const L = 200;
  const w = (W - L) / 3;
  const body = blocks.map(([title, key, fmt], k) => {
    const x0 = L + k * w;
    const top = Math.max(...budgets[30].map((s) => s[key].v));
    return T(x0, 22, title, { bold: true, fill: C.ink, size: 13 }) + budgets[30].map((s, i) => {
      const y = 40 + i * 34;
      const len = (s[key].v / top) * (w - 70);
      return `<path d="M${x0} ${y}h${Math.max(0, len - 4).toFixed(1)}a4 4 0 0 1 4 4v10a4 4 0 0 1 -4 4h-${Math.max(0, len - 4).toFixed(1)}z" fill="${s.ours ? C.ours : C.rest}"/>${T(x0 + len + 7, y + 13, fmt(s[key].v), { fill: C.ink, bold: s.ours })}`;
    }).join('');
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Six ways of spending 30 minutes on a match, compared"><rect width="${W}" height="${H}" rx="14" fill="${C.bg}"/>${budgets[30].map((s, i) => T(L - 12, 53 + i * 34, s.label, { at: 'end', fill: C.ink, bold: s.ours })).join('')}${body}</svg>`;
}

// ---------- the document ----------
const ci = (s, f) => `${f(s.v)} (${f(s.lo)} to ${f(s.hi)})`;
const n2 = (v) => v.toFixed(2);
const table = (head, body) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...body.map((r) => `| ${r.join(' | ')} |`)].join('\n');
const big = (v) => v.toLocaleString('en-US');
const balls = rows.reduce((a, r) => a + r.balls, 0);
const sysTable = (b) => table(['System', 'Joy captured', 'Share of the best possible', 'Minutes watched', 'Joy per minute', 'Close finishes seen', 'Moments seen', 'Big swings seen', 'Pings a match', 'Useful pings'],
  budgets[b].map((s) => [s.ours ? `**${s.label}**` : s.label, ci(s.gain, n2), pc(s.ofBest.v), n2(s.minutes.v), ci(s.perMinute, n2), ci(s.finish, pc), ci(s.recall, (v) => pc(v, 1)), pc(s.swing.v), n2(s.pings.v), s.pings.v ? pc(s.precision.v) : 'no pings']));
const md = `# Results

Written by \`tools/report.js\` from \`tools/backtest.js\` on ${R.when}. Nothing here is typed by hand.

**In short**

- The forecasts are honest. When Dip In gave a chance of missing something in ten minutes, it was off by ${(100 * gap(calMiss)).toFixed(1)} points on average. Told to keep the risk under 15%, its safe windows were interrupted ${pc(safe[1].missed, 1)} of the time.
- ${reading}
- The viewers are simulated. No real people were tested.

## What was tested

${table(['', 'Matches', 'Dates', 'Used for'], [
    ['Train', big(R.split.train), `to ${D.SPLIT.trainTo}`, 'the ball model, the chasing edges, the historical averages. The win formula was refitted on IPL seasons to 2022 only'],
    ['Tune', big(R.split.val), '2023', 'choosing thresholds for every system'],
    ['**Test**', `**${big(N)}**`, `${dates[0]} to ${dates[N - 1]}`, 'scored once, with everything fixed']])}

The test matches hold ${big(balls)} deliveries. Each match was fed in one ball at a time, so no system could see past the current ball; \`tests/system.test.js\` checks that a loaded replay and a live match give identical answers. No match is in two groups.

Data: Cricsheet (cricsheet.org), Open Data Commons Attribution License. It has no clock times, so minutes are estimated at ${St.OVER_MIN} an over plus a minute for a wicket. It has no player ratings, so none are used.

Left out: ${Object.entries(R.left).map(([k, v]) => `${k} (${v.train + v.val + v.test})`).join(', ')}.

## Are the chances right?

![Calibration](img/calibration.svg)

Each dot is a group of forecasts; on the dashed line is perfect. Scored at the end of every over, ${big(F.length)} forecasts of each kind.

${table(['Forecast', 'Happens', 'Brier score', 'Historical averages', 'Improvement (95% interval)'], scores.map((s) => [s.label, pc(s.rate, 1), s.model.toFixed(4), s.table.toFixed(4), `${pc(s.skill)} (${pc(s.lo)} to ${pc(s.hi)})`]))}

Lower Brier scores are better. "Historical averages" is how often it happened in training matches at the same over and tension, which is a strong guess without simulating anything. Simulation helps most with what you would miss, and only a little with whether the meter reaches 70, which the current over and tension already say most about.

**By kind of moment, ten minutes ahead**

${table(['Moment', 'Forecast', 'Happened'], kinds.map((k) => [k.kind, pc(k.said, 1), pc(k.real, 1)]))}

**Safe to step away**

${table(['Risk allowed', 'Average window', 'Something missed'], safe.map((s) => [pc(s.tolerance), `${s.minutes.toFixed(1)} min`, pc(s.missed, 1)]))}

The old verdict said "safe to step away" whenever tension was under 45, with no time limit. Taking it at its word for ${oldRule.map((o) => `${o.minutes} minutes missed something ${pc(o.missed)}`).join(', ')} of the time.

${table(['Risk band', 'Forecasts', 'Average chance given', 'Happened'], bandRows.map((b) => [b.label, big(b.n), pc(b.said), pc(b.real)]))}

The 80% range for average tension over the next 18 balls held the real value ${pc(cover)} of the time.

## Does planning ahead help?

A simulated viewer has 15, 30 or 60 minutes for the match, accepts at most ${R.rules.pings} pings, turns up a minute after one, and stays at least ${R.rules.minVisit} minutes. Every system gets the same viewer, matches and limits. The reactive rules and the "watch the end" habit were tuned on 2023, like Dip In.

![Systems compared](img/systems.svg)

${R.rules.budgets.map((b) => `### ${b} minutes\n\n${sysTable(b)}`).join('\n\n')}

- **Joy** is the viewing value squared, summed over the minutes watched, with extra for a close finish and for seeing its last ball (docs/METHOD.md). It is our own yardstick, the same for every system.
- **Moments seen** is not. It counts only what the scorecard shows: the end of a match won by 8 runs or fewer or with 4 balls or fewer left, a batter out for 30 or more, three wickets in 15 balls, and fifties and hundreds.
- **Useful pings** were followed by one of those within five overs. The rest are false alarms.
- **Share of the best possible** is against a viewer who knew the whole match in advance.
- Brackets are 95% intervals from resampling whole matches ${big(BOOT)} times.

Paired against Dip In planning ahead, joy captured (positive favours planning):

${table(['Minutes', 'v best rules without forecasts', 'v Dip In before', 'v just watching the end'], R.rules.budgets.map((b) => [b, ...['reactive', 'classic', 'ending'].map((o) => ci(versus(b, o, (s) => s.gain), n2))]))}

Limits were kept: ${big(R.rules.budgets.reduce((a, b) => a + row(b, 'planned').overBudget, 0))} of ${big(3 * N)} planned viewings went over the minutes, and ${big(R.rules.budgets.reduce((a, b) => a + row(b, 'planned').overPings, 0))} over the pings. On average a planned viewing with 30 minutes saves ${row(30, 'planned').saved.v.toFixed(0)} minutes against watching the whole match.

## Which parts matter?

With 30 minutes:

${table(['Version', 'Joy captured', 'Change', 'After the cost of time and pings', 'Close finishes seen', 'Minutes'], ablation.map((a) => [a.full ? `**${a.label}**` : a.label, n2(a.gain), a.full ? '' : sg(a.change), n2(a.net), pc(a.finish), n2(a.minutes)]))}

**Knowing the fan.** The same planner, given each fan's own taste instead of a generic one, scored by that fan's taste:

${table(['Fan', 'Generic plan', 'Own plan', 'Change (95% interval)'], fans.map((f) => [f.label, n2(f.generic), n2(f.own), `${sg(f.change)} (${sg(f.lo)} to ${sg(f.hi)})`]))}

${ablationNote}

## Notifications, without a viewing budget

Someone away for the whole match, with only "the game gets tense" pings switched on:

${table(['', 'Pings a match', 'Useful', 'Close finishes pinged', 'One-sided games pinged', 'First ping before the end, close games'], notify.map((x) => [x.label, n2(x.perMatch), pc(x.precision), pc(x.close), pc(x.oneSided), `${x.lead} balls`]))}

${big(warned.n)} "likely to get tense soon" warnings were sent. ${pc(warned.true)} came true within ${30} balls, a median ${warned.lead} balls later.

## The models underneath

${outcomes ? `**Ball outcomes**, on ${big(outcomes.valMatches)} matches from 2023 the model had not seen (log loss per ball, lower is better): one set of averages ${outcomes.logLoss.average}, averages by innings and over ${outcomes.logLoss.byOver}, the model ${outcomes.logLoss.model}. Adding recent momentum gave ${outcomes.logLoss.withMomentum}, too small a gain to be worth it, so it is left out.

${table(['Ball', ...outcomes.classes.map((c) => c.outcome)], [['Forecast', ...outcomes.classes.map((c) => pc(c.said, 1))], ['Happened', ...outcomes.classes.map((c) => pc(c.happened, 1))]])}
` : ''}
**Win chance**, on the test matches (Brier score): the win formula ${winners.map((w) => `${w.formula.toFixed(4)} in the ${w.inn === 1 ? 'first innings' : 'chase'}`).join(', ')}; the simulator left to itself ${winners.map((w) => w.raw.toFixed(4)).join(', ')}. The formula is better, so simulated futures are kept in step with it.

${speed ? `## Speed\n\nMeasured by \`tools/speed.js\` on ${speed.machine}, over every ball of the three matches in the app:\n\n${table(['Futures per ball', 'Median', '95th percentile', 'Slowest'], speed.rows.map((r) => [big(r.runs), `${r.median} ms`, `${r.p95} ms`, `${r.max} ms`]))}\n\nMemory: ${speed.memoryMB} MB for the simulator's tables and one forecast. The whole backtest took ${Math.round(R.seconds / 60)} minutes on ${R.threads} threads at ${R.runs} futures a forecast.\n` : ''}
## Good and bad examples

Chosen by rule, with 30 minutes. Where planning gained most over the old pings and saw a finish that both they and the habit of watching the end missed:

${wins.map((r) => `- ${story(r)}`).join('\n')}

Close matches where planning did worst and missed the finish:

${losses.map((r) => `- ${story(r)}`).join('\n')}

## Limits of this evaluation

- The viewer is a set of assumptions. Real people ignore pings, linger, and have days that get in the way.
- Joy is our definition. That is why the scorecard-only measures sit beside it.
- Match time is estimated, not recorded.
- Completed 20-over matches only. Rain-hit matches are forecast in the app but are not scored here.
- The app ships the same models refitted on every season up to now, as the win formula already was. These numbers are for the versions that stopped at 2022.
- "Historical averages" and the reactive rules are the strongest simple rivals we could build, not commercial products.

## Run it again

\`\`\`bash
node tools/calibrate.js <ipl folder> --test-from 2023     # the win formula, seasons to 2022 (tools/lib/win-model-2022.json)
node --max-old-space-size=8000 tools/make-outcomes.js <cricsheet root> --eval --report
node --max-old-space-size=6000 tools/backtest.js <cricsheet root> --tune --sample 1147
node --max-old-space-size=6000 tools/backtest.js <cricsheet root>
node tools/speed.js
node --max-old-space-size=6000 tools/report.js
\`\`\`

\`<cricsheet root>\` holds one folder per unzipped archive from [cricsheet.org/downloads](https://cricsheet.org/downloads/): ipl, t20s, bbl, bpl, cpl, ilt, lpl, mlc, ntb, psl, sat, ssm, wbb and wpl.
`;

if (R.dev) { console.log(md); process.exit(0); }
const root = path.join(__dirname, '..');
fs.mkdirSync(path.join(root, 'docs', 'img'), { recursive: true });
fs.writeFileSync(path.join(root, 'docs', 'img', 'calibration.svg'), calChart());
fs.writeFileSync(path.join(root, 'docs', 'img', 'systems.svg'), sysChart());
fs.writeFileSync(path.join(root, 'docs', 'RESULTS.md'), md);
fs.writeFileSync(path.join(root, 'data', 'benchmarks.js'), `// Generated by tools/report.js from a backtest on Cricsheet matches\n// (cricsheet.org, Open Data Commons Attribution License). Do not edit by hand.\nwindow.DIPIN_BENCH = ${JSON.stringify(bench)};\n`);
const readme = path.join(root, 'README.md');
const summary = `Tested on **${big(N)} T20 matches** from ${dates[0]} to ${dates[N - 1]} that nothing was fitted or tuned on, against simulated viewers:

- **Its chances are honest.** When it gave a chance of missing something in ten minutes, it was off by ${(100 * gap(calMiss)).toFixed(1)} points on average. Safe windows set at 15% risk were interrupted ${pc(safe[1].missed, 1)} of the time.
- **Planning beats reacting.** With 30 minutes to spend, it captured ${sg(more(b30.us, b30.old)).slice(1)} more of what makes cricket worth watching than Dip In's old pings, and ${sg(more(b30.us, b30.re)).slice(1)} more than the best rules without forecasts. It saw ${pc(b30.us.finish.v)} of close finishes; they saw ${pc(b30.old.finish.v)} and ${pc(b30.re.finish.v)}.
- **The hardest rival needs no app.** Simply watching the last ${R.tuned.ending[30]} overs sees ${pc(b30.end.finish.v)} of close finishes. Dip In ${endDiff.lo > 0 ? 'captures more' : endDiff.hi < 0 ? 'captures a little less' : 'captures about as much'} overall, in ${b30.us.minutes.v.toFixed(0)} minutes instead of ${b30.end.minutes.v.toFixed(0)}, because it doesn't call you back for games that are already decided.${habitLine ? ` ${habitLine}` : ''}

![Six ways of spending 30 minutes on a match](docs/img/systems.svg)

[docs/RESULTS.md](docs/RESULTS.md) has every comparison, the calibration, what happens when parts are removed, examples of failures, and how to run it again.`;
const [START, END] = ['<!-- results:start -->', '<!-- results:end -->'];
const old = fs.readFileSync(readme, 'utf8');
fs.writeFileSync(readme, `${old.slice(0, old.indexOf(START) + START.length)}\n${summary}\n${old.slice(old.indexOf(END))}`);
console.log(reading);
console.log('-> docs/RESULTS.md, docs/img, README.md, data/benchmarks.js');
