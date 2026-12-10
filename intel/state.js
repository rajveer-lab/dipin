/* Match state for the forecasts: everything known after one ball, and nothing
   that came later. A replay has the whole match loaded, so this reads only
   balls 0 to idx and the scoreboard as it stood at that ball. It also holds
   what the forecasts and the backtest must agree on: how long a ball takes,
   and what counts as a moment worth seeing. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../engine.js'));
  else root.DipState = factory(root.DipEngine);
})(typeof self !== 'undefined' ? self : globalThis, function (E) {
  'use strict';

  /* ---------- time ----------
     Cricsheet has no clock times, so this is the same documented estimate the
     replays use: 0.6 minutes a ball, a bit more for extras, wickets and the
     change of ends. An over with no extras or wickets takes 4.1 minutes. */
  const PACE = { ball: 0.6, extra: 0.3, wicket: 1, over: 0.5, innings: 20 };
  const OVER_MIN = 6 * PACE.ball + PACE.over;
  // The change of ends still to come when an over or an innings has just
  // finished: the next ball waits for it. After an extra, the new over has begun.
  const endsToCome = (st) => (st.inningsOver || (st.legal > 0 && st.legal % 6 === 0 && !st.afterExtra) ? PACE.over : 0);

  // How this match is running against that estimate, from its last 30 balls.
  // Only when the feed's times are real; estimated times would measure themselves.
  function paceOf(match, idx) {
    if (!match.info.realClock) return 1;
    const B = match.balls;
    const inn = B[idx].inn;
    let from = idx;
    let est = 0;
    while (from > 0 && B[from - 1].inn === inn && idx - from < 30) {
      const d = B[from];
      est += (d.legal ? PACE.ball : PACE.extra) + (d.wicket ? PACE.wicket : 0);
      if (B[from - 1].over !== d.over) est += PACE.over;
      from--;
    }
    if (idx - from < 12) return 1;
    return Math.min(1.8, Math.max(0.6, (B[idx].t - B[from].t) / est));
  }

  /* ---------- moments worth seeing ----------
     One definition for the forecast, the miss-risk and the backtest.
       tense      tension at 70 or more
       swing      win chance moved by 20 points or more since the fan looked away
       wicket     a batter on 30 or more is out
       cluster    three wickets inside 15 deliveries
       lastover   the last over of the chase begins with the match alive
       milestone  a fifty or a hundred; the fan's favourites only, if they have any */
  const EVENTS = ['tense', 'swing', 'wicket', 'cluster', 'lastover', 'milestone'];
  const RULES = { tense: E.TENSE, swing: 0.2, setBatter: 30, clusterSpan: 14, alive: [0.08, 0.92] };

  function at(match, idx) {
    const B = match.balls;
    const d = B[idx];
    if (!d) throw new Error(`no ball ${idx} in this match`);
    const limits = d.limits || [match.innings[0].maxBalls, match.innings[1].maxBalls];
    const max = limits[d.inn - 1];
    const ended = !!match.result && idx === B.length - 1;
    const target = d.inn === 2 ? d.target : null;
    const bat = {};
    const line = (id) => bat[id] || (bat[id] = { id, runs: 0, balls: 0 });
    const wicketAt = []; // deliveries on which wickets fell this innings
    let i = idx;
    while (i > 0 && B[i - 1].inn === d.inn) i--;
    const start = i;
    for (; i <= idx; i++) {
      const b = B[i];
      const s = line(b.striker);
      line(b.nonStriker);
      s.runs += b.runs;
      if (b.legal || b.extra === 'nb') s.balls++;
      for (const w of [b.wicket].concat(b.alsoOut || [])) if (w && w.kind !== 'retired') wicketAt.push(i - idx);
    }
    const inningsOver = d.wkts >= 10 || d.legalBalls >= max || (d.inn === 1 && d.target != null);
    // The crease from this ball alone: a new batter is unknown until they face.
    const next = E.guessNext(d);
    const crease = [next.s, next.ns].map((id) => (id ? Object.assign({}, bat[id]) : { id: null, runs: 0, balls: 0 }));
    // The chasing side's lowest and highest chance so far, for comebacks.
    let low = 1;
    let high = 0;
    for (let k = 0; k <= idx; k++) { if (B[k].wp < low) low = B[k].wp; if (B[k].wp > high) high = B[k].wp; }
    const st = {
      idx, inn: d.inn, total: d.total, wkts: d.wkts, legal: d.legalBalls, limits,
      target: d.inn === 2 ? target : inningsOver ? d.target : null,
      over: ended, inningsOver: inningsOver || ended,
      ballsLeft: Math.max(0, max - d.legalBalls), afterExtra: !d.legal,
      crease, wicketAt: wicketAt.slice(-2), justOut: !!d.wicket,
      wp: d.wp, tension: d.tension, low, high,
      level: E.levelOf(match), edge: E.edgeOf(match), female: match.info.gender === 'female',
      importance: match.info.importance || 0,
      bat: match.innings[d.inn - 1].bat, first: match.first, chase: match.chase,
      t: d.t, pace: paceOf(match, idx), realClock: !!match.info.realClock, deliveries: idx - start + 1,
    };
    if (d.inn === 2) st.need = Math.max(0, target - d.total);
    const bad = problem(st);
    if (bad) st.invalid = bad;
    return st;
  }

  // Why a state cannot be forecast, or null.
  function problem(st) {
    const whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
    if (st.inn !== 1 && st.inn !== 2) return 'unknown innings';
    if (!whole(st.total, 0, 1000)) return 'no valid score';
    if (!whole(st.wkts, 0, 10)) return 'no valid wicket count';
    if (!Array.isArray(st.limits) || !st.limits.every((m) => whole(m, 1, E.BALLS))) return 'no valid innings length';
    if (!whole(st.legal, 0, st.limits[st.inn - 1])) return 'no valid ball count';
    if (st.inn === 2 && !whole(st.target, 1, 1001)) return 'a chase without a target';
    if (!(st.level > 40 && st.level < 400)) return 'no valid scoring level';
    return null;
  }

  /* What really happened on balls from+1 to `to`: each kind of moment with the
     ball it first came on. The backtest scores forecasts against this, and
     Catch me up says whether the advice held. */
  function happened(match, from, to, opts) {
    const B = match.balls;
    const fav = new Set((opts && opts.favourites) || []);
    const out = {};
    const hit = (kind, i) => { if (out[kind] == null) out[kind] = i; };
    const wp0 = from >= 0 ? B[from].wp : 0.5;
    let inn = 0;
    let bat = {};
    let falls = [];
    for (let i = 0; i <= to; i++) {
      const d = B[i];
      if (d.inn !== inn) { inn = d.inn; bat = {}; falls = []; }
      const before = bat[d.striker] || 0;
      bat[d.striker] = before + d.runs;
      const live = i > from;
      for (const w of [d.wicket].concat(d.alsoOut || [])) {
        if (!w || w.kind === 'retired') continue;
        falls.push(i);
        if (live && (bat[w.out] || 0) >= RULES.setBatter) hit('wicket', i);
        const third = falls[falls.length - 3];
        if (live && third != null && i - third <= RULES.clusterSpan) hit('cluster', i);
      }
      if (!live) continue;
      if (d.tension >= RULES.tense) hit('tense', i);
      if (Math.abs(d.wp - wp0) >= RULES.swing) hit('swing', i);
      for (const m of [50, 100]) if (before < m && bat[d.striker] >= m && (!fav.size || fav.has(d.striker))) hit('milestone', i);
      const limit = (d.limits || [E.BALLS, E.BALLS])[1];
      if (inn === 2 && d.legal && d.legalBalls === limit - 6 && d.wkts < 10 && d.total < d.target && d.wp > RULES.alive[0] && d.wp < RULES.alive[1]) hit('lastover', i);
    }
    return out;
  }

  return { PACE, OVER_MIN, EVENTS, RULES, endsToCome, at, problem, paceOf, happened };
});
