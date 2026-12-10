/* Should this ping be sent? Gathers everything that could be worth a ping
   after a ball, puts each through the same eight questions, and sends at most
   one. Every answer is kept, so "why did I get this?" and "why didn't I?"
   both have one.

     1  Is it significant, to the match or to this fan?
     2  Are they away? Someone watching has already seen it.
     3  Do they have viewing time left?
     4  Have they already been told?
     5  Is it too soon after the last ping?
     6  Have they had their limit of interruptions?
     7  Is the prediction solid enough?
     8  Is what's coming worth the interruption?

   Things that happened are written as facts; predictions say they are
   predictions and carry their chance.

   What counts as an interruption (the limit is in intel/session.js):
     call    asks someone away to come and watch             counts
     info    news for someone away, with nothing to do       counts
     break   the innings break                               does not
     result  the result                                      does not
   Anything shown to someone already watching is a note on screen and never
   counts. News cannot use up the calls the plan still expects to make, nor the
   last one: that is kept for a call to come and watch.

   If a ball cannot be forecast, everything that happened can still be pinged;
   only the predictions and the plan's own calls are missing. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../engine.js'), require('./state.js'), require('./simulate.js'), require('./fan.js'), require('./session.js'));
  else root.DipNotify = factory(root.DipEngine, root.DipState, root.DipSim, root.DipFan, root.DipSession);
})(typeof self !== 'undefined' ? self : globalThis, function (E, St, Sim, Fan, Session) {
  'use strict';

  /* group: the fan's on/off switches. topic: pings on one topic stand in for
     each other. always: sent even at the limit, because they end or restart
     the fan's wait. gap: minutes before the same topic may come up again.
     predicted: looks ahead, so it is only for someone away. tag: how the ping
     is labelled when it is not simply something that happened. */
  const KINDS = {
    tense: { role: 'call', group: 'tense', topic: 'tense', weight: 0.9, gap: 12, parts: { competitive: 1, finale: 0.5 } },
    lastover: { role: 'call', group: 'tense', topic: 'finish', weight: 0.95, gap: 30, parts: { finale: 1, competitive: 0.8 } },
    heating: { role: 'call', group: 'tense', topic: 'tense', weight: 0.75, gap: 15, predicted: true, tag: 'prediction', parts: { competitive: 1, finale: 0.4 } },
    return: { role: 'call', group: 'plan', topic: 'plan', weight: 0.85, gap: 10, predicted: true, tag: 'advice', parts: { competitive: 1, finale: 0.6 } },
    safeend: { role: 'call', group: 'plan', topic: 'plan', weight: 0.7, gap: 12, predicted: true, tag: 'advice', parts: { competitive: 0.6 } },
    momentum: { role: 'call', group: 'tense', topic: 'swing', weight: 0.7, gap: 12, parts: { swings: 1, comebacks: 0.6 } },
    turning: { role: 'call', group: 'wickets', topic: 'swing', weight: 0.75, gap: 12, parts: { swings: 1, wickets: 0.6 } },
    closein: { role: 'call', group: 'player', topic: 'player', weight: 0.85, gap: 20, predicted: true, parts: { player: 1, milestones: 0.8 } },
    bigwicket: { role: 'info', group: 'wickets', topic: 'wicket', weight: 0.55, gap: 5, parts: { wickets: 1, swings: 0.4 } },
    collapse: { role: 'info', group: 'wickets', topic: 'wicket', weight: 0.65, gap: 8, parts: { wickets: 1, swings: 0.6 } },
    bigover: { role: 'info', group: 'overs', topic: 'runs', weight: 0.45, gap: 10, parts: { boundaries: 1 } },
    milestone: { role: 'info', group: 'overs', topic: 'runs', weight: 0.45, gap: 5, parts: { milestones: 1, boundaries: 0.3 } },
    innings: { role: 'break', group: 'breaks', topic: 'innings', weight: 0.6, gap: 0, always: true, parts: {} },
    result: { role: 'result', group: 'breaks', topic: 'result', weight: 1, gap: 0, always: true, parts: {} },
  };
  const CALLS = ['tense', 'heating', 'momentum', 'turning']; // these ask the fan to come and watch
  const FINISH = ['lastover', 'tense', 'return']; // these may use the last ping
  // How strict to be, by the fan's sensitivity setting.
  const SENSITIVITY = {
    low: { bar: 0.6, quiet: 1.6, heat: 0.8 },
    normal: { bar: 0.45, quiet: 1, heat: 0.7 },
    high: { bar: 0.3, quiet: 0.6, heat: 0.55 },
  };
  const RULES = {
    quiet: 4,           // minutes between any two pings
    rearm: 0.35,        // "about to heat up" must fall below this before it can fire again
    swing: 0.25,        // win-chance change over the last 12 balls that counts as a momentum shift
    open: [0.25, 0.75], // ... if it leaves the match open; a swing that settles it is no reason to come back
    ahead: 30,          // how many balls ahead "about to heat up" looks
    turn: 0.12,         // and on one ball, as a turning point
    closeTo: 12,        // runs short of a fifty or hundred
    worth: 25,          // viewing value the next overs must promise
  };

  function create(opts) {
    return Object.assign({ sensitivity: 'normal', limit: Session.RANGE.pings[2], history: [], log: [], armed: true }, opts);
  }
  // Interruptions so far: calls and news sent to someone away.
  const counts = (a) => !a.always && a.mode === 'away';
  const used = (n) => n.history.filter(counts).length;

  // What is known about a ball without forecasting anything, for when it cannot be forecast.
  function observed(match, idx) {
    const d = match.balls[idx];
    return { idx, t: d.t, inn: d.inn, tension: d.tension, wp: d.wp, over: !!match.result && idx === match.balls.length - 1, observedOnly: true };
  }

  // Everything this ball could be a ping about.
  function candidates(c) {
    const { match, st, forecast: f, plan, fan } = c;
    const d = match.balls[st.idx];
    const list = [];
    const add = (kind, title, body, extra) => list.push(Object.assign({ kind, title, body, idx: st.idx, predicted: !!KINDS[kind].predicted }, KINDS[kind], { kind }, extra));
    for (const a of d.alerts) add(a.kind, a.title, a.body, { who: d.wicket ? d.wicket.out : d.striker });
    if (st.over || st.observedOnly || st.invalid) return list;
    const T = match.info.teams;
    const side = (wp) => (wp >= 0.5 ? T[match.chase].short : T[match.first].short);

    // Facts about the last couple of overs.
    let k = st.idx;
    let legal = 0;
    while (k > 0 && match.balls[k - 1].inn === st.inn && legal < 12) { if (match.balls[k].legal) legal++; k--; }
    const was = match.balls[k].wp;
    const move = st.wp - was;
    const score = `${T[st.bat].short} ${st.total}/${st.wkts} (${E.oversLabel(st.legal)})`;
    const closer = Math.abs(st.wp - 0.5) < Math.abs(was - 0.5);
    if (st.inn === 2 && st.legal >= 48 && Math.abs(move) >= RULES.swing && closer && st.tension >= 45 && st.wp >= RULES.open[0] && st.wp <= RULES.open[1]) {
      const up = move > 0 ? match.chase : match.first;
      const pc = (p) => Math.round(100 * (up === match.chase ? p : 1 - p));
      add('momentum', `Game on: ${T[up].short} are back in it`, `Win chance ${pc(was)}% to ${pc(st.wp)}% in ${legal} balls. ${score}.`, { size: Math.abs(move) });
    }
    const prev = st.idx > 0 && match.balls[st.idx - 1].inn === st.inn ? match.balls[st.idx - 1] : null;
    if (prev && Math.abs(st.wp - prev.wp) >= RULES.turn && (prev.wp - 0.5) * (st.wp - 0.5) < 0) {
      add('turning', `Turning point: ${side(st.wp)} now in front`, `${d.text.replace(/^[^,]*, /, '').replace(/^./, (x) => x.toUpperCase())}. ${score}.`, { size: Math.abs(st.wp - prev.wp) });
    }

    // A favourite near a landmark: who and how far are facts, whether they get there is not.
    for (const b of st.crease) {
      if (!b.id || !fan.players.includes(b.id)) continue;
      const goal = b.runs < 50 ? 50 : b.runs < 100 ? 100 : null;
      if (goal && goal - b.runs <= RULES.closeTo && b.runs >= 30) add('closein', `${match.players[b.id].short} is ${goal - b.runs} away from ${goal}`, `${b.runs}* off ${b.balls}. ${score}.`, { who: b.id, goal });
    }

    // Predictions.
    if (f && !f.over) {
      const k = Math.min(RULES.ahead, f.within.length - 1);
      const p = f.within[k];
      if (st.tension < St.RULES.tense && k >= 6) {
        add('heating', 'Likely to get tense soon', `${p < 0.005 ? '<1' : p >= 0.995 ? '>99' : Math.round(100 * p)}% chance that tension reaches 70 in the next ${k} balls. ${score}.`, { chance: p, range: Sim.interval(p, f.runs) });
      }
    }
    if (plan && plan.action === 'NOTIFY_AND_RETURN') {
      const w = plan.windows[0];
      add('return', 'Time to come back', `The best use of your ${mins(plan.budget)} starts about now${w ? `, through over ${w.to.over}` : ''}. ${score}.`, { advantage: plan.advantage });
    }
    if (c.returnBy != null && st.t >= c.returnBy && !c.returnTold) {
      add('safeend', 'Your safe window is closing', `From here the chance of missing something passes ${Math.round(100 * c.tolerance)}%. ${score}.`, {});
    }
    return list;
  }
  const mins = (m) => `${Math.round(m)} minute${Math.round(m) === 1 ? '' : 's'}`;

  /* One ball. c: { match, st, forecast, value (from Fan.valueNow), plan, fan,
     mode ('away' | 'watching'), budget (minutes left, or null for no limit),
     strict (a used-up budget is final; the default), groups (the fan's
     switches), returnBy, returnTold, tolerance }.
     Returns { sent, held }: at most one ping, and why each other one was held. */
  function consider(n, c0) {
    // A forecast for another ball is no use now.
    const old = (x) => x && x.idx != null && x.idx !== c0.st.idx;
    const c = old(c0.forecast) || old(c0.plan) ? Object.assign({}, c0, { forecast: null, plan: null, value: null }) : c0;
    const S = SENSITIVITY[n.sensitivity] || SENSITIVITY.normal;
    const t = c.st.t;
    const held = [];
    const ready = [];
    const reach = c.forecast && !c.forecast.over ? c.forecast.within[Math.min(RULES.ahead, c.forecast.within.length - 1)] : 0;
    if (reach < RULES.rearm) n.armed = true;
    const interruptions = used(n);
    const spent = Session.gone(c.budget, c.mode === 'watching');
    const planned = c.plan && c.plan.expected ? Math.ceil(c.plan.expected.visits - 0.25) : 0; // calls the plan still expects to make
    const last = n.history[n.history.length - 1];
    const value = c.value ? c.value.value : null;
    for (const a of candidates(c)) {
      const checks = [];
      let stop = null;
      const ask = (q, ok, say) => { checks.push({ question: q, ok, say }); if (!ok && !stop) stop = q; return ok; };
      const forFan = personal(a, c.fan);
      a.personal = forFan;
      const mine = !!a.who && c.fan.players.includes(a.who);
      a.priority = Math.min(1, a.weight * 0.6 + 0.4 * forFan + (a.size ? Math.min(0.15, a.size - 0.1) : 0) + (mine ? 0.2 : 0));
      const on = a.group === 'plan' || a.group === 'player' ? true : c.groups ? c.groups[a.group] !== false : true;
      ask('wanted', on, on ? 'You asked for this kind of ping.' : 'You have this kind of ping switched off.');
      ask('significant', a.always || a.priority >= S.bar, `Scores ${a.priority.toFixed(2)} for the match and for you; the bar is ${S.bar.toFixed(2)}.`);
      ask('away', c.mode === 'away' || !a.predicted, c.mode === 'away' ? 'You are away.' : a.predicted ? 'You are already watching.' : 'Shown on screen, as you are watching.');
      const overrun = spent && c.strict === false && a.kind === 'lastover'; // the one thing worth going over for, if the limit is only advice
      ask('time', a.always || !spent || overrun, c.budget == null ? 'No viewing limit set.' : overrun ? 'Your viewing time is used up, but your limit is advice and this is a live last over.' : spent ? 'Your viewing time is used up.' : `${mins(c.budget)} of viewing time left.`);
      if (overrun) a.body += ' Watching would take you over your limit.';
      const twin = n.history.slice().reverse().find((h) => h.topic === a.topic || (a.topic === 'plan' && h.topic === 'tense' && t - h.t < 6));
      const fresh = !twin || t - twin.t >= a.gap * S.quiet || (a.kind === 'tense' && twin.kind !== 'tense' && c.st.tension >= 85 && t - twin.t >= 4);
      ask('new', a.always || fresh, fresh ? 'Nothing like it sent recently.' : `Much like “${twin ? twin.title : ''}”, sent ${mins(t - twin.t)} ago.`);
      const calm = !last || t - last.t >= RULES.quiet * S.quiet || a.kind === 'lastover';
      ask('cooldown', a.always || calm, calm ? 'Long enough since the last ping.' : `Only ${mins(t - last.t)} since the last ping.`);
      // Kept back: the last ping for the finish, and from news, every call the plan still expects to make.
      const keep = FINISH.includes(a.kind) ? 0 : a.role === 'info' ? Math.max(1, planned) : 1;
      const spare = n.limit - keep;
      const free = c.mode !== 'away' || interruptions < spare;
      ask('limit', a.always || free, `${interruptions} of ${n.limit} pings used${!free && interruptions < n.limit ? `; ${keep === 1 ? 'the last one is' : `the last ${keep} are`} kept for calling you to watch` : ''}.`);
      if (a.kind === 'heating') {
        ask('reliable', c.forecast.fitted && n.armed && a.range.low >= S.heat, !n.armed ? 'Already flagged; waiting for things to calm down first.' : `${Math.round(100 * a.chance)}% of simulated futures, or at least ${Math.round(100 * a.range.low)}% allowing for sampling; needs ${Math.round(100 * S.heat)}%.`);
      } else if (a.predicted && a.kind !== 'closein') ask('reliable', !c.forecast || c.forecast.fitted, c.forecast && c.forecast.fitted ? 'Based on the fitted ball-by-ball model.' : 'The fitted model is not loaded.');
      // News about a favourite stands on its own. Once they are out the next overs are worth less, and that is the news.
      const needsValue = !a.always && a.kind !== 'lastover' && a.kind !== 'closein' && !(a.role === 'info' && mine);
      // On a budget, a "come and watch" ping would spend minutes the plan is keeping for later.
      const saving = CALLS.includes(a.kind) && c.budget != null && c.plan && c.plan.action === 'WAIT' && c.mode === 'away';
      ask('worth', !saving && (!needsValue || value == null || value >= RULES.worth),
        saving ? `Your ${mins(c.budget)} should go further later${c.plan.next ? `, from about over ${c.plan.next.over}` : ''}.`
          : value == null ? 'No forecast to weigh it against.' : `The next two overs score ${value}/100 for you; an interruption needs ${RULES.worth}.`);
      a.checks = checks;
      a.t = t;
      if (stop) { a.stop = stop; held.push(a); } else ready.push(a);
    }
    ready.sort((a, b) => b.priority - a.priority || (b.always ? 1 : 0) - (a.always ? 1 : 0));
    const sent = ready.shift() || null;
    for (const a of ready) { a.stop = 'merged'; a.checks.push({ question: 'merged', ok: false, say: `Rolled into “${sent.title}”.` }); held.push(a); }
    if (sent) {
      sent.mode = c.mode;
      sent.value = value;
      sent.tension = c.st.tension;
      sent.interruptions = interruptions + (counts(sent) ? 1 : 0);
      n.history.push(sent);
      if (sent.kind === 'heating' || sent.kind === 'tense') n.armed = false;
    }
    if (held.length) { n.log.push(...held); if (n.log.length > 200) n.log.splice(0, n.log.length - 200); }
    return { sent, held };
  }

  // How much this kind of moment means to this fan, 0 to 1.
  function personal(a, fan) {
    const w = Fan.weights(fan);
    let keep = 1;
    for (const [p, v] of Object.entries(a.parts)) {
      if (p === 'player' && !fan.players.length) continue;
      keep *= 1 - v * w[p];
    }
    return 1 - keep;
  }

  return { create, consider, candidates, observed, used, personal, KINDS, SENSITIVITY, RULES };
});
