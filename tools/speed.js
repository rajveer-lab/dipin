// How long does one ball take to think through? Times the whole pipeline
// (state, simulated futures, forecast, risk, value, plan) on every ball of the
// app's three matches, and writes tools/lib/speed.json for tools/report.js.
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
const before = heap();
const rows = [];
let keep = null;
for (const runs of [300, 500, 1000, 2000]) {
  const t = [];
  for (const m of matches) for (let i = 0; i < m.balls.length - 1; i++) {
    const a = performance.now();
    keep = Brain.think(m, i, { fan: Fan.create(), runs, budget: 30, watching: false });
    t.push(performance.now() - a);
  }
  t.sort((a, b) => a - b);
  const at = (q) => +t[Math.floor(q * (t.length - 1))].toFixed(1);
  rows.push({ runs, balls: t.length, median: at(0.5), p95: at(0.95), max: at(1) });
  console.log(`${runs} futures: median ${at(0.5)} ms, 95th percentile ${at(0.95)} ms, slowest ${at(1)} ms over ${t.length} balls`);
}
const memoryMB = Math.round(heap() - before);
console.log(`memory held: ${memoryMB} MB, with the last of ${keep.runs} futures still loaded`);
fs.writeFileSync(path.join(__dirname, 'lib', 'speed.json'), JSON.stringify({ machine: `${os.cpus()[0].model.trim()}, Node ${process.version}`, rows, memoryMB }, null, 1) + '\n');
