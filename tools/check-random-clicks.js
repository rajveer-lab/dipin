// Random clicks on the real app: app.js and views.js run in Node in the stand-in page of
// the tests (tests/page.js), from random saved settings, broken ones included. It clicks,
// types, asks and waits at random among whatever can be seen (the lock screen while away,
// else an open sheet, else the page), for whole matches, and after every step reads each
// part of the page for holes (undefined, NaN, null), wrong plurals, chances given as 0% or
// 100%, negative amounts and script let through. It also checks what the planner was given.
//   node tools/check-random-clicks.js [--sessions 5] [--seeds 701-706]
// Each seed runs in its own process, side by side, with 260 steps a session; the defaults
// are the 7,800 clicks of docs/TEST-REPORT.pdf. Exits with 1 if anything is found.
const fs = require('fs');
const path = require('path');
const sideBySide = require('./lib/side-by-side.js');

const args = process.argv.slice(2);
const opt = (name, d) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : d; };
const sessions = Number(opt('sessions', 5));
const seeds = sideBySide.range(opt('seeds', '701-706'));

if (args.includes('--one')) one(seeds[0]);
else {
  const t0 = Date.now();
  sideBySide(__filename, seeds.map((seed) => ['--sessions', String(sessions), '--seeds', String(seed), '--one'])).then((runs) => {
    const { total, issues } = sideBySide.merge(runs, 'total');
    const used = {};
    for (const r of runs) for (const [k, v] of Object.entries(r.used)) used[k] = (used[k] || 0) + v;
    const n = (v) => (v || 0).toLocaleString('en-US');
    console.log(`${n(total.steps)} random steps in ${n(total.sessions)} session${total.sessions === 1 ? '' : 's'} (seeds ${seeds.join(', ')}), ${n(Object.keys(used).length)} kinds of control used, ${n(total.reads)} reads of the page, ${n(total.plans)} plans checked. ${Math.round((Date.now() - t0) / 1000)} s.`);
    if (!Object.keys(issues).length) return console.log('No issues.');
    console.log('ISSUES');
    for (const [what, x] of Object.entries(issues)) console.log(`  ${what}: ${x.n}, for example ${String(x.eg).slice(0, 300)}`);
    process.exitCode = 1;
  }, (e) => { console.error(e.message); process.exitCode = 1; });
}

function one(seed) {
  const { ROOT: root, open } = require('../tests/page.js');
  let s = seed >>> 0;
  const rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const IDS = [...new Set([...index.matchAll(/id="([\w-]+)"/g)].map((m) => m[1]))];
  const decode = (t) => t.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  const controls = (html) => [...html.matchAll(/<(?:button|a)\b([^>]*data-action="[^"]+"[^>]*)>/g)].filter((m) => !/\sdisabled/.test(m[1])).map((m) => Object.fromEntries([...m[1].matchAll(/data-([\w-]+)="([^"]*)"/g)].map((x) => [x[1].replace(/-(\w)/g, (_, c) => c.toUpperCase()), decode(x[2])])));
  // Only what can be seen can be clicked: the lock screen while away, else an open sheet, else the page.
  const piece = (id) => { const at = index.indexOf(`id="${id}"`); return at < 0 ? '' : index.slice(index.lastIndexOf('<', at), index.indexOf(id === 'lock' ? '<!-- /lock -->' : '</section>', at) > 0 ? index.indexOf(id === 'lock' ? '<!-- /lock -->' : '</section>', at) : undefined); };
  const CLOSE = { action: 'close-sheets' };
  const PAGE = controls(index).filter((c) => !['close-sheets', 'come-back', 'dismiss-note'].includes(c.action));
  function reachable(a) {
    const el = (id) => a.box.document.getElementById(id);
    const of = (ids) => ids.flatMap((id) => controls(a.html(id)));
    if (!el('lock').hidden) return of(['lock-notes', 'lock-foot']).concat({ action: 'come-back' });
    if (!el('sheet-settings').hidden) return of(['settings']).concat(CLOSE);
    if (!el('sheet-lab').hidden) return of(['lab-body']).concat(CLOSE);
    if (!el('sheet-ask').hidden) return of(['chat', 'ask-chips']).concat(CLOSE);
    return PAGE.concat(of(['plan', 'ahead', 'alerts', 'actions', 'catchup', 'welcome', 'feed']));
  }
  const issues = {};
  const note = (what, eg) => { const x = issues[what] || (issues[what] = { n: 0, eg }); x.n++; };
  const used = {};
  const total = { sessions: 0, steps: 0, reads: 0, plans: 0 };
  const QUESTIONS = ['Can I leave for 10 minutes?', 'When should I come back?', 'What did I miss?', 'what if a wicket falls', 'How should I use my 20 minutes?', 'close finish?', 'who is winning', 'how sure are you', '<img src=x onerror=alert(1)>', 'x'.repeat(3000), '💥'];
  const FREE = [undefined, {}, { budget: null }, { budget: 1 }, { budget: 2, strict: true, maxPings: 2 }, { budget: 5, strict: true }, { budget: 60, maxPings: 20, minSession: 10 }, { budget: 240 }, { tolerance: 0.9 }, { tolerance: 0.01 }, { smart: false }, { runs: 300 }, { budget: 'ten', maxPings: -4, tolerance: 'x', fan: { profile: 'nobody', players: [1, null] }, match: 'nope' }, '{"broken', { fan: { profile: 'player', players: ['Q de Kock', 'V Kohli'], team: 'IND' } }, { fan: { profile: 'quiet' }, sensitivity: 'high' }, { lang: 'hi' }, { budget: 0.0001 }, { budget: 1e9 }];

  function read(a, where) {
    for (const id of IDS) {
      const html = `${a.html(id)} ${a.text(id)}`;
      if (!html.trim()) continue;
      total.reads++;
      const t = decode(html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');
      const attrs = [...html.matchAll(/(?:aria-label|title|style|d|x1|x2|y|y1|y2|cx|cy|width|height|points)="([^"]*)"/g)].map((m) => m[1]).join(' ; ');
      const hit = (re, what, text = t) => { const m = text.match(re); if (m) note(`${what} in #${id}`, `${text.slice(Math.max(0, m.index - 70), m.index + 90)} [${where}]`); };
      hit(/undefined|NaN|Infinity|\[object|\bnull\b|\$\{/, 'hole');
      hit(/undefined|NaN|Infinity|\[object/, 'hole in a drawing or label', attrs);
      hit(/(?<![\d.])1 (minutes|balls|overs|runs|wickets|pings)\b/, 'plural');
      hit(/(?<![\d.])(0|[2-9]|\d{2,}) (minute|ball|wicket|ping)\b(?! of| over|-)/, 'singular');
      hit(/(?<!\d)(0|100)% chance|\((0|100)%\)/, 'certainty');
      hit(/(^|\s)-\d+(\.\d+)? ?(min|ball|over|run|wicket)/, 'negative');
      hit(/<img src=x|onerror=alert/, 'script let through', html.replace(/&lt;[\s\S]*?&gt;/g, ''));
    }
  }

  process.on('unhandledRejection', (e) => note(`threw later: ${e.message}`, String(e.stack).split('\n').slice(1, 3).join(' | ')));
  for (let n = 0; n < sessions; n++) {
    const saved = pick(FREE);
    total.sessions++;
    const trail = [];
    const where = () => `${JSON.stringify(saved === undefined ? 'fresh' : saved).slice(0, 120)} after ${trail.slice(-5).join(' > ')}`;
    let a;
    try { a = open(saved === undefined ? undefined : saved); } catch (e) { note(`threw on opening: ${e.message}`, where()); continue; }
    for (const id of ['lock', 'sheet-settings', 'sheet-lab', 'sheet-ask', 'scrim']) a.box.document.getElementById(id).hidden = true;
    const err = (e) => note(`threw: ${e.message}`, `${where()} ${String(e.stack).split('\n').slice(1, 3).join(' | ')}`);
    for (let k = 0; k < 260; k++) {
      total.steps++;
      try {
        const r = rnd();
        if (r < 0.42) { const ms = pick([50, 500, 2000, 8000]); trail.push(`wait ${ms}`); a.run(ms); }
        else if (r < 0.46) { const ms = pick([1000, 60000]); trail.push(`asleep ${ms}`); a.sleep(ms); }
        else if (r < 0.50) { const q = pick(QUESTIONS); trail.push(`ask ${q.slice(0, 20)}`); a.click('chip', { q }); }
        else if (r < 0.53) { const v = pick(['7', '0', '-3', 'abc', '999', '2.5', '']); const form = pick(['leave', 'leave', 'budget']); const u = pick(['min', 'over', 'ball']); trail.push(`${form} ${v} ${u}`); if (/data-form="leave"/.test(a.html('plan'))) a.submit(form, { m: v, u }); }
        else {
          const here = reachable(a);
          const c = pick(here);
          if (c.action === 'restart' && rnd() < 0.8) continue;
          trail.push(`${c.action}${c.pref ? `:${c.pref}=${c.value}` : c.id ? `:${c.id}` : ''}`);
          used[c.action] = (used[c.action] || 0) + 1;
          a.click(c.action, c);
        }
        read(a, where());
      } catch (e) { err(e); break; }
    }
    total.plans += a.told.length;
    for (const o of a.told) {
      if (o.budget != null && !(o.budget >= 0 && o.budget <= 1e4)) note('planner given an odd budget', `${o.budget} ${where()}`);
      if (!(o.pings >= 0 && o.pings <= 20)) note('planner given odd pings', `${o.pings} ${where()}`);
    }
  }
  setImmediate(() => setImmediate(() => console.log(JSON.stringify({ total, used, issues }))));
}
