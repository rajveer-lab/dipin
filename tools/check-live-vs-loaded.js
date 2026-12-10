// No peeking, on real matches: the state at every ball as it stood while the match was
// fed in one ball at a time, against the same ball read again once the whole match is
// loaded. A difference would mean something leaks from later balls. The matches are the
// ones a backtest used, read from its rows, so the two sets of docs/RESULTS.md give the
// figure in docs/TEST-REPORT.pdf.
//   node tools/check-live-vs-loaded.js <cricsheet root> <results.json>...
// The last ball of each match is left out, because a live feed hears the result a moment
// after it. Two other kinds of difference are expected, and it prints any it finds: the
// end of an innings, which a live feed also hears a moment later, and files where play
// goes on after the target has been passed.
const fs = require('fs');
const path = require('path');
const E = require('../engine.js');
const D = require('./lib/dataset.js');
const St = require('../intel/state.js');
// any fitted model will do, as long as both readings use the same one
for (const [k, v] of Object.entries(require('./lib/win-model-2018.json'))) if (k in E.MODEL) E.MODEL[k] = v;
const LEVELS = require('./lib/levels-2018.json');

const [root, ...sets] = process.argv.slice(2);
if (!root || !sets.length) { console.error('usage: node tools/check-live-vs-loaded.js <cricsheet root> <results.json>...'); process.exit(2); }
const where = new Map(D.files([root]).map((f) => [path.basename(f), f]));
let states = 0;
let differ = 0;
const examples = [];
const t0 = Date.now();
for (const set of sets) {
  const rows = JSON.parse(fs.readFileSync(set, 'utf8')).rows;
  let missing = 0;
  for (const r of rows) {
    const name = path.basename(r.file.replace(/\\/g, '/'));
    const file = where.get(name);
    if (!file) { missing++; continue; }
    const live = [];
    const m = D.play(D.read(file), LEVELS, (mm, i) => { live[i] = JSON.stringify(St.at(mm, i)); });
    states += m.balls.length - 1;
    m.balls.forEach((d, i) => {
      if (i === m.balls.length - 1) return;
      const now = JSON.stringify(St.at(m, i));
      if (now === live[i]) return;
      differ++;
      const a = JSON.parse(live[i]);
      const b = JSON.parse(now);
      if (examples.length < 30) examples.push(`${name}, ball ${i} (${d.label}, innings ${d.inn}): ${Object.keys(b).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])).map((k) => `${k} live ${JSON.stringify(a[k])}, loaded ${JSON.stringify(b[k])}`).join('; ')}`);
    });
  }
  console.log(`${path.basename(set)}: ${(rows.length - missing).toLocaleString('en-US')} matches read${missing ? `, ${missing} not found under ${root}` : ''}`);
}
console.log(`${states.toLocaleString('en-US')} states compared, live and from the loaded match: ${differ} differ (${Math.round((Date.now() - t0) / 1000)} s)`);
for (const e of examples) console.log(`  ${e}`);
