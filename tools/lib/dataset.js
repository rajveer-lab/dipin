// Reads Cricsheet folders for training and backtesting, split by date:
//   train  matches up to 31 December 2022    everything is fitted here
//   val    2023                              thresholds are chosen here
//   test   2024 onwards                      scored, never tuned on (backtest.js says how often)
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

/* Rain that takes the same overs off both sides before they start needs no rain
   rule, and the file still says 20 overs. What gives it away is the target or,
   with none given, a first innings that stopped early with wickets in hand. */
function cutShort(cs) {
  const [a, b] = cs.innings.filter((x) => !x.super_over && x.overs);
  if (!a || !b) return false;
  if (b.target && b.target.overs != null) return Number(b.target.overs) < cs.info.overs;
  const balls = a.overs.flatMap((o) => o.deliveries);
  const legal = balls.filter((d) => !(d.extras && (d.extras.wides || d.extras.noballs))).length;
  const out = balls.reduce((n, d) => n + (d.wickets || []).length, 0);
  return legal < 6 * (cs.info.overs - 1) && out < 9;
}
// Why a match is left out of training, or null if it is used.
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

/* Why a match is not tuned on or scored. The rivals go by the over and turn up
   late for a short match, or never, and "with 4 balls to spare" is counted from
   120, so scoring one would flatter Dip In. The models still learn from them:
   fitted without, they did very slightly worse on 2023 (docs/RESULTS.md). */
const unscored = (cs) => excluded(cs) || (cutShort(cs) ? 'cut short, the same for both sides' : null);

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

module.exports = { SPLIT, splitOf, folders, files, read, cutShort, excluded, unscored, play };
