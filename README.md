<p align="center">
  <a href="https://dipin-lac.vercel.app"><img src="docs/img/hero.webp" alt="Dip In: when to watch, when you can leave, and how to spend the half hour you have. Three phones show the tension meter, the viewing plan and a ping on the lock screen." width="100%"></a>
</p>

<h1 align="center">Dip In</h1>

<p align="center">
  <b>A predictive, risk-aware and personalized attention optimization framework for cricket spectators</b>
</p>

<p align="center">
  <a href="https://dipin-lac.vercel.app"><img src="https://img.shields.io/badge/live_demo-dipin--lac.vercel.app-a3268f" alt="Live demo: dipin-lac.vercel.app"></a>
  <a href="docs/RESULTS.md"><img src="https://img.shields.io/badge/tested_on-3%2C036_held--out_matches-2f4fc4" alt="Tested on 3,036 held-out matches"></a>
  <img src="https://img.shields.io/badge/dependencies-none-1f7a4d" alt="No dependencies">
  <a href="https://cricsheet.org"><img src="https://img.shields.io/badge/data-Cricsheet_(ODC--BY)-5e5d65" alt="Data from Cricsheet under ODC-BY"></a>
</p>

<p align="center">
  <a href="https://dipin-lac.vercel.app"><b>Try it</b></a> ·
  <a href="#does-it-work">Results</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#run-it">Run it</a> ·
  <a href="docs/METHOD.md">Method</a>
</p>

A T20 lasts over three hours, and most fans have a fraction of that. Score apps ping you once something has already happened. Dip In looks ahead: after every ball it plays out the rest of the match 1,000 times and answers the questions fans actually ask.

| You ask | Dip In answers |
|---|---|
| **Should I watch now?** | A tension meter from 0 to 100, and a one-line verdict |
| **Can I leave for ten minutes?** | The chance of missing something, what it would most likely be, and how long is safe |
| **I have half an hour. Which half hour?** | The overs where your minutes are worth the most |
| **What did I miss?** | What mattered, how it moved the match, and whether the earlier advice held up |

## A look inside

Every screen below is from the 2024 T20 World Cup final, replayed ball by ball, for a fan with 20 minutes to spare.

<table>
  <tr>
    <td align="center" width="33%"><img src="docs/img/phone-plan.webp" alt="Your plan: safe to step away for 7 minutes, best time to watch is over 17, 20 minutes of viewing time left, with the chance of missing something for 1 to 15 minutes away" width="250"></td>
    <td align="center" width="33%"><img src="docs/img/phone-forecast.webp" alt="What's coming: tension so far as a solid line, and the forecast as a dashed line with a shaded range" width="250"></td>
    <td align="center" width="33%"><img src="docs/img/phone-ping.webp" alt="Lock screen with three pings, the latest saying it is time to come back, with South Africa needing 26 off 24 balls" width="250"></td>
  </tr>
  <tr>
    <td align="center" valign="top"><b>Your plan</b><br>How long you can leave, when to watch, and why</td>
    <td align="center" valign="top"><b>What's coming</b><br>The forecast, drawn apart from what has happened</td>
    <td align="center" valign="top"><b>Pings worth opening</b><br>They know your time and taste, and explain themselves</td>
  </tr>
  <tr>
    <td align="center"><img src="docs/img/phone-catchup.webp" alt="Catch-up after 38 minutes away: what happened, what mattered, what is next, and the moments that moved the match most" width="250"></td>
    <td align="center"><img src="docs/img/phone-ask.webp" alt="Ask: answers to can I leave for ten minutes, what if a wicket falls next ball, and when should I come back" width="250"></td>
    <td align="center"><img src="docs/img/phone-fans.webp" alt="Settings: eight kinds of fan, favourite players, acceptable risk and ping style" width="250"></td>
  </tr>
  <tr>
    <td align="center" valign="top"><b>Catch me up</b><br>What you missed, ranked by how much it mattered</td>
    <td align="center" valign="top"><b>Ask</b><br>Worked out by the engines, with no AI needed</td>
    <td align="center" valign="top"><b>Your kind of fan</b><br>Eight profiles, favourite players, your own weights</td>
  </tr>
</table>

### Same ball, two fans

Tension is the same for everyone. What's worth your 20 minutes isn't.

<p align="center"><img src="docs/img/two-fans.webp" alt="After the same ball, a casual viewer with 20 minutes is told the best time to watch is over 17, while a fan following de Kock, who is batting, is told to watch now" width="860"></p>

### Behind the numbers

Every recommendation can be opened up: what drives it, how uncertain it is, what a wicket would change, and how often forecasts like it have come true.

<p align="center"><img src="docs/img/dashboard.webp" alt="Dashboard with win chance, match tension, viewing value and forecast, what each is made of, and a chart of observed and predicted tension" width="760"></p>

## Does it work?

<!-- results:start -->
Tested on **3,036 T20 matches** from 2019 to 2022, with every model fitted on earlier matches and every setting chosen on another year. The whole app was run, ball by ball, through the code the page uses, with a simulated viewer answering it:

- **Its chances are honest.** When it gave a chance of missing something in ten minutes, it was off by 0.9 points on average. Safe windows set at 15% risk were interrupted 14.5% of the time.
- **Planning beats reacting.** With 30 minutes to spend, it captured 19% more of what makes cricket worth watching than the best rules without forecasts, and saw 95% of close finishes against 52%.
- **The hardest rival needs no app.** Simply watching the last 6 overs sees 93% of close finishes; Dip In sees 95%. Overall Dip In captures a little less (-4.1%), in 12 minutes instead of 20. With 15 or 60 minutes the gap is -9% and -5%, again in less time and with more close finishes seen.

![9 ways of spending 30 minutes on a match](docs/img/systems.svg)

[docs/RESULTS.md](docs/RESULTS.md) has every comparison, the faults that earlier runs of this test brought to light, a second look at 4,269 later matches, what happens when parts are removed, examples of failures, and how to run it again.
<!-- results:end -->

## How it works

```mermaid
flowchart LR
  A([New ball]) --> B[Match state]
  B --> C[Win chance<br>and tension]
  C --> D[[1,000 simulated<br>futures]]
  D --> E[Tension<br>forecast]
  D --> F[Risk of<br>leaving]
  D --> G[Value for<br>this fan]
  G --> H[Viewing plan]
  D --> H
  E --> I{Worth<br>a ping?}
  G --> I
  H --> I
  F --> J([Advice, and why])
  H --> J
  I --> J
```

1. **What can the next ball be?** A model fitted on 2.7 million real deliveries gives the chance of each outcome in any situation.
2. **Play it out.** The rest of the match is simulated from the current state. Every simulated ball is scored with the same win and tension formulas as a real one.
3. **Count.** The share of futures in which something happens is the chance of it. The time to the first moment worth seeing gives the safe window.
4. **Plan.** Dynamic programming over the remaining overs decides how to spend the minutes left: what each over is worth to you, what you'd be sorry to miss, how much a close finish matters, and what an interruption costs. It is solved again as the match moves.
5. **Keep to the limits.** Minutes, visits and pings follow one set of rules, shared by the app, the planner and the tests. Run out of time and it says so; you can carry on, add minutes, or tell it to stop there.

All of it runs in the browser, with no server and no API key. If a language model is connected it only rewords answers the engines have already worked out, and never supplies a number. Without one, built-in templates do the talking.

[docs/METHOD.md](docs/METHOD.md) has the formulas, the reasons behind them, and what is and isn't new here.

## Run it

Needs [Node.js](https://nodejs.org). There is nothing to install.

```bash
git clone https://github.com/rajveer-lab/dipin.git
cd dipin
node serve.js
```

Then open http://localhost:5317.

Three matches are included: a made-up demo match with a one-run finish, the IPL 2019 final (MI v CSK) and the 2024 men's T20 World Cup final (India v South Africa).

**Deploy it** by serving the folder from any static host, or run `node build.js` for a single self-contained `dist/index.html`.

## Project structure

```
dipin/
├── engine.js            score, win chance, tension and classic alerts, one ball at a time
├── intel/               everything that looks ahead, with no page code
│   ├── state.js           the match as known at one ball, with no peeking
│   ├── outcomes.js        what the next ball could be
│   ├── simulate.js        Monte Carlo simulator
│   ├── forecast.js        predicted tension
│   ├── risk.js            safe to leave
│   ├── whatif.js          hypothetical balls and overs
│   ├── fan.js             profiles, viewing value, learning
│   ├── session.js         the limits: minutes, visits and pings
│   ├── plan.js            the attention planner
│   ├── notify.js          whether to send a ping
│   ├── explain.js, ask.js reasons and answers
│   └── brain.js           the whole policy for one ball, run by the app and the backtest alike
├── app.js, views.js     the app
├── adapters/            Cricsheet match files to a live feed
├── data/                fitted models, replays and results
├── tests/               tests for every engine, the planner against exhaustive search, and the app
├── tools/               training, backtest, reports and stress checks
└── docs/                method, results, the test report and a plan for testing with people
```

The engine doesn't know whether a ball is simulated, replayed or live. A live source only has to send balls in the format described at the top of `engine.js`.

## Tests and tools

```bash
node --test                         # the engines, the app, and that a replay can't see balls to come
node tools/check-engine.js          # the demo match against a recorded baseline
node tools/check-replay.js          # both finals against Cricsheet's own scorecards
node tools/check-random-clicks.js   # 7,800 random clicks on the real app, in the tests' stand-in page
```

[docs/TEST-REPORT.pdf](docs/TEST-REPORT.pdf) sums up every check on this version. For random clicks in a real browser, start the app with `node serve.js`, open it, and paste `tools/check-browser.js` into the browser's console.

<details>
<summary><b>Training and evaluation tools</b></summary>
<br>

These need match archives from [cricsheet.org/downloads](https://cricsheet.org/downloads/), such as `ipl_json.zip` and `t20s_json.zip`, each unzipped into its own folder.

| Tool | What it does |
|---|---|
| `tools/make-outcomes.js` | Fits the ball-outcome model |
| `tools/backtest.js` | Chooses on 2023, then tests on 2019 to 2022 (models to 2018) and 2024 onwards (models to 2022), against seven rivals, with the planner alone and with the whole app |
| `tools/studies.js` | How many futures are enough, how to keep them in step with the win formula, and whether "safe" is safe |
| `tools/audit-data.js` | Looks for leaks between training and test matches, and records exactly which data was used |
| `tools/report.js` | Turns the two backtests into `docs/RESULTS.md`, the results above and the app's results page |
| `tools/check-results.py` | A second opinion on a backtest: works out the matches, labels, main rival and limits again from the raw files, in Python and without the project's code. Given a timeline from `tools/app-timeline.js`, it also replays the app's own viewings |
| `tools/app-timeline.js` | Records what the whole app told its simulated fan on every 20th match of the fresh test: its calls, its news and when it said the fan could go |
| `tools/check-random-matches.js` | 204 matches picked at random from the whole archive, rain and ties included, with random fans, limits and comings and goings, checked on every ball for crashes, impossible figures, broken limits and faulty sentences |
| `tools/check-live-vs-loaded.js` | Reads every ball of a backtest's matches as it stood live and again from the loaded match, to show nothing leaks from later balls |
| `tools/speed.js` | Times the whole pipeline on every ball of the bundled matches |
| `tools/replay-all.js` | Replays every match as a live feed and checks the engine against Cricsheet |
| `tools/accuracy.js` | Scores the win chances in each competition |
| `tools/alert-stats.js` | Measures how well the classic pings separate close finishes from one-sided games |
| `tools/make-levels.js` | Rebuilds the scoring level of each competition; run it after each season |
| `tools/calibrate.js` | Refits the win model on IPL data and tests it on held-out seasons |

</details>

<details>
<summary><b>How the match engine itself was checked</b></summary>
<br>

**Scoring.** `tools/replay-all.js` feeds every T20 in Cricsheet's archives through the engine one ball at a time: the IPL, 11 other leagues and all T20 internationals, men's and women's. It checks every innings total, wicket count, crease change and result. In November 2026 that was 12,163 matches, all fully right except 7 whose own balls don't add up to their result. They include 681 cut short by rain, 235 with no result and 118 ties.

**Win chance.** Fitted on 1,195 IPL matches in the spirit of DLS. On IPL seasons it had not seen (2024 to 2026) it cut the error in chase predictions (log loss) from 1.01 to 0.37. Across 18 competitions, using only what a live app would know, its chance is off by 1.1 points on average.

**Classic pings.** On 11,240 full-length matches in December 2026 they reached 88% of close finishes, a median 35 balls before the end, and 5% of one-sided games. That win model had seen some of the same IPL matches, so `docs/RESULTS.md` repeats the test on matches nothing was fitted on.

</details>

## Limits

- **It isn't live yet.** Matches are replays and the lock screen is simulated. Going live needs a ball-by-ball feed, a server to think while the phone sleeps, and push notifications.
- **The test viewers are simulated.** Nobody has yet measured whether real fans enjoy matches more. [The plan for that](docs/USER-TEST.md) is written.
- **Advice is a chance, not a promise.** Told to accept a 15% risk, it should be wrong about 15% of the time.
- **Minutes are estimates**, about four an over, because Cricsheet has no clock times.
- **It reads the scorecard and nothing else.** It doesn't know players' records, pitches or weather.
- **Speed was measured on a laptop**, not on phones.

## Credits

Built by [Rajveer Singh Chopra](https://github.com/rajveer-lab).

Ball-by-ball data from [Cricsheet](https://cricsheet.org) under the [Open Data Commons Attribution License](https://opendatacommons.org/licenses/by/1-0/). The files in `data/cricsheet/` are original Cricsheet files with their data unchanged. The teams in the demo match are made up.
