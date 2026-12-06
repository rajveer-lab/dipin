// How high each competition scores, season by season, and how much harder or
// easier chasing is there. Used by tools/make-levels.js for the app, and by
// the backtest with a cut-off date so nothing from its test matches leaks in.
const E = require('../../engine.js');
const Cs = require('../../adapters/cricsheet.js');

// What the table needs from one match file, or null if its first innings did
// not run its course.
function summary(cs) {
  const i = cs.info;
  const o = i.outcome || {};
  if (i.match_type !== 'T20' || i.overs !== 20 || o.method || o.result === 'no result') return null;
  const reg = cs.innings.filter((x) => !x.super_over && x.overs);
  if (reg.length < 2) return null;
  const c = Cs.competitionOf(cs);
  const total = reg[0].overs.reduce((a, ov) => a + ov.deliveries.reduce((x, d) => x + d.runs.total, 0), 0);
  return { key: c.key, season: c.season, date: i.dates[0], total, won: o.winner ? (o.winner === reg[1].team ? 1 : 0) : null, states: statesOf(reg[1]) };
}
// Score, wickets and balls before each ball of an innings.
function statesOf(inn) {
  const out = [];
  let r = 0;
  let w = 0;
  let legal = 0;
  for (const ov of inn.overs) {
    let inOver = 0;
    for (const d of ov.deliveries) {
      out.push({ r, w, legal });
      r += d.runs.total;
      w += (d.wickets || []).filter((x) => !/retired hurt|retired not out/.test(x.kind)).length;
      if (!(d.extras && (d.extras.wides || d.extras.noballs))) inOver++;
      legal = ov.over * 6 + Math.min(6, inOver);
    }
  }
  return out;
}
// The shift in log-odds that best fits these chases, each match counting
// once, pulled towards none so a handful of matches cannot swing it.
function fitEdge(rows, prior = 0.4) {
  const sig = (x) => 1 / (1 + Math.exp(-x));
  let d = 0;
  for (let it = 0; it < 20; it++) {
    let g = -d / (prior * prior);
    let h = 1 / (prior * prior);
    for (const s of rows) {
      const p = sig(Math.log(s.p / (1 - s.p)) + d);
      g += s.w * (s.y - p);
      h += s.w * p * (1 - p);
    }
    d += g / h;
  }
  return d;
}
const median = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };

/* Builds the table. With { until }, the chasing edges and the fallback levels
   come only from matches up to that date. Season averages are kept for every
   season, because a match only ever looks up the season before its own. */
function build(list, opts) {
  const until = (opts && opts.until) || '9999';
  const sums = {};
  const chases = {};
  for (const s of list) {
    const by = sums[s.key] || (sums[s.key] = {});
    const q = by[s.season] || (by[s.season] = { n: 0, t: 0, last: '' });
    q.n++; q.t += s.total;
    if (s.date > q.last) q.last = s.date;
    if (s.won != null && s.date <= until) (chases[s.key] = chases[s.key] || []).push(s);
  }
  const competitions = {};
  const latest = { male: [], female: [] };
  for (const [key, seasons] of Object.entries(sums).sort()) {
    const kept = Object.entries(seasons).filter(([, s]) => s.n >= 8); // seasons with too few matches say little
    if (!kept.length) continue;
    competitions[key] = Object.fromEntries(kept.map(([season, s]) => [season, Math.round(s.t / s.n)]));
    const [name, gender] = key.split('|');
    const past = kept.filter(([, s]) => s.last <= until);
    if (past.length && name !== 'T20I associates') { const [, q] = past[past.length - 1]; latest[gender].push(Math.round(q.t / q.n)); }
  }
  // For a competition not in the table: the middle of the latest levels.
  const defaults = { male: median(latest.male), female: median(latest.female) };
  // Each chase is scored with the level a live app would have had (the season
  // before; in a competition's first season, its own).
  const edges = {};
  for (const [key, matches] of Object.entries(chases)) {
    const by = competitions[key];
    if (!by) continue;
    const seasons = Object.keys(by).map(Number);
    const rows = [];
    for (const m of matches) {
      const prev = seasons.filter((s) => s < m.season).pop();
      const L = by[prev != null ? prev : seasons.find((s) => s >= m.season)];
      if (!L) continue;
      const target = m.total + 1;
      const st = m.states.filter((x) => x.w < 10 && x.legal < 120 && x.r < target);
      for (const x of st) rows.push({ y: m.won, w: 1 / st.length, p: Math.min(1 - 1e-6, Math.max(1e-6, E.chaseWinChance(2, x.r, x.w, x.legal, target, L))) });
    }
    edges[key] = +fitEdge(rows).toFixed(2);
  }
  return { defaults, competitions, edges };
}

module.exports = { summary, statesOf, fitEdge, build };
