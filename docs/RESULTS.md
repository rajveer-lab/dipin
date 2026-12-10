# Results

Written by `tools/report.js` from backtests run on 2026-12-08. Every figure is filled in from the saved results.

**In short**

- **The chances are honest.** On 3,036 matches used neither to fit its models nor to choose its settings, the chance of missing something in ten minutes was off by 0.9 points on average. Told to keep the risk under 15%, its safe windows were interrupted 14.5% of the time.
- **Planning beats reacting.** With 30 minutes it captures 19% more joy than the best rules without forecasts and 69% more than classic pings, and sees 95% of close finishes against 52% and 17%.
- **The revision did what it was for.** With 30 minutes, the planner before it saw 77% of close finishes; now it sees 96%, for the same joy.
- **No app at all is still hard to beat.** Just watching the last 6 overs, with no app, is the toughest rival. With 30 minutes Dip In captures less joy (-4.1%) in 12 minutes instead of 20, and sees 95% of close finishes against 93%. With 15, the habit captures more (4.37 against 4.00), and Dip In sees 92% of close finishes against 82%, in 5 minutes against 9. With 60, the habit captures more (11.62 against 11.08), and Dip In sees 98% of close finishes against 79%, in 33 minutes against 50.
- The whole app was run, ball by ball, through the code the page uses, with a simulated viewer answering it. No real people were tested.

## What was tested

|  | Matches | Dates | Models fitted on | Standing |
|---|---|---|---|---|
| Tune | 1,127 | 2023 | matches to 2022 | every choice was made here |
| **Fresh test** | **3,036** | 2019-01-01 to 2022-12-31 | 2,860 matches to 2018 | No planner had been scored on these before this revision. Scored three times: see below |
| Second look | 4,269 | 2024-01-01 to 2026-12-04 | 5,982 matches to 2022 | **Reused.** Scored before this revision, and what it showed (finishes being missed) is why the planner was revised |

The fresh matches used to be training data, so the ball model, the win formula, the scoring levels, the chasing edges and the historical averages were all fitted again without them. Two things about that test are not ideal. The planner's few settings were chosen on 2023, which is later than the matches they are tested on. And its models learnt from fewer matches than the app's. The main tables below are from the fresh matches.

**Scored three times.** Reading each earlier run turned something up, which was fixed, with the fix settled on 2023, before everything was run again:

1. The planner counted the minutes left in steps of 90 seconds, too coarse to tell whether the fan would still be there for the last ball. The steps were made finer and the advice a little steadier.
2. The whole app saw fewer close finishes than its planner, which it had not before (88% against 93% on the same matches, with 30 minutes). Two faults were behind it. Less than a minute left counted as used up even for a fan who was watching, so they were sent away, sometimes with one ball to go. And the planner was too sure of when the last ball would come, which the coarse steps had been hiding, so it called fans back with no minutes to spare.

So these matches are no longer a first look, though no setting was chosen by how it did on them. Every run, with the planner on all of them and the app on the 1,022 it was first run on:

| Minutes | Planner, run 1 | Planner, run 2 | Planner now | App, run 1 | App, run 2 | App now |
|---|---|---|---|---|---|---|
| 15, close finishes seen | 90.0% | 90.0% | 93.3% | 89.1% | 88.7% | 94.3% |
| 15, joy | 4.03 | 4.03 | 4.04 | 4.29 | 4.29 | 4.28 |
| 30, close finishes seen | 95.6% | 94.3% | 95.8% | 93.9% | 88.2% | 95.3% |
| 30, joy | 6.54 | 6.59 | 6.54 | 6.93 | 6.96 | 6.97 |
| 60, close finishes seen | 95.4% | 94.9% | 98.0% | 93.9% | 93.4% | 97.6% |
| 60, joy | 11.06 | 11.11 | 11.07 | 11.54 | 11.60 | 11.58 |

**And a fault in the scoring.** Reading the third run showed that 86 of its 3,122 matches had been cut by rain to the same shorter length for both sides. That needs no rain rule and the file still says 20 overs, so they had been scored as full matches. The rivals go by the over, so they turned up late or never, and Dip In looked better than it was. Those matches are now left out of every result on this page, the earlier runs' included, and the rivals were tuned again without them. It matters most against watching the end: with 15, 30 and 60 minutes, Dip In had seemed 7.0%, 2.0% and 3.2% behind on joy, and is 8.5%, 4.1% and 4.6% behind. The models still learn from those matches. Fitted without them, they did very slightly worse on 2023 (log loss 1.6121 a ball against 1.6119).

The cleanest check on the last fix is the 2,014 fresh matches the app had never been run on (401 close). With 15, 30 and 60 minutes it sees 92%, 95% and 98% of their close finishes; the planner alone sees 93%, 96% and 98%.

The 3,036 fresh matches hold 716,777 deliveries, 733 women's matches, 613 close finishes and 1,583 one-sided games. Each match was fed in one ball at a time, so no system could see past the current ball; tests check that a loaded replay and a live match give identical answers, and that changing later balls changes nothing.

`tools/audit-data.js` checked all 12,308 files: no match appears twice under another name, none is in two groups, and scrambling every later match leaves the fitted edges and fallback levels as they were. One small overlap remains. A match's scoring level is the average of the season before, and for 47 of 10,957 matches that season had a few games still to play. Leaving those out would change the level by 2.1 runs at most.

Data: Cricsheet (cricsheet.org), Open Data Commons Attribution License. It has no clock times, so minutes are estimated at 4.1 an over plus a minute for a wicket. It has no player ratings, so none are used. Left out: rain rule or awarded (432), tied (122), cut short, the same for both sides (260), no result (236), not 20 overs a side (18).

## Are the chances right?

![Calibration](img/calibration.svg)

Each dot is a group of forecasts; on the dashed line is perfect. Scored at the end of every over, 112,254 forecasts of each kind.

| Forecast | Happens | Brier score | To beat | Improvement (95% interval) | Log loss |
|---|---|---|---|---|---|
| Turns tense within 6 balls | 3.0% | 0.0114 | 0.0121 | 6% (5% to 8%) | 0.038 |
| Turns tense within 12 balls | 4.2% | 0.0170 | 0.0177 | 4% (3% to 5%) | 0.055 |
| Turns tense within 18 balls | 5.2% | 0.0220 | 0.0227 | 3% (3% to 4%) | 0.071 |
| Something missed in 3 minutes | 8.0% | 0.0448 | 0.0570 | 21% (21% to 22%) | 0.153 |
| Something missed in 5 minutes | 14.2% | 0.0752 | 0.0976 | 23% (22% to 23%) | 0.243 |
| Something missed in 10 minutes | 27.6% | 0.1167 | 0.1611 | 28% (27% to 28%) | 0.366 |
| Something missed in 15 minutes | 39.3% | 0.1400 | 0.1930 | 27% (27% to 28%) | 0.431 |
| Close finish | 21.3% | 0.1517 | 0.1674 | 9% (8% to 10%) | 0.468 |

Lower Brier scores and log losses are better. What there is to beat is how often it happened in training matches at the same over and tension, a strong guess without simulating anything. For a close finish it is simply how often one happens. The futures make finishes look closer than they turn out, so that chance is corrected, less and less as the match runs out, with two numbers fitted on 2023 (1,127 matches). That takes the average gap from 3.8 points to 0.8. The need for it was noticed on the fresh matches, and so was a weakness in its first version, which said too little when a close finish was likely. So for this one forecast they are not quite a blind test. "Turns tense" is tension reaching 70 after at least one ball. A close finish is won by 8 runs or fewer, or with 4 balls or fewer to spare.

| Average gap between chance given and how often it happened | Fresh, 2019 to 2022 | Reused, 2024 onwards |
|---|---|---|
| Missing something in 3 minutes | 0.2 points | 0.4 points |
| Missing something in 5 minutes | 0.6 points | 0.9 points |
| Missing something in 10 minutes | 0.9 points | 1.9 points |
| Missing something in 15 minutes | 1.2 points | 2.7 points |
| Turning tense within 18 balls | 0.1 points | 0.2 points |
| A close finish | 0.8 points | 1.1 points |
| 80% range for average tension over 18 balls held | 85.0% | 83.9% |

The chances for short absences used to run high. Where an earlier version gave 35% for 3 minutes, 25% came true, and the average gap there was 1.9 points. The simulator's clock had left out the change of ends between overs, which is where every forecast on this page is made. It now keeps the same time as the matches do. Nothing was fitted to get there, and no plan or ping changed.

**By stage of the match**, fresh matches, average gap:

| After | Forecasts | Missing something in 10 minutes | Turning tense within 18 balls | A close finish |
|---|---|---|---|---|
| First innings, overs 1 to 10 | 30,355 | 0.8 points | 0.0 points | 1.2 points |
| First innings, overs 11 to 20 | 29,608 | 1.1 points | 0.0 points | 0.4 points |
| Chase, overs 1 to 10 | 29,954 | 1.1 points | 0.3 points | 1.1 points |
| Chase, overs 11 to 20 | 22,329 | 1.2 points | 0.4 points | 1.3 points |

**By kind of moment, ten minutes ahead**

| Moment | Forecast | Happened |
|---|---|---|
| tense | 4.3% | 4.3% |
| swing | 5.0% | 5.4% |
| wicket | 11.3% | 11.5% |
| cluster | 6.8% | 7.1% |
| lastover | 0.8% | 0.8% |
| milestone | 7.0% | 7.7% |

**Safe to step away**

| Risk allowed | Average window | Something missed | On the reused matches |
|---|---|---|---|
| 5% | 7.8 min | 4.4% | 4.9% |
| 15% | 11.8 min | 14.5% | 15.9% |
| 35% | 17.6 min | 32.4% | 34.8% |

"Safe until the end" is said only when the whole rest of the match is within the limit, sampling error included. At the usual 15% it was said 2,152 times; it expected something 5.2% of the time, and something came 7.1% of the time. These are chances, not guarantees.

The old verdict said "safe to step away" whenever tension was under 45, with no time limit. Someone who took it at its word for 5, 10 or 15 minutes missed something 11%, 24% and 35% of the time.

| Risk band | Forecasts | Average chance given | Happened |
|---|---|---|---|
| Low | 56,454 | 5% | 6% |
| Moderate | 22,256 | 25% | 26% |
| High | 16,224 | 46% | 47% |
| Very high | 17,320 | 83% | 83% |

## Does planning ahead help?

A simulated viewer has 15, 30 or 60 minutes for the match, accepts at most 4 pings, turns up a minute after one, stays at least 4 minutes and leaves at the innings break. The app keeps the same accounts with the same code (`intel/session.js`). The first row is the whole app, deciding after every ball through the code the page runs, pings and all. Its planner on its own decides at the end of each over, at a wicket or when the meter jumps. Every system gets the same viewer, matches and limits. The rules without forecasts and the "watch the end" habit were tuned on 2023, like Dip In.

![Systems compared](img/systems.svg)

### 15 minutes

| System | Joy captured | Share of the best possible | Minutes watched | Joy per minute | Close finishes seen | Moments seen | Big swings seen | Pings a match | Useful pings | One-sided games pinged |
|---|---|---|---|---|---|---|---|---|---|---|
| **Dip In, the whole app** | 4.00 (3.75 to 4.25) | 53% | 4.99 | 0.80 | 92% (90% to 94%) | 10.1% (9.5% to 10.7%) | 23% | 0.48 | 74% | 15% |
| Its planner on its own | 4.04 (3.78 to 4.29) | 53% | 4.96 | 0.81 | 93% (91% to 95%) | 10.1% (9.5% to 10.7%) | 23% | 0.48 | 73% | 14% |
| Its planner before this revision | 4.06 (3.81 to 4.32) | 54% | 4.95 | 0.82 | 78% (74% to 81%) | 9.2% (8.7% to 9.8%) | 23% | 0.43 | 77% | 11% |
| Planning from historical averages | 3.93 (3.66 to 4.19) | 52% | 4.25 | 0.92 | 88% (85% to 90%) | 9.3% (8.7% to 9.9%) | 23% | 0.39 | 79% | 7% |
| Best rules without forecasts | 3.47 (3.24 to 3.70) | 46% | 3.75 | 0.92 | 16% (13% to 19%) | 5.2% (4.8% to 5.7%) | 21% | 0.36 | 87% | 5% |
| Dip In's classic pings | 2.62 (2.45 to 2.78) | 35% | 3.62 | 0.72 | 8% (6% to 10%) | 4.0% (3.6% to 4.3%) | 16% | 0.39 | 79% | 8% |
| Just watch the end, no app | 4.37 (4.11 to 4.64) | 58% | 8.58 | 0.51 | 82% (79% to 85%) | 12.7% (12.2% to 13.3%) | 21% | 0.00 | no pings | no pings |
| Ordinary score app | 1.65 (1.63 to 1.67) | 22% | 14.97 | 0.11 | 0% (0% to 0%) | 4.9% (4.5% to 5.2%) | 5% | 3.98 | 36% | 100% |
| Random visits | 1.95 (1.89 to 2.00) | 26% | 13.54 | 0.14 | 0% (0% to 1%) | 6.7% (6.3% to 7.1%) | 4% | 0.00 | no pings | no pings |

### 30 minutes

| System | Joy captured | Share of the best possible | Minutes watched | Joy per minute | Close finishes seen | Moments seen | Big swings seen | Pings a match | Useful pings | One-sided games pinged |
|---|---|---|---|---|---|---|---|---|---|---|
| **Dip In, the whole app** | 6.58 (6.21 to 6.93) | 57% | 12.49 | 0.53 | 95% (93% to 97%) | 18.2% (17.4% to 19.0%) | 42% | 0.63 | 73% | 25% |
| Its planner on its own | 6.54 (6.19 to 6.89) | 57% | 12.44 | 0.53 | 96% (94% to 97%) | 18.0% (17.3% to 18.8%) | 42% | 0.60 | 73% | 24% |
| Its planner before this revision | 6.50 (6.15 to 6.84) | 57% | 12.44 | 0.52 | 77% (73% to 80%) | 16.5% (15.8% to 17.2%) | 42% | 0.53 | 73% | 20% |
| Planning from historical averages | 6.27 (5.91 to 6.62) | 55% | 11.00 | 0.57 | 96% (94% to 97%) | 16.2% (15.5% to 17.0%) | 42% | 0.49 | 74% | 16% |
| Best rules without forecasts | 5.51 (5.18 to 5.84) | 48% | 7.83 | 0.70 | 52% (48% to 56%) | 11.2% (10.5% to 11.8%) | 36% | 0.54 | 76% | 14% |
| Dip In's classic pings | 3.88 (3.63 to 4.15) | 34% | 4.89 | 0.79 | 17% (14% to 20%) | 5.7% (5.2% to 6.2%) | 24% | 0.43 | 80% | 8% |
| Just watch the end, no app | 6.86 (6.50 to 7.19) | 60% | 20.31 | 0.34 | 93% (91% to 95%) | 24.2% (23.5% to 24.9%) | 42% | 0.00 | no pings | no pings |
| Ordinary score app | 1.93 (1.91 to 1.95) | 17% | 16.94 | 0.11 | 0% (0% to 0%) | 7.2% (6.8% to 7.6%) | 6% | 4.00 | 36% | 100% |
| Random visits | 3.75 (3.64 to 3.85) | 33% | 24.73 | 0.15 | 5% (3% to 6%) | 13.2% (12.6% to 13.8%) | 10% | 0.00 | no pings | no pings |

### 60 minutes

| System | Joy captured | Share of the best possible | Minutes watched | Joy per minute | Close finishes seen | Moments seen | Big swings seen | Pings a match | Useful pings | One-sided games pinged |
|---|---|---|---|---|---|---|---|---|---|---|
| **Dip In, the whole app** | 11.08 (10.58 to 11.54) | 69% | 32.89 | 0.34 | 98% (96% to 99%) | 32.9% (32.0% to 33.8%) | 67% | 0.79 | 54% | 44% |
| Its planner on its own | 11.07 (10.58 to 11.53) | 68% | 32.57 | 0.34 | 98% (97% to 99%) | 32.6% (31.6% to 33.5%) | 68% | 0.77 | 55% | 43% |
| Its planner before this revision | 11.06 (10.56 to 11.52) | 68% | 32.57 | 0.34 | 86% (84% to 89%) | 30.7% (29.8% to 31.6%) | 70% | 0.67 | 50% | 40% |
| Planning from historical averages | 10.82 (10.31 to 11.28) | 67% | 30.39 | 0.36 | 92% (90% to 94%) | 29.2% (28.3% to 30.1%) | 70% | 0.63 | 50% | 36% |
| Best rules without forecasts | 9.42 (9.02 to 9.80) | 58% | 25.99 | 0.36 | 18% (15% to 22%) | 17.6% (16.8% to 18.3%) | 59% | 0.71 | 41% | 37% |
| Dip In's classic pings | 4.20 (3.91 to 4.48) | 26% | 5.08 | 0.83 | 23% (20% to 26%) | 6.3% (5.7% to 6.8%) | 26% | 0.44 | 80% | 8% |
| Just watch the end, no app | 11.62 (11.14 to 12.06) | 72% | 49.93 | 0.23 | 79% (76% to 82%) | 41.3% (40.7% to 41.9%) | 69% | 0.00 | no pings | no pings |
| Ordinary score app | 1.93 (1.91 to 1.95) | 12% | 16.94 | 0.11 | 0% (0% to 0%) | 7.2% (6.8% to 7.6%) | 6% | 4.00 | 36% | 100% |
| Random visits | 6.83 (6.63 to 7.03) | 42% | 42.72 | 0.16 | 21% (17% to 24%) | 24.0% (23.3% to 24.7%) | 23% | 0.00 | no pings | no pings |

- **Joy** is the viewing value squared, summed over the minutes watched, with extra for a close finish and for seeing its last ball (docs/METHOD.md). It is our own yardstick, the same for every system.
- **Moments seen** is not. It counts only what the scorecard shows: the end of a close finish, a batter out for 30 or more, three wickets in 15 balls, and fifties and hundreds.
- **Useful pings** were followed by one of those within five overs. The rest are false alarms.
- **One-sided games** were won by 30 runs, with four overs to spare, or by seven wickets. 40 of the 1,583 were close finishes as well: won by seven wickets or more, but only in the last over.
- **Share of the best possible** is against a viewer who knew the whole match in advance.
- Brackets are 95% intervals from resampling whole matches 1,000 times.

Paired on the same matches, joy captured by Dip In less joy captured by the other (positive favours Dip In):

| Minutes | v best rules without forecasts | v classic pings | v historical averages | v just watching the end |
|---|---|---|---|---|
| 15 | 0.54 (0.46 to 0.62) | 1.39 (1.24 to 1.54) | 0.08 (0.04 to 0.11) | -0.37 (-0.42 to -0.32) |
| 30 | 1.07 (0.99 to 1.14) | 2.69 (2.54 to 2.86) | 0.30 (0.25 to 0.36) | -0.28 (-0.33 to -0.23) |
| 60 | 1.66 (1.51 to 1.83) | 6.89 (6.63 to 7.13) | 0.27 (0.20 to 0.33) | -0.53 (-0.60 to -0.47) |

Limits were kept. Of 34,230 viewings by the app and its planner on both sets of matches, 0 went over the minutes, 0 over the pings, and 0 ended before the minimum visit with minutes in hand. On average Dip In uses 12 of 30 minutes and saves 177 minutes against watching the whole match.

## Before and after this revision

The same planner with its old settings, on the same matches and under the same rules:

| Minutes | Matches | Close finishes before | After | Change | Joy before | After | Change |
|---|---|---|---|---|---|---|---|
| 15 | Fresh | 78% | **93%** | +16 points (13 to 19) | 4.06 | 4.04 | -0.02 (-0.06 to 0.03) |
| 15 | Reused | 76% | **95%** | +19 points (16 to 22) | 3.49 | 3.45 | -0.04 (-0.08 to -0.00) |
| 30 | Fresh | 77% | **96%** | +19 points (16 to 22) | 6.50 | 6.54 | 0.04 (-0.02 to 0.11) |
| 30 | Reused | 74% | **96%** | +22 points (19 to 25) | 5.74 | 5.75 | 0.02 (-0.04 to 0.07) |
| 60 | Fresh | 86% | **98%** | +12 points (9 to 14) | 11.06 | 11.07 | 0.02 (-0.04 to 0.08) |
| 60 | Reused | 84% | **97%** | +13 points (11 to 16) | 9.88 | 9.91 | 0.03 (-0.02 to 0.08) |

## By other yardsticks

The planner is built to collect something like joy, so joy alone can't show that it works. The same 30-minute viewings, by measures it was not built for:

| System | Joy | Joy without the last-ball bonus | Plain value, not squared | Tension × minutes | Minutes |
|---|---|---|---|---|---|
| **Dip In, the whole app** | 6.58 | 5.84 | 6.35 | 4.31 | 12.49 |
| Its planner on its own | 6.54 | 5.80 | 6.30 | 4.27 | 12.44 |
| Its planner before this revision | 6.50 | 5.92 | 6.57 | 4.63 | 12.44 |
| Planning from historical averages | 6.27 | 5.53 | 5.70 | 4.02 | 11.00 |
| Best rules without forecasts | 5.51 | 5.03 | 4.80 | 3.79 | 7.83 |
| Dip In's classic pings | 3.88 | 3.56 | 3.49 | 3.09 | 4.89 |
| Just watch the end, no app | 6.86 | 6.16 | 7.60 | 4.68 | 20.31 |

| Finishes seen | Close (613) | Within 3 runs or a ball (233) | Decided on the last ball (233) | Fours and sixes in the last 5 overs of close chases |
|---|---|---|---|---|
| **Dip In, the whole app** | 95% | 94% | 94% | 92% |
| Its planner on its own | 96% | 95% | 95% | 93% |
| Its planner before this revision | 77% | 74% | 69% | 89% |
| Planning from historical averages | 96% | 95% | 95% | 95% |
| Best rules without forecasts | 52% | 77% | 63% | 80% |
| Dip In's classic pings | 17% | 23% | 24% | 39% |
| Just watch the end, no app | 93% | 91% | 88% | 100% |

**The revision has a price.** Against the planner before it, joy without the last-ball bonus is 2% lower, plain value is 4% lower and tension × minutes is 8% lower. Minutes it used to spend on a tense middle are now kept for the end. Just watching the end collects the most joy without the last-ball bonus, plain value and tension × minutes.

## Which parts matter?

With 30 minutes, taking one part away at a time from the planner on its own:

| Version | Joy captured | Change (95% interval) | After the cost of time and pings | Close finishes seen | Moments seen | Useful pings | Minutes |
|---|---|---|---|---|---|---|---|
| **Everything** | 6.54 |  | 5.35 | 96% | 18.0% | 73% | 12.44 |
| Last ball at the end of an average over | 6.59 | 0.05 (0.02 to 0.08) | 5.36 | 95% | 18.3% | 73% | 12.63 |
| Last ball counted once, like any yardstick | 6.58 | 0.04 (-0.01 to 0.08) | 5.41 | 81% | 17.7% | 74% | 12.80 |
| No weight on moments missed | 6.48 | -0.06 (-0.08 to -0.04) | 5.34 | 95% | 16.9% | 71% | 11.87 |
| The old, heavier smoothing | 6.53 | -0.01 (-0.03 to 0.01) | 5.33 | 95% | 18.1% | 73% | 12.56 |
| The old steps of 90 seconds | 6.50 | -0.04 (-0.06 to -0.03) | 5.34 | 96% | 17.8% | 74% | 12.19 |
| Minutes held back outright instead of valuing the last ball more | 6.61 | 0.07 (0.03 to 0.11) | 5.42 | 84% | 17.8% | 75% | 12.72 |
| Half this match, half historical averages | 6.49 | -0.05 (-0.08 to -0.01) | 5.34 | 98% | 17.9% | 73% | 12.26 |
| No simulation of this match (historical averages instead) | 6.27 | -0.27 (-0.33 to -0.21) | 5.25 | 96% | 16.2% | 74% | 11.00 |
| No planner (pings when it is likely to turn tense) | 5.06 | -1.48 (-1.65 to -1.31) | 3.89 | 11% | 9.0% | 69% | 9.67 |
| No predicted tension in the plan | 5.51 | -1.04 (-1.14 to -0.93) | 4.73 | 60% | 12.6% | 81% | 8.48 |
| No look ahead at all | 5.51 | -1.03 (-1.11 to -0.96) | 4.60 | 52% | 11.2% | 76% | 7.83 |

**Knowing the fan.** The same planner, given each fan's own taste instead of a generic one, scored by that fan's taste:

| Fan | Generic plan | Own plan | Change (95% interval) |
|---|---|---|---|
| Batting enthusiast | 5.48 | 7.06 | +29% (+27% to +31%) |
| Bowling enthusiast | 6.63 | 8.53 | +29% (+27% to +30%) |
| Close-finish fan | 7.58 | 7.58 | 0% (0% to +1%) |

Planning from historical averages instead of simulating this match sees as many close finishes (96%) and captures 4% less joy. Planning with a fan's own weights instead of a generic fan's gives a batting enthusiast 29% more of what they enjoy and a bowling enthusiast 29% more. For a close-finish fan it makes no real difference.

## How the planner was chosen

On 2023 only. Fixed before round 2 was run: of the versions whose joy is not measurably worse than the starting point at any budget (95% interval reaching 0 or above), take the one that sees the most close finishes; on a tie, the simpler or steadier one.

**Round 1. Does it hold on to a fading match too long?** 553 matches, 89 close, 250 futures a decision.

| Version | Finishes, 15 min | Finishes, 30 min | Finishes, 60 min | Joy, 15 min (change) | Joy, 30 min (change) | Joy, 60 min (change) |
|---|---|---|---|---|---|---|
| Planner as it was (starting point) | 81% | 69% | 83% | 3.26 | 5.41 | 9.61 |
| Lets go sooner when a match fades | 81% | 75% | 84% | 3.24 (-0.06 to -0.00) | 5.43 (-0.03 to 0.07) | 9.57 (-0.11 to 0.05) |
| Historical averages only | 91% | 100% | 94% | 3.08 (-0.29 to -0.07) | 5.09 (-0.53 to -0.09) | 9.37 (-0.45 to -0.03) |

**Round 2. Four ways to see more finishes** 553 matches, 89 close, 250 futures a decision.

| Version | Finishes, 15 min | Finishes, 30 min | Finishes, 60 min | Joy, 15 min (change) | Joy, 30 min (change) | Joy, 60 min (change) |
|---|---|---|---|---|---|---|
| Lets go sooner when a match fades (starting point) | 81% | 75% | 84% | 3.24 | 5.43 | 9.57 |
| Holds back the last 2 overs x 2 x the chance of a close finish | 85% | 81% | 89% | 3.27 (-0.01 to 0.10) | 5.46 (-0.05 to 0.11) | 9.56 (-0.05 to 0.04) |
| Holds back the last 2 overs outright | 87% | 87% | 89% | 3.22 (-0.10 to 0.07) | 5.40 (-0.14 to 0.08) | 9.53 (-0.10 to 0.00) |
| Holds back the last 3 overs x 2 x the chance of a close finish | 83% | 80% | 89% | 3.24 (-0.05 to 0.07) | 5.46 (-0.04 to 0.10) | 9.57 (-0.04 to 0.04) |
| Holds back the last 3 overs x 4 x the chance of a close finish | 85% | 87% | 89% | 3.28 (-0.02 to 0.11) | 5.49 (-0.04 to 0.16) | 9.56 (-0.07 to 0.05) |
| Holds back the last 3 overs outright | 83% | 87% | 88% | 3.22 (-0.11 to 0.08) | 5.45 (-0.09 to 0.13) | 9.52 (-0.12 to 0.00) |
| Holds back the last 4 overs x 4 x the chance of a close finish | 82% | 81% | 88% | 3.23 (-0.07 to 0.05) | 5.40 (-0.13 to 0.05) | 9.55 (-0.10 to 0.07) |
| Weight 0.5 on moments missed | 82% | 73% | 85% | 3.26 (0.00 to 0.06) | 5.44 (-0.04 to 0.05) | 9.64 (0.02 to 0.12) |
| Weight 1 on moments missed | 83% | 74% | 87% | 3.30 (0.02 to 0.12) | 5.47 (-0.02 to 0.10) | 9.71 (0.07 to 0.21) |
| Weight 2 on moments missed | 80% | 64% | 85% | 3.35 (0.06 to 0.17) | 5.40 (-0.20 to 0.10) | 9.74 (0.01 to 0.29) |
| 25% historical averages | 84% | 79% | 87% | 3.27 (-0.01 to 0.09) | 5.49 (-0.06 to 0.15) | 9.58 (-0.04 to 0.06) |
| 50% historical averages | 87% | 87% | 88% | 3.24 (-0.08 to 0.07) | 5.56 (0.03 to 0.25) | 9.58 (-0.04 to 0.07) |
| 75% historical averages | 89% | 89% | 91% | 3.21 (-0.13 to 0.07) | 5.52 (-0.06 to 0.26) | 9.61 (-0.05 to 0.12) |

**Round 3. The best of them together, on every match of 2023** 1,127 matches, 217 close, 250 futures a decision.

| Version | Finishes, 15 min | Finishes, 30 min | Finishes, 60 min | Joy, 15 min (change) | Joy, 30 min (change) | Joy, 60 min (change) |
|---|---|---|---|---|---|---|
| Lets go sooner when a match fades (starting point) | 79% | 81% | 87% | 3.68 | 5.95 | 10.18 |
| Last ball counts 2 times | 88% | 90% | 93% | 3.69 (-0.04 to 0.08) | 5.95 (-0.07 to 0.07) | 10.17 (-0.05 to 0.04) |
| Last ball counts 3 times | 90% | 94% | 94% | 3.67 (-0.07 to 0.06) | 5.94 (-0.10 to 0.07) | 10.15 (-0.08 to 0.02) |
| Last ball counts 4 times | 92% | 95% | 96% | 3.67 (-0.08 to 0.07) | 5.92 (-0.11 to 0.05) | 10.13 (-0.10 to 0.00) |
| Last ball counts 6 times | 94% | 97% | 96% | 3.68 (-0.07 to 0.08) | 5.93 (-0.11 to 0.07) | 10.12 (-0.12 to 0.00) |
| Last ball 3 times, moments 0.5 | 90% | 94% | 95% | 3.68 (-0.06 to 0.07) | 5.97 (-0.07 to 0.10) | 10.22 (-0.02 to 0.10) |
| Last ball 3 times, moments 1 | 91% | 96% | 94% | 3.70 (-0.05 to 0.09) | 6.01 (-0.02 to 0.14) | 10.23 (-0.02 to 0.13) |
| Last ball 4 times, moments 1 | 93% | 96% | 95% | 3.70 (-0.04 to 0.10) | 5.99 (-0.06 to 0.11) | 10.21 (-0.04 to 0.11) |
| Last ball 3 times, moments 1.5 | 91% | 94% | 94% | 3.70 (-0.04 to 0.10) | 6.00 (-0.05 to 0.15) | 10.22 (-0.07 to 0.16) |
| Last ball 3 times, and holds back 3 overs x 4 x the chance | 91% | 95% | 95% | 3.68 (-0.08 to 0.08) | 5.92 (-0.11 to 0.05) | 10.15 (-0.08 to 0.03) |
| Half this match, half historical averages | 91% | 94% | 94% | 3.65 (-0.10 to 0.04) | 5.98 (-0.05 to 0.12) | 10.21 (-0.01 to 0.08) |

**Round 4. After the smoothing was found to undervalue rare endings** 1,127 matches, 217 close, 300 futures a decision.

| Version | Finishes, 15 min | Finishes, 30 min | Finishes, 60 min | Joy, 15 min (change) | Joy, 30 min (change) | Joy, 60 min (change) |
|---|---|---|---|---|---|---|
| Lets go sooner when a match fades (starting point) | 80% | 81% | 88% | 3.68 | 5.95 | 10.18 |
| Last ball 4 times, moments 1 | 92% | 95% | 95% | 3.69 (-0.06 to 0.08) | 5.97 (-0.08 to 0.10) | 10.22 (-0.03 to 0.12) |
| Smoothing 1, last ball once, moments 1 | 83% | 86% | 92% | 3.72 (-0.00 to 0.10) | 6.04 (0.04 to 0.14) | 10.29 (0.06 to 0.16) |
| Smoothing 1, last ball 2 times, moments 1 | 89% | 93% | 94% | 3.69 (-0.05 to 0.07) | 5.99 (-0.04 to 0.11) | 10.26 (0.03 to 0.14) |
| Smoothing 1, last ball 4 times, moments 1 | 93% | 98% | 97% | 3.69 (-0.06 to 0.09) | 5.98 (-0.06 to 0.11) | 10.20 (-0.05 to 0.09) |
| Smoothing 0.5, last ball once, moments 1 | 83% | 86% | 92% | 3.71 (-0.02 to 0.08) | 6.04 (0.04 to 0.14) | 10.30 (0.07 to 0.18) |
| Smoothing 0.5, last ball 2 times, moments 1 | 89% | 95% | 94% | 3.69 (-0.05 to 0.08) | 6.01 (-0.02 to 0.13) | 10.26 (0.03 to 0.14) |
| Smoothing 0.5, last ball 4 times, moments 1 | 93% | 98% | 97% | 3.69 (-0.06 to 0.08) | 5.98 (-0.06 to 0.11) | 10.19 (-0.06 to 0.08) |
| Smoothing 1 and nothing else | 81% | 85% | 91% | 3.68 (-0.03 to 0.04) | 5.98 (-0.01 to 0.07) | 10.16 (-0.06 to 0.03) |
| Smoothing 1, last ball 3 times, moments 1 | 92% | 96% | 96% | 3.70 (-0.04 to 0.09) | 5.98 (-0.06 to 0.11) | 10.23 (-0.00 to 0.12) |

**Round 5. After the steps in minutes were found too coarse** 1,127 matches, 217 close, 300 futures a decision.

| Version | Finishes, 15 min | Finishes, 30 min | Finishes, 60 min | Joy, 15 min (change) | Joy, 30 min (change) | Joy, 60 min (change) |
|---|---|---|---|---|---|---|
| Smoothing 1, last ball 4 times, moments 1 | 93% | 98% | 97% | 3.69 (-0.06 to 0.09) | 5.98 (-0.06 to 0.12) | 10.20 (-0.04 to 0.09) |
| Steps of 45 seconds | 93% | 97% | 95% | 3.69 (-0.06 to 0.08) | 6.00 (-0.04 to 0.13) | 10.23 (-0.01 to 0.12) |
| Steps of 30 seconds | 94% | 97% | 95% | 3.69 (-0.06 to 0.09) | 6.00 (-0.04 to 0.14) | 10.23 (-0.01 to 0.12) |
| **Steps of 20 seconds** | 94% | 97% | 96% | 3.69 (-0.06 to 0.10) | 6.02 (-0.02 to 0.16) | 10.24 (-0.01 to 0.13) |
| Steps of 30 seconds, last ball 2 times | 89% | 93% | 93% | 3.69 (-0.04 to 0.08) | 6.03 (-0.00 to 0.16) | 10.27 (0.04 to 0.15) |
| Steps of 30 seconds, last ball 3 times | 92% | 95% | 94% | 3.70 (-0.04 to 0.10) | 6.02 (-0.01 to 0.16) | 10.25 (0.02 to 0.13) |
| Steps of 30 seconds, last ball 6 times | 94% | 96% | 95% | 3.69 (-0.06 to 0.10) | 5.99 (-0.05 to 0.13) | 10.22 (-0.01 to 0.11) |
| **Steps of 30 seconds, steadier (0.3 to go)** | 94% | 96% | 95% | 3.70 (-0.05 to 0.10) | 6.00 (-0.05 to 0.14) | 10.24 (-0.00 to 0.14) |
| Steps of 30 seconds, slower to call (0.6) | 92% | 96% | 96% | 3.63 (-0.12 to 0.03) | 5.79 (-0.26 to -0.07) | 9.72 (-0.55 to -0.36) |
| Lets go sooner when a match fades (starting point) | 80% | 81% | 88% | 3.68 | 5.95 | 10.18 |

**Round 6. After the app was seen to run out of minutes in sight of the end** 1,127 matches, 217 close, 300 futures a decision.

| Version | Finishes, 15 min | Finishes, 30 min | Finishes, 60 min | Joy, 15 min (change) | Joy, 30 min (change) | Joy, 60 min (change) |
|---|---|---|---|---|---|---|
| Lets go sooner when a match fades (starting point) | 80% | 84% | 88% | 3.69 | 5.99 | 10.19 |
| Last ball at the end of an average over | 94% | 96% | 95% | 3.71 (-0.05 to 0.10) | 6.02 (-0.05 to 0.11) | 10.24 (-0.01 to 0.13) |
| Overs long or short | 93% | 98% | 97% | 3.68 (-0.07 to 0.07) | 5.96 (-0.11 to 0.05) | 10.16 (-0.09 to 0.04) |
| **Last ball timed from the futures** | 94% | 98% | 96% | 3.66 (-0.10 to 0.05) | 5.98 (-0.10 to 0.08) | 10.18 (-0.07 to 0.07) |
| Both of those | 93% | 98% | 98% | 3.65 (-0.10 to 0.04) | 5.91 (-0.16 to 0.00) | 10.02 (-0.24 to -0.10) |
| Every over taken as 5% longer | 93% | 98% | 99% | 3.67 (-0.09 to 0.06) | 5.97 (-0.10 to 0.06) | 9.95 (-0.31 to -0.15) |
| Every over taken as 10% longer | 94% | 98% | 99% | 3.60 (-0.16 to -0.00) | 5.80 (-0.27 to -0.10) | 9.78 (-0.48 to -0.32) |
| Both of those, last ball once | 77% | 83% | 88% | 3.71 (-0.02 to 0.09) | 6.03 (-0.03 to 0.11) | 10.24 (0.00 to 0.11) |
| Both of those, last ball 2 times | 88% | 94% | 94% | 3.67 (-0.07 to 0.05) | 5.98 (-0.08 to 0.06) | 10.17 (-0.06 to 0.04) |
| Both of those, last ball 3 times | 92% | 97% | 97% | 3.67 (-0.08 to 0.06) | 5.92 (-0.14 to 0.01) | 10.10 (-0.15 to -0.02) |

**Round 7. The same, through the whole app** 1,127 matches, 217 close, 300 futures a decision.

| Version | Finishes, 15 min | Finishes, 30 min | Finishes, 60 min | Joy, 15 min (change) | Joy, 30 min (change) | Joy, 60 min (change) |
|---|---|---|---|---|---|---|
| Lets go sooner when a match fades (starting point) | 73% | 75% | 90% | 3.74 | 5.94 | 10.19 |
| Last ball at the end of an average over | 89% | 92% | 94% | 3.68 (-0.14 to 0.03) | 6.13 (0.10 to 0.29) | 10.24 (-0.02 to 0.13) |
| Overs long or short | 93% | 98% | 96% | 3.67 (-0.15 to 0.02) | 5.99 (-0.04 to 0.16) | 10.15 (-0.12 to 0.03) |
| **Last ball timed from the futures** | 95% | 98% | 95% | 3.67 (-0.16 to 0.02) | 6.03 (-0.01 to 0.20) | 10.18 (-0.09 to 0.07) |

Holding minutes back outright for the finish helped less than simply valuing the last ball more. Round 3 was read with the shortened matches still in, which put counting the last ball 6 times just out of bounds. Without them it is just inside. Round 5 tried it again, with finer steps, and it saw fewer finishes than 4 times. Round 4 came about because a test caught the solver and its own walk-through disagreeing: with 300 futures, smoothing had been hiding rare endings from the planner. Round 5 came after the first run on the fresh matches, when the advice was seen to wobble from ball to ball and a finer grid showed why. The planner took the two versions in bold together: steps of 20 seconds, for the most exact answer, and 0.3 to go, which does as well and changes its mind less. Rounds 6 and 7 came after the second run on the fresh matches, when the whole app was seen to run out of minutes in sight of the end. In round 6, taking every over as longer sees the most finishes, and the two changes together see about as many, but each gives up joy that can be measured, so the rule leaves them out. The fault had shown only in the whole app, so the two best that passed were put through that in round 7, beside the planner as it was. The one in bold sees the most there, and is the simpler of the two.

## Does the app do what its planner does?

The app has more to contend with than its planner on its own. It decides after every ball, with fewer futures, and big wickets use up some of its pings. This is what it runs: `Brain.react`, the function `app.js` calls, on every ball, with 300 futures and the notification filter, with big wickets switched on as they are when the app opens. The viewer comes when called and goes when told they can. On all 3,036 fresh matches (613 close):

| Minutes | Joy, the app | Joy, planner alone | Difference (95% interval) | Close finishes, the app | Planner alone | Difference (95% interval) | Minutes watched | Calls to watch | News pings | Useful calls | Over minutes, pings, or cut short |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 15 | 4.00 | 4.04 | -0.04 (-0.06 to -0.01) | 92% (90% to 94%) | 93% | -1 point (-2 to 1) | 4.99 | 0.48 | 1.72 | 74% | 0, 0, 0 |
| 30 | 6.58 | 6.54 | 0.03 (0.00 to 0.07) | 95% (93% to 97%) | 96% | -1 point (-2 to 1) | 12.49 | 0.63 | 1.60 | 73% | 0, 0, 0 |
| 60 | 11.08 | 11.07 | 0.01 (-0.02 to 0.04) | 98% (96% to 99%) | 98% | 0 points (-2 to 1) | 32.89 | 0.79 | 1.40 | 54% | 0, 0, 0 |

**With different people at the other end.** The app again, 30 minutes, on 300 matches from 2023, 49 close:

| The fan | Joy, by their own taste | Close finishes seen | Minutes | Calls to watch | News pings | Useful calls | Over minutes, pings, or cut short |
|---|---|---|---|---|---|---|---|
| As assumed: comes a minute after a ping, 4 pings | 5.17 | 100% | 10.4 | 0.54 | 1.54 | 68% | 0, 0, 0 |
| Comes at once | 5.21 | 100% | 10.5 | 0.55 | 1.54 | 68% | 0, 0, 0 |
| Takes 5 minutes | 4.53 | 100% | 8.6 | 0.56 | 1.53 | 69% | 0, 0, 0 |
| Takes 10 minutes | 3.77 | 90% | 6.4 | 0.58 | 1.55 | 69% | 0, 0, 0 |
| Ignores 3 pings in 10 | 4.28 | 76% | 8.1 | 0.60 | 1.54 | 68% | 0, 0, 0 |
| Ignores 6 pings in 10 | 2.91 | 57% | 5.3 | 0.69 | 1.54 | 70% | 0, 0, 0 |
| Stays at least 12 minutes | 5.13 | 100% | 10.4 | 0.53 | 1.55 | 69% | 0, 0, 0 |
| At most 2 pings | 5.06 | 98% | 10.6 | 0.50 | 0.75 | 70% | 0, 0, 0 |
| At most 6 pings, as the app starts | 5.21 | 100% | 10.4 | 0.55 | 1.65 | 67% | 0, 0, 0 |
| At most 20 pings | 5.21 | 100% | 10.4 | 0.55 | 1.65 | 67% | 0, 0, 0 |
| Batting enthusiast | 6.32 | 84% | 18.6 | 1.41 | 0.48 | 92% | 0, 0, 0 |
| Bowling enthusiast | 7.42 | 92% | 19.8 | 1.42 | 1.33 | 68% | 0, 0, 0 |
| Close-finish fan | 6.00 | 98% | 9.4 | 0.52 | 0.51 | 65% | 0, 0, 0 |
| Team loyalist | 6.06 | 100% | 11.9 | 0.65 | 1.55 | 72% | 0, 0, 0 |
| Low-interruption viewer | 5.14 | 96% | 8.7 | 0.43 | 0.46 | 68% | 0, 0, 0 |

Joy can't be compared between different kinds of fan, only between the same fan behaving differently. A fan who takes 5 minutes to come still sees 100% of the close finishes, with 12% less joy. One who ignores 6 pings in 10 sees 57%: the advice only works if it is followed.

## Notifications, without a viewing budget

Someone away for the whole match, with only "the game gets tense" pings switched on:

|  | Pings a match | Useful | Close finishes pinged | One-sided games pinged | First ping before the end, close games |
|---|---|---|---|---|---|
| Smart pings | 0.88 | 78% | 88% | 12% | 43 balls |
| Classic pings | 0.65 | 84% | 85% | 8% | 33 balls |

827 "likely to get tense soon" warnings were sent. 77% came true within 30 balls, a median 5 balls later.

## The models underneath

**Ball outcomes**, on 1,127 matches from 2023 the model had not seen (log loss per ball, lower is better): one set of averages 1.6759, averages by innings and over 1.6471, the model 1.6119. Adding recent momentum gave 1.6109, too small a gain to be worth it, so it is left out.

| Ball | 0 | 1 | 2 | 3 | 4 | 6 | W | wd | nb | bye |
|---|---|---|---|---|---|---|---|---|---|---|
| Forecast | 33.2% | 35.6% | 6.7% | 0.4% | 9.9% | 3.3% | 5.2% | 3.4% | 0.5% | 1.7% |
| Happened | 33.7% | 33.8% | 6.5% | 0.4% | 10.1% | 3.7% | 5.5% | 4.0% | 0.5% | 1.7% |

**Win chance** (Brier score): the win formula 0.2113 in the first innings and 0.1264 in the chase; the simulator left to itself 0.2131 and 0.1270.

**Keeping futures in step with the win formula.** The simulator on its own is too sure who will win. Four ways of handling that, on 5,324 states from 300 matches of 2023, 600 futures each (Brier scores, lower is better):

|  | Win | Win, log loss | Missing something, 3 min | 10 min | Turns tense | Set batter out | Fifty or hundred | Close finish | 80% range held | Futures it is worth |
|---|---|---|---|---|---|---|---|---|---|---|
| Left alone | 0.1721 | 0.5303 | 0.0459 | 0.1199 | 0.0222 | 0.0773 | 0.0365 | 0.1496 | 83.2% | 100%, 100% at worst |
| Some thrown away (used) | 0.1651 | 0.4944 | 0.0459 | 0.1198 | 0.0219 | 0.0773 | 0.0366 | 0.1490 | 83.5% | 100%, 100% at worst |
| Weighted instead | 0.1646 | 0.4940 | 0.0459 | 0.1198 | 0.0218 | 0.0773 | 0.0366 | 0.1488 | 83.3% | 90%, 11% at worst |
| Weighted halfway to the formula | 0.1665 | 0.5030 | 0.0459 | 0.1198 | 0.0220 | 0.0772 | 0.0366 | 0.1490 | 83.3% | 98%, 82% at worst |

Throwing futures away plays 1.80 for each one kept. In lopsided positions there are not always enough futures of the rarer kind: it was more than a point off its target in 18% of states, by 19 points at worst. Weighting always hits the target, but its forecasts are no better overall, every engine would have to carry the weights, and at worst only 11% of the futures would be doing the work. So it is not used.

**How many futures?** Against a separate run of 5,000, on 2,722 states from 2023. "More when it's close" starts with 300 and plays 1,000 more only when the decision is near its threshold or the risk near the limit, which was 14% of the time.

| Futures | Error in the chance of missing something | In the chance of turning tense | Safe window off by | Same call | Same stay or go | Average time | 95th percentile |
|---|---|---|---|---|---|---|---|
| 100 | 3.4 points | 1.4 points | 1.4 min | 99.8% | 75.9% | 31 ms | 63 ms |
| 300 | 2.0 points | 0.8 points | 0.8 min | 99.8% | 82.9% | 50.5 ms | 106.9 ms |
| 500 | 1.6 points | 0.7 points | 0.7 min | 99.9% | 87.0% | 66.9 ms | 136.7 ms |
| 1,000 | 1.2 points | 0.5 points | 0.5 min | 99.9% | 91.0% | 107.7 ms | 228.7 ms |
| 2,000 | 0.9 points | 0.4 points | 0.4 min | 99.9% | 93.6% | 196.9 ms | 422 ms |
| More when it's close | 1.9 points | 0.8 points | 0.8 min | 99.9% | 84.0% | 62.8 ms | 162.5 ms |

Whether to call the fan hardly depends on the number, so 300 are played for each ball while they are away. Adding more only when it's close changes little and is not used. While they watch, 1,000 steady the figures on the page. Times here are from a machine running many of these at once; the ones under Speed are the ones to quote.

**Should sampling error shorten the safe window?** On 10,862 states from 2023. "Careful" gives the longest absence whose upper 95% limit, not its estimate, is within the tolerance.

| Futures | Risk allowed | Window | Interrupted | Careful window | Interrupted | "Until the end", said | and something came | Old rule, said | and something came |
|---|---|---|---|---|---|---|---|---|---|
| 300 | 5% | 7.7 min | 4.9% | 6.5 min | 2.3% | 97 | 2.1% | 245 | 8.2% |
| 300 | 15% | 11.8 min | 16.4% | 10.4 min | 12.4% | 276 | 9.4% | 423 | 14.4% |
| 300 | 35% | 18.7 min | 36.9% | 17.2 min | 32.5% | 578 | 20.2% | 771 | 28.1% |
| 1,000 | 5% | 7.6 min | 4.7% | 7.0 min | 3.1% | 116 | 2.6% | 241 | 9.1% |
| 1,000 | 15% | 11.8 min | 16.3% | 11.1 min | 14.1% | 306 | 9.5% | 413 | 14.0% |
| 1,000 | 35% | 18.7 min | 36.8% | 17.8 min | 34.4% | 609 | 21.5% | 765 | 26.8% |

The plain window is interrupted about as often as the fan allows. With 15% allowed and 1,000 futures it was 16.3% here, and on the test matches 14.5% and 15.9%. So it is kept, and the careful one would only send them back 0.7 minutes sooner. "Until the end" is the bigger claim and does allow for sampling error. The old rule for it broke the tightest limit, and at the others it was said in positions where the simulator itself put the risk well over.

## Speed

Measured by `tools/speed.js` on 13th Gen Intel(R) Core(TM) i5-13450HX, Node v24.15.0, over every ball of the three matches in the app, state to finished plan:

| Futures per ball | Median | Mean | 95th percentile | 99th | Slowest |
|---|---|---|---|---|---|
| 300 | 13.4 ms | 13.7 ms | 25.7 ms | 40.1 ms | 77.7 ms |
| 500 | 16.5 ms | 16.5 ms | 29.6 ms | 33.2 ms | 39.4 ms |
| 1,000 | 25.6 ms | 25.6 ms | 44.7 ms | 52.5 ms | 65.1 ms |
| 2,000 | 43.3 ms | 42.8 ms | 74.2 ms | 87.4 ms | 108.3 ms |

With the 300 futures used while the fan is away, and the settings that ask most of the planner:

|  | Median | 95th percentile | 99th | Slowest |
|---|---|---|---|---|
| 20 pings and 60 minutes | 22.7 ms | 57.7 ms | 62.1 ms | 69.9 ms |
| 20 pings and 240 minutes | 21.9 ms | 57.6 ms | 60.7 ms | 68.1 ms |
| the same, with favourite players and 12-minute visits | 50 ms | 90.4 ms | 96.5 ms | 104 ms |
| the last five overs of a chase | 2 ms | 4.7 ms | 5.5 ms | 5.8 ms |

While watching, 1,000 futures are played in slices of about 8 ms between frames. The longest the page was held up in one go was 15.2 ms for a typical ball, 23.9 ms at the 95th percentile and 27.9 ms at worst; the last slice also solves the plan. Memory: 47 MB for the simulator's tables and one forecast of 2,000 futures. **Phones have not been timed.**

## Good and bad examples

Chosen by rule: where Dip In, with 30 minutes, did best against watching the end.

- Namibia v Uganda, 2022-04-23 (Capricorn Women's Tri-Series): Namibia won by 28 runs. Dip In: 30 minutes watched, joy 13.1. Watching the end: nothing, because the match was over before the last 6 overs of the chase began.
- Netherlands v Namibia, 2022-06-28 (Namibia Women tour of Netherlands): Netherlands won by 70 runs. Dip In: 30 minutes watched, joy 11.4. Watching the end: nothing, because the match was over before the last 6 overs of the chase began.
- Hungary v Bulgaria, 2022-05-11 (Valletta Cup): Hungary won by 5 runs. Dip In: 28 minutes watched, saw the finish, joy 21.8. Watching the end: 30 minutes, missed the finish, joy 10.4.

And worst:

- India v Ireland, 2022-06-28 (India tour of Ireland): India won by 4 runs. Dip In: 29 minutes watched, saw the finish, joy 13.1. Watching the end: 27 minutes, saw the finish, joy 25.8.
- Luxembourg v Switzerland, 2022-07-31 (ICC Men's T20 World Cup Sub Regional Europe Qualifier): Luxembourg won by 7 runs. Dip In: 30 minutes watched, missed the finish, joy 18.8. Watching the end: 30 minutes, saw the finish, joy 30.5.
- China v Hong Kong, 2019-09-19 (Women's Twenty20 East Asia Cup): Hong Kong won by 5 runs. Dip In: 27 minutes watched, missed the finish, joy 19.6. Watching the end: 30 minutes, saw the finish, joy 30.1.

It missed 30 of 613 close finishes with 30 minutes. In 20 the minutes had run out, in 2 it never called the fan, and in the other 8 they had been let go, or saw too little of the last two overs to count.

## Limits of this evaluation

- The viewer is a set of assumptions. Real people linger, and have days that get in the way. The table of different people shows how much some of that matters. [USER-TEST.md](USER-TEST.md) is a plan for asking real ones.
- Joy is our definition. That is why the scorecard-only measures sit beside it.
- The settings were chosen on 2023 and tested on earlier matches, with models that stop before those. 2024 onwards is later than everything, but it had been looked at before. Only matches played from now on would be a test with neither problem.
- Match time is estimated, not recorded.
- Completed 20-over matches only. Rain-hit matches are forecast in the app but are not scored here.
- The app ships the same models refitted on every season up to now, which includes the two finals it replays. These numbers are for versions that stopped at 2018 and 2022.
- "Historical averages" and the rules without forecasts are the strongest simple rivals we could build, not commercial products.

## Run it again

```bash
R=<cricsheet root>                                                   # one folder per unzipped archive
for Y in 2019 2023; do node tools/calibrate.js $R/ipl --test-from $Y --save; done   # the win formula to 2018 and to 2022
node --max-old-space-size=8000 tools/make-outcomes.js $R --eval --report            # the ball model to 2022
node --max-old-space-size=8000 tools/make-outcomes.js $R --eval --cut 2018          # and to 2018
node --max-old-space-size=6000 tools/backtest.js $R --tune --sample 1127            # the rivals, on 2023
node --max-old-space-size=6000 tools/backtest.js $R --history --cut 2018
node --max-old-space-size=8000 tools/audit-data.js $R
node --max-old-space-size=6000 tools/backtest.js $R --study                         # planner versions, on 2023 (tools/lib/variants.json)
PEOPLE=tools/lib/round-7.json RESULTS=round-7.json node tools/backtest.js $R --people --sample 1127   # round 7, through the whole app
for S in anchor runs safe; do node tools/studies.js $R $S; done
node tools/studies.js $R close --sample 1127                                        # the correction to the close-finish chance, in intel/forecast.js
node --max-old-space-size=6000 tools/backtest.js $R --people --sample 300
RESULTS=fresh.json node --max-old-space-size=8000 tools/backtest.js $R --cut 2018 --app 1
RESULTS=later.json node --max-old-space-size=8000 tools/backtest.js $R --app 4
python tools/check-results.py fresh.json $R                                         # a second opinion, without the project's code
node --expose-gc tools/speed.js
node --max-old-space-size=8000 tools/report.js fresh.json later.json
```

Archives from [cricsheet.org/downloads](https://cricsheet.org/downloads/): ipl, t20s, bbl, bpl, cpl, ilt, lpl, mlc, ntb, psl, sat, ssm, wbb and wpl. 12,308 files, SHA-256 of names and contents in order `f27fa3989869cdba` (tools/lib/manifest.json). 400 futures a decision, seeded from each file's path and the ball number, so in another folder the last digits will differ a little. The fresh test took 130 minutes on 14 threads. Code: f408caf plus changes not yet committed. Planner settings: `{"edge":{"start":0.3,"leave":0.3,"back":0.5},"ending":4,"miss":1,"smoothing":1,"pingCost":[1.6,0.3],"minuteCost":0.05}`.
