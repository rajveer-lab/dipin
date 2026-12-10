// Random matches: the engines behind the page on matches picked at random from the
// whole Cricsheet archive (rain, ties, super overs and odd files included), with random
// fans, limits and comings and goings. After each ball it checks that nothing throws,
// no figure is NaN or infinite, chances lie between 0 and 1, limits are kept, no
// sentence has a hole, a wrong plural or a chance of 0% or 100%, and that a ball gives
// the same answer once the rest of the match is loaded.
//   node tools/check-random-matches.js <cricsheet root> [--matches 34] [--seeds 501-506]
// Each seed runs in its own process, side by side; the defaults are the 204 matches of
// docs/TEST-REPORT.pdf. Exits with 1 if anything is found.
const path = require('path');
const sideBySide = require('./lib/side-by-side.js');

const args = process.argv.slice(2);
const opt = (name, d) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : d; };
const root = args[0];
if (!root || root.startsWith('--')) { console.error('usage: node tools/check-random-matches.js <cricsheet root> [--matches 34] [--seeds 501-506]'); process.exit(2); }
const N = Number(opt('matches', 34));
const seeds = sideBySide.range(opt('seeds', '501-506'));

if (args.includes('--one')) one(seeds[0]);
else {
  const t0 = Date.now();
  sideBySide(__filename, seeds.map((seed) => [root, '--matches', String(N), '--seeds', String(seed), '--one']), ['--max-old-space-size=2500']).then((runs) => {
    const { count, issues } = sideBySide.merge(runs, 'count');
    const slowest = runs.map((r) => r.slowest).sort((a, b) => b.ms - a.ms)[0];
    const n = (v) => (v || 0).toLocaleString('en-US');
    console.log(`${n(count.matches)} random match${count.matches === 1 ? '' : 'es'} (seeds ${seeds.join(', ')}), ${n(count.balls)} balls, ${n(count.texts)} sentences read, ${n(count.pings)} pings, ${n(count.views)} pages, ${n(count.questions)} questions, ${n(count.whatifs)} what-ifs, ${n(count.same)} answers compared with the finished match. Slowest ball ${slowest.ms} ms. ${Math.round((Date.now() - t0) / 1000)} s.`);
    if (!Object.keys(issues).length) return console.log('No issues.');
    console.log('ISSUES');
    for (const [what, x] of Object.entries(issues)) console.log(`  ${what}: ${x.n}, for example ${String(x.eg).slice(0, 300)}`);
    process.exitCode = 1;
  }, (e) => { console.error(e.message); process.exitCode = 1; });
}

function one(seed) {
  const R = (f) => require(path.join(__dirname, '..', f));
  const E = R('engine.js');
  const Cs = R('adapters/cricsheet.js');
  const LEVELS = R('data/levels.js');
  const D = R('tools/lib/dataset.js');
  const Brain = R('intel/brain.js');
  const Session = R('intel/session.js');
  const Notify = R('intel/notify.js');
  const Fan = R('intel/fan.js');
  const X = R('intel/explain.js');
  const Ask = R('intel/ask.js');
  const What = R('intel/whatif.js');
  const St = R('intel/state.js');

  let s = seed >>> 0;
  const rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const QUESTIONS = ['Can I leave for 10 minutes?', 'can i step away for 2 overs', 'How long can I leave?', 'When should I come back?', 'Why did I get that ping?', 'What did I miss?', 'What are the chances of a close finish?', 'What happens if the next ball is a wicket?', 'what if they hit a six', 'what if next ball is a four', 'what if two wickets fall', 'what if they get only 4 runs', 'what if they score 18', 'what if it is a dot ball', 'How many runs to get back in control?', 'How should I use my 20 minutes?', 'spend 45 minutes', 'Which over will be the most exciting?', 'How sure are you?', 'Why is the tension so high?', 'Why did the win chance change?', 'Why do you recommend coming back?', 'Who is winning?', 'can they win this', 'what is the risk if I go', 'is it safe to have dinner', 'hello there', '', '🏏🏏🏏', 'can i leave for 0 minutes', 'can i leave for 999 minutes'];

  const issues = {}; // what went wrong -> { n, e.g. }
  const count = { matches: 0, balls: 0, views: 0, texts: 0, pings: 0, same: 0, unavailable: 0, whatifs: 0, questions: 0, skipped: 0 };
  const bad = (what, eg) => { const x = issues[what] || (issues[what] = { n: 0, eg }); x.n++; };
  function numbers(o, where, at, depth = 0) {
    if (typeof o === 'number') { if (Number.isNaN(o)) bad(`NaN in ${where}`, at); else if (!Number.isFinite(o) && !/times|minutes2|span|^plan\.(advantage|values\.watch)$/.test(where)) bad(`infinite in ${where}`, at); return; }
    if (!o || typeof o !== 'object' || depth > 6 || ArrayBuffer.isView(o)) return;
    for (const [k, v] of Object.entries(o)) if (k !== 'bundle') numbers(v, `${where}.${Array.isArray(o) ? '#' : k}`, at, depth + 1);
  }
  const p01 = (p, what, at) => { if (p != null && !(p >= 0 && p <= 1)) bad(`${what} outside 0 to 1`, `${p} ${at}`); };
  function text(t, where, at) {
    count.texts++;
    if (typeof t !== 'string' || !t.trim()) return bad(`empty text: ${where}`, at);
    if (/undefined|NaN|\bnull\b|Infinity|\[object|function|\$\{/.test(t)) bad(`hole in text: ${where}`, `${t} ${at}`);
    if (/ {2}|\s[.,]|\.\.(?!\.)|,\.|^\s|\s$/.test(t)) bad(`punctuation: ${where}`, `${t} ${at}`);
    if (/(?<!\d)(0|100)% chance|\((0|100)%\)/.test(t)) bad(`certainty: ${where}`, `${t} ${at}`);
    if (/-\d+(\.\d+)? ?(min|ball|over|run|wicket)/.test(t)) bad(`negative amount: ${where}`, `${t} ${at}`);
    if (!/Hindi/.test(where) && /(?<![\d.])1 (minutes|balls|overs|runs|wickets)\b|(?<![\d.])(0|[2-9]|\d\d+) (minute|ball|wicket)\b(?!-)/.test(t)) bad(`plural: ${where}`, `${t} ${at}`);
  }

  const all = D.files([root]).sort(); // sorted, so every computer picks the same matches
  const t0 = Date.now();
  const worst = { ms: 0 };
  for (let k = 0; count.matches < N && k < N * 4; k++) {
    const file = pick(all);
    let cs;
    try { cs = D.read(file); } catch (e) { bad('unreadable file', file); continue; }
    if (cs.info.match_type !== 'T20' && cs.info.match_type !== 'IT20') { count.skipped++; continue; }
    const name = path.basename(file);
    let feed;
    try { feed = Cs.toFeed(cs, { id: name, levels: LEVELS }); } catch (e) { count.skipped++; if (!/no innings/.test(e.message)) bad(`reader: ${e.message}`, name); continue; }
    count.matches++;
    const fan = Fan.create(pick(Object.keys(Fan.PROFILES)));
    const teams = Object.values(feed.info.teams);
    const people = teams.flatMap((t) => t.players.map((p) => p.id));
    for (let j = Math.floor(rnd() * 4); j > 0 && people.length; j--) fan.players.push(pick(people));
    if (rnd() < 0.4) fan.team = pick(teams).id;
    for (let j = 0; j < 6; j++) if (rnd() < 0.3) Fan.feedback(fan, pick(Object.keys(Fan.SIGNAL)), { [pick(Fan.PARTS)]: rnd() });
    const rules = { budget: pick([null, 1, 2, 5, 15, 30, 60, 240, 1 + rnd() * 239]), strict: rnd() < 0.5, minSession: pick([1, 4, 10, 30]), pings: pick([0, 1, 2, 4, 6, 10, 20]), delay: pick([0, 1, 5, 15]) };
    const session = Session.create(rules, pick(['watching', 'away']));
    const notifier = Notify.create({ limit: session.rules.pings, sensitivity: pick(['low', 'normal', 'high']) });
    const groups = { tense: rnd() < 0.8, wickets: rnd() < 0.6, overs: rnd() < 0.5, breaks: rnd() < 0.8 };
    const tolerance = pick([0.01, 0.05, 0.15, 0.35, 0.9]);
    const settings = JSON.stringify({ name, seed, rules, tolerance, profile: fan.profile, fav: fan.players.length, team: fan.team });
    const m = E.createMatch(JSON.parse(JSON.stringify(feed.info)));
    const kept = []; // a few live answers, to compare with the finished match
    let leftAt = null;
    try {
      for (const item of feed.items) {
        const before = m.balls.length;
        E.push(m, item);
        if (m.balls.length === before) continue;
        const i = m.balls.length - 1;
        const d = m.balls[i];
        count.balls++;
        const at = `ball ${i} ${settings}`;
        Session.pass(session, i ? m.balls[i - 1] : null, d);
        p01(d.wp, 'win chance', at);
        if (!(d.tension >= 0 && d.tension <= 100)) bad('tension outside 0 to 100', at);
        // someone coming and going as they please
        const was = session.mode;
        if (rnd() < 0.03) { if (session.mode === 'watching') Session.leave(session); else Session.watch(session, rnd() < 0.5); }
        if (rnd() < 0.004) Session.extend(session, 10);
        if (rnd() < 0.002) Session.refill(session, { budget: pick([5, 30, 90]) });
        if (was === 'watching' && session.mode === 'away') leftAt = { i, view: null };
        const c = { session, notifier, fan, tolerance, runs: 40, groups };
        const a = performance.now();
        const had = Session.pingsLeft(session); // the plan on this ball is made before its ping is sent
        const { view: w, sent, held } = Brain.react(m, i, c);
        const took = performance.now() - a;
        if (took > worst.ms) Object.assign(worst, { ms: took, at });
        if (sent) { count.pings++; text(sent.title, 'ping title', at); text(sent.body, `ping ${sent.kind}`, at); text(X.ping(sent).text, 'why this ping', at); }
        for (const h of held) if (rnd() < 0.05) text(X.ping(h).text, 'why held', at);
        if (Notify.used(notifier) > session.rules.pings) bad('more pings than allowed', at);
        if (session.mode === 'away' && rules.strict && Session.usedUp(session) && sent && !sent.always) bad('pinged with no minutes left', at);
        // now and then, the whole page's worth
        if (rnd() < 0.06 || i === 0 || m.result) {
          const o = Object.assign(Brain.settingsOf(c), { runs: 80 });
          const v = w && !w.unavailable && rnd() < 0.5 ? w : Brain.think(m, i, o);
          count.views++;
          const pingsBefore = v === w ? had : Session.pingsLeft(session);
          if (v.unavailable) { count.unavailable++; bad(`cannot forecast: ${v.unavailable}`, at); continue; }
          if (leftAt && !leftAt.view) leftAt = { i, view: v };
          numbers(v.forecast, 'forecast', at);
          numbers(v.risk, 'risk', at);
          numbers(v.value, 'value', at);
          numbers(v.plan, 'plan', at);
          if (!v.st.over && v.risk.options) {
            let last = 0;
            for (const q of v.risk.options) { p01(q.risk, 'risk', at); if (q.risk < last - 1e-9) bad('risk falls with time', at); last = q.risk; }
            if (v.forecast.closeFinish) p01(v.forecast.closeFinish.chance, 'close finish', at);
            if (!v.forecast.over) for (const h of v.forecast.horizons) { p01(h.reach, 'reach', at); if (h.low > h.high) bad('band upside down', at); }
          }
          if (v.plan) {
            if (!['WAIT', 'NOTIFY_AND_RETURN', 'CONTINUE_WATCHING', 'WATCH_NOW'].includes(v.plan.action)) bad(`unknown action ${v.plan.action}`, at);
            if (v.plan.expected && v.plan.expected.minutes > v.plan.budget + 1e-6) bad('plans more minutes than there are', `${v.plan.expected.minutes} of ${v.plan.budget} ${at}`);
            if (v.plan.expected && session.mode === 'away' && v.plan.expected.visits > pingsBefore + 1e-9) bad('plans more visits than pings', `${v.plan.expected.visits} of ${pingsBefore} ${at}`);
          }
          if (v.value && !(v.value.value >= 0 && v.value.value <= 100)) bad('viewing value outside 0 to 100', at);
          for (const [n, f] of [['tension', () => X.tension(m, v.st)], ['back', () => X.back(m, v)], ['leave', () => X.leave(m, v)], ['leave 10', () => X.leave(m, v, 10)], ['leave 45', () => X.leave(m, v, 45)], ['plan', () => X.plan(m, v)], ['value', () => X.value(m, v)], ['win move', () => X.winMove(m, Math.max(0, i - 12), i)]]) text(f().text, n, at);
          for (let q = 0; q < 4; q++) {
            const ask = pick(QUESTIONS);
            count.questions++;
            const r = Ask.answer(ask, { match: m, view: v, pings: notifier.history, lastAway: null, replan: (min) => Brain.think(m, i, Object.assign({}, o, { budget: min })) });
            if (r) text(r.text, `ask ${r.intent}`, `“${ask}” ${at}`);
          }
          if (!v.st.over && !v.st.inningsOver) {
            const sc = pick(What.SCENARIOS);
            const x = What.compare(v.st, sc, { runs: 40, base: v.bundle, tolerance });
            count.whatifs++;
            if (x.possible) { p01(x.then.wp, 'what-if win chance', at); p01(x.likelihood, 'what-if chance', at); const bad2 = St.problem(x.state); if (bad2) bad(`what-if leads to ${bad2}`, at); } else text(x.why, 'what-if refused', at);
          }
          if (leftAt && leftAt.view && leftAt.i < i) { const r = X.review(m, leftAt.i, i, leftAt.view); if (r.text) { text(r.text, 'look back', at); text(r.textHi, 'look back, Hindi', at); } leftAt = null; }
          if (rnd() < 0.15) kept.push({ i, o: Object.assign({}, o, { fan: JSON.parse(JSON.stringify(fan)) }) });
        }
      }
      // the same ball, with the rest of the match loaded
      const short = E.createMatch(JSON.parse(JSON.stringify(feed.info)));
      let at = 0;
      for (const q of kept) {
        while (short.balls.length <= q.i) E.push(short, feed.items[at++]);
        const strip = (v) => JSON.stringify([v.forecast, v.risk && v.risk.options, v.risk && v.risk.safe, v.value, v.plan], (k, x) => (k === 'bundle' ? undefined : x));
        const live = strip(Brain.think(short, q.i, q.o));
        const later = strip(Brain.think(m, q.i, q.o));
        count.same++;
        if (live !== later && !(m.result && q.i === m.balls.length - 1)) bad('answer changes once later balls are loaded', `ball ${q.i} ${settings}`);
      }
    } catch (e) { bad(`threw: ${e.message}`, `${settings} ${String(e.stack).split('\n').slice(1, 4).join(' | ')}`); }
  }
  count.seconds = Math.round((Date.now() - t0) / 1000);
  console.log(JSON.stringify({ count, slowest: { ms: +worst.ms.toFixed(1), at: worst.at }, issues }));
}
