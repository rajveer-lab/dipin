// The app itself, run in Node with a stand-in page: what it tells the planner
// as the fan watches, leaves, comes back, runs out of time and changes match.
const test = require('node:test');
const assert = require('node:assert/strict');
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

test('app: the planner is told the truth as the fan watches, leaves and comes back', () => {
  const a = open();
  assert.equal(a.last().watching, true, 'opening the app is watching');
  a.run(30000);
  assert.ok(a.told.every((o) => o.watching === true), 'still watching');
  const before = a.told.length;
  a.click('step-away');
  assert.ok(a.told.length > before, 'the plan is redone at once, not at the next ball');
  assert.equal(a.last().watching, false);
  assert.equal(a.last().owed, 0);
  const atIdx = a.last().idx;
  a.run(4000);
  assert.ok(a.last().idx > atIdx && a.last().watching === false, 'away, ball after ball');
  a.click('come-back');
  assert.equal(a.last().watching, true, 'back at once');
  assert.equal(a.last().owed, 0, 'of their own accord, so free to go');
});

// Away until a ping asks them to come and watch, then back by tapping it.
function answerCall(a) {
  a.click('step-away');
  for (let k = 0; k < 200 && !/Time to come back|Likely to get tense|Tense|Last over/.test(a.html('lock-notes')); k++) a.run(500);
  assert.match(a.html('lock-notes'), /note-title/);
  a.click('come-back', { note: '0' });
}

test('app: the minimum visit counts down across balls instead of starting again', () => {
  const a = open({ minSession: 12, groups: { wickets: false } });
  answerCall(a);
  assert.equal(a.last().owed, 12, 'a visit we asked for should be worth making');
  a.told.length = 0;
  a.click('speed', { speed: '4' });
  a.run(8000);
  const owed = a.told.map((o) => o.owed);
  assert.equal(owed.length > 5, true);
  for (let i = 1; i < owed.length; i++) assert.ok(owed[i] <= owed[i - 1] + 1e-9, `owed went up: ${owed.join(', ')}`);
  assert.ok(owed[0] > 8 && owed[owed.length - 1] < owed[0] - 2);
});

test('app: viewing time runs down only while watching, and not while paused', () => {
  const a = open();
  const start = minutesLeft(a);
  a.click('step-away');
  a.run(3000);
  a.click('come-back');
  assert.equal(minutesLeft(a), start, 'away is free');
  a.click('toggle-play');
  a.run(20000);
  assert.equal(minutesLeft(a), start, 'paused is free');
  a.click('toggle-play');
  a.run(60000);
  assert.ok(minutesLeft(a) < start, 'watching is not');
});

test('app: the same minutes are used whatever the replay speed', () => {
  // minutes left at each ball, wherever both replays finished thinking about it
  const left = (speed, ms) => { const a = open(); a.click('speed', { speed: String(speed) }); a.run(ms); return new Map(a.told.map((o) => [o.idx, o.budget])); };
  const slow = left(4, 22000);
  const fast = left(16, 22000 * (140 / 550));
  const both = [...slow.keys()].filter((i) => fast.has(i));
  assert.ok(both.length >= 2 && both.some((i) => slow.get(i) < 29));
  for (const i of both) assert.ok(Math.abs(slow.get(i) - fast.get(i)) < 1e-9, `ball ${i}: ${slow.get(i)} and ${fast.get(i)}`);
});

test('app: a used-up budget is said, counted past, and can be extended or started again', () => {
  for (const strict of [false, true]) {
    const a = open({ budget: 3, strict });
    a.click('speed', { speed: '16' });
    a.run(4500);
    const page = a.html('plan');
    assert.match(page, /Used up/);
    assert.match(page, /Your 3 minutes are used up, by \d+ minutes?/);
    assert.match(page, strict ? /won’t suggest more viewing/ : /Carry on if you like/);
    a.click('extend', { minutes: '10' });
    assert.ok(!/are used up/.test(a.html('plan')) || a.last().budget < 1);
    a.click('refill');
    assert.equal(a.last().budget, 3);
    assert.ok(!/are used up/.test(a.html('plan')));
  }
});

test('app: with the time gone and a strict limit, nothing calls the fan back', () => {
  for (const strict of [true, false]) {
    const a = open({ budget: 1, strict, sensitivity: 'high' });
    a.click('speed', { speed: '16' });
    a.run(900);
    a.click('step-away');
    a.run(60000);
    const titles = [...a.html('lock-notes').matchAll(/note-title">([^<]*)/g)].map((m) => m[1]);
    const calls = titles.filter((t) => !/win by|won|wins|beat|Innings break|need \d+ to win|tie/i.test(t));
    if (strict) assert.deepEqual(calls, []);
    else assert.ok(calls.length <= 1, titles.join(' | '));
  }
});

test('app: a ball that cannot be forecast still brings its news, up to the result', () => {
  const a = open(undefined, (box) => { const at = box.DipState.at; box.DipState.at = (m, i) => { const st = at(m, i); st.invalid = 'a test fault'; return st; }; });
  a.click('step-away');
  a.run(70000);
  assert.match(a.html('lock-notes'), /note-title/);
  assert.match(a.html('lock-foot'), /The match has finished/);
});

test('app: asleep in a background tab, it catches up and the plan still says away', () => {
  const a = open();
  a.click('step-away');
  a.told.length = 0;
  a.sleep(600000);
  assert.ok(a.told.length > 30 && a.told.every((o) => o.watching === false));
  assert.ok(a.told.every((o, i) => !i || o.idx === a.told[i - 1].idx + 1), 'every ball, in order');
});

test('app: an answer worked out for an older question never replaces a newer one', () => {
  const a = open({ runs: 5000 });
  a.click('speed', { speed: '1' });
  a.run(2300, 2300); // one ball: a slow job has started
  a.click('step-away'); // and is out of date before it can finish
  const n = a.told.length;
  const now = a.html('plan');
  a.run(200);
  assert.equal(a.told.slice(n).filter((o) => o.watching).length, 0);
  assert.equal(a.html('plan'), now);
});

test('app: supporting a side that is not in the next match does not break the catch-up', async () => {
  const a = open();
  const other = a.box.DIPIN_REPLAYS[0];
  a.click('pref', { pref: 'team', value: 'TID' });
  a.click('pref', { pref: 'match', value: `cs-${other.id}` });
  a.click('catch-up');
  await new Promise((ok) => setImmediate(ok));
  assert.equal(a.asked.length, 1);
  assert.match(a.html('catchup'), /cu-headline/);
  assert.equal(a.prefs().team, 'neutral');
});

test('app: nonsense in storage falls back to settings that work', () => {
  const bad = [
    'not json', '5', '{"budget":"lots","maxPings":-4,"runs":1e99,"tolerance":"x","minSession":null,"groups":"none","team":{},"lang":7,"match":[],"fan":3}',
    { budget: 1e9, maxPings: 1e9, runs: 0, tolerance: 55, minSession: -2, strict: 'yes', sensitivity: 'loud', groups: { tense: 'no', __proto__: null }, team: '<b>', match: 'nope' },
  ];
  for (const b of bad) {
    const a = open(b);
    a.run(5000);
    const o = a.last();
    assert.ok(o.pings >= 1 && o.pings <= 20 && o.minSession >= 1 && o.minSession <= 30 && o.budget <= 240, JSON.stringify(b));
    assert.ok(!/NaN|undefined|Infinity/.test(a.html('plan')), a.html('plan').slice(0, 300));
  }
});

test('app: every limit on the settings page is one the planner works with in full', () => {
  const a = open();
  a.click('open-settings');
  for (const n of [...a.html('settings').matchAll(/data-pref="maxPings" data-value="(\d+)"/g)].map((m) => Number(m[1]))) {
    a.click('intel-pref', { pref: 'maxPings', value: String(n) });
    assert.equal(a.last().pings, n);
  }
});

test('app: only the risk engine says how long it is safe to leave', async () => {
  const a = open({ match: 'cs-1181768' }); // the 2019 final, which is quiet eight overs into the chase
  assert.match(a.html('meter'), /Quiet for now/);
  assert.ok(!/safe/i.test(a.html('meter')));
  a.click('step-away');
  a.run(1500);
  a.click('come-back');
  await new Promise((ok) => setImmediate(ok));
  const banner = a.html('catchup').match(/cu-verdict[^>]*><b>([^<]*)/);
  assert.equal(banner && banner[1], 'Quiet for now');
});

// ---------- nothing from outside is trusted ----------
const EVIL = '<img src=x onerror=alert(1)>"\'`${1}</script>';
const raw = (a) => ['board', 'winbar', 'meter', 'welcome', 'actions', 'plan', 'ahead', 'catchup', 'chart', 'alerts', 'feed', 'lock-clock', 'lock-score', 'lock-status', 'lock-notes', 'lock-foot', 'settings', 'lab-body', 'chat', 'ask-chips', 'toast'].filter((id) => /<img|onerror=alert\(1\)>|<\/script/i.test(a.html(id)));

test('app: script in a match file never reaches the page as markup', async () => {
  const a = open({ fan: { profile: 'player' } }, (box) => {
    const r = box.DIPIN_REPLAYS[0];
    const teams = r.cricsheet.info.teams;
    const name = (s) => `${s}${EVIL}`;
    let text = JSON.stringify(r.cricsheet);
    for (const s of teams.concat(Object.values(r.cricsheet.info.players).flat())) text = text.split(JSON.stringify(s)).join(JSON.stringify(name(s)));
    const cs = JSON.parse(text);
    cs.info.venue = EVIL; cs.info.city = EVIL; if (cs.info.event) cs.info.event.name = EVIL;
    r.cricsheet = cs;
    r.label = EVIL;
    r.options = Object.assign({}, r.options, { credit: EVIL });
  });
  const id = a.box.DIPIN_REPLAYS[0].id;
  a.click('pref', { pref: 'match', value: `cs-${id}` });
  a.click('catch-up');
  await new Promise((ok) => setImmediate(ok));
  a.run(3000);
  a.click('open-settings'); a.click('open-lab'); a.click('whatif', { id: 'wicket' }); a.click('open-ask');
  a.click('close-sheets');
  a.click('step-away');
  a.run(30000);
  assert.match(a.html('board'), /&lt;img/, 'the names did get there, as text');
  assert.deepEqual(raw(a), []);
});

test('app: whatever an AI sends back is shown as text, or not at all', async () => {
  for (const reply of [{ headline: EVIL, lines: [EVIL, EVIL, EVIL], verdict: 'watch_now', verdict_reason: EVIL }, { headline: 'x', lines: ['a', 'b'], verdict: `relax"${EVIL}` }, { headline: 5, lines: 'no' }, EVIL, null]) {
    const a = open(undefined, (box) => { box.DipAI.json = async () => reply; box.DipAI.chat = async (t, o) => { o.onText(EVIL); return EVIL; }; });
    a.click('catch-up');
    await new Promise((ok) => setImmediate(ok));
    assert.match(a.html('catchup'), /cu-headline/);
    a.click('chip', { q: 'Who is winning?' });
    await new Promise((ok) => setImmediate(ok));
    assert.deepEqual(raw(a), []);
  }
});

test('app: one minute and one ball are said as one', () => {
  const a = open({ budget: 1 });
  a.run(12000);
  assert.match(a.html('plan'), /Your 1 minute is used up/);
  const b = open();
  b.click('step-away');
  for (let k = 0; k < 40 && !/ball/.test(b.html('lock-status').replace('0 balls', '')); k++) b.run(50);
  assert.match(b.html('lock-status'), /· 1 ball bowled/);
  b.click('come-back');
  assert.match(b.html('catchup'), /<b>1<\/b> ball<\/span>.*the ball you missed/s);
});

/* Someone clicking about at random, with settings from one end to the other.
   Only what is on screen is clicked: the lock screen while away, else an open
   sheet, else the page. After every step, all of the page is read. */
test('app: whatever is clicked, the page never shows a hole, a wrong plural or a certain forecast', () => {
  const index = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const ids = [...index.matchAll(/ id="([\w-]+)"/g)].map((m) => m[1]);
  const buttons = (html) => [...html.matchAll(/<button\b([^>]*)>/g)].map((m) => m[1]).filter((t) => t.includes('data-action=') && !/\sdisabled/.test(t)).map((t) => Object.fromEntries([...t.matchAll(/data-(\w+)="([^"]*)"/g)].map((x) => [x[1], x[2]])));
  const page = buttons(index).filter((b) => !['close-sheets', 'come-back', 'restart'].includes(b.action));
  const WRONG = [/undefined|NaN|Infinity|\[object/, /(?<![\d.])1 (minutes|balls|overs|runs|wickets)\b/, /(?<!\d)(0|100)% chance|\((0|100)%\)/, /(^|\s)-\d+ ?(min|ball|over|run)/];
  let steps = 0;
  for (const [seed, saved] of [[1, { budget: 1 }], [2, { budget: 2, strict: true, maxPings: 2, tolerance: 0.9 }], [3, { budget: 60, minSession: 30, tolerance: 0.01 }], [4, { budget: null, sensitivity: 'high' }]]) {
    const a = open(Object.assign({ runs: 100 }, saved)); // few futures: quick, and likelier to be unanimous
    const rng = a.box.DipEngine.rngFrom(seed);
    const pick = (l) => l[Math.floor(rng() * l.length)];
    const el = (id) => a.box.document.getElementById(id);
    for (const id of ['lock', 'sheet-settings', 'sheet-lab', 'sheet-ask']) el(id).hidden = true;
    const trail = [];
    for (let k = 0; k < 50; k++) {
      const on = !el('lock').hidden ? ['lock-notes', 'lock-foot'] : !el('sheet-settings').hidden ? ['settings'] : !el('sheet-lab').hidden ? ['lab-body'] : !el('sheet-ask').hidden ? ['ask-chips'] : ['plan', 'ahead', 'alerts', 'actions', 'catchup'];
      const here = on.flatMap((id) => buttons(a.html(id))).concat(on[0] === 'plan' ? page : on[0] === 'lock-notes' ? { action: 'come-back' } : { action: 'close-sheets' });
      const b = rng() < 0.45 ? null : pick(here);
      if (b) a.click(b.action, b); else a.run(pick([50, 500, 2500]));
      trail.push(b ? Object.values(b).join(':') : 'wait');
      steps++;
      for (const id of ids) {
        const text = `${a.html(id)} ${a.text(id)}`.replace(/<\/?[a-z][^>]*>/gi, (t) => (t.match(/(?:aria-label|title|style|d|points)="[^"]*"/g) || []).join(' ') || ' ').replace(/\s+/g, ' ');
        for (const w of WRONG) { const m = text.match(w); assert.ok(!m, `#${id}: "${m && text.slice(Math.max(0, m.index - 60), m.index + 60)}" after ${trail.slice(-6).join(' > ')}`); }
      }
    }
  }
  assert.equal(steps, 200);
});

test('app: no secret is shipped, and no code is built from strings', () => {
  for (const f of SCRIPTS.concat('index.html', 'styles.css')) {
    const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.ok(!/sk-[A-Za-z0-9_-]{16,}|AKIA[0-9A-Z]{16}|api[_-]?key\s*[:=]\s*['"][^'"]{8,}/i.test(s), f);
    if (/\.js$/.test(f)) assert.ok(!/\beval\(|new Function|document\.write/.test(s), f);
  }
});
