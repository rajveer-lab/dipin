/* The viewing rules, in one place: minutes, visits and call-backs. The app,
   the planner, the notification engine and the backtest all use these, so a
   limit can never mean one thing on the page and another in the results.

     budget      minutes to watch, or null for no limit. Only play counts: the
                 innings break is free, and so is a paused replay. Always match
                 minutes, so playing a replay fast does not stretch them. Away,
                 less than a minute counts as used up; watching, every second
                 is still there to use.
     strict      at zero, stop: no more advice to watch, and no more pings
                 except the innings break and the result. Otherwise the budget
                 is advice: the page says it is used up and counts the minutes
                 over, and one ping may still come, for a live last over.
     minSession  the shortest visit worth calling someone back for. Tracked
                 across replans. A visit can be shorter only if the minutes, the
                 innings or the match run out first. Someone who opens the app
                 of their own accord owes nothing, and can be told to go at once.
     pings       interruptions while away: calls to come and watch, and news.
                 The innings break and the result are not counted, nor is
                 anything shown to someone already watching.
     delay       minutes between a ping and the fan being back.

   Nothing here stops anyone watching. It counts, and the advice follows. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DipSession = factory();
})(typeof self !== 'undefined' ? self : globalThis, function () {
  'use strict';

  // [least, most, default]
  const RANGE = { budget: [1, 240, 30], minSession: [1, 30, 4], pings: [0, 20, 6], delay: [0, 15, 1], tolerance: [0.01, 0.9, 0.15], runs: [1, 5000, 1000] };
  const DONE = 1; // less than this many minutes is not worth calling anyone back for
  const END = 0.05; // but someone already watching has theirs until they are gone: a last ball takes 0.6

  // A setting brought into its range; anything that is not a number becomes the default.
  function fit(name, value) {
    const [lo, hi, def] = RANGE[name];
    if (value === Infinity) return hi;
    return typeof value === 'number' && Number.isFinite(value) ? Math.min(hi, Math.max(lo, value)) : def;
  }
  function rules(raw) {
    const r = raw || {};
    return {
      budget: r.budget === null ? null : fit('budget', r.budget), strict: r.strict === true,
      minSession: fit('minSession', r.minSession), pings: Math.floor(fit('pings', r.pings)), delay: fit('delay', r.delay),
    };
  }

  /* mode 'watching' or 'away'; spent: minutes watched; sat: minutes into this
     visit; called: a ping started it; used: interruptions so far; arrives: when a
     called fan turns up; toldToGo: the last advice in this visit was to go */
  function create(raw, mode) {
    return { rules: rules(raw), mode: mode === 'watching' ? 'watching' : 'away', spent: 0, extra: 0, sat: 0, called: false, toldToGo: false, used: 0, visits: mode === 'watching' ? 1 : 0, arrives: null };
  }
  const limit = (s) => (s.rules.budget == null ? null : s.rules.budget + s.extra);
  const left = (s) => (limit(s) == null ? null : Math.max(0, limit(s) - s.spent));
  const over = (s) => (limit(s) == null ? 0 : Math.max(0, s.spent - limit(s)));
  const gone = (minutes, watching) => minutes != null && minutes < (watching ? END : DONE);
  const usedUp = (s) => gone(left(s), s.mode === 'watching');
  const pingsLeft = (s) => Math.max(0, s.rules.pings - s.used);
  // Minutes still owed to this visit before advice to leave makes sense.
  const owed = (s) => (s.mode !== 'watching' || !s.called || usedUp(s) ? 0 : Math.max(0, s.rules.minSession - s.sat));

  // Minutes of play between two balls: none across the innings break.
  const playTime = (prev, ball) => (prev && prev.inn === ball.inn ? Math.max(0, ball.t - prev.t) : 0);

  /* One ball has been bowled. Returns true if it was watched.
     obey: a simulated fan, who stops the moment the minutes run out (part-way
     through a ball counts as the minutes it took, not as a ball seen) and
     leaves at the innings break. Real fans do as they like, and the minutes
     over are counted. */
  function pass(s, prev, ball, obey) {
    if (s.mode !== 'watching') return false;
    if (obey && prev && prev.inn !== ball.inn) { leave(s); return false; }
    const dt = playTime(prev, ball);
    if (obey && left(s) != null && dt > left(s) + 1e-9) { s.spent = limit(s); leave(s); return false; }
    s.spent += dt;
    s.sat += dt;
    return true;
  }
  function watch(s, called = true) { if (s.mode === 'watching') return; s.mode = 'watching'; s.called = called; s.toldToGo = false; s.sat = 0; s.visits++; s.arrives = null; }
  function leave(s) { s.mode = 'away'; s.sat = 0; s.toldToGo = false; s.arrives = null; }
  // Someone watching has been shown this plan. Remembered, so the next ball doesn't casually take it back.
  function shown(s, plan) { if (s.mode === 'watching' && plan) s.toldToGo = plan.action === 'WAIT' && plan.why === 'value'; }
  const extend = (s, minutes) => { if (limit(s) != null && minutes > 0) s.extra += minutes; };
  // A new budget starts now.
  function refill(s, raw) { s.rules = rules(Object.assign({}, s.rules, raw)); s.spent = 0; s.extra = 0; }

  // What the planner needs to know about the fan.
  const forPlan = (s) => ({ budget: left(s), pings: pingsLeft(s), watching: s.mode === 'watching', owed: owed(s), toldToGo: s.toldToGo, minSession: s.rules.minSession, delay: s.rules.delay });

  return { RANGE, DONE, fit, rules, create, limit, left, over, gone, usedUp, pingsLeft, owed, playTime, pass, watch, leave, shown, extend, refill, forPlan };
});
