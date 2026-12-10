// What the whole app told its simulated fan, ball by ball, on every 20th match of the fresh
// test: only the calls, the news and the "you can go"s, with the same fan, limits and
// futures as tools/backtest.js. tools/check-results.py keeps its own accounts from these,
// without the project's code, and compares them with what the backtest reported for the app.
//   node tools/app-timeline.js <fresh results.json> <out.json> [--every 20] [--shards 12]
// The shards run side by side, each in its own process.
const fs = require('fs');
const path = require('path');
const sideBySide = require('./lib/side-by-side.js');

const args = process.argv.slice(2);
const opt = (name, d) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : d; };
const [results, outFile] = args;
if (!results || !outFile || outFile.startsWith('--')) { console.error('usage: node tools/app-timeline.js <fresh results.json> <out.json> [--every 20] [--shards 12]'); process.exit(2); }
const every = Number(opt('every', 20));

if (opt('shard')) one(...opt('shard').split('/').map(Number));
else {
  const shards = Number(opt('shards', 12));
  const t0 = Date.now();
  sideBySide(__filename, Array.from({ length: shards }, (_, k) => [results, outFile, '--every', String(every), '--shard', `${k}/${shards}`]), ['--max-old-space-size=2500']).then((parts) => {
    const out = parts.flat().sort((a, b) => (a.file < b.file ? -1 : 1));
    fs.writeFileSync(outFile, JSON.stringify(out));
    console.log(`${out.length} matches, ${3 * out.length} viewings by the app, written to ${outFile} (${Math.round((Date.now() - t0) / 1000)} s)`);
  }, (e) => { console.error(e.message); process.exitCode = 1; });
}

function one(shard, shards) {
  const R = (f) => require(path.join(__dirname, '..', f));
  const E = R('engine.js');
  for (const [k, v] of Object.entries(R('tools/lib/win-model-2018.json'))) if (k in E.MODEL) E.MODEL[k] = v;
  R('intel/outcomes.js').use(R('tools/lib/outcomes-2018.json'));
  const LEVELS = R('tools/lib/levels-2018.json');
  const Cs = R('adapters/cricsheet.js');
  const St = R('intel/state.js');
  const Sim = R('intel/simulate.js');
  const Fan = R('intel/fan.js');
  const Session = R('intel/session.js');
  const Notify = R('intel/notify.js');
  const Brain = R('intel/brain.js');
  const rows = JSON.parse(fs.readFileSync(results, 'utf8')).rows;
  const seedFor = (f) => { let h = 7; for (const c of f) h = (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0; return h; };
  const groups = { tense: true, wickets: true, overs: false, breaks: true };
  const out = [];
  const picked = []; for (let n = 5; n < rows.length; n += every) picked.push(n);
  for (const n of picked.filter((_, i) => i % shards === shard)) {
    const file = rows[n].file;
    const feed = Cs.toFeed(JSON.parse(fs.readFileSync(file, 'utf8')), { levels: LEVELS });
    const m = E.createMatch(feed.info);
    const fans = [15, 30, 60].map((b) => ({ b, s: Session.create({ budget: b, strict: true, minSession: 4, pings: 4, delay: 1 }, 'away'), n: Notify.create({ limit: 4 }), fan: Fan.create('casual'), events: [] }));
    for (const item of feed.items) {
      const was = m.balls.length;
      E.push(m, item);
      if (m.balls.length === was) continue;
      const i = was;
      const d = m.balls[i];
      for (const f of fans) {
        Session.pass(f.s, i ? m.balls[i - 1] : null, d, true);
        if (d.inn === 1 && (d.wkts >= 10 || d.legalBalls >= 120)) Session.leave(f.s);
        if (f.s.arrives != null && d.t >= f.s.arrives) { f.s.arrives = null; if (!Session.usedUp(f.s)) Session.watch(f.s); }
      }
      if (d.inn === 2 && (d.total >= d.target || d.wkts >= 10 || d.legalBalls >= 120)) continue;
      const st = St.at(m, i);
      const bundle = Sim.run(st, { runs: Brain.AWAY_RUNS, seed: seedFor(file) + i });
      for (const f of fans) {
        const c = { session: f.s, notifier: f.n, fan: f.fan, tolerance: 0.15, runs: bundle.runs, groups };
        c.view = Object.assign({ idx: i, st, bundle, fan: f.fan }, Brain.read(bundle, Object.assign({}, Brain.SETTINGS, Brain.settingsOf(c)), f.fan));
        const away = f.s.mode === 'away';
        const { sent } = Brain.react(m, i, c);
        if (away && sent && !sent.always) {
          if (sent.role === 'info') f.events.push([i, 'news']);
          else { f.events.push([i, 'call']); if (f.s.arrives == null) f.s.arrives = d.t + 1; }
        }
        if (f.s.mode === 'watching' && c.view.plan && c.view.plan.action === 'WAIT') { f.events.push([i, 'go']); Session.leave(f.s); }
      }
    }
    out.push({ file, fans: Object.fromEntries(fans.map((f) => [f.b, f.events])) });
  }
  console.log(JSON.stringify(out));
}
