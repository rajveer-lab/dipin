// Runs one script several times at once, each in its own process with its own
// arguments, and collects the JSON each one prints on its last line.
const path = require('path');
const { spawn } = require('child_process');

module.exports = function sideBySide(script, argLists, nodeArgs = []) {
  return Promise.all(argLists.map((args) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [...nodeArgs, script, ...args], { stdio: ['ignore', 'pipe', 'inherit'] });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.on('close', (code) => {
      const last = out.trim().split('\n').pop() || '';
      try { resolve(JSON.parse(last)); } catch (e) { reject(new Error(`${path.basename(script)} ${args.join(' ')} stopped with code ${code}: ${last.slice(0, 300)}`)); }
    });
  })));
};

// "501-506" or "7" or "1,4,9" as a list of numbers
module.exports.range = (text) => String(text).split(',').flatMap((part) => {
  const [a, b] = part.split('-').map(Number);
  return b >= a ? Array.from({ length: b - a + 1 }, (_, i) => a + i) : [a];
});

// adds up what several runs found: counts are summed, each issue keeps its first example
module.exports.merge = (runs, key) => {
  const sum = {};
  const issues = {};
  for (const r of runs) {
    for (const [k, v] of Object.entries(r[key])) if (typeof v === 'number') sum[k] = (sum[k] || 0) + v;
    for (const [k, v] of Object.entries(r.issues)) { const x = issues[k] || (issues[k] = { n: 0, eg: v.eg }); x.n += v.n; }
  }
  return { [key]: sum, issues };
};
