// Reads Cricsheet folders for training and backtesting, split by date:
//   train  matches up to 31 December 2022    everything is fitted here
//   val    2023                              thresholds are chosen here
//   test   2024 onwards                      scored once, never tuned on
const fs = require('fs');
const path = require('path');
const E = require('../../engine.js');
const Cs = require('../../adapters/cricsheet.js');

const SPLIT = { trainTo: '2022-12-31', valTo: '2023-12-31' };
const splitOf = (date) => (date <= SPLIT.trainTo ? 'train' : date <= SPLIT.valTo ? 'val' : 'test');

// Every folder of match files under a root such as C:/dev/cricsheet, or the folders given.
function folders(args) {
  const out = [];
  for (const a of args) {
    const has = fs.readdirSync(a).some((f) => f.endsWith('.json'));
    if (has) out.push(a);
    else for (const d of fs.readdirSync(a)) { const p = path.join(a, d); if (fs.statSync(p).isDirectory() && fs.readdirSync(p).some((f) => f.endsWith('.json'))) out.push(p); }
  }
  return out;
}
function files(args) {
  const seen = new Set();
  const out = [];
  for (const dir of folders(args)) for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.json') || seen.has(f)) continue; // the same match in two archives counts once
    seen.add(f);
    out.push(path.join(dir, f));
  }
  return out;
}
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

// Why a match is left out of training and evaluation, or null if it is used.
function excluded(cs) {
  const i = cs.info;
  const o = i.outcome || {};
  if (i.match_type !== 'T20') return 'not a T20';
  if (i.overs !== 20) return 'not 20 overs a side';
  if (o.result === 'no result') return 'no result';
  if (o.method) return 'rain rule or awarded';
  const reg = cs.innings.filter((x) => !x.super_over && x.overs);
  if (reg.length < 2) return 'one innings only';
  if (o.result === 'tie') return 'tied';
  if (!o.winner) return 'no winner recorded';
  return null;
}

// The whole match through the engine, ball by ball. `on` sees each ball as it
// lands, when the engine knows nothing later.
function play(cs, levels, on) {
  const feed = Cs.toFeed(cs, { levels });
  const m = E.createMatch(feed.info);
  for (const item of feed.items) {
    const before = m.balls.length;
    E.push(m, item);
    if (on && m.balls.length > before) on(m, m.balls.length - 1);
  }
  return m;
}

module.exports = { SPLIT, splitOf, folders, files, read, excluded, play };
