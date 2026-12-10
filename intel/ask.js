/* Ask: works out answers to common questions from the engines, with no AI.
   Each answer comes with the figures it used, so when a language model is connected it
   rewords a worked-out answer instead of guessing one. Questions it does not
   know return null, and the app says so. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./state.js'), require('./forecast.js'), require('./whatif.js'), require('./explain.js'));
  else root.DipAsk = factory(root.DipState, root.DipForecast, root.DipWhatIf, root.DipExplain);
})(typeof self !== 'undefined' ? self : globalThis, function (St, Fc, What, X) {
  'use strict';
  const { pct, aPct, about, plural, overName, cap } = X;

  // ---------- reading the question ----------
  const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty five': 45, sixty: 60 };
  const number = `(\\d+|${Object.keys(WORDS).sort((a, b) => b.length - a.length).join('|')})`;
  const valueOf = (w) => (w in WORDS ? WORDS[w] : Number(w));
  function minutesIn(t) {
    if (/half an hour/.test(t)) return 30;
    if (/\ban hour\b/.test(t)) return 60;
    const m = t.match(new RegExp(`\\b${number}\\s*(?:more |remaining )?min`));
    return m ? Math.min(240, Math.max(1, valueOf(m[1]))) : null;
  }
  function oversIn(t) { const m = t.match(new RegExp(`\\b${number}\\s*overs?\\b`)); return m ? Math.min(20, valueOf(m[1])) : null; }
  function scenarioIn(t) {
    if (/\b(two|2)\b.*wickets/.test(t)) return 'two';
    if (/wicket|gets? out|is out|dismiss/.test(t)) return 'wicket';
    if (/\b(only|just)\b|\b(four|4) runs?\b|quiet over/.test(t)) return 'quiet';
    if (/\b(six|6)\b/.test(t)) return 'six';
    if (/\b(four|4|boundary)\b/.test(t)) return 'four';
    if (/\bdot\b/.test(t)) return 'dot';
    if (/big over|\b18\b/.test(t)) return 'big';
    return null;
  }

  // ---------- answers ----------
  const done = (intent, x, extra) => ({ intent, text: x.text, data: Object.assign({ decision: x.decision }, x.numbers, extra) });

  function whyPing(c) {
    const n = c.pings && c.pings[c.pings.length - 1];
    if (!n) return { intent: 'why-ping', text: 'Dip In has not pinged you yet.', data: {} };
    if (!n.checks) return { intent: 'why-ping', text: `Your last ping was “${n.title}”. ${n.body}`, data: { title: n.title } };
    const x = X.ping(n);
    return { intent: 'why-ping', text: `Your last ping was “${n.title}”. ${x.text}`, data: Object.assign({ title: n.title, checks: n.checks }, x.numbers) };
  }
  function missed(c) {
    const a = c.lastAway;
    if (!a) return { intent: 'missed', text: "You haven't been away yet, so you haven't missed anything.", data: {} };
    const m = a.moments.filter((e) => e.kind !== 'innings').sort((p, q) => q.score - p.score).slice(0, 3).sort((p, q) => p.idx - q.idx);
    return { intent: 'missed', text: m.length ? `While you were away: ${m.map((e) => `${e.text} (${e.at})`).join('; ')}.` : 'Nothing big happened while you were away.', data: { moments: m.map((e) => ({ at: e.at, text: e.text, winChancePoints: e.impact })) } };
  }
  function whatIf(match, x) {
    const T = match.info.teams;
    const bat = x.state.bat;
    const of = (wp) => pct(bat === match.chase ? wp : 1 - wp);
    const when = { six: 'the next ball goes for six', four: 'the next ball goes for four', dot: 'the next ball is a dot', wicket: 'a wicket falls next ball', quiet: 'they get exactly 4 off the next over without losing a wicket', big: 'they get exactly 18 off the next over without losing a wicket', two: `two wickets fall in the next two overs (with about ${plural(x.assumedRuns || 0, 'run')} scored)` }[x.scenario.id];
    const by = x.change.tension;
    let tail = '';
    if (x.then.over) tail = ' That would end the match.';
    else if (x.then.inningsOver) tail = ' That would end the innings.';
    else if (x.now.safe && x.then.safe && Math.abs(x.change.safeMinutes) >= 3) tail = ` Your safe window would go from ${X.safeFor(x.now.safe.minutes).replace('about ', '')} to ${X.safeFor(x.then.safe.minutes).replace('about ', '')}.`;
    return `If ${when}, ${T[bat].short} go from ${of(x.now.wp)} to ${of(x.then.wp)} to win, and tension ${Math.abs(by) < 2 ? `stays around ${x.now.tension}` : `${by > 0 ? 'rises' : 'drops'} from ${x.now.tension} to ${x.then.tension}`}.${tail}`;
  }
  function regain(match, v) {
    const r = What.runsToRegain(v.st, v.bundle);
    const who = match.info.teams[v.st.bat].short;
    let text;
    if (!r.possible) return null;
    if (r.ahead) text = `${who} are already in front, at ${pct(r.chance)} to win.`;
    else if (r.runs == null) text = `One over won't do it. Even 36 runs would leave ${who} behind.`;
    else text = `${who} need about ${r.runs} off the next ${plural(r.balls, 'ball')}, without losing a wicket, to get back to 50-50. They manage that in ${pct(r.likelihood)} of simulated futures.`;
    return { intent: 'regain', text, data: r };
  }
  function finish(v) {
    const t = v.bundle.first[St.EVENTS.indexOf('lastover')];
    let n = 0;
    for (const x of t) if (x < Infinity) n++;
    const inIt = v.st.inn === 2 && v.st.ballsLeft <= 6; // the last over has started already
    const p = inIt ? (v.st.wp > 0.08 && v.st.wp < 0.92 ? 1 : 0) : n / v.bundle.runs;
    const f = v.forecast.closeFinish;
    const c = v.forecast.critical;
    return {
      intent: 'finish', data: { closeFinish: f && f.chance, liveLastOver: p, tensePhase: c && c.chance },
      text: `${f ? `There is ${aPct(f.chance)} chance of a close finish: won by 8 runs or fewer, or with 4 balls or fewer to spare. ` : ''}${inIt ? '' : `${pct(p)} of simulated futures reach a last over with the match still alive.`}`.trim(),
    };
  }
  function bestOver(v) {
    const w = v.forecast.window;
    const best = w.overs.slice().sort((a, b) => b.tension * b.played - a.tension * a.played)[0];
    const p = w.found ? w.best : Fc.place(best.slot);
    const text = w.found
      ? `${cap(overName(p, v.st))} is the likeliest to be tense, in ${pct(w.chance)} of simulated futures.${w.to.slot > w.from.slot ? ` Overs ${w.from.over} to ${w.to.over} look like the good stretch.` : ''}`
      : `No over stands out. The best bet is ${overName(p, v.st)}, and it turns tense in only ${pct(w.overs.find((o) => o.slot === p.slot).hot)} of simulated futures.`;
    return { intent: 'best-over', text, data: { over: p.over, innings: p.inn, chance: w.chance } };
  }
  function sure(v) {
    const h = v.forecast.horizons[2];
    return {
      intent: 'confidence', data: { mean: h.mean, low: h.low, high: h.high, reach: h.reach, monteCarloError: h.reachError, runs: v.runs },
      text: `Not certain, and it shouldn't be. Over the next ${plural(h.covered, 'ball')}, tension averages between ${Math.round(h.low)} and ${Math.round(h.high)} in the middle 80% of ${v.runs} simulated futures. Behind the numbers shows how often forecasts like this came true on matches the model had never seen.`,
    };
  }
  function win(match, v, t) {
    const T = match.info.teams;
    const st = v.st;
    const id = [match.first, match.chase].find((k) => t.includes(` ${T[k].short.toLowerCase()} `) || t.includes(` ${T[k].name.toLowerCase()} `)) || st.bat;
    const of = (wp) => (id === match.chase ? wp : 1 - wp);
    const p = of(st.wp);
    const lead = p >= 0.97 ? 'Almost certainly' : p >= 0.5 ? "Yes, they're in front" : p >= 0.2 ? "Yes, but they're behind" : p >= 0.03 ? 'It would take something special' : 'Barely';
    let tail = '';
    if (!st.inningsOver) {
      const six = What.apply(st, What.SCENARIOS.find((s) => s.id === 'six'));
      const out = What.apply(st, What.SCENARIOS.find((s) => s.id === 'wicket'));
      tail = ` A six next ball makes it ${pct(of(six.wp))}, a wicket ${pct(of(out.wp))}.`;
    }
    return { intent: 'win', text: `${lead}. ${T[id].short} are ${pct(p)} to win.${tail}`, data: { team: T[id].name, winChance: p } };
  }

  /* c: { match, view, pings (sent so far), lastAway ({ moments }), replan(minutes) -> view }
     Returns { intent, text, data }, or null if the question is not one it knows. */
  function answer(question, c) {
    const t = ` ${String(question).toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()} `;
    const { match, view: v } = c;
    if (/why.*(notif|ping|alert)|(notif|ping|alert).*why/.test(t)) return whyPing(c);
    if (/what.*(did i miss|have i missed|happened while|important.*miss|events? did i)|did i miss|catch me up/.test(t)) return missed(c);
    if (!v || v.unavailable || v.st.over) return null;
    const { st } = v;

    if (/what if|happens? if|what about a (six|four|wicket)/.test(t)) {
      const id = scenarioIn(t);
      if (!id) return null;
      const x = What.compare(st, What.SCENARIOS.find((s) => s.id === id), { base: v.bundle, tolerance: v.risk.tolerance, kinds: v.risk.kinds, favourites: v.fan.players });
      if (!x.possible) return { intent: 'what-if', text: `That ${x.kind === 'ends early' ? "wouldn't run its course" : "can't happen"} from here. ${x.why}`, data: { kind: x.kind } };
      return { intent: 'what-if', text: whatIf(match, x), data: { hypothetical: true, scenario: x.scenario.label, winChanceBefore: x.now.wp, winChanceAfter: x.then.wp, tensionBefore: x.now.tension, tensionAfter: x.then.tension } };
    }
    if (/regain|back in (control|front)|turn it around|runs.*next over/.test(t)) return regain(match, v);
    if (/(use|spend|split|allocate).*(min|time)|(min|time).*(use|spend|left to watch)/.test(t)) {
      const m = minutesIn(t);
      const on = m != null && c.replan ? c.replan(m) : v;
      return done('budget', X.plan(match, on));
    }
    if (/\b(can|could|should|ok|okay|safe)\b.*\b(leave|go|step away|away|break|shower|eat|dinner|lunch)\b|how long.*(leave|away|step|go)/.test(t)) {
      const m = minutesIn(t);
      const o = oversIn(t);
      return done('leave', X.leave(match, v, m != null ? m : o != null ? Math.round(o * St.OVER_MIN) : null));
    }
    if (/when.*(return|back|watch|tune|tense|exciting|good|start)/.test(t)) {
      const x = X.back(match, v);
      const lead = x.when === 'now' ? 'Now. ' : x.when ? `Around ${overName(x.when, st)}. ` : x.decision === 'quiet' ? 'No need to hurry. ' : '';
      return done('return', Object.assign({}, x, { text: lead + x.text }));
    }
    if (/close finish|last over|down to the wire|nail ?biter|thriller|close game/.test(t)) return finish(v);
    if (/(which|what|best|most).*over|most exciting/.test(t)) return bestOver(v);
    if (/how (sure|confident|accurate|reliable|certain)|confidence|can i trust/.test(t)) return sure(v);
    if (/(what|how).*(miss).*(if|leave|go)|risk/.test(t)) return done('leave', X.leave(match, v, minutesIn(t)));
    if (/why.*(tension|tense|exciting|meter)/.test(t)) return done('why-tension', X.tension(match, st));
    if (/why.*(win|chance|odds|probab|swing|change)/.test(t)) return done('why-win', X.winMove(match, Math.max(0, st.idx - 12), st.idx));
    if (/why.*(recommend|watch|wait|come back|return)/.test(t)) return done('return', X.back(match, v));
    if (/\b(can|will|could|who|whos)\b.*\b(win|winning|chase|defend|ahead)\b|chances? of winning|win chance/.test(t)) return win(match, v, t);
    return null;
  }

  return { answer, minutesIn, oversIn, scenarioIn, whatIf };
});
