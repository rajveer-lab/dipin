// Looks for leaks between the training, tuning and test matches, and writes down
// exactly what data the results rest on.
//   node tools/audit-data.js <cricsheet root>     -> tools/lib/manifest.json
// Checks: the same match under two file names, matches in two groups, scoring
// levels or chasing edges that use later matches (by scrambling every later
// match and seeing whether they move), and models fitted past their cut-off.
// Exits with an error if any of them fails.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const D = require('./lib/dataset.js');
const E = require('../engine.js');
const Lv = require('./lib/levels.js');
const Cs = require('../adapters/cricsheet.js');

const roots = process.argv.slice(2).filter((a) => !a.startsWith('--'));
if (!roots.length) { console.error('usage: node tools/audit-data.js <cricsheet root>'); process.exit(1); }
const lib = (f) => path.join(__dirname, 'lib', f);
const problems = [];
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) problems.push(what); };

const group = (date) => (date <= '2018-12-31' ? 'to 2018' : date <= '2022-12-31' ? '2019 to 2022' : date <= '2023-12-31' ? '2023' : '2024 on');
const groups = {};
const hash = crypto.createHash('sha256');
const byMatch = new Map();
const all = [];
for (const f of D.files(roots).sort((a, b) => path.basename(a).localeCompare(path.basename(b)))) {
  const raw = fs.readFileSync(f);
  hash.update(path.basename(f)).update(raw);
  const cs = JSON.parse(raw);
  all.push(cs);
  const why = D.excluded(cs);
  const date = cs.info.dates[0];
  const g = groups[group(date)] || (groups[group(date)] = { used: 0, from: date, to: date, women: 0, left: {}, competitions: new Set() });
  if (why) { g.left[why] = (g.left[why] || 0) + 1; continue; }
  g.used++;
  if (D.cutShort(cs)) g.cutShort = (g.cutShort || 0) + 1; // the models learn from these, but they are not scored
  if (cs.info.gender === 'female') g.women++;
  if (date < g.from) g.from = date;
  if (date > g.to) g.to = date;
  g.competitions.add((cs.info.event && cs.info.event.name) || 'unnamed');
  // Two files are the same match if the same sides met on the same day and every total agrees.
  const score = cs.innings.filter((x) => !x.super_over).map((x) => x.overs.reduce((a, o) => a + o.deliveries.reduce((q, d) => q + d.runs.total, 0), 0)).join('-');
  const key = [date, cs.info.gender, cs.info.teams.slice().sort().join(' v '), score].join('|');
  byMatch.set(key, (byMatch.get(key) || []).concat(path.basename(f)));
}
const twins = [...byMatch.entries()].filter(([, f]) => f.length > 1);
check(!twins.length, `no match appears twice under different file names${twins.length ? `: ${twins.slice(0, 5).map(([k, f]) => `${k} in ${f.join(', ')}`).join('; ')}` : ''}`);
const total = Object.values(groups).reduce((a, g) => a + g.used, 0);
check(new Set([...byMatch.values()].flat()).size === total, `every match is in exactly one group (${total.toLocaleString('en-US')} matches, split by date)`);

// A match's scoring level is the average of its competition's season before. Was that season over by then?
const sums = all.map(Lv.summary).filter(Boolean);
const seasons = {};
for (const s of sums) (seasons[`${s.key}|${s.season}`] = seasons[`${s.key}|${s.season}`] || []).push(s);
const full = Lv.build(sums);
const average = (l) => l.reduce((a, s) => a + s.total, 0) / l.length;
let looked = 0;
let early = 0;
let moved = 0;
for (const cs of all) {
  if (D.excluded(cs)) continue;
  const c = Cs.competitionOf(cs);
  const by = full.competitions[c.key];
  const before = by ? Object.keys(by).map(Number).filter((s) => s < c.season).sort((a, b) => a - b).pop() : null;
  if (before == null) continue;
  looked++;
  const all0 = seasons[`${c.key}|${before}`];
  const past = all0.filter((s) => s.date < cs.info.dates[0]);
  if (past.length === all0.length) continue;
  early++; // international seasons can overlap by a few matches
  moved = Math.max(moved, Math.abs(average(all0) - average(past)));
}
check(early / looked < 0.01 && moved < 3, `scoring levels come from seasons already over: true of ${(looked - early).toLocaleString('en-US')} of ${looked.toLocaleString('en-US')} matches; for the other ${early}, leaving out the late ones would change the level by ${moved.toFixed(1)} runs at most`);

for (const cut of [2018, 2022]) {
  if (!fs.existsSync(lib(`outcomes-${cut}.json`))) { console.log(`--   models to ${cut} are not here; tools/make-outcomes.js --eval --cut ${cut} makes them`); continue; }
  const end = `${cut}-12-31`;
  const o = JSON.parse(fs.readFileSync(lib(`outcomes-${cut}.json`), 'utf8'));
  check(o.trainedTo <= end, `ball model to ${cut}: last match it was fitted on is ${o.trainedTo}`);
  const levels = JSON.parse(fs.readFileSync(lib(`levels-${cut}.json`), 'utf8'));
  const win = JSON.parse(fs.readFileSync(lib(`win-model-${cut}.json`), 'utf8'));
  for (const k of Object.keys(E.MODEL)) E.MODEL[k] = win[k]; // the edges were fitted on top of this one
  const again = Lv.build(sums, { until: end });
  const scrambled = Lv.build(sums.map((s) => (s.date <= end ? s : Object.assign({}, s, { total: 40 + ((s.total * 7919) % 200), won: s.won == null ? null : 1 - s.won }))), { until: end });
  const inOrder = (x) => (x && typeof x === 'object' ? Object.keys(x).sort().map((k) => [k, inOrder(x[k])]) : x);
  check(JSON.stringify(inOrder(levels)) === JSON.stringify(inOrder(again)), `scoring levels and chasing edges to ${cut} are what this data gives`);
  check(JSON.stringify([again.defaults, again.edges]) === JSON.stringify([scrambled.defaults, scrambled.edges]), 'and scrambling every later match changes none of the edges or fallback levels');
  check(win.fittedTo <= cut, `win formula to ${cut}: fitted on IPL seasons to ${win.fittedTo}`);
  const later = all.find((cs) => cs.info.dates[0] > end && !D.excluded(cs));
  const level = Cs.toFeed(later, { levels }).info.scoring;
  check(level > 60 && level < 260, `a later match still gets a level from the past (${later.info.teams.join(' v ')}, ${later.info.dates[0]}: ${level})`);
}

const out = { files: all.length, sha256: hash.digest('hex'), groups: Object.fromEntries(Object.entries(groups).map(([k, g]) => [k, Object.assign({}, g, { competitions: g.competitions.size })])), twins: twins.length, seasonsOverlapping: { matches: early, of: looked, mostRuns: +moved.toFixed(2) }, rules: 'Completed 20-over men\'s and women\'s T20s with a winner. Left out: no result, rain rule or awarded, tied, other lengths.' };
fs.writeFileSync(lib('manifest.json'), `${JSON.stringify(out, null, 1)}\n`);
console.log(JSON.stringify(out, null, 1));
if (problems.length) process.exit(1);
