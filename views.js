/* The predictive parts of the page, as functions from numbers to markup: the
   plan card, the forecast chart, and Behind the numbers. They decide nothing;
   app.js hands them what intel/ worked out. Observed, predicted and
   hypothetical numbers are always labelled as such, and drawn differently. */
(function () {
  'use strict';
  const E = window.DipEngine;
  const X = window.DipExplain;
  const Fan = window.DipFan;
  const Risk = window.DipRisk;
  const What = window.DipWhatIf;
  const { pct, chance, about, overName, plural, cap } = X;
  const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const n1 = (v) => v.toFixed(1);
  const minsLeft = (left) => `${left < 1 ? '&lt;1' : Math.round(left)} min`; // only asked while some are left

  // ---------- the plan card ----------
  /* c: { match, view, stale, mode, budget: { total, used, left, over, usedUp,
     strict } (total null for no limit), pick (minutes asked about), custom } */
  function plan(c) {
    const { view: v, match } = c;
    const head = (note) => `<div class="card-head"><h2 class="card-title">Your plan</h2><span class="meta">${note || ''}</span></div>`;
    if (!v) return `${head()}<p class="empty">Playing out the rest of the match…</p>`;
    if (v.unavailable) return `${head()}<p class="empty">No forecast for this ball (${esc(v.unavailable)}). Tension and alerts still work.</p>`;
    const { st } = v;
    if (st.over) return '';
    const r = v.risk;
    const back = X.back(match, v);
    const safe = r.safe;
    const safeBig = safe.anyBall ? 'Stay' : safe.untilEnd ? 'Till the end' : `${safe.minutes < 10 ? Math.floor(safe.minutes) : Math.floor(safe.minutes / 5) * 5} min`;
    const safeSub = safe.anyBall ? 'it could turn any ball' : safe.untilEnd ? `${chance(r.whole.risk)} chance of missing anything` : `until about ${esc(overName(safe.back, st))}`;
    const backBig = back.when === 'now' ? 'Now' : back.when ? `Over ${back.when.over}` : back.decision === 'none' ? 'Done' : 'No rush';
    const settled = v.plan && v.plan.why === 'settled';
    const backSub = back.when === 'now' ? (settled ? 'or go, it’s up to you' : v.plan && v.plan.why === 'session' ? 'you’ve just sat down' : 'best use of your time') : back.when ? (back.when.inn !== st.inn ? 'of the chase' : `${esc(about(Risk.minutesTo(v.bundle, back.when)))} away`) : back.decision === 'none' ? 'viewing time used' : 'we will call you';
    const b = c.budget;
    const left = Math.max(0, b.left);
    // Counted, never enforced: the page can't and shouldn't stop anyone watching.
    const spent = !b.usedUp ? '' : `
      <div class="spent" role="status"><p><b>Your ${plural(b.total, 'minute')} ${b.total === 1 ? 'is' : 'are'} used up${b.over >= 1 ? `, by ${plural(Math.round(b.over), 'minute')}` : ''}.</b> ${b.strict ? 'Dip In won’t suggest more viewing, and only the innings break and the result will ping you.' : 'Carry on if you like. Away, only a live last over or the result will ping you.'}</p>
        <div class="rate"><button type="button" class="mini" data-action="extend" data-minutes="10">10 more minutes</button><button type="button" class="mini" data-action="refill">Start my time again</button></div></div>`;
    const note = c.stale ? `<span class="stale">As of ${esc(match.balls[v.idx].label)}, updating</span>` : `After ${esc(match.balls[v.idx].label)}`;
    const opts = r.options.map((o) => {
      const on = c.pick === o.minutes;
      return `<button type="button" class="leave-opt r-${o.band}" data-action="leave-pick" data-minutes="${o.minutes}" aria-pressed="${on}"><span>${o.minutes} min</span><b>${chance(o.risk)}</b></button>`;
    }).join('');
    const asked = c.pick != null ? X.leave(match, v, c.pick) : null;
    const p = X.plan(match, v);
    return `${head(note)}
      <dl class="facts">
        <div><dt>Safe to step away</dt><dd><b>${safeBig}</b><small>${safeSub}</small></dd></div>
        <div><dt>Best time to watch</dt><dd><b>${backBig}</b><small>${backSub}</small></dd></div>
        <div><dt>Viewing time</dt><dd>${b.total == null ? '<b>No limit</b><small>pings whenever it’s good</small>' : b.usedUp ? `<b>Used up</b><small>${b.over >= 1 ? `${Math.round(b.over)} min over ${b.total}` : `all ${b.total} min`}</small>` : `<b>${minsLeft(left)}</b><small>left of ${b.total}</small>`}</dd></div>
      </dl>
      ${b.total == null ? '' : `<div class="meter-bar" role="img" aria-label="${Math.round(left)} of ${plural(b.total, 'minute')} left"><i style="width:${Math.min(100, (100 * left) / b.total).toFixed(1)}%"></i></div>`}
      ${spent || `<p class="plan-why"><b>Why:</b> ${esc(back.text)}${v.plan && v.plan.action === 'WAIT' && v.plan.why === 'value' ? '' : v.plan ? ` ${esc(p.text)}` : ''}</p>`}
      <div class="leave">
        <p class="leave-q" id="leave-q">If I leave for… <span>chance of missing something</span></p>
        <div class="leave-opts" role="group" aria-labelledby="leave-q">${opts}</div>
        <form class="leave-custom" data-form="leave"><label for="leave-min">Or</label><input id="leave-min" name="m" type="number" inputmode="numeric" min="1" max="120" placeholder="20" value="${c.custom ? esc(c.custom.value) : ''}"><select name="u" aria-label="Unit"><option value="min">minutes</option><option value="over"${c.custom && c.custom.unit === 'over' ? ' selected' : ''}>overs</option><option value="ball"${c.custom && c.custom.unit === 'ball' ? ' selected' : ''}>balls</option></select><button type="submit" class="mini">Check</button></form>
        ${c.custom && c.custom.text ? `<p class="leave-a">${esc(c.custom.text)}</p>` : asked ? `<p class="leave-a">${esc(asked.text)}</p>` : ''}
      </div>
      <p class="fine">Estimates from ${v.runs.toLocaleString('en-US')} simulated futures, not promises. ${r.estimated ? 'Minutes are estimated at about 4 an over, not clocked.' : 'Minutes follow the pace of this match.'} <button type="button" class="linkish" data-action="open-lab">Behind the numbers</button></p>`;
  }

  // ---------- what's coming: observed and predicted tension ----------
  const charts = {}; // readings behind each chart, for the pointer
  function forecast(c, id, wide) {
    const { view: v, match } = c;
    if (!v || v.unavailable || v.st.over || v.forecast.over) return '';
    const { st, forecast: f } = v;
    const B = match.balls;
    const W = wide ? 640 : 360;
    const H = wide ? 250 : 200;
    const X0 = 30, X1 = W - 8, Y0 = 26, Y1 = H - 30;
    const pos = (d) => (d.inn - 1) * 120 + d.legalBalls;
    const here = pos(B[st.idx]);
    const BACK = wide ? 60 : 30;
    const ahead = f.path.length;
    const from = Math.max(0, here - BACK);
    const to = here + Math.max(12, ahead);
    const x = (k) => X0 + ((k - from) / (to - from)) * (X1 - X0);
    const y = (t) => Y1 - (t / 100) * (Y1 - Y0);
    const seen = [];
    for (let i = 0; i <= st.idx; i++) if (pos(B[i]) >= from) seen.push({ k: pos(B[i]), t: B[i].tension, d: B[i] });
    const path = f.path.slice(0, ahead).map((p) => Object.assign({ k: here + p.ball }, p));
    const pt = (k, t) => `${x(k).toFixed(1)},${y(t).toFixed(1)}`;
    const band = path.length ? `M${pt(here, st.tension)} ${path.map((p) => `L${pt(p.k, p.high)}`).join(' ')} ${path.slice().reverse().map((p) => `L${pt(p.k, p.low)}`).join(' ')} Z` : '';
    // The best time to watch: the plan's if there is a budget, else the likeliest tense stretch.
    const planned = v.plan && v.plan.windows && v.plan.windows.length > 0;
    const w = planned ? v.plan.windows[v.plan.windows.length - 1] : f.window.found ? f.window : null;
    let shade = '';
    if (w) {
      const a = Math.max(here, (w.from.inn - 1) * 120 + (w.from.over - 1) * 6);
      const z = Math.min(to, (w.to.inn - 1) * 120 + w.to.over * 6);
      if (z - a >= 2) shade = `<rect class="fc-window" x="${x(a).toFixed(1)}" y="${Y0}" width="${(x(z) - x(a)).toFixed(1)}" height="${Y1 - Y0}" rx="4"/>`;
    }
    const overs = [];
    for (let k = Math.ceil(from / 6) * 6; k <= to; k += 6) { const o = (k % 120) / 6; if (k % (to - from > 70 ? 24 : 12) === 0) overs.push(`<text x="${x(k).toFixed(1)}" y="${Y1 + 13}" text-anchor="middle">${k % 120 === 0 ? (k === 120 ? 'break' : k === 240 ? 'end' : 0) : o}</text>`); }
    const grid = [0, 50, 100].map((t) => `<line class="grid" x1="${X0}" x2="${X1}" y1="${y(t)}" y2="${y(t)}"/><text x="${X0 - 5}" y="${y(t) + 3.5}" text-anchor="end">${t}</text>`).join('');
    const hot = `<line class="fc-hot" x1="${X0}" x2="${X1}" y1="${y(70)}" y2="${y(70)}"/><text x="${X0 + 3}" y="${y(70) - 4}">tense: 70</text>`;
    const nx = x(here);
    charts[id] = { W, X0, X1, from, to, rows: seen.map((s) => ({ k: s.k, head: `${match.info.teams[s.d.inn === 1 ? match.first : match.chase].short} ${s.d.label}`, value: s.t, sub: 'tension, happened' })).concat(path.map((p) => ({ k: p.k, head: `${p.ball} ball${p.ball === 1 ? '' : 's'} from now`, value: `${Math.round(p.low)} to ${Math.round(p.high)}`, sub: `forecast, middle ${Math.round(p.median)}` }))), y: Y0, y1: Y1 };
    const h = f.horizons[2];
    return `
      <div class="fc" data-chart="${id}">
        <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Tension so far and forecast. Now ${st.tension}. Over the next ${plural(h.covered, 'ball')} it is forecast to average between ${Math.round(h.low)} and ${Math.round(h.high)}, with ${X.aPct(h.reach)} chance of reaching 70.">
          ${shade}${grid}${hot}
          <path class="fc-band" d="${band}"/>
          ${path.length ? `<polyline class="fc-mid" points="${pt(here, st.tension)} ${path.map((p) => pt(p.k, p.median)).join(' ')}"/>` : ''}
          <polyline class="fc-seen" points="${seen.map((s) => pt(s.k, s.t)).join(' ')}"/>
          <line class="fc-now" x1="${nx.toFixed(1)}" x2="${nx.toFixed(1)}" y1="${Y0 - 12}" y2="${Y1}"/>
          <text class="fc-side" x="${(nx - 6).toFixed(1)}" y="${Y0 - 8}" text-anchor="end">Happened</text>
          <text class="fc-side" x="${(nx + 6).toFixed(1)}" y="${Y0 - 8}">Forecast</text>
          <circle class="fc-dot" cx="${nx.toFixed(1)}" cy="${y(st.tension).toFixed(1)}" r="4.5"/>
          ${overs.join('')}
          <text x="${((X0 + X1) / 2).toFixed(1)}" y="${H - 4}" text-anchor="middle">over</text>
          <g class="fc-cross" hidden><line y1="${Y0}" y2="${Y1}"/></g>
        </svg>
        <div class="tip" hidden></div>
      </div>
      <div class="legend">
        <span><i class="k-seen"></i>Tension so far</span>
        <span><i class="k-mid"></i>Forecast</span>
        <span><i class="k-band"></i>8 in 10 futures</span>
        ${shade ? `<span><i class="k-window"></i>${planned ? 'Best use of your time' : 'Likeliest tense stretch'}</span>` : ''}
      </div>`;
  }
  function ahead(c) {
    const { view: v } = c;
    if (!v || v.unavailable || v.st.over || v.forecast.over) return '';
    const f = v.forecast;
    const names = ['Next over', 'Next 2 overs', 'Next 3 overs'];
    const w = f.window;
    return `
      <div class="card-head"><h2 class="card-title">What's coming</h2><span class="meta">${c.stale ? '<span class="stale">updating</span>' : 'forecast, not fact'}</span></div>
      ${forecast(c, 'ahead')}
      <h3 class="sub-title chances-title">Chance it turns tense</h3>
      <div class="chances">${f.horizons.map((h, i) => `<div><span>${names[i]}</span><b>${chance(h.reach)}</b></div>`).join('')}</div>
      <p class="fine">${w.found ? `Likeliest tense stretch: ${w.from.slot === w.to.slot ? esc(overName(w.from, v.st)) : `overs ${w.from.over} to ${w.to.over}${w.from.inn !== v.st.inn ? ' of the chase' : ''}`}.` : 'No stretch stands out as likely to be tense.'} “Turns tense” means tension reaches 70 after at least one ball.${f.critical.balls ? ` It stays there for three balls running at some point in ${pct(f.critical.chance)} of futures.` : ''}${f.closeFinish ? ` Chance of a close finish: ${chance(f.closeFinish.chance)}.` : ''}</p>`;
  }

  // One pointer readout for every forecast chart.
  function hover(el, ev) {
    const c = charts[el.dataset.chart];
    const svg = el.querySelector('svg');
    const tip = el.querySelector('.tip');
    const cross = el.querySelector('.fc-cross');
    if (!c || !ev) { tip.hidden = true; cross.setAttribute('hidden', ''); return; }
    const box = svg.getBoundingClientRect();
    const vx = ((ev.clientX - box.left) / box.width) * c.W;
    const k = c.from + ((vx - c.X0) / (c.X1 - c.X0)) * (c.to - c.from);
    let best = null;
    for (const r of c.rows) if (!best || Math.abs(r.k - k) <= Math.abs(best.k - k)) best = r;
    if (!best) return;
    const px = c.X0 + ((best.k - c.from) / (c.to - c.from)) * (c.X1 - c.X0);
    const line = cross.firstElementChild;
    line.setAttribute('x1', px);
    line.setAttribute('x2', px);
    cross.removeAttribute('hidden');
    tip.replaceChildren();
    for (const [tag, text] of [['b', best.value], ['span', best.sub], ['small', best.head]]) { const n = document.createElement(tag); n.textContent = text; tip.append(n); }
    tip.hidden = false;
    const left = (px / c.W) * box.width;
    tip.style.left = `${Math.max(0, Math.min(box.width - tip.offsetWidth, left - tip.offsetWidth / 2))}px`;
  }

  // ---------- Behind the numbers ----------
  const tile = (label, value, sub, kind) => `<div class="tile"><span>${label}${kind ? `<em class="kind k-${kind}">${{ now: 'now', pred: 'forecast', you: 'for you' }[kind]}</em>` : ''}</span><b>${value}</b><small>${sub || ''}</small></div>`;
  const bar = (label, share, value) => `<li><span>${esc(label)}</span><i><u style="width:${Math.max(1, Math.min(100, 100 * share)).toFixed(1)}%"></u></i><b>${value}</b></li>`;
  const table = (head, rows, cls) => `<div class="scroll"><table class="${cls || ''}"><thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr${r.cls ? ` class="${r.cls}"` : ''}>${r.cells.map((x, i) => (i ? `<td>${x}</td>` : `<th scope="row">${x}</th>`)).join('')}</tr>`).join('')}</tbody></table></div>`;

  function labLive(c) {
    const { view: v, match } = c;
    const { st, forecast: f } = v;
    const T = match.info.teams;
    const why = X.tension(match, st);
    const val = X.value(match, v);
    const h = f.horizons;
    const win = X.winMove(match, Math.max(0, st.idx - 12), st.idx);
    return `
      <div class="tiles">
        ${tile(`${esc(T[match.chase].short)} to win`, pct(st.wp), `${esc(T[match.first].short)} ${pct(1 - st.wp)}`, 'now')}
        ${tile('Match tension', st.tension, 'the same for everyone', 'now')}
        ${tile('Viewing value', v.value.value, 'next two overs', 'you')}
        ${tile(`Turns tense within ${plural(h[2].covered, 'ball')}`, chance(h[2].reach), `±${Math.max(1, Math.round(196 * h[2].reachError))} from sampling`, 'pred')}
        ${f.closeFinish ? tile('Close finish', chance(f.closeFinish.chance), 'by 8 runs or fewer, or 4 balls or fewer left', 'pred') : ''}
      </div>
      <p>${esc(why.text)} ${esc(win.text)}</p>
      <p>${esc(val.text)}</p>
      <div class="cols">
        <div><h4>What makes the tension</h4><ul class="bars">${why.factors.map((x) => bar(x.label, x.value, pct(x.value))).join('')}</ul></div>
        <div><h4>What makes it good for you</h4>${v.value.reasons.length ? `<ul class="bars">${v.value.reasons.slice(0, 5).map((x) => bar(x.label, x.share / v.value.reasons[0].share, `${Math.round(100 * x.share)} pts`)).join('')}</ul>` : '<p class="empty">Nothing you care about is on just now.</p>'}</div>
      </div>
      ${forecast(c, 'lab', true)}
      ${table(['Looking ahead', 'Average', '8 in 10 futures', 'While it’s on', 'Peak', 'Reaches 70', 'Phase starts', 'Phase completes'], h.map((x) => ({ cells: [plural(x.covered, 'ball'), Math.round(x.mean), `${Math.round(x.low)} to ${Math.round(x.high)}`, Math.round(x.meanPlayed), Math.round(x.peak), chance(x.reach), chance(x.phaseStarts), chance(x.phaseCompletes)] })))}
      <p class="fine">“Average” counts 0 for any balls after the match has ended; “while it’s on” leaves them out. A phase is 70 or more for three legal balls running: it can start inside the stretch and complete after it. The range is how differently the match could go. It is not a confidence interval.</p>`;
  }

  function labTime(c) {
    const { view: v, match, budget: b, pings } = c;
    const p = v.plan;
    if (!p) return '<p>No viewing limit is set, so there is nothing to ration. Set one in Settings and Dip In plans the best use of it.</p>';
    const x = X.plan(match, v);
    const st = v.st;
    const act = { WATCH_NOW: 'Keep watching', NOTIFY_AND_RETURN: 'Watch now', WAIT: p.why === 'budget' ? 'Time used up' : c.mode === 'watching' ? 'You can go' : 'Save your time' }[p.action];
    const slots = (p.byOver || []).filter((s) => s.watch > 0.005);
    const cols = (p.byOver || []).length ? `<div class="over-cols" role="img" aria-label="How often the plan has you watching each over to come">${p.byOver.map((s) => `<span title="${s.slot < 20 ? 'First innings' : 'Chase'} over ${(s.slot % 20) + 1}: ${pct(s.watch)}"><i style="height:${(100 * s.watch).toFixed(0)}%"></i><em>${(s.slot % 20) + 1}</em></span>`).join('')}</div>` : '';
    return `
      <div class="tiles">
        ${tile('Do this', act, p.session ? `for ${about(p.session)}` : p.next ? `back around ${overName(p.next, st)}` : '', 'pred')}
        ${tile('Viewing time', b.usedUp ? 'Used up' : minsLeft(b.left), `${Math.round(b.used)} used of ${b.total}${b.over >= 1 ? ', over your limit' : ''}`)}
        ${tile('Pings', `${pings.used} of ${pings.limit}`, `${Math.max(0, pings.limit - pings.used)} left`)}
        ${p.expected ? tile('Expected to use', `${Math.round(p.expected.minutes)} min`, `${chance(p.expected.unused)} chance nothing is worth it`, 'pred') : ''}
        ${p.absence ? tile('Missing something first', chance(p.absence.risk), p.absence.risk <= v.risk.tolerance ? `within the ${pct(v.risk.tolerance)} you accept` : `over the ${pct(v.risk.tolerance)} you accept`, 'pred') : ''}
      </div>
      <p>${esc(x.text)}</p>
      ${slots.length ? `<h4>How often the plan has you watching each over</h4>${cols}` : ''}
      ${p.values && Number.isFinite(p.values.watch) ? `<p class="fine">Worth of watching now ${n1(p.values.watch)}, of waiting ${n1(p.values.skip)}, in minutes of perfect cricket. A call-back costs you ${n1(p.pingCost)}. The plan is worked out again as the match moves.</p>` : ''}`;
  }

  function labLeave(c) {
    const { view: v } = c;
    const r = v.risk;
    const W = 640, H = 220, X0 = 40, X1 = 630, Y0 = 12, Y1 = 180, M = 30;
    const x = (m) => X0 + (m / M) * (X1 - X0);
    const y = (p) => Y1 - p * (Y1 - Y0);
    const pts = Array.from({ length: 61 }, (_, i) => i / 2).map((m) => `${x(m).toFixed(1)},${y(Risk.at(r, m)).toFixed(1)}`).join(' ');
    const s = Math.min(M, r.safe.minutes);
    const kinds = r.kinds;
    return `
      <p>${esc(X.leave(c.match, v).text)}</p>
      <div class="fc-static"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Chance of missing something by minutes away. It passes ${pct(r.tolerance)} at about ${plural(Math.round(r.safe.minutes), 'minute')}.">
        ${[0, 0.25, 0.5, 0.75, 1].map((p) => `<line class="grid" x1="${X0}" x2="${X1}" y1="${y(p)}" y2="${y(p)}"/><text x="${X0 - 6}" y="${y(p) + 3.5}" text-anchor="end">${100 * p}%</text>`).join('')}
        ${[0, 5, 10, 15, 20, 25, 30].map((m) => `<text x="${x(m)}" y="${Y1 + 15}" text-anchor="middle">${m}</text>`).join('')}
        <text x="${(X0 + X1) / 2}" y="${H - 6}" text-anchor="middle">minutes away</text>
        <line class="fc-hot" x1="${X0}" x2="${X1}" y1="${y(r.tolerance)}" y2="${y(r.tolerance)}"/><text x="${X1}" y="${y(r.tolerance) - 5}" text-anchor="end">your limit: ${pct(r.tolerance)}</text>
        <polyline class="fc-risk" points="${pts}"/>
        <circle class="fc-dot accent" cx="${x(s).toFixed(1)}" cy="${y(Risk.at(r, s)).toFixed(1)}" r="5"/>
      </svg></div>
      ${table(['Away for', 'Anything'].concat(kinds.map((k) => X.SHORT[k])), r.options.map((o) => ({ cells: [`${o.minutes} min`, `<b>${chance(o.risk)}</b>`].concat(kinds.map((k) => chance(o.by[k]))) })))}
      <p class="fine">“Anything” counts a future once however much happens in it, so it is less than the kinds added up. A big swing is 20 points of win chance since you left; a set batter has 30 or more.</p>`;
  }

  function labWhatIf(c) {
    const { whatif: w, view: v, match } = c;
    const chips = What.SCENARIOS.map((s) => `<button type="button" data-action="whatif" data-id="${s.id}" aria-pressed="${!!w && w.scenario.id === s.id}">${esc(s.label)}</button>`).join('');
    let out = '<p class="empty">Pick something that hasn’t happened, to see what it would change.</p>';
    if (w && !w.possible) out = `<p class="empty">${w.kind === 'ends early' ? 'It would be over first.' : 'Not from here.'} ${esc(w.why)}</p>`;
    else if (w) {
      const T = match.info.teams;
      const bat = w.state.bat;
      const of = (wp) => pct(bat === match.chase ? wp : 1 - wp);
      const go = (s) => (s.over ? 'match over' : s.inningsOver ? 'innings over' : s.safe.anyBall ? 'stay' : s.safe.untilEnd ? 'till the end' : `${Math.floor(s.safe.minutes)} min`);
      const win = (s) => (s.over || !s.window || !s.window.found ? 'none' : `overs ${s.window.from.over} to ${s.window.to.over}`);
      const score = (s) => `${s.total}/${s.wkts} (${E.oversLabel(s.legal)})`;
      out = `<p>${esc(window.DipAsk.whatIf(match, w))}</p>
        ${table(['', 'As it stands', 'If it happened'], [
          ['Score', score(w.now), score(w.then)], [`${esc(T[bat].short)} to win`, of(w.now.wp), of(w.then.wp)], ['Tension', w.now.tension, w.then.over ? 'over' : w.then.tension],
          ['Turns tense within 18 balls', chance(w.now.reach18), w.then.over ? 'over' : chance(w.then.reach18)], ['Safe to step away', go(w.now), go(w.then)], ['Likeliest tense stretch', win(w.now), win(w.then)],
        ].map((cells) => ({ cells })), 'hypo')}
        <p class="fine">Hypothetical. ${w.likelihood == null ? '' : `Exactly this happens by itself in ${pct(w.likelihood)} of simulated futures${w.loose ? `, and ${esc(w.loose.label)} in ${pct(w.loose.chance)}` : ''}. `}${w.then.over ? '' : `The change in turning tense is good to about ±${Math.max(1, Math.round(196 * w.change.reach18Error))} points.`}</p>`;
    }
    const r = What.runsToRegain(v.st, v.bundle);
    const who = match.info.teams[v.st.bat].short;
    const regain = !r.possible || r.ahead || r.runs == null ? '' : `<p>${esc(who)} need about <b>${r.runs}</b> off the next ${plural(r.balls, 'ball')} without losing a wicket to get back to 50-50. They manage that in ${pct(r.likelihood)} of futures.</p>`;
    return `<div class="chips">${chips}</div>${out}${regain}`;
  }

  function labPings(c) {
    const sent = c.sent.filter((s) => s.alert.checks).slice(-4).reverse();
    const held = c.held.slice(-5).reverse();
    const row = (a) => `<li><b>${esc(a.title)}</b> <em class="kind k-${a.tag ? 'pred' : 'now'}">${a.tag || 'happened'}</em><span>${esc(X.ping(a).text)}</span></li>`;
    return `<div class="cols"><div><h4>Sent</h4>${sent.length ? `<ul class="log">${sent.map((s) => row(s.alert)).join('')}</ul>` : '<p class="empty">None yet. Step away and they will show up here with their reasons.</p>'}</div>
      <div><h4>Held back</h4>${held.length ? `<ul class="log">${held.map(row).join('')}</ul>` : '<p class="empty">Nothing held back yet.</p>'}</div></div>`;
  }

  // ---------- evaluation: results of tools/backtest.js, or an honest blank ----------
  const iv = (x, f) => `${f(x.v)} <small>(${f(x.lo)} to ${f(x.hi)})</small>`;
  function calibration(title, bins, said) {
    const S = 220, P = 30;
    const at = (p) => P + p * (S - P - 8);
    const top = Math.max(...bins.map((b) => b.n));
    return `<figure><h4>${title}</h4><svg viewBox="0 0 ${S} ${S}" role="img" aria-label="${title}: ${bins.map((b) => `said ${Math.round(100 * b.said)}%, happened ${Math.round(100 * b.real)}%`).join('; ')}">
      ${[0, 0.5, 1].map((p) => `<line class="grid" x1="${P}" x2="${S - 8}" y1="${S - at(p)}" y2="${S - at(p)}"/><text x="${P - 5}" y="${S - at(p) + 3.5}" text-anchor="end">${100 * p}</text><text x="${at(p)}" y="${S - P + 14}" text-anchor="middle">${100 * p}</text>`).join('')}
      <line class="fc-hot" x1="${at(0)}" y1="${S - at(0)}" x2="${at(1)}" y2="${S - at(1)}"/>
      <polyline class="cal-line" points="${bins.map((b) => `${at(b.said).toFixed(1)},${(S - at(b.real)).toFixed(1)}`).join(' ')}"/>
      ${bins.map((b) => `<circle class="cal" cx="${at(b.said).toFixed(1)}" cy="${(S - at(b.real)).toFixed(1)}" r="${(4 + 4 * Math.sqrt(b.n / top)).toFixed(1)}"><title>Said ${Math.round(100 * b.said)}%, happened ${Math.round(100 * b.real)}% (${b.n.toLocaleString('en-US')} forecasts)</title></circle>`).join('')}
      <text x="${(P + S) / 2}" y="${S - 2}" text-anchor="middle">said, %</text>
    </svg><figcaption class="fine">${said}</figcaption></figure>`;
  }
  function compare(title, sub, rows, key, fmt) {
    const top = Math.max(...rows.map((r) => r[key].v)) || 1;
    return `<div class="cmp"><h4>${title}</h4><p class="fine">${sub}</p><ul class="bars">${rows.map((r) => `<li class="${r.ours ? 'ours' : ''}"><span>${esc(r.label)}</span><i><u style="width:${((100 * r[key].v) / top).toFixed(1)}%"></u></i><b>${fmt(r[key].v)}</b></li>`).join('')}</ul></div>`;
  }
  function labResults(bench, budget) {
    if (!bench) {
      return `<div class="notrun"><b>Evaluation not run</b><p>There are no results to show. Run <code>tools/backtest.js</code> and <code>tools/report.js</code> on the Cricsheet archives to produce them. Dip In never shows made-up results.</p></div>`;
    }
    const b = bench.budgets[budget] || bench.budgets[30];
    const p0 = (v) => `${Math.round(100 * v)}%`;
    const seg = Object.keys(bench.budgets).map((k) => `<button type="button" data-action="bench" data-budget="${k}" aria-pressed="${String(k) === String(b.budget)}">${k} min</button>`).join('');
    return `
      <p>Tested on <b>${bench.matches.toLocaleString('en-US')} T20 matches</b> from ${esc(bench.from)} to ${esc(bench.to)}. None of them was used to fit the models, which stop at ${esc(bench.fittedTo)}, or to choose the settings, which come from ${esc(bench.tunedOn)}. Viewers are simulated; no real people were tested.</p>
      <div class="cols">
        ${calibration('Chance of missing something in 10 minutes', bench.calibration.miss10, 'On the line is perfect. Bigger dots are more forecasts.')}
        ${calibration('Chance of turning tense within 18 balls', bench.calibration.reach18, `Average gap: ${(100 * bench.calibration.reach18Error).toFixed(1)} points. For missing something: ${(100 * bench.calibration.miss10Error).toFixed(1)}.`)}
      </div>
      <p>${bench.safe.map((s) => `Told to keep the risk under <b>${p0(s.tolerance)}</b>, it gave ${n1(s.minutes)} minutes on average, and something was missed ${(100 * s.missed).toFixed(1)}% of the time.`).slice(1, 2).join('')}</p>
      <h3 class="lab-sub">With this much time to watch</h3>
      <div class="seg seg-wide bench-seg" role="group" aria-label="Viewing time">${seg}</div>
      <div class="cols three">
        ${compare('Joy captured', 'what the minutes were worth, by our measure', b.rows, 'gain', (v) => v.toFixed(2))}
        ${compare('Close finishes seen', 'read off the scorecard', b.rows, 'finish', p0)}
        ${compare('Minutes watched', `of ${b.budget} available`, b.rows, 'minutes', (v) => n1(v))}
      </div>
      ${table(['System', 'Joy captured', 'Joy per minute', 'Moments seen', 'Useful pings', 'False pings', 'Pings a match', 'Over budget'], b.rows.map((r) => ({ cls: r.ours ? 'ours' : '', cells: [esc(r.label), iv(r.gain, (x) => x.toFixed(2)), r.perMinute.v.toFixed(2), iv(r.recall, p0), r.pings.v ? p0(r.precision.v) : 'no pings', r.pings.v ? p0(1 - r.precision.v) : 'no pings', r.pings.v.toFixed(2), r.overBudget] })))}
      <p class="fine">Brackets are 95% confidence intervals, resampling whole matches. ${esc(bench.reading)}</p>
      <details><summary>Taking parts away (30 minutes)</summary>${table(['Version', 'Joy captured', 'Change', 'Close finishes seen'], bench.ablation.map((a) => ({ cls: a.full ? 'ours' : '', cells: [esc(a.label), a.gain.toFixed(2), a.full ? '' : `${a.change > 0 ? '+' : ''}${(100 * a.change).toFixed(0)}%`, p0(a.finish)] })))}<p class="fine">${esc(bench.ablationNote)}</p></details>
      <details><summary>Forecast scores</summary>${table(['Forecast', 'Happens', 'Brier score', 'Historical averages', 'Better by'], bench.brier.map((x) => ({ cells: [esc(x.label), p0(x.rate), x.model.toFixed(4), x.table.toFixed(4), `${(100 * x.skill).toFixed(0)}%`] })))}<p class="fine">Lower Brier scores are better. The comparison is how often it happened in training matches at the same over and tension.</p></details>`;
  }

  function labEngine(c) {
    const { view: v } = c;
    const m = window.DIPIN_OUTCOMES;
    return `<div class="tiles">
        ${tile('Simulated futures', v.runs.toLocaleString('en-US'), 'for each ball')}
        ${tile('Time taken', `${v.ms < 10 ? n1(v.ms) : Math.round(v.ms)} ms`, 'on this device, last ball')}
        ${tile('Ball model', m ? `${(m.balls / 1e6).toFixed(1)}M balls` : 'Not loaded', m ? `${m.matches.toLocaleString('en-US')} real T20s` : 'using plain averages')}
        ${tile('Kept in step', `${v.bundle.tries ? v.bundle.tries.toLocaleString('en-US') : 0} played`, `to match the ${pct(v.st.wp)} win chance; raw runs gave ${pct(v.bundle.rawWin || 0)}`)}
      </div>
      <div class="set-row"><span>Simulated futures per ball</span><div class="seg" role="group" aria-label="Simulated futures per ball">${[500, 1000, 2000].map((n) => `<button type="button" data-action="runs" data-runs="${n}" aria-pressed="${c.runs === n}">${n}</button>`).join('')}</div></div>
      <p class="fine">The same ball always gets the same futures, so every number here can be repeated. Seed ${v.forecast.seed}. While you are away, Dip In uses 300 so it can keep up.</p>`;
  }

  function lab(c) {
    const { view: v } = c;
    const over = !v || v.unavailable || v.st.over;
    const none = `<p class="empty">${!v ? 'Working it out…' : v.unavailable ? `No forecast for this ball: ${esc(v.unavailable)}.` : 'The match is over, so there is nothing left to forecast. Press Restart to play it again.'}</p>`;
    const sec = (id, title, body) => `<section class="card lab-sec" id="lab-${id}"><h3 class="card-title">${title}</h3>${body}</section>`;
    return [
      sec('live', 'The match', over ? none : labLive(c)), sec('time', 'Your time', over ? none : labTime(c)), sec('leave', 'Stepping away', over ? none : labLeave(c)),
      sec('whatif', 'What if', over ? none : labWhatIf(c)), sec('pings', 'Pings and why', labPings(c)), sec('results', 'Does it work?', labResults(c.bench, c.benchBudget)), sec('engine', 'Under the bonnet', over ? none : labEngine(c)),
    ].join('');
  }

  // ---------- settings ----------
  function settings(c) {
    const { prefs: p, match } = c;
    const fan = p.fan;
    const w = Fan.weights(fan);
    const T = match.info.teams;
    const seg = (pref, opts, val, label) => `<div class="seg seg-wide" role="group" aria-label="${label}">${opts.map(([v, l]) => `<button type="button" data-action="intel-pref" data-pref="${pref}" data-value="${v}" aria-pressed="${String(v) === String(val)}">${l}</button>`).join('')}</div>`;
    const l = Fan.learnt(fan);
    const learnt = !l.on ? 'Off. Your weights stay as you set them.'
      : !l.enough ? `Still learning: ${l.seen} of ${l.need} clear signals so far, not enough to say anything about you.`
        : l.changes.length ? `From ${l.seen} signals: ${l.changes.slice(0, 3).map((x) => `${x.by > 0 ? 'more' : 'less'} weight on ${x.label.toLowerCase()}`).join(', ')}.` : `${l.seen} signals, and nothing worth changing.`;
    const squad = [match.first, match.chase].map((id) => `<h4>${esc(T[id].name)}</h4><div class="chips">${T[id].players.map((x) => `<button type="button" data-action="fav" data-id="${esc(x.id)}" aria-pressed="${fan.players.includes(x.id)}">${esc(x.short)}</button>`).join('')}</div>`).join('');
    return `
      <div class="set-group"><h3>Time I have to watch</h3>
        ${seg('budget', [[15, '15'], [30, '30'], [45, '45'], [60, '60'], ['none', 'No limit']], p.budget == null ? 'none' : p.budget, 'Minutes to watch')}
        <form class="leave-custom" data-form="budget"><label for="bud-min">Or</label><input id="bud-min" name="m" type="number" inputmode="numeric" min="1" max="240" placeholder="20" value="${p.budget != null && ![15, 30, 45, 60].includes(p.budget) ? p.budget : ''}"><span>minutes</span><button type="submit" class="mini">Set</button></form>
        ${p.budget == null ? '' : `<h4>When it runs out</h4>${seg('strict', [[false, 'Let me decide'], [true, 'Stop there']], p.strict, 'When your time runs out')}
        <p class="fine">${p.strict ? 'Dip In stops suggesting cricket, and only the innings break and the result will ping you.' : 'Dip In says so and counts the minutes over. It may still ping for a live last over.'} The innings break never counts.</p>`}
      </div>
      <div class="set-group"><h3>What kind of fan are you?</h3>
        <div class="choices two">${Object.entries(Fan.PROFILES).map(([id, x]) => `<button type="button" class="choice" data-action="profile" data-id="${id}" aria-pressed="${fan.profile === id}"><b>${esc(x.label)}</b><small>${esc(x.hint)}</small></button>`).join('')}</div>
        <details class="more"${c.open.weights ? ' open' : ''} data-open="weights"><summary>Fine-tune what counts</summary>
          ${Fan.PARTS.map((k) => `<label class="slide" for="w-${k}"><span>${esc(Fan.LABEL[k])}</span><input type="range" id="w-${k}" data-weight="${k}" min="0" max="100" step="5" value="${Math.round(100 * w[k])}"><output>${Math.round(100 * w[k])}</output></label>`).join('')}
        </details>
        <details class="more"${c.open.players ? ' open' : ''} data-open="players"><summary>Favourite players${fan.players.length ? ` (${fan.players.length})` : ''}</summary>${squad}</details>
      </div>
      <div class="set-group"><h3>Risk I'm happy with</h3>${seg('tolerance', [[0.05, 'Careful 5%'], [0.15, 'Normal 15%'], [0.35, 'Relaxed 35%']], p.tolerance, 'Chance of missing something')}</div>
      <div class="set-group"><h3>Pings</h3>
        ${seg('smart', [[true, 'Smart'], [false, 'Classic']], p.smart, 'Ping style')}
        <p class="fine">${p.smart ? 'Smart pings look ahead, know your time and taste, and explain themselves.' : 'Classic pings react to the match as it stands, the same for everyone.'}</p>
        ${p.smart ? `${seg('sensitivity', [['low', 'Fewer'], ['normal', 'Normal'], ['high', 'More']], p.sensitivity, 'How many pings')}
        <details class="more"${c.open.limits ? ' open' : ''} data-open="limits"><summary>Limits</summary>
          <h4>Most pings in a match</h4>${seg('maxPings', [[2, '2'], [4, '4'], [6, '6'], [10, '10'], [20, '20']], p.maxPings, 'Most pings')}
          <p class="fine">Counts calls to watch and news while you’re away. The innings break and the result are extra, and the last one is kept for calling you to watch.</p>
          <h4>Shortest visit worth it</h4>${seg('minSession', [[4, '4 min'], [8, '8 min'], [12, '12 min']], p.minSession, 'Shortest visit')}
        </details>` : ''}
      </div>
      <div class="set-group"><h3>Learning from you</h3>
        <label class="toggle" for="learn"><span>Adjust to what I open and skip</span><small>${esc(learnt)}</small><input type="checkbox" id="learn" data-learn${fan.learn ? ' checked' : ''}></label>
        ${fan.seen || Object.keys(fan.drift).length ? '<button type="button" class="mini" data-action="forget">Forget what you learnt</button>' : ''}
      </div>`;
  }

  window.DipViews = { plan, ahead, forecast, hover, lab, settings };
})();
