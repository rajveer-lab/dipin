// A stand-in page for running the real app in Node: the scripts of index.html in a
// sandbox with just enough of a document, a clock that moves only when told to, and
// saved settings. Used by tests/app.test.js and tools/check-random-clicks.js.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const SCRIPTS = [...fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').matchAll(/<script src="([\w./-]+)">/g)].map((m) => m[1]);
const CODE = SCRIPTS.map((f) => new vm.Script(fs.readFileSync(path.join(ROOT, f), 'utf8'), { filename: f }));

function open(saved, tamper) {
  const els = {};
  const on = {};
  const el = (id) => els[id] || (els[id] = {
    id, innerHTML: '', textContent: '', hidden: false, dataset: {}, style: { setProperty() {} }, classList: { add() {}, remove() {} }, value: '', elements: {},
    addEventListener(type, fn) { (on[`${id}:${type}`] = on[`${id}:${type}`] || []).push(fn); }, setAttribute() {}, focus() {}, blur() {}, scrollIntoView() {}, querySelector: () => null, lastElementChild: null,
  });
  let clock = 1e6;
  let frame = null;
  let timer = null;
  const store = new Map(saved === undefined ? [] : [['dipin.prefs', typeof saved === 'string' ? saved : JSON.stringify(saved)]]);
  const box = {
    console, performance, AbortController, setTimeout: () => 0, clearTimeout() {}, setInterval: (fn) => { timer = fn; return 1; }, requestAnimationFrame: (fn) => { frame = fn; return 1; },
    Date: class extends Date { static now() { return clock; } }, location: { protocol: 'file:' }, scrollTo() {},
    localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v) },
    document: { getElementById: el, querySelectorAll: () => [], addEventListener(type, fn) { (on[type] = on[type] || []).push(fn); }, documentElement: el('html'), body: el('body'), activeElement: null, createElement: () => el('made') },
  };
  box.window = box; box.self = box; box.globalThis = box;
  vm.createContext(box);
  const told = []; // everything the planner was ever asked
  const asked = [];
  for (const [i, code] of CODE.entries()) {
    if (SCRIPTS[i] === 'app.js') {
      const decide = box.DipPlan.decide;
      const brainRead = box.DipPlan;
      brainRead.decide = (b, fan, o, c) => { const r = decide(b, fan, o, c); told.push(Object.assign({ idx: b.state.idx }, o, { action: r.action, why: r.why })); return r; };
      box.DipAI.json = async (p) => { asked.push(p); return null; };
      if (tamper) tamper(box);
    }
    code.runInContext(box);
  }
  const click = (action, dataset) => { const target = { dataset: Object.assign({ action }, dataset), disabled: false, closest: (q) => (q === '[data-action]' ? target : null) }; for (const fn of on.click) fn({ target }); };
  const submit = (form, values) => { for (const fn of on.submit) fn({ target: { dataset: { form }, elements: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, { value: v }])) }, preventDefault() {} }); };
  const run = (ms, step = 50) => { for (let t = 0; t < ms; t += step) { clock += step; const f = frame; frame = null; f(); } };
  const sleep = (ms) => { clock += ms; for (let k = 0; k < 400; k++) { clock += 250; timer(); } }; // no frames at all, as in a background tab
  return { html: (id) => el(id).innerHTML, text: (id) => el(id).textContent, click, submit, run, sleep, told, asked, last: () => told[told.length - 1], prefs: () => JSON.parse(store.get('dipin.prefs') || 'null'), box };
}
const minutesLeft = (a) => { const m = a.html('plan').match(/<dt>Viewing time<\/dt><dd><b>(\d+) min/); return m ? Number(m[1]) : null; };

module.exports = { ROOT, SCRIPTS, open, minutesLeft };
