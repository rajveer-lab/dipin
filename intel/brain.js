/* One ball in, everything the app needs out:

     ball -> state -> win chance and tension (engine) -> simulated futures
          -> forecast, miss risk, viewing value -> plan -> ping or not -> why

   A job can be run in slices, and every view carries the match and ball it
   belongs to, so a late answer is never shown as if it were about now. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./state.js'), require('./simulate.js'), require('./forecast.js'), require('./risk.js'), require('./fan.js'), require('./plan.js'));
  else root.DipBrain = factory(root.DipState, root.DipSim, root.DipForecast, root.DipRisk, root.DipFan, root.DipPlan);
})(typeof self !== 'undefined' ? self : globalThis, function (St, Sim, Fc, Risk, Fan, Plan) {
  'use strict';

  const SETTINGS = { runs: 1000, tolerance: Risk.TOLERANCE, kinds: null, budget: null, minSession: 4, pings: 6, watching: true, choices: Risk.CHOICES };

  /* settings: fan, runs, tolerance, kinds (moments that count; the fan's own by
     default), choices, budget (minutes left, null
     for no limit), minSession, pings (left), watching, seed */
  function begin(match, idx, settings) {
    const o = Object.assign({}, SETTINGS, settings);
    const fan = o.fan || Fan.create('casual');
    const t0 = now();
    let st;
    try { st = St.at(match, idx); } catch (e) { return finished({ matchId: match.info.id, idx, unavailable: String(e.message || e) }); }
    const view = { matchId: match.info.id, idx, st, runs: o.runs, settings: o, fan };
    if (st.invalid) return finished(Object.assign(view, { unavailable: st.invalid }));
    const job = Sim.start(st, { runs: o.runs, seed: o.seed, favourites: fan.players });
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
    const forecast = Fc.forecast(bundle);
    const risk = Risk.assess(bundle, { tolerance: o.tolerance, kinds: o.kinds || Fan.moments(fan), choices: o.choices });
    const value = Fan.valueNow(bundle, fan);
    const plan = o.budget == null ? null : Plan.decide(bundle, fan, Object.assign({ budget: o.budget, minSession: o.minSession, pings: o.pings, watching: o.watching, patience: fan.patience }, o.edge ? { edge: o.edge } : null));
    return { bundle, forecast, risk, value, plan, fitted: bundle.fitted };
  }

  function think(match, idx, settings) {
    const job = begin(match, idx, settings);
    job.step(null);
    return job.view;
  }

  return { begin, think, read, SETTINGS };
});
