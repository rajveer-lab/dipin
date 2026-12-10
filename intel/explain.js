/* Why? Turns the numbers behind a recommendation into an explanation: what was
   decided, the figures it rests on, the factors that mattered most, and a
   plain sentence. The sentence is a template filled from those figures, so it
   works with no AI; when a language model is connected it may reword the sentence but is
   only ever handed the same figures.

   Also here: the look back at whether earlier advice held up, and which missed
   moments matter most. Questions are in intel/ask.js. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../engine.js'), require('./state.js'), require('./risk.js'), require('./fan.js'));
  else root.DipExplain = factory(root.DipEngine, root.DipState, root.DipRisk, root.DipFan);
})(typeof self !== 'undefined' ? self : globalThis, function (E, St, Risk, Fan) {
  'use strict';

  const pct = (p) => { const r = Math.round(100 * p); return `${p > 0 && r === 0 ? '<1' : p < 1 && r === 100 ? '>99' : r}%`; }; // 199 futures in 200 is not 100%
  // A chance counted from simulated futures is never 0 or 1, even if every one of them agreed.
  const chance = (p) => (p <= 0 ? '<1%' : p >= 1 ? '>99%' : pct(p));
  const aPct = (p) => `${/^(8|11%|18%)/.test(chance(p)) ? 'an' : 'a'} ${chance(p)}`; // "an 85% chance"
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const cap = (s) => s.replace(/^./, (c) => c.toUpperCase());
  // "Tense" is one thing everywhere: tension at 70 or more after a ball. A tense
  // phase is three legal balls of that running (intel/forecast.js).
  const MOMENT = {
    tense: 'a tense moment', swing: 'a big swing in the game', wicket: 'a set batter getting out', cluster: 'a cluster of wickets',
    lastover: 'a live last over', milestone: 'a fifty or hundred',
  };
  const SHORT = { tense: 'Tense moment', swing: 'Big swing', wicket: 'Set batter out', cluster: 'Cluster of wickets', lastover: 'Live last over', milestone: 'Fifty or hundred' };
  // "over 17" or, seen from the first innings, "over 17 of the chase"
  function overName(p, st) {
    if (!p) return '';
    if (p.end) return p.inn === 1 ? 'the innings break' : 'the end';
    return `over ${p.over}${st && st.inn !== p.inn ? (p.inn === 2 ? ' of the chase' : ' of the first innings') : ''}`;
  }
  // Minutes are estimates, so they are rounded the way people say them.
  function about(m) {
    if (m < 1) return 'less than a minute';
    if (m < 10) return `about ${plural(Math.round(m), 'minute')}`;
    if (m < 90) return `about ${Math.round(m / 5) * 5} minutes`;
    return `about ${Math.round(m / 30) / 2} hours`;
  }

  // A safe window is rounded down: "5 minutes" must not mean 5.4.
  function safeFor(m) {
    if (m < 1) return 'less than a minute';
    if (m < 10) return `about ${plural(Math.floor(m), 'minute')}`;
    return `about ${Math.floor(m / 5) * 5} minutes`;
  }

  // ---------- why the meter reads what it does ----------
  function tension(match, st) {
    if (st.over) return { decision: 'over', numbers: {}, factors: [], text: 'The match is over.' };
    const closeness = 1 - Math.abs(st.wp - 0.5) * 2;
    const max = st.limits[st.inn - 1];
    const progress = Math.max(0, 1 - (max - st.legal) / E.BALLS);
    const after = (runs, wkts) => E.chaseWinChance(st.inn, st.total + runs, Math.min(10, st.wkts + wkts), Math.min(max, st.legal + 1), st.target, st.level, st.limits, st.edge);
    const six = after(6, 0);
    const out = after(0, 1);
    const swing = Math.abs(six - out);
    const ahead = match.info.teams[st.wp >= 0.5 ? match.chase : match.first].short;
    const lead = pct(Math.max(st.wp, 1 - st.wp));
    const factors = [
      { id: 'close', label: 'How close it is', value: closeness, say: closeness >= 0.6 ? `it's close (${ahead} ${lead})` : `${ahead} are ${lead} to win` },
      { id: 'late', label: 'How late it is', value: st.inn === 1 ? 0.25 + 0.35 * progress : 0.4 + 0.6 * progress, say: st.inn === 1 ? "it's still the first innings" : `there are ${plural(st.ballsLeft, 'ball')} left` },
      { id: 'ball', label: 'How much one ball can change', value: Math.min(1, swing / 0.2), say: `the gap between a six and a wicket is ${Math.round(100 * swing)} points of win chance` },
    ];
    if (st.justOut) factors.push({ id: 'wicket', label: 'A wicket just fell', value: 1, say: 'a wicket has just fallen' });
    const up = st.tension >= 45;
    const order = factors.slice().sort((a, b) => (up ? b.value - a.value : a.value - b.value));
    return {
      decision: E.verdictFor(st.tension),
      numbers: { tension: st.tension, winChance: st.wp, closeness, afterSix: six, afterWicket: out, ballsLeft: st.ballsLeft },
      factors, text: `Tension is ${st.tension}/100 because ${order[0].say} and ${order[1].say}.`,
    };
  }

  // ---------- why the win chance moved ----------
  const ballText = (d) => d.text.replace(/^[^,]*, /, '');
  function winMove(match, from, to) {
    const B = match.balls;
    const T = match.info.teams;
    const moves = [];
    for (let i = Math.max(1, from + 1); i <= to; i++) moves.push({ idx: i, by: B[i].wp - B[i - 1].wp });
    moves.sort((a, b) => Math.abs(b.by) - Math.abs(a.by));
    const start = from >= 0 ? B[from].wp : 0.5;
    const net = B[to].wp - start;
    const top = moves.slice(0, 3).map((m) => ({ idx: m.idx, label: B[m.idx].label, inn: B[m.idx].inn, by: m.by, text: B[m.idx].text, to: m.by > 0 ? match.chase : match.first }));
    const gain = T[net >= 0 ? match.chase : match.first].short;
    const big = top[0] ? ` The biggest single ball was ${top[0].label}, ${ballText(B[top[0].idx])} (${Math.round(100 * Math.abs(top[0].by))} points to ${T[top[0].to].short}).` : '';
    return {
      decision: 'moved', numbers: { from: start, to: B[to].wp, net }, factors: top,
      text: Math.abs(net) < 0.03 ? `The win chance has barely moved.${big}` : `${gain} gained ${Math.round(100 * Math.abs(net))} points of win chance.${big}`,
    };
  }

  // ---------- the pressure on the batting side, in words ----------
  function situation(match, st) {
    if (st.over) return [];
    if (st.inn === 1) return [{ id: 'score', say: `${match.info.teams[st.bat].short} are ${st.total}/${st.wkts} after ${E.oversLabel(st.legal)} overs`, value: st.total }];
    const rrr = st.ballsLeft ? (6 * st.need) / st.ballsLeft : 0;
    const crr = st.legal ? (6 * st.total) / st.legal : 0;
    const w = 10 - st.wkts;
    return [
      // near the end a rate means little: nobody says 54 an over for 9 off the last ball
      { id: 'rate', say: `${match.info.teams[st.bat].short} need ${st.ballsLeft <= 12 ? `${st.need} off ${st.ballsLeft === 1 ? 'the last ball' : plural(st.ballsLeft, 'ball')}` : `${rrr.toFixed(1)} an over and are scoring at ${crr.toFixed(1)}`}`, value: rrr - crr },
      { id: 'wickets', say: `with ${plural(w, 'wicket')} in hand`, value: w },
    ];
  }

  const timeLeft = (m) => (m < 1 ? 'last seconds' : plural(Math.round(m), 'minute'));

  // ---------- when to come back ----------
  function back(match, v) {
    const { st, forecast: f, risk: r, plan: p } = v;
    if (st.over || f.over) return { decision: 'over', numbers: {}, factors: [], when: null, text: 'The match is over.' };
    const bits = situation(match, st);
    const h = f.horizons[2];
    const chance = `${pct(h.reach)} of simulated futures turn tense within ${plural(h.covered, 'ball')}`;
    const factors = bits.concat({ id: 'reach', say: chance, value: h.reach });
    const numbers = { reach18: h.reach, safeMinutes: r.safe.minutes, tolerance: r.tolerance, riskAtReturn: r.safe.risk };
    const now = bits.map((b) => b.say).join(', ');
    if (p && p.why === 'budget') return { decision: 'none', numbers, factors, when: null, text: 'Your viewing time is used up. Dip In will still tell you the result.' };
    if (p && p.action !== 'WAIT') {
      const aside = p.why === 'session' ? " You've only just sat down, so give it a few minutes." : p.why === 'settled' ? ' Nothing here is pressing, so stay or go as you like.' : '';
      return { decision: 'now', numbers, factors, when: 'now', text: `${now}, and ${chance}.${aside}` };
    }
    const next = p && p.next && p.next.chance >= 0.25 ? p.next : null;
    if (next) {
      const w = p.windows.find((x) => next.slot >= x.from.slot && next.slot <= x.to.slot);
      const left = `your ${timeLeft(p.budget)}`;
      const later = w && w.to.slot > w.from.slot ? `Overs ${w.from.over} to ${w.to.over}${w.from.inn !== st.inn ? ' of the chase' : ''} look like the best use of ${left}` : `${cap(left)} should go further later`;
      // The best time to watch and the first thing worth seeing are different questions, so say both.
      // The risk is for the absence the plan itself recommends, followed through the same futures.
      const wait = Risk.minutesTo(v.bundle, next);
      const before = p.absence ? p.absence.risk : Risk.at(r, wait);
      const within = before <= r.tolerance;
      const miss = within || before < 0.3 ? '.' : `. ${before >= 0.95 ? "You'd almost certainly miss a moment first, which is" : `That means ${aPct(before)} chance of missing a moment first,`} over the ${pct(r.tolerance)} you're happy with. ${cap(left)} can't cover everything, and this is where they buy the most.`;
      return { decision: 'later', numbers: Object.assign(numbers, { startChance: next.chance, budget: p.budget, minutesAway: wait, riskBefore: before, withinTolerance: within }), factors, when: next, text: `${now}. ${later}${miss}` };
    }
    if (r.safe.untilEnd) return { decision: 'quiet', numbers, factors, when: null, text: `${now}. Only ${chance}.` };
    return { decision: 'later', numbers, factors, when: r.safe.back, text: `${now}, and ${chance}.` };
  }

  // ---------- how long is safe ----------
  const SOON = 5;
  function leave(match, v, minutes) {
    const { st, risk: r } = v;
    if (st.over || !r.safe) return { decision: 'over', numbers: {}, factors: [], text: 'The match is over.' };
    const x = minutes == null ? r.safe : r.options.find((q) => q.minutes === minutes) || Risk.forMinutes(v.bundle, minutes, r.kinds);
    const soon = minutes == null && r.safe.anyBall ? Risk.forMinutes(v.bundle, SOON, r.kinds) : x; // with no safe window, what the next few minutes hold
    const top = r.kinds.map((k) => ({ id: k, label: SHORT[k], value: soon.by[k] })).filter((k) => k.value >= 0.02).sort((a, b) => b.value - a.value);
    const likely = top.slice(0, 2).map((k) => `${MOMENT[k.id]} (${chance(k.value)})`).join(' or ');
    const ok = x.risk <= r.tolerance;
    const to = Risk.pointAfter(st, x.balls);
    const limit = pct(r.tolerance);
    let text;
    if (minutes == null) {
      text = r.safe.anyBall ? `Not a good time to leave. There is ${aPct(soon.risk)} chance of missing something in the next ${SOON} minutes${likely ? `, most likely ${likely}` : ''}.`
        : r.safe.untilEnd ? `You can step away for the rest of the match. The chance of missing anything before it ends is about ${chance(r.whole.risk)}, and you're happy with ${limit}.`
          : `You can step away for ${safeFor(r.safe.minutes)}. The chance of missing something stays under ${limit} until around ${overName(to, st)}.`;
    } else {
      const lead = ok ? 'Yes' : x.risk < 0.35 ? "It's a risk" : 'Better not';
      text = `${lead}. ${plural(minutes, 'minute')} takes you to around ${overName(to, st)}, with ${aPct(x.risk)} chance of missing something${likely ? `, most likely ${likely}` : ''}.`;
      if (!ok && !r.safe.anyBall) text += ` ${cap(safeFor(r.safe.minutes))} would keep it under ${limit}.`;
    }
    return { decision: ok ? 'safe' : x.band, numbers: { minutes: x.minutes, risk: x.risk, error: x.error, tolerance: r.tolerance, balls: x.balls, ballsLow: x.ballsLow, ballsHigh: x.ballsHigh }, factors: top, to, text };
  }

  // ---------- the viewing budget ----------
  function plan(match, v) {
    const { plan: p, st } = v;
    if (!p) return { decision: 'none', numbers: {}, factors: [], text: 'No viewing limit set, so Dip In pings whenever it gets good.' };
    if (p.why === 'over' || st.over) return { decision: 'over', numbers: {}, factors: [], text: 'The match is over.' };
    if (p.why === 'budget') return { decision: 'spent', numbers: { budget: 0 }, factors: [], text: 'Your viewing time is used up. Add some if you want to carry on.' };
    const numbers = { budget: p.budget, watch: p.values.watch, wait: p.values.skip, advantage: p.advantage, expectedMinutes: p.expected.minutes, interruptions: p.expected.visits };
    const span = (w) => (w.from.slot === w.to.slot ? overName(w.from, st) : `overs ${w.from.over} to ${w.to.over}${st.inn !== w.from.inn ? ' of the chase' : ''}`);
    const factors = p.windows.map((w) => ({ label: cap(span(w)), value: w.chance, minutes: w.minutes }));
    const left = timeLeft(p.budget);
    const list = p.windows.map((w) => `${about(w.minutes)} in ${span(w)}${w.chance < 0.75 ? ', if it stays close' : ''}`).join(', then ');
    let text;
    if (p.why === 'session') text = 'Stay a few minutes: a shorter visit than this is not worth the trouble.';
    else if (p.why === 'settled') text = `No need to go yet. Saving your ${left} would gain you very little.`;
    else if (p.action !== 'WAIT') text = `Use your time now${p.session ? `: stay for ${about(p.session)}` : ''}. Waiting would be worth less from here.`;
    else if (p.why === 'pings') text = `You have ${left} left but no call-backs, so open the app when you are free.`;
    else text = `${p.watching ? `You can go now and save your ${left}` : `Save your ${left}`}.${list ? ` Best use: ${list}.` : ' No stretch stands out yet; Dip In will call you if one does.'}`;
    return { decision: p.action, numbers, factors, text };
  }

  // ---------- what this fan gets out of it ----------
  function value(match, v) {
    const { value: x, st } = v;
    if (st.over) return { decision: 'over', numbers: {}, factors: [], text: 'The match is over.' };
    const name = (r) => {
      if (r.part === 'player') { const b = st.crease.find((c) => c.id && v.fan.players.includes(c.id)); return b ? `${match.players[b.id].short} batting` : 'your favourite player'; }
      if (r.part === 'team') return `${match.info.teams[st.bat].short} batting`;
      return r.label.toLowerCase();
    };
    const say = x.reasons.slice(0, 2).map(name);
    return {
      decision: x.value >= 60 ? 'high' : x.value >= 35 ? 'medium' : 'low', numbers: { value: x.value, tension: st.tension }, factors: x.reasons,
      text: `The next two overs score ${x.value}/100 for you${say.length ? `, mostly for ${say.join(' and ')}` : ''}. Match tension is ${st.tension}/100 for everyone.`,
    };
  }

  // ---------- one ping, sent or held ----------
  function ping(n) {
    const passed = ['reliable', 'worth', 'significant'].map((q) => n.checks.find((c) => c.question === q && c.ok)).filter(Boolean).slice(0, 2);
    const failed = n.checks.find((c) => !c.ok);
    return {
      decision: n.stop ? 'held' : 'sent', numbers: { priority: n.priority, value: n.value, tension: n.tension }, factors: n.checks,
      text: n.stop ? `Held back. ${failed ? failed.say : ''}` : `${n.tag === 'prediction' ? 'This is a prediction, not something that has happened. ' : n.tag === 'advice' ? 'This is advice, worked out from simulated futures. ' : ''}${passed.map((c) => c.say).join(' ')}`,
    };
  }

  /* ---------- looking back: did the advice hold up? ----------
     left: the view when the fan stepped away. One outcome cannot prove a
     probability right or wrong, so this says what was expected, what
     happened, and whether the safe window held, and leaves it there. */
  function review(match, from, to, left) {
    const B = match.balls;
    const ready = left && left.risk && left.risk.times;
    const what = St.happened(match, from, to, { favourites: left && left.fan ? left.fan.players : [] });
    const kinds = ready ? left.risk.kinds : St.EVENTS;
    const missed = kinds.filter((k) => what[k] != null)
      .map((k) => ({ kind: k, label: SHORT[k], idx: what[k], at: B[what[k]].label, inn: B[what[k]].inn, after: B[what[k]].t - B[from].t }))
      .sort((a, b) => a.idx - b.idx);
    const away = B[to].t - B[from].t;
    const out = { away, missed, said: null, held: null, text: null, textHi: null };
    if (!ready) return out;
    const safe = left.risk.safe.minutes;
    const stay = left.risk.safe.anyBall;
    const first = missed[0];
    const inside = missed.filter((m) => m.after <= safe);
    const risk = Risk.at(left.risk, away);
    const h = left.forecast.horizons && left.forecast.horizons[2];
    out.said = { risk, safe, reach18: h ? h.reach : null, tense: what.tense != null };
    out.held = !inside.length;
    const call = stay ? 'advised against leaving' : `called ${safeFor(safe)} safe`;
    out.text = `When you left, Dip In ${call} and put the chance of missing something in the time you were gone at ${chance(risk)}. `
      + (!first ? 'Nothing that counts happened.' : stay ? `The first moment (${first.label.toLowerCase()}) came ${about(first.after)} in.`
        : `The first moment (${first.label.toLowerCase()}) came ${about(first.after)} in, ${out.held ? 'after the safe window' : 'inside the safe window, so that call missed'}.`);
    out.textHi = `Jab aap gaye, Dip In ne ${stay ? 'jaane se mana kiya tha' : `lagbhag ${Math.floor(safe)} minute safe bataya tha`}, aur itni der mein kuch miss hone ka chance ${chance(risk)} tha. `
      + (!first ? 'Koi bada moment nahi hua.' : `Pehla moment ${Math.max(1, Math.round(first.after))} minute baad aaya${stay ? '' : out.held ? ', safe window ke baad' : ', safe window ke andar, yaani woh call galat nikla'}.`);
    return out;
  }

  /* Missed moments, ranked by what they did to the match and what this fan
     cares about. Ordinary boundaries stay out unless they really moved it. */
  const PART = { wicket: 'wickets', milestone: 'milestones', bigover: 'boundaries', swing: 'swings' };
  function rankMoments(match, facts, from, to, fan, most = 5) {
    const B = match.balls;
    const w = Fan.weights(fan || Fan.create('casual'));
    const liked = new Set((fan && fan.players) || []);
    const moved = (i) => (i > 0 ? Math.abs(B[i].wp - B[i - 1].wp) : 0);
    const list = facts.allEvents.map((e) => Object.assign({}, e));
    for (let i = Math.max(1, from + 1); i <= to; i++) {
      if (moved(i) >= 0.08 && !list.some((e) => e.idx === i)) list.push({ idx: i, at: B[i].label, inn: B[i].inn, kind: 'swing', text: cap(B[i].text.replace(/^.*? to /, '')), weight: 1 });
    }
    for (const e of list) {
      const d = B[e.idx];
      const by = moved(e.idx);
      e.mine = liked.has(d.striker) || !!(d.wicket && liked.has(d.wicket.out));
      e.impact = Math.round(100 * by);
      e.score = 12 * by + (e.kind === 'innings' ? 1.2 : 0.35 * e.weight * (0.5 + (PART[e.kind] ? w[PART[e.kind]] : 0.5))) + (e.mine ? 1.5 : 0);
    }
    return list.sort((a, b) => b.score - a.score).slice(0, most).sort((a, b) => a.idx - b.idx);
  }

  return { pct, chance, aPct, about, safeFor, overName, plural, cap, MOMENT, SHORT, tension, winMove, situation, back, leave, plan, value, ping, review, rankMoments };
});
