/* What this fan enjoys, and how much of it is on.

   Two scores that never mix:
     tension          how close and how late the match is, the same for everyone
     viewing value    how much this fan would enjoy the cricket ahead

   Viewing value weighs nine ingredients, each scaled 0 to 1 so none can
   swamp the rest, and joins them as
     value = 1 - product over ingredients of (1 - weight x amount)
   One thing you love is enough for a high score, and things you don't care
   about (weight 0) change nothing.

   The weights start from a profile and may be nudged by feedback. Each nudge
   is small, the total drift is capped, and until there have been enough of
   them the app says it is still learning rather than claiming to know you. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./simulate.js'));
  else root.DipFan = factory(root.DipSim);
})(typeof self !== 'undefined' ? self : globalThis, function (Sim) {
  'use strict';

  const PARTS = ['competitive', 'boundaries', 'wickets', 'milestones', 'player', 'team', 'swings', 'comebacks', 'finale'];
  const LABEL = {
    competitive: 'A close contest', boundaries: 'Fours and sixes', wickets: 'Wickets', milestones: 'Fifties and hundreds',
    player: 'Your favourite player', team: 'Your team batting', swings: 'Momentum swings', comebacks: 'Comebacks', finale: 'A close finish',
  };
  const P = (competitive, boundaries, wickets, milestones, player, team, swings, comebacks, finale) => ({ competitive, boundaries, wickets, milestones, player, team, swings, comebacks, finale });
  // patience: how happy the fan is to be interrupted, 0 to 1
  const PROFILES = {
    casual: { label: 'Casual viewer', hint: 'A bit of everything, as long as it matters', weights: P(0.8, 0.3, 0.25, 0.2, 0.5, 0.15, 0.35, 0.4, 0.8), patience: 0.5 },
    closefinish: { label: 'Close-finish fan', hint: 'Only tight games and last overs', weights: P(0.95, 0.05, 0.1, 0.05, 0.2, 0.05, 0.45, 0.5, 1), patience: 0.5 },
    batting: { label: 'Batting enthusiast', hint: 'Big hitting, fifties and hundreds', weights: P(0.5, 0.85, 0.05, 0.7, 0.5, 0.1, 0.3, 0.3, 0.6), patience: 0.6 },
    bowling: { label: 'Bowling enthusiast', hint: 'Wickets, collapses, tight overs', weights: P(0.5, 0.05, 0.9, 0.05, 0.4, 0.05, 0.5, 0.4, 0.6), patience: 0.6 },
    player: { label: 'Favourite-player follower', hint: 'There for one or two names', weights: P(0.35, 0.15, 0.1, 0.35, 0.95, 0.1, 0.2, 0.2, 0.5), patience: 0.6 },
    loyalist: { label: 'Team loyalist', hint: 'Your side, win or lose', weights: P(0.7, 0.3, 0.3, 0.3, 0.6, 0.4, 0.5, 0.6, 0.85), patience: 0.7 },
    quiet: { label: 'Low-interruption viewer', hint: 'Ping me only if I would be sorry to miss it', weights: P(0.85, 0.1, 0.1, 0.1, 0.4, 0.1, 0.35, 0.4, 0.95), patience: 0.15 },
    custom: { label: 'My own mix', hint: 'Set every weight yourself', weights: P(0.8, 0.3, 0.25, 0.2, 0.5, 0.15, 0.35, 0.4, 0.8), patience: 0.5 },
  };
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  // ---------- the fan ----------
  function create(profile) {
    const id = PROFILES[profile] ? profile : 'casual';
    return { profile: id, base: Object.assign({}, PROFILES[id].weights), patience: PROFILES[id].patience, players: [], team: null, learn: true, drift: {}, seen: 0, signals: {} };
  }
  // Saved fans come back through here, so a bad or old save cannot break the app.
  function revive(saved) {
    const f = create(saved && saved.profile);
    if (!saved || typeof saved !== 'object') return f;
    for (const p of PARTS) {
      if (saved.base && Number.isFinite(saved.base[p])) f.base[p] = clamp(saved.base[p], 0, 1);
      if (saved.drift && Number.isFinite(saved.drift[p])) f.drift[p] = clamp(saved.drift[p], -DRIFT, DRIFT);
    }
    if (Number.isFinite(saved.patience)) f.patience = clamp(saved.patience, 0, 1);
    if (Array.isArray(saved.players)) f.players = saved.players.filter((x) => typeof x === 'string').slice(0, 8);
    if (typeof saved.team === 'string') f.team = saved.team;
    if (saved.learn === false) f.learn = false;
    if (Number.isFinite(saved.seen)) f.seen = Math.max(0, Math.floor(saved.seen));
    if (saved.signals && typeof saved.signals === 'object') for (const k of Object.keys(SIGNAL)) if (Number.isFinite(saved.signals[k])) f.signals[k] = saved.signals[k];
    return f;
  }
  function weights(fan) {
    const w = {};
    for (const p of PARTS) w[p] = clamp(fan.base[p] + (fan.learn ? fan.drift[p] || 0 : 0), 0, 1);
    return w;
  }
  function useProfile(fan, id) {
    const f = create(id);
    return Object.assign(f, { players: fan.players, team: fan.team, learn: fan.learn });
  }
  // The fan said so: that beats anything learnt about the same thing.
  function setWeight(fan, part, value) {
    fan.profile = 'custom';
    fan.base[part] = clamp(value, 0, 1);
    delete fan.drift[part];
    return fan;
  }

  /* Which kinds of moment this fan would be sorry to miss (intel/state.js). A
     tense phase, a big swing and a live last over count for everyone; wickets
     and landmarks only for fans who care about them, or about the player. */
  function moments(fan) {
    const w = weights(fan);
    const out = ['tense', 'swing', 'lastover'];
    if (w.wickets >= 0.2) out.push('wicket', 'cluster');
    if (w.milestones >= 0.3 || fan.players.length) out.push('milestone');
    return out;
  }

  // ---------- learning from what the fan does ----------
  const DRIFT = 0.3;      // learning can never move a weight further than this
  const ENOUGH = 5;       // clear signals needed before claiming to have learnt anything
  // Ignoring a ping says little (the phone was in a bag), so it barely counts.
  const SIGNAL = { opened: 0.06, returned: 0.03, interesting: 0.16, dismissed: -0.05, unnecessary: -0.16, ignored: -0.012 };
  const CLEAR = ['opened', 'interesting', 'dismissed', 'unnecessary'];
  /* parts: how much each ingredient had to do with the ping, 0 to 1. A weight
     moves part of the way towards 1 (liked) or 0 (not), in proportion. */
  function feedback(fan, signal, parts) {
    if (!(signal in SIGNAL)) throw new Error(`unknown feedback: ${signal}`);
    fan.signals[signal] = (fan.signals[signal] || 0) + 1;
    if (!fan.learn) return fan;
    if (CLEAR.includes(signal)) fan.seen++;
    const top = Math.max(1e-9, ...PARTS.map((p) => (parts && parts[p]) || 0));
    const w = weights(fan);
    for (const p of PARTS) {
      const share = ((parts && parts[p]) || 0) / top;
      if (!share) continue;
      const room = SIGNAL[signal] > 0 ? 1 - w[p] : w[p];
      fan.drift[p] = clamp((fan.drift[p] || 0) + SIGNAL[signal] * share * room, -DRIFT, DRIFT);
    }
    return fan;
  }
  function reset(fan) { fan.drift = {}; fan.seen = 0; fan.signals = {}; return fan; }
  // What can honestly be said about the learning so far.
  function learnt(fan) {
    if (!fan.learn) return { on: false, enough: false, seen: fan.seen, changes: [] };
    const changes = PARTS.filter((p) => Math.abs(fan.drift[p] || 0) >= 0.04).map((p) => ({ part: p, label: LABEL[p], by: fan.drift[p] })).sort((a, b) => Math.abs(b.by) - Math.abs(a.by));
    return { on: true, enough: fan.seen >= ENOUGH, seen: fan.seen, need: ENOUGH, changes };
  }

  // ---------- viewing value ----------
  // The ingredients in one over of one simulated (or real) match, 0 to 1 each.
  function amounts(x, a) {
    const per = x.n ? 6 / x.n : 0; // a part-over counts at its own rate
    a[0] = x.n ? x.tension / x.n / 100 : 0;
    a[1] = Math.min(1, (x.boundaries * per) / 4);
    a[2] = Math.min(1, (x.wickets * per) / 2);
    a[3] = x.milestone ? 1 : 0;
    a[4] = x.favourite ? 1 : 0;
    a[5] = x.teamBats ? 1 : 0;
    a[6] = Math.min(1, x.swing / 0.25);
    a[7] = x.comeback ? 1 : 0;
    a[8] = x.finale;
    return a;
  }
  function join(w, a, skip) {
    let keep = 1;
    for (let j = 0; j < PARTS.length; j++) if (j !== skip) keep *= 1 - w[j] * a[j];
    return 1 - keep;
  }
  const vector = (w) => PARTS.map((p) => w[p]);
  /* What a minute of cricket is worth to the planner. Squared, so one gripping
     over beats two half-decent ones; and up to double in a close finish for
     fans who love one. Seeing the last ball of a close match is worth something
     in itself on top: sitting through a chase and being cut off before the end
     is the worst way to spend the time. */
  const joy = (value, finale, wFinale) => value * value * (1 + wFinale * finale);
  const ENDING = 8; // in minutes of perfect cricket; at 2.5, plans for 2023 ran out of time before nearly half the close finishes
  const ending = (finale, wFinale) => ENDING * wFinale * finale;

  // Viewing value and joy of every remaining over in every run: the planner's raw material.
  function overValues(bundle, fan) {
    const S = bundle.slot;
    const N = bundle.runs;
    const w = vector(weights(fan));
    if (!fan.players.length) w[4] = 0;
    const st = bundle.state;
    const bats = [fan.team === st.first, fan.team === st.chase];
    if (!fan.team) w[5] = 0;
    const value = new Float32Array(N * Sim.SLOTS);
    const worth = new Float32Array(N * Sim.SLOTS);
    const a = new Float64Array(PARTS.length);
    const x = {};
    for (let i = 0; i < N; i++) for (let s = S.from; s < Sim.SLOTS; s++) {
      const k = i * Sim.SLOTS + s;
      if (!S.n[k]) continue;
      x.n = S.n[k]; x.tension = S.tension[k]; x.boundaries = S.boundaries[k]; x.wickets = S.wickets[k]; x.milestone = S.milestone[k];
      x.favourite = S.favourite[k]; x.teamBats = bats[s < 20 ? 0 : 1]; x.swing = S.swing[k]; x.comeback = S.comeback[k]; x.finale = S.finale[k];
      value[k] = join(w, amounts(x, a), -1);
      worth[k] = joy(value[k], x.finale, w[8]);
    }
    return { value, joy: worth, wFinale: w[8] };
  }

  /* Viewing value of the next couple of overs, 0 to 100, and what it is made
     of: each ingredient's share is how far the score would drop without it. */
  function valueNow(bundle, fan, ahead = 2) {
    if (bundle.empty) return { value: 0, parts: {}, reasons: [] };
    const S = bundle.slot;
    const N = bundle.runs;
    const w = vector(weights(fan));
    if (!fan.players.length) w[4] = 0;
    if (!fan.team) w[5] = 0;
    const st = bundle.state;
    const bats = [fan.team === st.first, fan.team === st.chase];
    const a = new Float64Array(PARTS.length);
    const sum = new Float64Array(PARTS.length + 1);
    let mins = 0;
    const x = {};
    for (let i = 0; i < N; i++) for (let s = S.from; s < Math.min(Sim.SLOTS, S.from + ahead); s++) {
      const k = i * Sim.SLOTS + s;
      if (!S.n[k]) continue;
      x.n = S.n[k]; x.tension = S.tension[k]; x.boundaries = S.boundaries[k]; x.wickets = S.wickets[k]; x.milestone = S.milestone[k];
      x.favourite = S.favourite[k]; x.teamBats = bats[s < 20 ? 0 : 1]; x.swing = S.swing[k]; x.comeback = S.comeback[k]; x.finale = S.finale[k];
      amounts(x, a);
      const m = S.minutes[k];
      mins += m;
      const full = join(w, a, -1);
      sum[PARTS.length] += m * full;
      for (let j = 0; j < PARTS.length; j++) if (w[j] && a[j]) sum[j] += m * (full - join(w, a, j));
    }
    if (!mins) return { value: 0, parts: {}, reasons: [] };
    const parts = {};
    PARTS.forEach((p, j) => { parts[p] = sum[j] / mins; });
    const reasons = PARTS.filter((p) => parts[p] > 0.015).sort((p, q) => parts[q] - parts[p]).map((p) => ({ part: p, label: LABEL[p], share: parts[p] }));
    return { value: Math.round((100 * sum[PARTS.length]) / mins), parts, reasons };
  }

  return { PARTS, LABEL, PROFILES, SIGNAL, DRIFT, ENOUGH, create, revive, weights, useProfile, setWeight, moments, feedback, reset, learnt, amounts, join, vector, joy, ending, overValues, valueNow };
});
