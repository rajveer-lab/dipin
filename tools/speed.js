// How long does one ball take to think through? Times the whole pipeline
// (state, simulated futures, forecast, risk, value, plan) on every ball of the
// app's three matches, then the settings that ask most of the planner, and the
// longest the page is held up when the work is done in slices. Writes
// tools/lib/speed.json for tools/report.js.
//   node --expose-gc tools/speed.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const E = require('../engine.js');
const Cs = require('../adapters/cricsheet.js');
const Brain = require('../intel/brain.js');
const Fan = require('../intel/fan.js');
const LEVELS = require('../data/levels.js');

const dir = path.join(__dirname, '..', 'data', 'cricsheet');
const matches = [E.simulateMatch(E.SEED)].concat(fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => {
  const feed = Cs.toFeed(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')), { levels: LEVELS });
  const m = E.createMatch(feed.info);
  for (const item of feed.items) E.push(m, item);
  return m;
}));
const heap = () => { if (global.gc) global.gc(); const m = process.memoryUsage(); return (m.heapUsed + m.arrayBuffers) / 1e6; };
const every = (go, pick) => { const t = []; for (const m of matches) for (let i = 0; i < m.balls.length - 1; i++) if (!pick || pick(m.balls[i])) t.push(go(m, i)); return t; };
const sum = (t) => { t.sort((a, b) => a - b); const at = (q) => +t[Math.floor(q * (t.length - 1))].toFixed(1); return { balls: t.length, median: at(0.5), mean: +(t.reduce((a, b) => a + b, 0) / t.length).toFixed(1), p95: at(0.95), p99: at(0.99), max: at(1) }; };
const say = (label, s) => console.log(`${label}: median ${s.median} ms, mean ${s.mean}, 95th percentile ${s.p95}, 99th ${s.p99}, slowest ${s.max} over ${s.balls} balls`);

const before = heap(); // before the simulator has built any of its tables
for (const m of matches) Brain.think(m, 10, { runs: 50, budget: 30 }); // warm up
let keep = null;
const timed = (o) => (m, i) => { const a = performance.now(); keep = Brain.think(m, i, Object.assign({ fan: Fan.create(), runs: 1000, budget: 30, watching: false }, o)); return performance.now() - a; };
const rows = [];
for (const runs of [300, 500, 1000, 2000]) { const s = Object.assign({ runs }, sum(every(timed({ runs })))); rows.push(s); say(`${runs} futures`, s); }
const memoryMB = Math.round(heap() - before);
console.log(`memory held: ${memoryMB} MB, with the last of ${keep.runs} futures still loaded`);

// The settings that make the planner's table biggest, and the part of a match that matters most.
const fan = Fan.create('player');
fan.players = ['V Kohli', 'RG Sharma'];
const hard = [
  ['20 pings and 60 minutes', { pings: 20, budget: 60 }], ['20 pings and 240 minutes', { pings: 20, budget: 240 }],
  ['the same, with favourite players and 12-minute visits', { pings: 20, budget: 240, minSession: 12, fan }],
].map(([label, o]) => Object.assign({ label }, sum(every(timed(Object.assign({ runs: 300 }, o))))));
hard.push(Object.assign({ label: 'the last five overs of a chase' }, sum(every(timed({ runs: 300 }), (d) => d.inn === 2 && d.legalBalls >= 90))));
for (const s of hard) say(`300 futures, ${s.label}`, s);

// Watching, the app works in slices between frames. The last slice also reads the futures and solves the plan.
const slices = every((m, i) => { const job = Brain.begin(m, i, { fan: Fan.create(), runs: 1000, budget: 30 }); let worst = 0; for (;;) { const a = performance.now(); const done = job.step(8); worst = Math.max(worst, performance.now() - a); if (done) return worst; } });
const held = sum(slices);
say('longest single slice, 1,000 futures in 8 ms slices', held);
fs.writeFileSync(path.join(__dirname, 'lib', 'speed.json'), `${JSON.stringify({ machine: `${os.cpus()[0].model.trim()}, Node ${process.version}`, rows, hard, held, memoryMB }, null, 1)}\n`);
