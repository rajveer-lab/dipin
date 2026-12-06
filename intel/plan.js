/* Attention planner: how to spend a limited number of minutes on the rest of
   the match.

   A sequential decision, over by over. Away, the fan can wait or be called
   back; watching, they can stay or go. Each over watched earns
     minutes x (joy, from intel/fan.js + a little for a big match - the cost of their time)
   and each call back costs something, more for fans who hate interruptions.
   The aim is the most expected reward within
     minutes watched <= budget,  call-backs <= limit,  visits no shorter than the minimum.

   Solved by dynamic programming backwards over the remaining overs. What the
   next over will be like given this one (how tense it starts, whether a
   favourite is batting) is read off the simulated runs of this very match.
   Waiting is therefore worth what the fan can still do later with the minutes
   saved, not just what later overs average. It is solved again as the match
   moves, so a collapse or a runaway chase changes the plan. Nothing exotic:
   receding-horizon stochastic dynamic programming on a small grid. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./state.js'), require('./simulate.js'), require('./forecast.js'), require('./fan.js'));
  else root.DipPlan = factory(root.DipState, root.DipSim, root.DipForecast, root.DipFan);
})(typeof self !== 'undefined' ? self : globalThis, function (St, Sim, Fc, Fan) {
  'use strict';

  const SLOTS = Sim.SLOTS;
  const EDGES = [15, 30, 40, 50, 60, 70, 80]; // how tense an over starts
  const XT = EDGES.length + 1;
  const tensionBin = (t) => { let i = 0; while (i < EDGES.length && t >= EDGES[i]) i++; return i; };
  const COST = { minute: 0.05, importance: 0.04, ping: [1.6, 0.3], prior: 4 };
  const pingCost = (patience) => COST.ping[0] + (COST.ping[1] - COST.ping[0]) * patience;
  const GRID = 20;

  // edge and reserve were chosen on 2023 matches (tools/backtest.js --tune, tools/lib/tuned.json).
  const DEFAULTS = { budget: 30, minSession: 4, pings: 4, watching: false, patience: 0.5, delay: 1, reserve: 1, edge: { start: 0.3, leave: 1 } };

  /* A chain over the remaining overs, from the simulated runs: in over s,
     starting in condition x, the mean reward and minutes, and where x goes. */
  function chainFrom(bundle, fan) {
    const S = bundle.slot;
    const N = bundle.runs;
    const fav = fan.players.length > 0;
    const X = fav ? XT * 2 : XT;
    const { value, joy, wFinale } = Fan.overValues(bundle, fan);
    const imp = (bundle.state.importance || 0) * COST.importance;
    const bin = (k) => tensionBin(S.open[k]) + (fav && S.favourite[k] ? XT : 0);
    const size = SLOTS * X;
    const n = new Float64Array(size);
    const reward = new Float64Array(size);
    const minutes = new Float64Array(size);
    const val = new Float64Array(size);
    const bonus = new Float64Array(size); // for seeing the last ball, where the match ends in this over
    const go = new Float64Array(size * (X + 1));   // to the next over; the extra column is "match over"
    const jump = new Float64Array(size * (X + 1)); // from a first innings bowled out early, straight to the chase
    const path = new Int8Array(N * SLOTS).fill(-1);
    for (let i = 0; i < N; i++) for (let s = S.from; s < SLOTS; s++) {
      const k = i * SLOTS + s;
      if (!S.n[k]) continue;
      const x = bin(k);
      path[k] = x;
      const c = s * X + x;
      const v = value[k];
      n[c]++;
      minutes[c] += S.minutes[k];
      reward[c] += S.minutes[k] * (joy[k] + imp - COST.minute);
      val[c] += v;
      if (bundle.lastSlot[i] === s) bonus[c] += Fan.ending(S.finale[k], wFinale);
      if (s + 1 < SLOTS && S.n[k + 1]) go[c * (X + 1) + bin(k + 1)]++;
      else if (s < 19 && S.n[i * SLOTS + 20]) jump[c * (X + 1) + bin(i * SLOTS + 20)]++;
      else go[c * (X + 1) + X]++;
    }
    return smooth({ X, fav, from: S.from, n, reward, minutes, val, bonus, go, jump, path, runs: N, joy });
  }

  // Thin conditions lean on their over's average, so three runs can't steer the plan.
  function smooth(ch) {
    const { X } = ch;
    for (let s = 0; s < SLOTS; s++) {
      let tn = 0, tr = 0, tm = 0, tv = 0, tb = 0;
      const tg = new Float64Array(X + 1);
      const tj = new Float64Array(X + 1);
      for (let x = 0; x < X; x++) {
        const c = s * X + x;
        tn += ch.n[c]; tr += ch.reward[c]; tm += ch.minutes[c]; tv += ch.val[c]; tb += ch.bonus[c];
        for (let y = 0; y <= X; y++) { tg[y] += ch.go[c * (X + 1) + y]; tj[y] += ch.jump[c * (X + 1) + y]; }
      }
      if (!tn) continue;
      for (let x = 0; x < X; x++) {
        const c = s * X + x;
        const d = ch.n[c] + COST.prior;
        ch.reward[c] = (ch.reward[c] + (COST.prior * tr) / tn) / d;
        ch.minutes[c] = (ch.minutes[c] + (COST.prior * tm) / tn) / d;
        ch.val[c] = (ch.val[c] + (COST.prior * tv) / tn) / d;
        ch.bonus[c] = (ch.bonus[c] + (COST.prior * tb) / tn) / d;
        for (let y = 0; y <= X; y++) {
          const j = c * (X + 1) + y;
          ch.go[j] = (ch.go[j] + (COST.prior * tg[y]) / tn) / d;
          ch.jump[j] = (ch.jump[j] + (COST.prior * tj[y]) / tn) / d;
        }
      }
    }
    return ch;
  }

  // Backwards through the overs. Returns the two choices' values in any situation.
  function solve(chain, o) {
    const { X, from } = chain;
    const G = GRID;
    const budget = Math.max(0, o.budget);
    const unit = budget / G || 1;
    const Kp = Math.max(0, Math.min(6, Math.floor(o.pings)));
    const commit = Math.max(0, Math.ceil(o.minSession / St.OVER_MIN - 0.25) - 1); // overs still owed after the first
    const W = 2 + commit; // 0 away, 1 watching and free to go, 2.. watching with overs owed
    const ping = pingCost(o.patience);
    const dim = (G + 1) * (Kp + 1) * W;
    const V = new Float64Array((SLOTS + 1) * X * dim);
    const ix = (s, x, g, k, w) => (s * X + x) * dim + (g * (Kp + 1) + k) * W + w;
    const ev = new Float64Array(dim);
    const Qa = new Float64Array(SLOTS * X * dim); // value of watching this over
    const Qb = new Float64Array(SLOTS * X * dim); // value of not watching it
    const after = (g, k, w) => { // expected value onwards, with minutes left between grid points
      if (g <= 0) return ev[k * W + w];
      const a = Math.floor(g);
      const f = g - a;
      const hi = a + 1 > G ? G : a + 1;
      return ev[(a * (Kp + 1) + k) * W + w] * (1 - f) + (f ? ev[(hi * (Kp + 1) + k) * W + w] * f : 0);
    };
    for (let s = SLOTS - 1; s >= from; s--) for (let x = 0; x < X; x++) {
      const c = s * X + x;
      if (!chain.minutes[c]) continue;
      ev.fill(0);
      for (let y = 0; y < X; y++) for (const [to, p] of [[s + 1, chain.go[c * (X + 1) + y]], [20, chain.jump[c * (X + 1) + y]]]) {
        if (!p) continue;
        const src = ix(to, y, 0, 0, 0);
        for (let j = 0; j < dim; j++) ev[j] += p * V[src + j];
      }
      const m = chain.minutes[c] * o.reserve;
      const r = chain.reward[c];
      const end = chain.bonus[c];
      const late = Math.max(0.2, 1 - o.delay / m); // someone called back misses the start of the over
      for (let g = 0; g <= G; g++) for (let w = 0; w < W; w++) {
        const have = g * unit;
        const use = w === 0 ? m * late : m;
        const part = (have >= use ? 1 : have / use) * (w === 0 ? late : 1);
        const rest = have >= use ? (have - use) / unit : 0;
        // Overs vary in length: with exactly the average time left, there is only
        // an even chance of still being there for the last ball.
        const last = end ? end * Math.min(1, Math.max(0, (have / use - 0.8) / 0.4)) : 0;
        for (let k = 0; k <= Kp; k++) {
          const i = ix(s, x, g, k, w);
          const can = g > 0 && (w > 0 || k > 0);
          const nk = w > 0 ? k : k - 1;
          const nw = w === 0 ? (commit ? 1 + commit : 1) : w > 1 ? w - 1 : 1;
          const watch = can ? (w === 0 ? -ping : 0) + part * r + last + after(rest, nk, rest > 0 ? nw : 0) : -Infinity;
          const skip = after(g, k, 0);
          Qa[i] = watch;
          Qb[i] = skip;
          V[i] = w > 1 && can ? watch : Math.max(watch, skip);
        }
      }
    }
    return { Qa, Qb, ix, unit, G, Kp, W, commit, ping };
  }

  /* opts: budget (minutes left), minSession, pings (call-backs left), watching,
     patience, delay (minutes to turn up after a ping), reserve (slack on each
     over's length, 1 for none), edge (how much better a switch must be, so it doesn't dither),
     brief (just the decision, without the plan to show). chain0: a ready-made
     chain to use instead of the one from these runs. */
  function decide(bundle, fan, opts, chain0) {
    const o = Object.assign({}, DEFAULTS, opts);
    const st = bundle.state;
    const base = { idx: st.idx, budget: o.budget, pingsLeft: o.pings, watching: o.watching };
    if (bundle.empty || st.over) return Object.assign(base, { action: 'WAIT', why: 'over', windows: [] });
    if (o.budget <= 0) return Object.assign(base, { action: 'WAIT', why: 'budget', windows: [] });
    const chain = chain0 || chainFrom(bundle, fan);
    const q = solve(chain, o);
    const s0 = chain.from;
    const x0 = tensionBin(st.inningsOver && st.inn === 1 ? openNext(bundle) : st.tension) + (chain.fav && bundle.slot.favourite[s0] ? XT : 0);
    const at = q.ix(s0, x0, q.G, q.Kp, o.watching ? 1 : 0);
    const watch = q.Qa[at];
    const skip = q.Qb[at];
    const adv = watch - skip;
    let action;
    let why = 'value';
    if (o.watching) action = adv > -o.edge.leave ? 'WATCH_NOW' : 'WAIT';
    else if (o.pings <= 0) { action = 'WAIT'; why = 'pings'; }
    else action = adv > o.edge.start ? 'NOTIFY_AND_RETURN' : 'WAIT';
    const out = Object.assign(base, { action, why, advantage: adv, values: { watch, skip }, pingCost: q.ping });
    return o.brief ? out : Object.assign(out, rollout(bundle, chain, q, o, action !== 'WAIT'));
  }
  const openNext = (bundle) => bundle.slot.open[20];

  /* Follow the plan through the simulated futures, to say in plain terms when
     it expects the fan to watch. */
  function rollout(bundle, chain, q, o, startNow) {
    const N = Math.min(bundle.runs, 400);
    const on = new Float64Array(SLOTS);
    const mins = new Float64Array(SLOTS);
    const first = new Float64Array(SLOTS);
    let total = 0;
    let visits = 0;
    let gain = 0;
    let now = 0;
    let none = 0;
    for (let i = 0; i < N; i++) {
      let g = o.budget;
      let k = q.Kp;
      let w = o.watching ? 1 : 0;
      let began = false;
      let inFirst = startNow;
      for (let s = chain.from; s < SLOTS && g > 0.5; s++) {
        const c = i * SLOTS + s;
        const x = chain.path[c];
        if (x < 0) { if (s < 20) continue; break; }
        const gi = Math.max(0, Math.min(q.G, Math.round(g / q.unit)));
        const at = q.ix(s, x, gi, k, w);
        const watch = s === chain.from ? startNow : w > 1 || q.Qa[at] - q.Qb[at] > (w ? -o.edge.leave : o.edge.start);
        if (!watch) { w = 0; inFirst = false; continue; }
        if (w === 0) { if (k <= 0) continue; k--; visits++; gain -= q.ping; }
        const m = Math.min(g, bundle.slot.minutes[c]);
        g -= m;
        total += m;
        gain += m * (chain.joy[c] - COST.minute);
        on[s]++; mins[s] += m;
        if (!began) { first[s]++; began = true; }
        if (inFirst) now += m;
        w = w === 0 ? (q.commit ? 1 + q.commit : 1) : w > 1 ? w - 1 : 1;
      }
      if (!began) none++;
    }
    // Overs watched in a fair share of futures, joined into windows.
    const windows = [];
    let cur = null;
    for (let s = chain.from; s < SLOTS; s++) {
      const p = on[s] / N;
      if (p >= 0.3) {
        if (cur && s === cur.to.slot + 1 && !(s === 20)) { cur.to = Fc.place(s); cur.minutes += mins[s] / N; cur.chance = Math.max(cur.chance, p); }
        else windows.push((cur = { from: Fc.place(s), to: Fc.place(s), minutes: mins[s] / N, chance: p }));
      } else cur = null;
    }
    let likelyStart = -1;
    for (let s = chain.from; s < SLOTS; s++) if (likelyStart < 0 || first[s] > first[likelyStart]) likelyStart = s;
    return {
      windows, session: startNow ? now / N : null,
      next: startNow ? null : likelyStart >= 0 && first[likelyStart] > 0 ? Object.assign(Fc.place(likelyStart), { chance: first[likelyStart] / N }) : null,
      expected: { minutes: total / N, visits: visits / N, gain: gain / N, unused: none / N },
      byOver: Array.from(on, (v, s) => ({ slot: s, watch: v / N })).slice(chain.from),
    };
  }

  return { decide, chainFrom, smooth, solve, rollout, tensionBin, pingCost, EDGES, XT, COST, DEFAULTS };
});
