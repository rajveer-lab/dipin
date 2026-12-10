// Shared by the tests: matches to play with, and a small hand-made feed.
const path = require('path');
const E = require('../engine.js');
const Cs = require('../adapters/cricsheet.js');
const LEVELS = require('../data/levels.js');

function replay(id, upTo, change = (item) => item) {
  const feed = Cs.toFeed(require(path.join(__dirname, '..', 'data', 'cricsheet', `${id}.json`)), { id, levels: LEVELS });
  const m = E.createMatch(JSON.parse(JSON.stringify(feed.info)));
  for (const item of feed.items) {
    if (upTo != null && m.balls.length > upTo) break;
    E.push(m, change(item));
  }
  return m;
}
const FINAL_2024 = '1415755'; // IND beat SA by 7 runs
const FINAL_2019 = '1181768'; // MI beat CSK by 1 run
const demo = () => E.simulateMatch(E.SEED);

const overEnd = (m, inn, over) => m.balls.findIndex((d) => d.inn === inn && d.legal && d.legalBalls === over * 6);

// Two made-up elevens and a scorer that writes balls from shorthand:
// '.' '1' '2' '3' '4' '6' runs, 'W' wicket, 'w' wide, 'n' no-ball, 'b' bye
function scorer(opts) {
  const team = (id) => ({ id, name: `Team ${id}`, short: id, players: Array.from({ length: 11 }, (_, i) => ({ id: `${id}${i + 1}`, name: `${id} ${i + 1}`, short: `${id}${i + 1}` })) });
  const m = E.createMatch(Object.assign({ id: 'test', teams: { A: team('A'), B: team('B') }, batFirst: 'A', scoring: 165, dateLabel: '' }, opts));
  const s = { inn: 1, legal: 0, next: 3, bat: ['A1', 'A2'] };
  const play = (text) => {
    for (const ch of text.replace(/\s/g, '')) {
      const bowl = s.inn === 1 ? 'B' : 'A';
      const over = Math.floor(s.legal / 6);
      const ball = { inn: s.inn, over, striker: s.bat[0], nonStriker: s.bat[1], bowler: `${bowl}${7 + (over % 5)}`, runs: 0, extras: 0, extra: null, wicket: null };
      if (ch >= '1' && ch <= '6') ball.runs = Number(ch);
      if (ch === 'w') { ball.extra = 'wd'; ball.extras = 1; }
      if (ch === 'n') { ball.extra = 'nb'; ball.extras = 1; }
      if (ch === 'b') { ball.extra = 'b'; ball.extras = 1; }
      if (ch === 'W') ball.wicket = { kind: 'bowled', out: s.bat[0] };
      E.push(m, ball);
      if (ch === 'W') s.bat[0] = `${s.bat[0][0]}${s.next++}`;
      if (ball.runs % 2 || ch === 'b') s.bat.reverse();
      if (ch !== 'w' && ch !== 'n') { s.legal++; if (s.legal % 6 === 0) s.bat.reverse(); }
    }
    return m;
  };
  const chase = () => { s.inn = 2; s.legal = 0; s.next = 3; s.bat = ['B1', 'B2']; };
  return { m, play, chase };
}

// A chase in a given position, without playing a match to get there.
function chaseState(o) {
  const st = Object.assign({
    idx: 200, inn: 2, total: 100, wkts: 4, legal: 84, limits: [120, 120], target: 161, over: false, inningsOver: false,
    crease: [{ id: 'x', runs: 20, balls: 15 }, { id: 'y', runs: 10, balls: 9 }], wicketAt: [], justOut: false,
    low: 0.3, high: 0.6, level: 165, edge: 0, female: false, importance: 0, bat: 'B', first: 'A', chase: 'B', t: 150, pace: 1,
  }, o);
  st.ballsLeft = st.limits[st.inn - 1] - st.legal;
  if (st.inn === 2) st.need = Math.max(0, st.target - st.total);
  const v = E.tensionOf(st.inn, st.total, st.wkts, st.legal, st.target, st.justOut, st.level, st.limits, st.edge);
  st.wp = v.wp;
  st.tension = v.tension;
  return st;
}

module.exports = { replay, demo, scorer, chaseState, overEnd, FINAL_2024, FINAL_2019, LEVELS };
