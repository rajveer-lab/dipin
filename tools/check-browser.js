/* Random clicks in a real browser. Start the app with `node serve.js`, open it, open the
   browser's console (F12) and paste this whole file. It clicks, types and picks at random
   among whatever can be seen: the lock screen while away, else an open sheet, else the
   page. After each step it reads the page for holes (undefined, NaN, null), chances given
   as 0% or 100%, wrong plurals, a page wider than the window and controls with no name for
   screen readers, and it collects every script error. It prints a summary when it ends,
   and window.__r has the details. To choose the seed and the number of steps, run
   `__seed = 2; __steps = 900;` before pasting.
   docs/TEST-REPORT.pdf: 900 steps in a 1024 x 768 window (seed 1), 900 at 375 x 812
   (seed 2) and 300 at 320 x 640 (seed 3). */
window.__r = { done: false, steps: 0, reads: 0, errors: [], bad: {}, used: {} };
(async () => {
  const R = window.__r;
  addEventListener('error', (e) => R.errors.push(e.message));
  addEventListener('unhandledrejection', (e) => R.errors.push(String(e.reason)));
  const oldErr = console.error;
  console.error = (...a) => { R.errors.push(a.join(' ').slice(0, 200)); oldErr.apply(console, a); };
  let s = window.__seed || 1;
  const rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const turn = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); });
  const wait = async (ms) => { const t = performance.now(); while (performance.now() - t < ms) await turn(); };
  const seen = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && !e.disabled && !e.closest('[hidden], [inert]') && getComputedStyle(e).visibility !== 'hidden'; };
  const $ = (q) => document.querySelector(q);
  const open = (e) => e && !e.hidden && e.getBoundingClientRect().height > 0;
  const named = (e) => (e.getAttribute('aria-label') || (e.getAttribute('aria-labelledby') || '').split(/\s+/).map((id) => (document.getElementById(id) || {}).textContent || '').join(' ') || [...(e.labels || [])].map((l) => l.textContent).join(' ') || e.textContent || e.title || e.getAttribute('alt') || e.placeholder || (e.matches('input[type=submit], input[type=button]') ? e.value : '') || '').trim();
  const note = (k, text) => { const l = R.bad[k] || (R.bad[k] = []); if (l.length < 5 && !l.includes(text)) l.push(text); };
  const BAD = { hole: /undefined|NaN|\bnull\b|Infinity|\[object/, certain: /(?<!\d)(0|100)% chance|\((0|100)%\)/, plural: /(?<![\d.])1 (minutes|balls|overs|runs|wickets)\b/ };
  const ASKS = ['Can I leave for ten minutes?', 'What if a wicket falls next ball?', 'When should I come back?', 'What did I miss?', 'close finish?', 'asdf', '<b>x</b>', 'how long can I leave', 'I have 12 minutes'];
  for (let i = 0; i < (window.__steps || 900); i++) {
    const top = open($('#lock')) ? $('#lock') : ['#sheet-settings', '#sheet-lab', '#sheet-ask'].map($).find(open) || document;
    const list = [...top.querySelectorAll('[data-action], summary, select, input, button')].filter(seen);
    const e = pick(list.length ? list : [...document.querySelectorAll('[data-action]')]);
    const name = e.dataset.action || e.id || e.tagName.toLowerCase();
    R.used[name] = (R.used[name] || 0) + 1;
    if (e.matches('select')) { e.selectedIndex = Math.floor(rnd() * e.options.length); e.dispatchEvent(new Event('change', { bubbles: true })); }
    else if (e.matches('input[type=range]')) { e.value = Number(e.min || 0) + rnd() * (Number(e.max || 100) - Number(e.min || 0)); e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }
    else if (e.matches('input[type=number]')) { e.value = pick(['', '0', '1', '7', '20', '45', '999', '-3']); e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); if (e.form) e.form.requestSubmit(); }
    else if (e.matches('input:not([type=checkbox]):not([type=radio])')) { e.value = pick(ASKS); e.dispatchEvent(new Event('input', { bubbles: true })); if (e.form) e.form.requestSubmit(); }
    else e.click();
    R.steps++;
    await wait(45);
    const text = document.body.innerText;
    R.reads++;
    for (const [k, re] of Object.entries(BAD)) { const m = text.match(re); if (m) note(k, `${name}: ${text.slice(Math.max(0, m.index - 50), m.index + 50).replace(/\n/g, ' | ')}`); }
    if (document.documentElement.scrollWidth > innerWidth + 1) note('wide', `${name}: ${document.documentElement.scrollWidth} of ${innerWidth}`);
    // what a screen reader offers as a control; a plain backdrop that closes a sheet is not one
    for (const c of [...document.querySelectorAll('button, a[href], input, select, textarea, summary, [role=button], [tabindex]:not([tabindex="-1"])')].filter(seen)) if (!named(c)) note('unnamed', `${c.tagName.toLowerCase()}${c.id ? `#${c.id}` : ''}${c.dataset.action ? `[${c.dataset.action}]` : ''}`);
  }
  R.done = true;
  const found = Object.keys(R.bad).length + R.errors.length;
  console.log(`${R.steps} random steps in a ${innerWidth} x ${innerHeight} window, ${Object.keys(R.used).length} kinds of control used: ${found ? 'ISSUES' : 'no issues'}`);
  if (found) console.log(JSON.stringify({ errors: R.errors, bad: R.bad }, null, 1));
})().catch((e) => { window.__r.errors.push(`test: ${e.stack}`); window.__r.done = true; });
'started';
