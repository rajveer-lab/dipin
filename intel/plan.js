/* Attention planner: how to spend a limited number of minutes on the rest of
   the match.

   A sequential decision, over by over. Away, the fan can wait or be called
   back; watching, they can stay or go. Each over watched earns
     minutes x (joy, from intel/fan.js + a little for a big match - the cost of their time)
   and each call back costs something, more for fans who hate interruptions.
   The aim is the most expected reward within the rules in intel/session.js:
     minutes watched <= budget,  call-backs <= limit,  visits no shorter than the minimum.

   Solved by dynamic programming backwards over the remaining overs. What the
   next over will be like given this one (how tense it starts, whether a
   favourite is batting) is read off the simulated runs of this very match.
   Waiting is therefore worth what the fan can still do later with the minutes
   saved, not just what later overs average. It is solved again as the match
   moves, so a collapse or a runaway chase changes the plan. Nothing exotic:
   receding-horizon stochastic dynamic programming on a small grid.

   It is the best plan for that grid, not for real life: overs are watched or
   skipped whole (so the last few balls of one look almost free), an over's condition is one of a few bins, and minutes left
   are read between grid points. tests/planner.test.js measures it against an
   exhaustive search. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./state.js'), require('./simulate.js'), require('./forecast.js'), require('./risk.js'), require('./fan.js'), require('./session.js'));
  else root.DipPlan = factory(root.DipState, root.DipSim, root.DipForecast, root.DipRisk, root.DipFan, root.DipSession);
})(typeof self !== 'undefined' ? self : globalThis, function (St, Sim, Fc, Risk, Fan, Session) {
  'use strict';

  const SLOTS = Sim.SLOTS;
  const CHASE = 20; // the first over of the chase
  const EDGES = [15, 30, 40, 50, 60, 70, 80]; // how tense an over starts
  const XT = EDGES.length + 1;
  const tensionBin = (t) => { let i = 0; while (i < EDGES.length && t >= EDGES[i]) i++; return i; };
  const COST = { minute: 0.05, importance: 0.04, ping: [1.6, 0.3], prior: 1 };
  const pingCost = (patience) => COST.ping[0] + (COST.ping[1] - COST.ping[0]) * patience;
  /* Steps on the minutes-left scale: how far apart to aim for, and how many at
     least and most. Whether the fan is still there for the last ball turns on a
     minute or two, so coarse steps (1.5 minutes, once) blur exactly the choice
     that matters. The largest problems get fewer steps, to stay quick. */
  const GRID = { minutes: 1 / 3, least: 20, most: 120, floor: 48, cells: 100000 };
  const SLACK = 0.25; // a visit may fall this much of an over short of the minimum

  /* How the planner weighs things, chosen on 2023 matches (tools/backtest.js
     --study, tools/lib/study.json; docs/METHOD.md section 9).
       edge     how much better a switch must be, so the advice doesn't dither:
                start to call a fan back, leave to tell one who is watching that
                they can go, back to take that back once it has been said
       ending   how many times over it counts seeing the last ball of a close
                finish. The yardstick the results use counts it once
       miss     the cost of being away for a moment this fan would be sorry to
                miss: a set batter out, a cluster, a fifty or hundred, a live
                last over. Charging for what is missed and paying for what is
                seen differ by a constant, so it is added to watching
       timed    when the last ball comes, and how much that varies, is read off
                the futures with a finish worth seeing. Without it, 0.8 minutes
                more than an average last over counts as certain to be there;
                in 2023, 3 close finishes in 10 took longer than that
       vary     every over taken as a long one or a short one, with equal chance,
                not as its average. Tried, and no better than timed alone
       reserve  slack on each over's length, 1 for none. Tried, and gave up more
       finale   minutes held back outright for a close finish. Tried, and not
                as good as a higher ending, so it is off */
  const DEFAULTS = { budget: 30, minSession: 4, pings: 4, watching: false, owed: 0, patience: 0.5, delay: 1, reserve: 1, edge: { start: 0.3, leave: 0.3, back: 0.5 }, ending: 4, miss: 1, timed: true, vary: false, finale: null, toldToGo: false };

  function clean(opts) {
    const o = Object.assign({}, DEFAULTS, opts);
    const num = (k, lo, hi) => { const v = o[k] === Infinity ? hi : o[k]; o[k] = Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : DEFAULTS[k]; };
    num('budget', 0, Session.RANGE.budget[1] * 4);
    num('minSession', 0, Session.RANGE.minSession[1]);
    num('pings', 0, Session.RANGE.pings[1]);
    num('owed', 0, Session.RANGE.minSession[1]);
    num('patience', 0, 1);
    num('delay', 0, Session.RANGE.delay[1]);
    num('ending', 0, 100);
    num('miss', 0, 100);
    o.pings = Math.floor(o.pings);
    return o;
  }

  /* ---------- the chain ----------
     Over the remaining overs, from the simulated runs: in over s, starting in
     condition x, the mean reward and minutes, and where x goes. */
  const SUMS = ['reward', 'minutes', 'minutes2', 'val', 'bonus', 'endAt', 'endAt2', 'moment', 'close'];
  function chainFrom(bundle, fan, prior) {
    const S = bundle.slot;
    const N = bundle.runs;
    const st = bundle.state;
    const fav = fan.players.length > 0;
    const X = fav ? XT * 2 : XT;
    const { value, joy, wFinale } = Fan.overValues(bundle, fan);
    const w = Fan.weights(fan);
    const imp = (st.importance || 0) * COST.importance;
    const bin = (k) => tensionBin(S.open[k]) + (fav && S.favourite[k] ? XT : 0);
    const size = SLOTS * X;
    const ch = { X, fav, from: S.from, runs: N, joy, value, imp, wFinale, chaseOn: st.inn === 2, lastSlot: CHASE + Math.ceil(st.limits[1] / 6) - 1, n: new Float64Array(size), path: new Int8Array(N * SLOTS).fill(-1) };
    for (const k of SUMS) ch[k] = new Float64Array(size);
    ch.sorry = new Float32Array(N * SLOTS); // in each run's over, the weight of the moments in it
    // bonus: for seeing the last ball, where the match ends in this over.
    // moment: what the fan would be sorry to miss in it. close: the match goes on to a close finish.
    ch.go = new Float64Array(size * (X + 1));   // to the next over; the extra column is "match over"
    ch.jump = new Float64Array(size * (X + 1)); // from a first innings bowled out early, straight to the chase
    for (let i = 0; i < N; i++) for (let s = S.from; s < SLOTS; s++) {
      const k = i * SLOTS + s;
      if (!S.n[k]) continue;
      const x = bin(k);
      ch.path[k] = x;
      const c = s * X + x;
      ch.n[c]++;
      ch.minutes[c] += S.minutes[k];
      ch.minutes2[c] += S.minutes[k] * S.minutes[k];
      ch.reward[c] += S.minutes[k] * (joy[k] + imp - COST.minute);
      ch.val[c] += value[k];
      ch.close[c] += bundle.close[i];
      ch.sorry[k] = w.wickets * (S.setOut[k] + S.cluster[k]) + w.milestones * S.milestone[k] + w.finale * S.live[k];
      ch.moment[c] += ch.sorry[k];
      if (bundle.lastSlot[i] === s) {
        const b = Fan.ending(S.finale[k], wFinale);
        ch.bonus[c] += b;
        ch.endAt[c] += b * S.minutes[k];
        ch.endAt2[c] += b * S.minutes[k] * S.minutes[k];
      }
      if (s + 1 < SLOTS && S.n[k + 1]) ch.go[c * (X + 1) + bin(k + 1)]++;
      else if (s < CHASE - 1 && S.n[i * SLOTS + CHASE]) ch.jump[c * (X + 1) + bin(i * SLOTS + CHASE)]++;
      else ch.go[c * (X + 1) + X]++;
    }
    return smooth(ch, prior);
  }

  /* Thin conditions lean a little on their over's average, so three runs can't
     steer the plan. Only a little: each over of leaning drags the tense futures
     back towards the ordinary ones, and over a whole chase that adds up. */
  function smooth(ch, prior) {
    const { X } = ch;
    const lean = Number.isFinite(prior) && prior > 0 ? prior : COST.prior;
    const sums = SUMS.filter((k) => ch[k]);
    for (let s = 0; s < SLOTS; s++) {
      let tn = 0;
      const t = sums.map(() => 0);
      const tg = new Float64Array(X + 1);
      const tj = new Float64Array(X + 1);
      for (let x = 0; x < X; x++) {
        const c = s * X + x;
        tn += ch.n[c];
        sums.forEach((k, q) => { t[q] += ch[k][c]; });
        for (let y = 0; y <= X; y++) { tg[y] += ch.go[c * (X + 1) + y]; tj[y] += ch.jump[c * (X + 1) + y]; }
      }
      if (!tn) continue;
      for (let x = 0; x < X; x++) {
        const c = s * X + x;
        const d = ch.n[c] + lean;
        sums.forEach((k, q) => { ch[k][c] = (ch[k][c] + (lean * t[q]) / tn) / d; });
        for (let y = 0; y <= X; y++) {
          const j = c * (X + 1) + y;
          ch.go[j] = (ch.go[j] + (lean * tg[y]) / tn) / d;
          ch.jump[j] = (ch.jump[j] + (lean * tj[y]) / tn) / d;
        }
      }
    }
    return ch;
  }

  // ---------- one over, watched: shared by the solver and the walk-through ----------
  // Whole overs still owed to a visit that is `minutes` short of the minimum.
  const oversOwed = (minutes) => Math.max(0, Math.ceil(minutes / St.OVER_MIN - SLACK));
  // Someone called back misses the start of the over, unless the call came in the innings break.
  const lateFor = (chain, s, delay) => (s === CHASE && !chain.chaseOn ? 0 : delay);
  /* Minutes to keep back before the last overs: what they take, times how
     likely a close finish is from here, times alpha. A one-sided match frees them. */
  function keepBack(chain, o, s, c) {
    const f = o.finale;
    if (!f || !chain.close || s > chain.lastSlot - f.overs) return 0;
    return f.overs * St.OVER_MIN * (f.stretch || 1) * Math.min(1, f.alpha * chain.close[c]);
  }

  // ---------- backwards through the overs ----------
  // Returns the two choices' values in any situation.
  function solve(chain, o) {
    const { X, from } = chain;
    let most = 5; // minutes the rest of the match can use, with a little over
    let overs = 0;
    for (let s = from; s < SLOTS; s++) { let m = 0; for (let x = 0; x < X; x++) m = Math.max(m, chain.minutes[s * X + x]); most += 1.1 * m * o.reserve; if (m) overs++; }
    const budget = Math.min(Math.max(0, o.budget), most);
    // More call-backs than there can be visits would change nothing, so they are not worked through.
    const fits = Math.min(Math.ceil(overs / 2) + 1, Math.ceil(budget / Math.max(1, o.minSession - SLACK * St.OVER_MIN)) + 2);
    const Kp = Math.max(0, Math.min(o.allPings ? Infinity : fits, Math.floor(o.pings)));
    const commit = oversOwed(o.minSession);
    const W = 2 + commit; // 0 away, 1 watching and free to go, 2.. watching with overs owed
    const most1 = Math.min(GRID.most, Math.max(GRID.floor, Math.floor(GRID.cells / ((Kp + 1) * W * X))));
    const G = o.grid || Math.min(most1, Math.max(GRID.least, Math.ceil(budget / (o.step || GRID.minutes))));
    const unit = budget / G || 1;
    const ping = pingCost(o.patience);
    const cells = (G + 1) * (Kp + 1);
    const dim = cells * W;
    const V = new Float64Array((SLOTS + 1) * X * dim);
    const ix = (s, x, g, k, w) => (s * X + x) * dim + (g * (Kp + 1) + k) * W + w;
    const ev = new Float64Array(dim);
    const Qa = new Float64Array(SLOTS * X * dim); // value of watching this over
    const Qb = new Float64Array(SLOTS * X * dim); // value of not watching it
    const after = (g, k, w) => { // expected value onwards, with minutes left between grid points
      if (g <= 0) return ev[k * W + w];
      const a = Math.min(G, Math.floor(g));
      const f = g - a;
      const hi = a + 1 > G ? G : a + 1;
      return ev[(a * (Kp + 1) + k) * W + w] * (1 - f) + (f > 0 ? ev[(hi * (Kp + 1) + k) * W + w] * f : 0);
    };
    for (let s = SLOTS - 1; s >= from; s--) for (let x = 0; x < X; x++) {
      const c = s * X + x;
      if (!chain.minutes[c]) continue;
      ev.fill(0);
      for (let y = 0; y < X; y++) for (let way = 0; way < 2; way++) {
        const p = (way ? chain.jump : chain.go)[c * (X + 1) + y];
        if (!p) continue;
        const to = way ? CHASE : s + 1;
        const src = ix(to, y, 0, 0, 0);
        // A visit ends at the innings break: coming back for the chase is a new one.
        if (to === CHASE) for (let j = 0; j < dim; j++) ev[j] += p * V[src + j - (j % W)];
        else for (let j = 0; j < dim; j++) ev[j] += p * V[src + j];
      }
      const m = chain.minutes[c] * o.reserve;
      const delay = lateFor(chain, s, o.delay);
      const sd = o.vary && chain.minutes2 ? o.reserve * Math.sqrt(Math.max(0, chain.minutes2[c] - chain.minutes[c] * chain.minutes[c])) : 0;
      const two = sd > 0.01; // a short over or a long one, with the right mean and spread
      const m1 = two ? Math.max(0.2 * m, m - sd) : m;
      const m2 = two ? 2 * m - m1 : m;
      const late1 = Math.max(0, 1 - delay / m1); // the share of the over a called fan is there for
      const late2 = Math.max(0, 1 - delay / m2);
      // When the last ball comes: its mean, and half the width of an even spread with the same variance.
      const timed = o.timed && chain.endAt && chain.bonus[c] > 1e-9;
      const endAt = timed ? (o.reserve * chain.endAt[c]) / chain.bonus[c] : m;
      const wide = timed ? Math.max(0.3, o.reserve * Math.sqrt(3 * Math.max(0, chain.endAt2[c] / chain.bonus[c] - (chain.endAt[c] / chain.bonus[c]) ** 2))) : 0;
      const r = chain.reward[c] + (chain.moment ? o.miss * chain.moment[c] : 0);
      const end = chain.bonus[c] * o.ending;
      const keep = keepBack(chain, o, s, c);
      for (let w = 0; w < W; w++) {
        const share1 = w === 0 ? late1 : 1;
        const share2 = w === 0 ? late2 : 1;
        const use1 = m1 * share1; // minutes this over takes from the budget
        const use2 = m2 * share2;
        const use = 0.5 * (use1 + use2);
        const next = w === 0 ? 1 + Math.min(commit, oversOwed(o.minSession - use)) : w > 1 ? w - 1 : 1;
        const lastBall = w === 0 ? Math.max(0, endAt - delay) : endAt;
        for (let g = 0; g <= G; g++) {
          const have = g * unit;
          const free = w > 1 ? have : Math.max(0, have - keep); // a visit under way is not cut short for the reserve
          const spend1 = Math.min(use1, free);
          const spend2 = Math.min(use2, free);
          const part = 0.5 * ((use1 > 0 ? (spend1 / use1) * share1 : 0) + (use2 > 0 ? (spend2 / use2) * share2 : 0));
          const rest1 = (have - spend1) / unit;
          const rest2 = (have - spend2) / unit;
          const on1 = free >= use1 && have - spend1 > 1e-9 ? next : 0;
          const on2 = free >= use2 && have - spend2 > 1e-9 ? next : 0;
          // The chance of still being there for the last ball: even, with exactly the minutes it usually takes.
          const last = end && use > 0 ? end * Math.min(1, Math.max(0, timed ? (free - lastBall + wide) / (2 * wide) : (free / use - 0.8) / 0.4)) : 0;
          for (let k = 0; k <= Kp; k++) {
            const i = ix(s, x, g, k, w);
            const can = free > 0 && (w > 0 || k > 0);
            let watch = -Infinity;
            if (can) {
              const k1 = w > 0 ? k : k - 1;
              watch = (w === 0 ? -ping : 0) + part * r + last + (two ? 0.5 * (after(rest1, k1, on1) + after(rest2, k1, on2)) : after(rest1, k1, on1));
            }
            const skip = after(g, k, 0);
            Qa[i] = watch;
            Qb[i] = skip;
            V[i] = w > 1 && can ? watch : Math.max(watch, skip);
          }
        }
      }
    }
    return { Qa, Qb, V, ix, unit, G, Kp, W, commit, ping, budget };
  }

  /* opts: budget (minutes left), minSession, pings (call-backs left), watching,
     owed (minutes of this visit still to come), toldToGo (they are watching, but
     the last advice was that they could go), patience, delay (minutes to turn
     up after a ping), edge, ending, miss, reserve, finale ({ overs, alpha }: keep
     back alpha x the chance of a close finish x the last overs), kinds (moments that
     count, for the risk of the absence it recommends), brief (just the decision,
     without the plan to show). chain0: a ready-made chain to use instead of the
     one from these runs. */
  function decide(bundle, fan, opts, chain0) {
    const o = clean(opts);
    const st = bundle.state;
    const base = { idx: st.idx, budget: o.budget, pingsLeft: o.pings, watching: !!o.watching };
    if (bundle.empty || st.over) return Object.assign(base, { action: 'WAIT', why: 'over', windows: [] });
    if (Session.gone(o.budget, o.watching)) return Object.assign(base, { action: 'WAIT', why: 'budget', windows: [] });
    const chain = chain0 || chainFrom(bundle, fan, o.prior);
    const q = solve(chain, o);
    const s0 = chain.from;
    const x0 = tensionBin(st.inningsOver && st.inn === 1 ? openNext(bundle) : st.tension) + (chain.fav && bundle.slot.favourite[s0] ? XT : 0);
    const owed = o.watching ? Math.min(q.commit, oversOwed(Math.min(o.owed, o.budget))) : 0;
    const at = q.ix(s0, x0, q.G, q.Kp, o.watching ? 1 : 0);
    const watch = q.Qa[at];
    const skip = q.Qb[at];
    const adv = watch - skip;
    let action;
    let why = 'value';
    if (o.watching) {
      action = adv > (o.toldToGo ? (o.edge.back == null ? o.edge.start : o.edge.back) : -o.edge.leave) ? 'WATCH_NOW' : 'WAIT';
      if (o.owed > 0 && action === 'WAIT') { action = 'WATCH_NOW'; why = 'session'; } // they have only just sat down
      else if (action === 'WATCH_NOW' && adv < 0) why = 'settled'; // going would be worth a little more, but not enough to send them off
    } else if (o.pings <= 0) { action = 'WAIT'; why = 'pings'; }
    else action = adv > o.edge.start ? 'NOTIFY_AND_RETURN' : 'WAIT';
    const out = Object.assign(base, { action, why, advantage: adv, values: { watch, skip }, pingCost: q.ping, owed: o.owed });
    return o.brief ? out : Object.assign(out, rollout(bundle, chain, q, o, action !== 'WAIT', owed));
  }
  const openNext = (bundle) => bundle.slot.open[CHASE];

  /* Follow the plan through the simulated futures, to say in plain terms when
     it expects the fan to watch, what it expects that to be worth, and what they
     might miss before then. Each choice uses only how that over starts, never
     what the run holds later. Same rules as the solver: late when called, visits
     ending at the break, the minimum visit, the reserve. */
  function rollout(bundle, chain, q, o, startNow, owed) {
    const N = Math.min(bundle.runs, 400);
    const on = new Float64Array(SLOTS);
    const mins = new Float64Array(SLOTS);
    const first = new Float64Array(SLOTS);
    const firstMoment = Risk.firstMoment(bundle, o.kinds);
    const away = [];
    let total = 0;
    let visits = 0;
    let gain = 0;
    let now = 0;
    let none = 0;
    let missed = 0;
    for (let j = 0; j < N; j++) {
      // Spread across all the runs: keeping them in step with the win formula leaves the rarer result at the end of the list.
      const i = Math.floor((j * bundle.runs) / N);
      let g = Math.min(o.budget, q.budget);
      let k = q.Kp;
      let w = o.watching ? 1 + (owed || 0) : 0;
      let began = false;
      let inFirst = startNow;
      let clock = bundle.offset || 0; // minutes from now, as moments are timed
      let prev = chain.from;
      for (let s = chain.from; s < SLOTS && g > 0.01; s++) {
        const c = i * SLOTS + s;
        const x = chain.path[c];
        if (x < 0) { if (s < CHASE) continue; break; }
        if (s >= CHASE && (prev < CHASE || (s === CHASE && s === chain.from && !chain.chaseOn))) { clock += St.PACE.innings; if (prev < CHASE) w = 0; }
        prev = s;
        const gi = Math.max(0, Math.min(q.G, Math.round(g / q.unit)));
        const at = q.ix(s, x, gi, k, w);
        const keep = w > 1 ? 0 : keepBack(chain, o, s, s * chain.X + x);
        const want = s === chain.from ? startNow : w > 1 || q.Qa[at] - q.Qb[at] > (w ? -o.edge.leave : o.edge.start);
        const length = bundle.slot.minutes[c];
        const late = w === 0 ? Math.min(length, lateFor(chain, s, o.delay)) : 0;
        if (!want || (w === 0 && k <= 0) || g - keep <= 0.01) { w = 0; inFirst = false; clock += length; continue; }
        if (w === 0) { k--; visits++; gain -= q.ping; }
        if (!began) { began = true; first[s]++; clock += late; away.push(clock); if (firstMoment[i] <= clock) missed++; }
        const there = length - late;
        const m = Math.min(g - keep, there);
        g -= m;
        total += m;
        gain += m * (chain.joy[c] + (chain.imp || 0) - COST.minute) + (length > 0 && chain.sorry ? (o.miss * chain.sorry[c] * m) / length : 0);
        if (bundle.lastSlot[i] === s && there > 0 && m >= there - 1e-6) gain += o.ending * Fan.ending(bundle.slot.finale[c], chain.wFinale || 0);
        on[s]++; mins[s] += m;
        if (inFirst) now += m;
        w = m < there - 1e-6 ? 0 : w === 0 ? 1 + Math.min(q.commit, oversOwed(o.minSession - m)) : w > 1 ? w - 1 : 1;
      }
      if (!began) { none++; if (firstMoment[i] < Infinity) missed++; }
    }
    // Overs watched in a fair share of futures, joined into windows.
    const windows = [];
    let cur = null;
    for (let s = chain.from; s < SLOTS; s++) {
      const p = on[s] / N;
      if (p >= 0.3) {
        if (cur && s === cur.to.slot + 1 && !(s === CHASE)) { cur.to = Fc.place(s); cur.minutes += mins[s] / N; cur.chance = Math.max(cur.chance, p); }
        else windows.push((cur = { from: Fc.place(s), to: Fc.place(s), minutes: mins[s] / N, chance: p }));
      } else cur = null;
    }
    let likelyStart = -1;
    for (let s = chain.from; s < SLOTS; s++) if (likelyStart < 0 || first[s] > first[likelyStart]) likelyStart = s;
    away.sort((a, b) => a - b);
    const risk = missed / N;
    return {
      windows, session: startNow ? now / N : null,
      next: startNow ? null : likelyStart >= 0 && first[likelyStart] > 0 ? Object.assign(Fc.place(likelyStart), { chance: first[likelyStart] / N }) : null,
      // The absence this plan recommends, and the chance of a moment falling inside it.
      absence: startNow ? null : { minutes: away.length ? Fc.quantile(away, 0.5) : null, risk, range: Sim.interval(risk, N), never: none / N },
      expected: { minutes: total / N, visits: visits / N, gain: gain / N, unused: none / N },
      byOver: Array.from(on, (v, s) => ({ slot: s, watch: v / N })).slice(chain.from),
    };
  }

  return { decide, chainFrom, smooth, solve, rollout, keepBack, oversOwed, tensionBin, pingCost, EDGES, XT, COST, GRID, SLACK, DEFAULTS };
});
