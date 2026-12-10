/* One ball in, everything the app needs out:

     ball -> state -> win chance and tension (engine) -> simulated futures
          -> forecast, miss risk, viewing value -> plan -> ping or not -> why

   A job can be run in slices, and every view carries the match and ball it
   belongs to, so a late answer is never shown as if it were about now.

   react() is the whole policy for one ball: what Dip In makes of it, given the
   fan's session (intel/session.js), and whether to ping. The app calls it for
   every ball, and the backtest calls the same function for the same reason. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./state.js'), require('./simulate.js'), require('./forecast.js'), require('./risk.js'), require('./fan.js'), require('./plan.js'), require('./session.js'), require('./notify.js'));
  else root.DipBrain = factory(root.DipState, root.DipSim, root.DipForecast, root.DipRisk, root.DipFan, root.DipPlan, root.DipSession, root.DipNotify);
})(typeof self !== 'undefined' ? self : globalThis, function (St, Sim, Fc, Risk, Fan, Plan, Session, Notify) {
  'use strict';

  const AWAY_RUNS = 300; // away, every ball is thought through, and fast
  const SETTINGS = { runs: Session.RANGE.runs[2], tolerance: Risk.TOLERANCE, kinds: null, budget: null, minSession: Session.RANGE.minSession[2], pings: Session.RANGE.pings[2], delay: Session.RANGE.delay[2], owed: 0, toldToGo: false, watching: true, choices: Risk.CHOICES };

  /* settings: fan, runs, tolerance, kinds (moments that count; the fan's own by
     default), choices, seed, and the fan's session as Session.forPlan gives it:
     budget (minutes left, null for no limit), minSession, pings (left),
     watching, owed, toldToGo, delay */
  function begin(match, idx, settings) {
    const o = Object.assign({}, SETTINGS, settings);
    const fan = o.fan || Fan.create('casual');
    const t0 = now();
    let st;
    try { st = St.at(match, idx); } catch (e) { return finished({ matchId: match.info.id, idx, unavailable: String(e.message || e) }); }
    const view = { matchId: match.info.id, idx, st, runs: o.runs, settings: o, fan };
    if (st.invalid) return finished(Object.assign(view, { unavailable: st.invalid }));
    const job = Sim.start(st, { runs: o.runs, seed: o.seed, favourites: fan.players });
    view.runs = job.bundle.runs;
    let spent = now() - t0;
    return {
      view: null,
      step(ms) {
        const t = now();
        const done = Sim.step(job, ms);
        if (done && !this.view) this.view = Object.assign(view, read(job.bundle, o, fan));
        spent += now() - t;
        if (done) this.view.ms = spent;
        return done;
      },
    };
  }
  const finished = (view) => ({ view, step: () => true });
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

  // Everything read from one set of runs.
  function read(bundle, o, fan) {
    const kinds = o.kinds || Fan.moments(fan);
    const forecast = Fc.forecast(bundle);
    const risk = Risk.assess(bundle, { tolerance: o.tolerance, kinds, choices: o.choices });
    const value = Fan.valueNow(bundle, fan);
    const plan = o.budget == null ? null : Plan.decide(bundle, fan, Object.assign({ budget: o.budget, minSession: o.minSession, pings: o.pings, watching: o.watching, owed: o.owed, toldToGo: o.toldToGo, delay: o.delay, patience: fan.patience, kinds }, o.planner));
    return { bundle, forecast, risk, value, plan, fitted: bundle.fitted };
  }

  function think(match, idx, settings) {
    const job = begin(match, idx, settings);
    job.step(null);
    return job.view;
  }

  /* c: { session, notifier, fan, tolerance, runs, seed, planner (options for
     intel/plan.js), groups, returnBy, returnTold,
     view: one already worked out for this ball, or null to go without }.
     Away, every ball is thought through. Watching, only things that happened
     are worth a note on screen, so no forecast is needed unless one is given.
     Returns { view, sent, held }. */
  const settingsOf = (c) => Object.assign({ fan: c.fan, runs: c.runs || SETTINGS.runs, tolerance: c.tolerance, seed: c.seed, planner: c.planner }, Session.forPlan(c.session));
  function react(match, idx, c) {
    const s = c.session;
    const away = s.mode === 'away';
    const view = c.view !== undefined ? c.view : away ? think(match, idx, settingsOf(Object.assign({}, c, { runs: Math.min(AWAY_RUNS, c.runs || AWAY_RUNS) }))) : null;
    const ok = view && !view.unavailable;
    let st = ok ? view.st : null;
    if (!st && !away) { try { st = St.at(match, idx); } catch (e) { st = null; } }
    if (!st || st.invalid) st = Notify.observed(match, idx); // what happened can still be told
    const { sent, held } = Notify.consider(c.notifier, {
      match, st, forecast: ok ? view.forecast : null, value: ok && !st.over ? view.value : null, plan: ok ? view.plan : null,
      fan: c.fan, mode: s.mode, budget: Session.left(s), strict: s.rules.strict, groups: c.groups, tolerance: c.tolerance,
      returnBy: c.returnBy, returnTold: c.returnTold,
    });
    s.used = Notify.used(c.notifier);
    return { view, sent, held };
  }

  return { begin, think, read, react, settingsOf, SETTINGS, AWAY_RUNS };
});
