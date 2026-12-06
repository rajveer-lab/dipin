# Results

Written by `tools/report.js` from `tools/backtest.js` on 2026-12-06. Nothing here is typed by hand.

**In short**

- The forecasts are honest. When Dip In gave a chance of missing something in ten minutes, it was off by 0.9 points on average. Told to keep the risk under 15%, its safe windows were interrupted 14.5% of the time.
- With 30 minutes, planning ahead captures 68% more joy than the old pings and sees 74% of close finishes against 21%. The toughest rival is no app at all: planning captures about as much joy as simply watching the last 6 overs, in 11 minutes instead of 18, and sees 74% of close finishes against 91%. With 15 or 60 minutes, that habit captures slightly more (4% and 5%), for 1.7 and 1.8 times the viewing.
- The viewers are simulated. No real people were tested.

## What was tested

|  | Matches | Dates | Used for |
|---|---|---|---|
| Train | 5,982 | to 2022-12-31 | the ball model, the chasing edges, the historical averages. The win formula was refitted on IPL seasons to 2022 only |
| Tune | 1,147 | 2023 | choosing thresholds for every system |
| **Test** | **4,371** | 2024-01-01 to 2026-12-04 | scored once, with everything fixed |

The test matches hold 1,014,809 deliveries. Each match was fed in one ball at a time, so no system could see past the current ball; `tests/system.test.js` checks that a loaded replay and a live match give identical answers. No match is in two groups.

Data: Cricsheet (cricsheet.org), Open Data Commons Attribution License. It has no clock times, so minutes are estimated at 4.1 an over plus a minute for a wicket. It has no player ratings, so none are used.

Left out: rain rule or awarded (432), tied (122), no result (236), not 20 overs a side (18).

## Are the chances right?

![Calibration](img/calibration.svg)

Each dot is a group of forecasts; on the dashed line is perfect. Scored at the end of every over, 156,842 forecasts of each kind.

| Forecast | Happens | Brier score | Historical averages | Improvement (95% interval) |
|---|---|---|---|---|
| Turns tense within 6 balls | 2.7% | 0.0105 | 0.0112 | 6% (5% to 7%) |
| Turns tense within 12 balls | 3.8% | 0.0155 | 0.0162 | 4% (3% to 5%) |
| Turns tense within 18 balls | 4.7% | 0.0201 | 0.0208 | 3% (2% to 4%) |
| Something missed in 3 minutes | 7.7% | 0.0451 | 0.0558 | 19% (18% to 20%) |
| Something missed in 5 minutes | 14.1% | 0.0771 | 0.0993 | 22% (22% to 23%) |
| Something missed in 10 minutes | 27.8% | 0.1206 | 0.1666 | 28% (27% to 28%) |
| Something missed in 15 minutes | 39.7% | 0.1472 | 0.2011 | 27% (26% to 27%) |

Lower Brier scores are better. "Historical averages" is how often it happened in training matches at the same over and tension, which is a strong guess without simulating anything. Simulation helps most with what you would miss, and only a little with whether the meter reaches 70, which the current over and tension already say most about.

**By kind of moment, ten minutes ahead**

| Moment | Forecast | Happened |
|---|---|---|
| tense | 3.9% | 3.9% |
| swing | 5.0% | 5.5% |
| wicket | 11.0% | 11.1% |
| cluster | 7.6% | 7.8% |
| lastover | 0.7% | 0.7% |
| milestone | 6.9% | 7.1% |

**Safe to step away**

| Risk allowed | Average window | Something missed |
|---|---|---|
| 5% | 7.4 min | 4.1% |
| 15% | 11.5 min | 14.5% |
| 35% | 17.7 min | 33.1% |

The old verdict said "safe to step away" whenever tension was under 45, with no time limit. Taking it at its word for 5 minutes missed something 12%, 10 minutes missed something 25%, 15 minutes missed something 36% of the time.

| Risk band | Forecasts | Average chance given | Happened |
|---|---|---|---|
| Low | 77,867 | 5% | 6% |
| Moderate | 31,453 | 24% | 26% |
| High | 23,618 | 46% | 47% |
| Very high | 23,904 | 83% | 83% |

The 80% range for average tension over the next 18 balls held the real value 83% of the time.

## Does planning ahead help?

A simulated viewer has 15, 30 or 60 minutes for the match, accepts at most 4 pings, turns up a minute after one, and stays at least 4 minutes. Every system gets the same viewer, matches and limits. The reactive rules and the "watch the end" habit were tuned on 2023, like Dip In.

![Systems compared](img/systems.svg)

### 15 minutes

| System | Joy captured | Share of the best possible | Minutes watched | Joy per minute | Close finishes seen | Moments seen | Big swings seen | Pings a match | Useful pings |
|---|---|---|---|---|---|---|---|---|---|
| **Dip In, planning ahead** | 3.48 (3.28 to 3.68) | 50% | 4.41 | 0.79 (0.76 to 0.82) | 75% (72% to 78%) | 8.0% (7.5% to 8.5%) | 20% | 0.38 | 74% |
| Best rules without forecasts | 2.88 (2.70 to 3.05) | 41% | 3.14 | 0.92 (0.89 to 0.94) | 19% (16% to 21%) | 4.4% (4.0% to 4.7%) | 18% | 0.30 | 84% |
| Dip In before this upgrade | 2.33 (2.20 to 2.47) | 33% | 3.24 | 0.72 (0.70 to 0.74) | 10% (8% to 13%) | 3.4% (3.2% to 3.8%) | 14% | 0.34 | 74% |
| Just watch the end, no app | 3.63 (3.43 to 3.83) | 52% | 7.36 | 0.49 (0.47 to 0.52) | 79% (76% to 82%) | 10.9% (10.4% to 11.3%) | 18% | 0.00 | no pings |
| Ordinary score app | 1.68 (1.66 to 1.69) | 24% | 14.99 | 0.11 (0.11 to 0.11) | 0% (0% to 0%) | 4.8% (4.5% to 5.1%) | 8% | 4.00 | 36% |
| Random visits | 1.86 (1.81 to 1.90) | 27% | 13.22 | 0.14 (0.14 to 0.14) | 1% (0% to 1%) | 6.2% (5.8% to 6.5%) | 5% | 0.00 | no pings |

### 30 minutes

| System | Joy captured | Share of the best possible | Minutes watched | Joy per minute | Close finishes seen | Moments seen | Big swings seen | Pings a match | Useful pings |
|---|---|---|---|---|---|---|---|---|---|
| **Dip In, planning ahead** | 5.77 (5.50 to 6.03) | 53% | 11.07 | 0.52 (0.51 to 0.54) | 74% (71% to 77%) | 14.5% (13.9% to 15.1%) | 39% | 0.48 | 70% |
| Best rules without forecasts | 4.70 (4.43 to 4.95) | 43% | 6.58 | 0.71 (0.70 to 0.73) | 58% (55% to 62%) | 9.6% (9.1% to 10.1%) | 32% | 0.45 | 74% |
| Dip In before this upgrade | 3.44 (3.23 to 3.65) | 32% | 4.32 | 0.80 (0.78 to 0.82) | 21% (18% to 24%) | 5.0% (4.6% to 5.4%) | 21% | 0.38 | 75% |
| Just watch the end, no app | 5.84 (5.57 to 6.11) | 54% | 18.06 | 0.32 (0.31 to 0.34) | 91% (89% to 93%) | 21.5% (21.0% to 22.1%) | 36% | 0.00 | no pings |
| Ordinary score app | 1.95 (1.93 to 1.97) | 18% | 16.98 | 0.11 (0.11 to 0.12) | 0% (0% to 0%) | 7.0% (6.6% to 7.4%) | 8% | 4.00 | 36% |
| Random visits | 3.55 (3.46 to 3.64) | 33% | 24.28 | 0.15 (0.14 to 0.15) | 5% (4% to 7%) | 13.2% (12.7% to 13.6%) | 10% | 0.00 | no pings |

### 60 minutes

| System | Joy captured | Share of the best possible | Minutes watched | Joy per minute | Close finishes seen | Moments seen | Big swings seen | Pings a match | Useful pings |
|---|---|---|---|---|---|---|---|---|---|
| **Dip In, planning ahead** | 9.80 (9.43 to 10.16) | 63% | 26.57 | 0.37 (0.36 to 0.38) | 86% (84% to 89%) | 26.3% (25.5% to 27.0%) | 63% | 0.60 | 53% |
| Best rules without forecasts | 8.44 (8.12 to 8.77) | 55% | 22.06 | 0.38 (0.38 to 0.39) | 24% (20% to 27%) | 15.9% (15.2% to 16.5%) | 54% | 0.62 | 47% |
| Dip In before this upgrade | 3.68 (3.46 to 3.90) | 24% | 4.47 | 0.82 (0.80 to 0.85) | 27% (23% to 30%) | 5.5% (5.1% to 5.9%) | 23% | 0.38 | 76% |
| Just watch the end, no app | 10.33 (9.97 to 10.67) | 67% | 46.79 | 0.22 (0.21 to 0.23) | 75% (72% to 78%) | 38.8% (38.3% to 39.3%) | 61% | 0.00 | no pings |
| Ordinary score app | 1.95 (1.93 to 1.97) | 13% | 16.98 | 0.11 (0.11 to 0.12) | 0% (0% to 0%) | 7.0% (6.6% to 7.4%) | 8% | 4.00 | 36% |
| Random visits | 6.27 (6.11 to 6.41) | 41% | 41.96 | 0.15 (0.15 to 0.15) | 17% (14% to 20%) | 24.3% (23.7% to 24.9%) | 21% | 0.00 | no pings |

- **Joy** is the viewing value squared, summed over the minutes watched, with extra for a close finish and for seeing its last ball (docs/METHOD.md). It is our own yardstick, the same for every system.
- **Moments seen** is not. It counts only what the scorecard shows: the end of a match won by 8 runs or fewer or with 4 balls or fewer left, a batter out for 30 or more, three wickets in 15 balls, and fifties and hundreds.
- **Useful pings** were followed by one of those within five overs. The rest are false alarms.
- **Share of the best possible** is against a viewer who knew the whole match in advance.
- Brackets are 95% intervals from resampling whole matches 1,000 times.

Paired against Dip In planning ahead, joy captured (positive favours planning):

| Minutes | v best rules without forecasts | v Dip In before | v just watching the end |
|---|---|---|---|
| 15 | 0.60 (0.53 to 0.67) | 1.15 (1.04 to 1.27) | -0.15 (-0.20 to -0.10) |
| 30 | 1.07 (0.98 to 1.17) | 2.33 (2.21 to 2.45) | -0.08 (-0.15 to 0.00) |
| 60 | 1.36 (1.24 to 1.50) | 6.12 (5.91 to 6.34) | -0.52 (-0.60 to -0.44) |

Limits were kept: 0 of 13,113 planned viewings went over the minutes, and 0 over the pings. On average a planned viewing with 30 minutes saves 175 minutes against watching the whole match.

## Which parts matter?

With 30 minutes:

| Version | Joy captured | Change | After the cost of time and pings | Close finishes seen | Minutes |
|---|---|---|---|---|---|
| **Everything** | 5.77 |  | 4.76 | 74% | 11.07 |
| No simulation of this match (historical averages instead) | 5.39 | -6% | 4.53 | 95% | 9.25 |
| No planner (pings when a tense phase is likely) | 4.47 | -22% | 3.45 | 12% | 8.32 |
| No predicted tension in the plan | 4.82 | -16% | 4.12 | 56% | 7.54 |
| No look ahead at all | 4.70 | -19% | 3.94 | 58% | 6.58 |

**Knowing the fan.** The same planner, given each fan's own taste instead of a generic one, scored by that fan's taste:

| Fan | Generic plan | Own plan | Change (95% interval) |
|---|---|---|---|
| Batting enthusiast | 4.73 | 6.09 | +29% (+26% to +32%) |
| Bowling enthusiast | 5.80 | 7.60 | +31% (+30% to +33%) |
| Close-finish fan | 6.72 | 6.79 | +1% (+0% to +2%) |

Planning from historical averages instead of simulating this match captures 6% less joy but sees 95% of close finishes against 74%: it nearly always waits for the last overs, while the simulated plan sometimes starts earlier, for a tense middle, and runs out. Safe-to-leave advice does not steer the plan, so removing it changes nothing here; its test is whether the risks it quotes come true. Personal taste is tested on its own: planning with the fan's own weights captures +29% (batting enthusiast), +31% (bowling enthusiast), +1% (close-finish fan) of what they enjoy, against a generic plan.

## Notifications, without a viewing budget

Someone away for the whole match, with only "the game gets tense" pings switched on:

|  | Pings a match | Useful | Close finishes pinged | One-sided games pinged | First ping before the end, close games |
|---|---|---|---|---|---|
| New notification engine | 0.77 | 77% | 91% | 9% | 44 balls |
| Classic pings | 0.57 | 80% | 89% | 7% | 32 balls |

1,027 "likely to get tense soon" warnings were sent. 78% came true within 30 balls, a median 4 balls later.

## The models underneath

**Ball outcomes**, on 1,147 matches from 2023 the model had not seen (log loss per ball, lower is better): one set of averages 1.6766, averages by innings and over 1.648, the model 1.6132. Adding recent momentum gave 1.6123, too small a gain to be worth it, so it is left out.

| Ball | 0 | 1 | 2 | 3 | 4 | 6 | W | wd | nb | bye |
|---|---|---|---|---|---|---|---|---|---|---|
| Forecast | 33.3% | 35.5% | 6.7% | 0.4% | 9.9% | 3.3% | 5.2% | 3.4% | 0.5% | 1.7% |
| Happened | 33.6% | 33.8% | 6.5% | 0.4% | 10.1% | 3.7% | 5.5% | 4.0% | 0.5% | 1.7% |

**Win chance**, on the test matches (Brier score): the win formula 0.2030 in the first innings, 0.1103 in the chase; the simulator left to itself 0.2089, 0.1180. The formula is better, so simulated futures are kept in step with it.

## Speed

Measured by `tools/speed.js` on 13th Gen Intel(R) Core(TM) i5-13450HX, Node v24.15.0, over every ball of the three matches in the app:

| Futures per ball | Median | 95th percentile | Slowest |
|---|---|---|---|
| 300 | 8.2 ms | 16 ms | 95.2 ms |
| 500 | 12.1 ms | 23.2 ms | 35.1 ms |
| 1,000 | 22 ms | 41.7 ms | 72.6 ms |
| 2,000 | 43.1 ms | 78 ms | 118.7 ms |

Memory: 48 MB for the simulator's tables and one forecast. The whole backtest took 18 minutes on 14 threads at 400 futures a forecast.

## Good and bad examples

Chosen by rule, with 30 minutes. Where planning gained most over the old pings and saw a finish that both they and the habit of watching the end missed:

- Nottinghamshire v Surrey, 2026-07-15 (Vitality Blast Men): Nottinghamshire won by 7 runs. Planned: 30 minutes watched, saw the finish, joy 28.7. Before: 7 minutes, missed the finish, joy 10.1.
- England v Nepal, 2026-02-08 (ICC Men's T20 World Cup): England won by 4 runs. Planned: 29 minutes watched, saw the finish, joy 34.3. Before: 14 minutes, missed the finish, joy 16.8.
- Bangladesh v Zimbabwe, 2024-05-10 (Zimbabwe tour of Bangladesh): Bangladesh won by 5 runs. Planned: 29 minutes watched, saw the finish, joy 37.7. Before: 22 minutes, missed the finish, joy 21.1.

Close matches where planning did worst and missed the finish:

- Yorkshire v Hampshire, 2026-06-26 (Vitality Blast Men): Hampshire won by 2 wickets. Planned: 30 minutes watched, missed the finish, joy 6.7. Before: 16 minutes, saw the finish, joy 27.8.
- Indonesia v China, 2026-05-26 (Asian Games Women's Qualifier): China won by 3 wickets. Planned: 30 minutes watched, missed the finish, joy 9.3. Before: 30 minutes, missed the finish, joy 24.5.
- Jersey v Guernsey, 2025-06-07 (Inter-Insular T20 Series): Jersey won by 3 runs. Planned: 30 minutes watched, missed the finish, joy 14.4. Before: 30 minutes, missed the finish, joy 29.4.

## Limits of this evaluation

- The viewer is a set of assumptions. Real people ignore pings, linger, and have days that get in the way.
- Joy is our definition. That is why the scorecard-only measures sit beside it.
- Match time is estimated, not recorded.
- Completed 20-over matches only. Rain-hit matches are forecast in the app but are not scored here.
- The app ships the same models refitted on every season up to now, as the win formula already was. These numbers are for the versions that stopped at 2022.
- "Historical averages" and the reactive rules are the strongest simple rivals we could build, not commercial products.

## Run it again

```bash
node tools/calibrate.js <ipl folder> --test-from 2023     # the win formula, seasons to 2022 (tools/lib/win-model-2022.json)
node --max-old-space-size=8000 tools/make-outcomes.js <cricsheet root> --eval --report
node --max-old-space-size=6000 tools/backtest.js <cricsheet root> --tune --sample 1147
node --max-old-space-size=6000 tools/backtest.js <cricsheet root>
node tools/speed.js
node --max-old-space-size=6000 tools/report.js
```

`<cricsheet root>` holds one folder per unzipped archive from [cricsheet.org/downloads](https://cricsheet.org/downloads/): ipl, t20s, bbl, bpl, cpl, ilt, lpl, mlc, ntb, psl, sat, ssm, wbb and wpl.
