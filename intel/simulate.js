/* Monte Carlo match simulator: plays the rest of the match many times from the
   current state, and keeps what the other engines need from every run.

   Each ball is drawn from intel/outcomes.js. After it, the engine's own win
   chance and tension formulas score the new state, so a simulated 72 means
   exactly what a 72 on the meter means. One set of runs, the bundle, feeds the
   forecast, the miss-risk and the planner, so they can never disagree.

   Anchored to the win formula: played ball by ball with average players, the
   runs are too sure of themselves, because some sides are simply better on the
   day. On 2023 matches where the two disagreed, the formula was right and the
   raw runs were not. So runs are kept in the proportion the formula gives: if
   it says 65%, 65% of the futures kept are ones the chasing side wins. If too
   few runs of one kind turn up, it stops short and `anchored` says by how much.

   Speed: win chance, tension and the situation's lookup cell depend only on
   runs (or runs needed), balls left and wickets in hand, so each is worked out
   once per match setting and remembered. Runs are repeatable: same state, same
   seed, same answer. The real match is never touched; a run holds its own
   numbers and nothing else. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../engine.js'), require('./state.js'), require('./outcomes.js'));
  else root.DipSim = factory(root.DipEngine, root.DipState, root.DipOutcomes);
})(typeof self !== 'undefined' ? self : globalThis, function (E, St, O) {
  'use strict';

  const { PACE, RULES, EVENTS } = St;
  const MAX = 340;             // runs, or runs needed, that the tables cover
  const BALLS = E.BALLS;
  const K = O.K;
  const SLOTS = 40;            // overs in a match: 0-19 first innings, 20-39 chase
  const EV = Object.fromEntries(EVENTS.map((e, i) => [e, i]));

  /* ---------- one match setting: level, edge, innings lengths ---------- */
  const settings = new Map();
  function setting(st) {
    const key = [st.level, st.edge, st.limits.join('/'), st.female ? 'w' : 'm', O.epoch()].join('|');
    let c = settings.get(key);
    if (c) return c;
    const size = (MAX + 1) * (BALLS + 1) * 11;
    c = {
      key, level: st.level, edge: st.edge, limits: st.limits.slice(), table: O.table(st.level, st.female),
      wp: [new Float32Array(size), new Float32Array(size)],
      tension: [new Uint8Array(size), new Uint8Array(size)],
      press: [new Uint8Array(size), new Uint8Array(size)],
      seen: [new Uint8Array(size), new Uint8Array(size)],
    };
    if (settings.size > 5) settings.clear(); // a few matches' worth
    settings.set(key, c);
    return c;
  }
  const at = (runs, b, wih) => ((runs > MAX ? MAX : runs) * (BALLS + 1) + b) * 11 + wih;
  // `runs` is the total in the first innings and runs needed in the chase.
  function look(c, inn, runs, b, wih) {
    const r = runs > MAX ? MAX : runs;
    const i = at(r, b, wih);
    const k = inn - 1;
    if (c.seen[k][i]) return i;
    const legal = c.limits[k] - b;
    const v = inn === 1 ? E.tensionOf(1, r, 10 - wih, legal, null, false, c.level, c.limits, c.edge)
      : E.tensionOf(2, 0, 10 - wih, legal, r, false, c.level, c.limits, c.edge);
    c.wp[k][i] = v.wp;
    c.tension[k][i] = v.tension;
    c.press[k][i] = b > 0 && wih > 0 ? O.pressureBin(inn, O.pressure(inn, r, r, b, wih, c.level)) : 0;
    c.seen[k][i] = 1;
    return i;
  }

  // A seed that belongs to this state, so a forecast can always be repeated.
  function seedOf(st) {
    let h = 2166136261;
    for (const ch of `${st.bat}|${st.inn}|${st.total}|${st.wkts}|${st.legal}|${st.target}|${st.idx}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    return h >>> 0;
  }

  /* A close finish, as the backtest reads it off a scorecard: won by 8 runs or
     fewer, or with 4 balls or fewer to spare. Ends level counts too. */
  const CLOSE = { runs: 8, balls: 4 };
  const MOST = 100000; // runs in one go; the app never asks for more than 5,000
  const DEFAULTS = { runs: 1000, horizon: 2 * BALLS, seed: null, favourites: [], anchor: true, paired: false };
  const TRIES = 3; // at most this many runs played for each one kept

  /* ---------- starting a job ----------
     Returns a job to step through in slices, so a slow phone never freezes.
     opts: runs, horizon (legal balls to look ahead), seed, favourites (ids),
     anchor (keep runs in step with the win formula; needs runs that reach the end),
     paired (each run has its own stream of luck, so the same run from two
     slightly different states meets the same balls; for what-if) */
  function start(st, opts) {
    const o = Object.assign({}, DEFAULTS, opts);
    const bad = St.problem(st);
    if (bad) throw new Error(`cannot simulate this state: ${bad}`);
    const c = setting(st);
    const N = Math.min(MOST, Math.max(1, Math.floor(Number.isFinite(o.runs) ? o.runs : DEFAULTS.runs)));
    const left = st.over ? 0 : st.ballsLeft * (st.inningsOver ? 0 : 1) + (st.inn === 1 ? st.limits[1] : 0);
    const H = Math.max(1, Math.min(Number.isFinite(o.horizon) ? Math.floor(o.horizon) : DEFAULTS.horizon, left));
    const fav = new Set(o.favourites || []);
    const isFav = st.crease.map((b) => (b.id && fav.has(b.id) ? 1 : 0));
    const none = () => new Float32Array(N).fill(Infinity);
    const bundle = {
      state: st, runs: N, horizon: H, left, seed: o.seed == null ? seedOf(st) : o.seed >>> 0, done: 0,
      fitted: c.table.fitted, favourites: [...fav],
      // after the k-th legal ball of each run: tension, win chance, minutes gone
      tension: new Uint8Array(N * H), wp: new Float32Array(N * H), time: new Float32Array(N * H),
      balls: new Uint16Array(N),                        // legal balls each run lasted
      first: EVENTS.map(() => none()),                  // minutes to the first moment of each kind
      firstBall: EVENTS.map(() => none()),              // and legal balls to it
      wickets: new Uint8Array(N * H), scored: new Uint16Array(N * H), // running counts, for what-if questions
      won: new Uint8Array(N), finished: new Uint8Array(N), // chase won; run reached the end of the match
      close: new Uint8Array(N), tied: new Uint8Array(N),   // with a close finish; with the scores level
      firstOut: new Uint8Array(N),                         // what the very next delivery was (intel/outcomes.js)
      complete: left > 0 && H === left,                    // every run is played to the end of the match
      offset: (St.endsToCome(st) - PACE.over) * (st.pace || 1), // an over's length takes in the change of ends after it: add this to some overs' lengths for the time of their last ball
      lastSlot: new Uint8Array(N).fill(255),            // and the over it ended in
      // per over of the match, for the planner
      slot: {
        from: slotOf(st.inningsOver && st.inn === 1 ? 2 : st.inn, st.inningsOver && st.inn === 1 ? 0 : st.legal),
        minutes: new Float32Array(N * SLOTS), tension: new Float32Array(N * SLOTS), n: new Uint8Array(N * SLOTS),
        open: new Uint8Array(N * SLOTS), boundaries: new Uint8Array(N * SLOTS), wickets: new Uint8Array(N * SLOTS),
        milestone: new Uint8Array(N * SLOTS), favourite: new Uint8Array(N * SLOTS), swing: new Float32Array(N * SLOTS),
        comeback: new Uint8Array(N * SLOTS), finale: new Float32Array(N * SLOTS),
        setOut: new Uint8Array(N * SLOTS), cluster: new Uint8Array(N * SLOTS), live: new Uint8Array(N * SLOTS), // a set batter out, a cluster, a live last over
      },
    };
    const wins = Math.round(N * st.wp);
    const job = { c, st, bundle, isFav, anyFav: fav.size > 0, paired: !!o.paired, rng: E.rngFrom(bundle.seed), tries: 0, rawWins: 0, room: o.anchor && left && H === left ? [N - wins, wins] : null };
    if (!left) { bundle.done = N; bundle.empty = true; }
    return job;
  }
  const slotOf = (inn, legal) => (inn - 1) * 20 + Math.min(19, Math.floor(legal / 6));

  // Works for about `ms` milliseconds. True once every run is done.
  function step(job, ms) {
    const { bundle } = job;
    if (bundle.done >= bundle.runs) return true;
    const until = ms == null ? Infinity : now() + ms;
    const most = TRIES * bundle.runs;
    while (bundle.done < bundle.runs) {
      const i = bundle.done;
      if (job.paired) job.rng = E.rngFrom((Math.imul(bundle.seed ^ (job.tries + 1), 2654435761) ^ (job.tries * 40503)) >>> 0);
      playOne(job, i);
      const won = bundle.won[i];
      job.tries++;
      job.rawWins += won;
      if (!job.room || job.room[won] > 0 || job.tries >= most) { if (job.room) job.room[won]--; bundle.done++; } else wipe(bundle, i);
      if ((job.tries & 15) === 0 && now() >= until) break;
    }
    bundle.tries = job.tries;
    bundle.rawWin = job.rawWins / job.tries; // how often the chase won before anchoring
    if (bundle.done < bundle.runs) return false;
    let w = 0;
    for (let i = 0; i < bundle.runs; i++) w += bundle.won[i];
    bundle.anchored = job.room ? { target: job.st.wp, got: w / bundle.runs } : null;
    return true;
  }
  // Clears a run that was not kept, so its row can be played again.
  function wipe(B, i) {
    const a = i * B.horizon;
    B.tension.fill(0, a, a + B.horizon);
    for (let e = 0; e < EVENTS.length; e++) { B.first[e][i] = Infinity; B.firstBall[e][i] = Infinity; }
    const s = i * SLOTS;
    for (const k of Object.keys(B.slot)) if (k !== 'from') B.slot[k].fill(0, s, s + SLOTS);
    B.won[i] = 0; B.finished[i] = 0; B.close[i] = 0; B.tied[i] = 0; B.lastSlot[i] = 255;
  }
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

  function run(st, opts) {
    const job = start(st, opts);
    step(job, null);
    return job.bundle;
  }

  function draw(rng, pairs) {
    let r = rng();
    for (let i = 0; i < pairs.length; i++) { r -= pairs[i][1]; if (r <= 0) return pairs[i][0]; }
    return pairs[0][0];
  }

  // One possible rest of the match.
  function playOne(job, i) {
    const { c, st, bundle: B, rng } = job;
    const T = c.table;
    const H = B.horizon;
    const row = i * H;
    const srow = i * SLOTS;
    const S = B.slot;
    const pace = st.pace || 1;
    const ends = PACE.over * pace;
    let wait = St.endsToCome(st) * pace; // before the first ball; moments and times count it, the lengths of overs don't
    const anyFav = job.anyFav;
    let inn = st.inn;
    let total = st.total;
    let wih = 10 - st.wkts;
    let limit = st.limits[inn - 1];
    let legal = st.legal;
    let need = inn === 2 ? st.need : 0;
    let sR = st.crease[0].runs, sB = st.crease[0].balls, sF = job.isFav[0];
    let nR = st.crease[1].runs, nB = st.crease[1].balls, nF = job.isFav[1];
    // Deliveries since each of the last two wickets, for a cluster.
    const wa = st.wicketAt;
    let w1 = wa.length ? wa[wa.length - 1] : -999;
    let w2 = wa.length > 1 ? wa[wa.length - 2] : -999;
    let wktBefore = st.justOut;
    let t = 0;
    let k = 0;
    let balls = 0;
    let sent = 0;
    let wkts = 0;
    let runs = 0;
    let low = st.low;
    let high = st.high;
    const wp0 = st.wp;
    let wp = wp0;
    let alive = !st.over;

    const mark = (e) => { if (B.first[e][i] === Infinity) { B.first[e][i] = wait + t; B.firstBall[e][i] = k < 1 ? 1 : k; } };
    const breakInnings = () => {
      t += PACE.innings;
      need = total + 1;
      inn = 2; total = 0; wih = 10; legal = 0; limit = st.limits[1];
      sR = sB = sF = nR = nB = nF = 0;
      w1 = w2 = -999; wktBefore = false; balls = 0;
    };
    if (alive && st.inningsOver) { if (inn === 1) { need = st.target || total + 1; const tgt = need; breakInnings(); need = tgt; } else alive = false; }

    let slot = -1;
    let slotT = 0;
    let slotWp = wp0;
    let cell = look(c, inn, inn === 1 ? total : need, limit - legal, wih);
    while (alive && k < H) {
      const b = limit - legal;
      const sl = (inn - 1) * 20 + (legal >= 114 ? 19 : (legal / 6) | 0);
      if (sl !== slot) {
        slot = sl;
        slotT = t;
        slotWp = wp;
        let open = c.tension[inn - 1][cell] + (wktBefore ? 6 : 0);
        if (open > 100) open = 100;
        S.open[srow + sl] = open;
        if (sF || nF) S.favourite[srow + sl] = 1;
      }
      // draw the ball
      const o = 19 - (b > 114 ? 19 : ((b - 1) / 6) | 0);
      const fb = sB >= 20 ? 4 : sB >= 10 ? 3 : sB >= 4 ? 2 : sB >= 1 ? 1 : 0;
      const pb = c.press[inn - 1][cell];
      const q = T.cell(inn, o, wih, fb, pb);
      if (!T.done[q]) T.fill(q, inn, o, wih, fb, pb);
      const u = rng();
      let out = 0;
      const base = q * K;
      while (T.cum[base + out] < u) out++;
      if (!sent++) B.firstOut[i] = out;

      let got = 0;
      let bat = 0;
      let isLegal = true;
      let wicket = false;
      let ran = 0;
      if (out <= O.SIX) { bat = out === O.SIX ? 6 : out; got = bat; ran = bat; }
      else if (out === O.WKT) wicket = true;
      else if (out === O.WIDE) { got = draw(rng, T.extras.wd); ran = got - 1; isLegal = false; }
      else if (out === O.NOBALL) { bat = draw(rng, T.extras.nb); got = bat + 1; ran = bat; isLegal = false; }
      else { got = draw(rng, T.extras.bye); ran = got; }

      balls++;
      t += (isLegal ? PACE.ball : PACE.extra) * pace;
      total += got;
      runs += got;
      if (inn === 2) need -= got;
      if (isLegal) { legal++; k++; }
      if (isLegal || out === O.NOBALL) sB++;
      if (bat) {
        const before = sR;
        sR += bat;
        if (bat >= 4) S.boundaries[srow + slot]++;
        if ((before < 50 && sR >= 50) || (before < 100 && sR >= 100)) {
          if (!anyFav || sF) { mark(EV.milestone); S.milestone[srow + slot] = 1; }
        }
      }
      if (wicket) {
        t += PACE.wicket * pace;
        wih--; wkts++;
        S.wickets[srow + slot]++;
        const ns = rng() < T.nonStrikerOut;
        if ((ns ? nR : sR) >= RULES.setBatter) { mark(EV.wicket); S.setOut[srow + slot] = 1; }
        if (balls - w2 <= RULES.clusterSpan) { mark(EV.cluster); S.cluster[srow + slot] = 1; }
        w2 = w1; w1 = balls;
        if (ns) { nR = nB = nF = 0; } else { sR = sB = sF = 0; }
      } else if (ran & 1) { let x = sR; sR = nR; nR = x; x = sB; sB = nB; nB = x; x = sF; sF = nF; nF = x; }
      const overDone = isLegal && legal % 6 === 0;
      if (overDone) { let x = sR; sR = nR; nR = x; x = sB; sB = nB; nB = x; x = sF; sF = nF; nF = x; }

      // score the new state with the engine's own formulas
      const won = inn === 2 && need <= 0;
      const closed = won || wih <= 0 || legal >= limit;
      const bl = limit - legal;
      cell = look(c, inn, inn === 1 ? total : need > 0 ? need : 0, bl < 0 ? 0 : bl, wih);
      wp = c.wp[inn - 1][cell];
      let ten = c.tension[inn - 1][cell];
      if (!(inn === 2 && closed) && (wicket || wktBefore)) { ten += 6; if (ten > 100) ten = 100; }
      if (inn === 2 && closed) ten = 0;
      wktBefore = wicket;

      if (ten >= RULES.tense) mark(EV.tense);
      if (wp - wp0 >= RULES.swing || wp0 - wp >= RULES.swing) mark(EV.swing);
      if (overDone && inn === 2 && !closed && legal === limit - 6 && wp > RULES.alive[0] && wp < RULES.alive[1]) { mark(EV.lastover); S.live[srow + slot] = 1; }
      if (wp < low) low = wp;
      if (wp > high) high = wp;

      const sx = srow + slot;
      S.tension[sx] += ten;
      S.n[sx]++;
      S.minutes[sx] = (overDone ? t + ends : t) - slotT;
      const sw = wp > slotWp ? wp - slotWp : slotWp - wp;
      if (sw > S.swing[sx]) S.swing[sx] = sw;
      if ((low <= 0.2 && wp >= 0.4) || (high >= 0.8 && wp <= 0.6)) S.comeback[sx] = 1;
      if (inn === 2 && bl < 18 && !closed) { const close = 1 - Math.abs(2 * wp - 1); if (close > S.finale[sx]) S.finale[sx] = close; }

      if (isLegal && k <= H) {
        const x = row + k - 1;
        B.tension[x] = ten; B.wp[x] = wp; B.time[x] = wait + t; B.wickets[x] = wkts; B.scored[x] = runs;
      }
      if (overDone) t += ends; else if (closed) wait += ends; // the teams change ends after an unfinished over too
      if (closed) {
        if (inn === 2) {
          alive = false; B.won[i] = won ? 1 : 0; B.finished[i] = 1; B.lastSlot[i] = slot;
          B.tied[i] = !won && need === 1 ? 1 : 0; // the losing margin is need - 1
          B.close[i] = (won ? limit - legal <= CLOSE.balls : need - 1 <= CLOSE.runs) ? 1 : 0;
        }
        else if (k < H) { breakInnings(); cell = look(c, inn, need, limit, wih); wp = c.wp[1][cell]; slot = -1; }
      }
    }
    B.balls[i] = k;
    // After the end nothing more happens; keep the last counts so sums still work.
    for (let x = k; x < H; x++) { B.wickets[row + x] = wkts; B.scored[row + x] = runs; B.wp[row + x] = wp; B.time[row + x] = Infinity; }
  }

  // Monte Carlo error of a share estimated from n runs. This says how much a
  // rerun with another seed would wobble; it says nothing about how spread out
  // the futures are, or whether the model is right. Anchoring fixes the split
  // between wins and losses, which can only make the true wobble smaller.
  const mcError = (p, n) => Math.sqrt(Math.max(p * (1 - p), 0.25 / n) / n);
  /* A range for that share (Wilson), right near 0 and 1 as well: something that
     came up in none of 300 futures may still have a 1 in 80 chance. z is 1.96
     for 95% both ways, 1.645 for a one-sided 95% limit. */
  function interval(p, n, z = 1.96) {
    if (!(n > 0)) return { low: 0, high: 1 };
    const a = p + (z * z) / (2 * n);
    const b = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
    const d = 1 + (z * z) / n;
    return { low: Math.max(0, (a - b) / d), high: Math.min(1, (a + b) / d) };
  }

  return { run, start, step, setting, look, seedOf, slotOf, mcError, interval, SLOTS, EV, MAX, DEFAULTS, CLOSE };
});
