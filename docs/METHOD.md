# How Dip In works

**Dip In: A Predictive, Risk-Aware and Personalized Attention Optimization Framework for Cricket Spectators**

This explains the algorithms and why they are built this way. Measured results are in [RESULTS.md](RESULTS.md).

## The problem

A T20 lasts over three hours, and most fans have a fraction of that. Score apps ping on events: a wicket, a fifty, a result. That leaves three questions open.

1. **Will it get good?** An event ping says something has happened. By then the fan has missed it.
2. **Can I leave?** Nobody tells a fan what ten minutes away would cost them.
3. **What is my half hour worth, and when?** A ping in the 11th over spends minutes the fan may want in the 20th.

Dip In used to answer "is it exciting right now?". It now answers: given my time, my taste and what could still happen, when should I watch?

## The pipeline

```
ball ─► match state ─► win chance, tension ─► 1,000 simulated futures ─┬─► forecast of tension
        state.js       engine.js              outcomes.js, simulate.js  ├─► risk of stepping away
                                                                        ├─► value for this fan
                                                                        └─► plan for the minutes left
                                                                                    │
                        page ◄─ explanation ◄─ ping, or not ◄────────────────────────┘
                                explain.js     notify.js
```

| Part | File |
|---|---|
| Match state, time, what counts as a moment | `intel/state.js` |
| Win chance and objective tension (unchanged) | `engine.js` |
| Historical outcome distributions | `intel/outcomes.js`, `data/outcomes.js` |
| Monte Carlo simulator | `intel/simulate.js` |
| Predictive tension | `intel/forecast.js` |
| Safe to leave | `intel/risk.js` |
| What if | `intel/whatif.js` |
| Fan profile, viewing value, learning | `intel/fan.js` |
| Attention planner | `intel/plan.js` |
| Notification decisions | `intel/notify.js` |
| Explanations and answers | `intel/explain.js`, `intel/ask.js` |
| Orchestration | `intel/brain.js` |
| Backtest | `tools/backtest.js`, `tools/report.js` |

One set of futures feeds every engine, so they cannot contradict each other. None of them touches the page, and none needs an AI or a server.

## 1. State, and not peeking

A replay has the whole match in memory. `state.js` reads only balls 0 to *i* and the scoreboard as it stood at ball *i* (its target and innings length are stored with the ball). A new batter is unknown until they face. Tests check that a loaded replay and a match still being played give identical answers, and that corrupting future balls changes nothing.

**Time.** Cricsheet has no clock times. A legal ball is 0.6 minutes, an extra 0.3, a wicket adds 1, a change of ends 0.5 and the innings break 20. A feed with real times sets `realClock`, and the pace is then learnt from its last 30 balls. Replay speed never enters: minutes always mean match minutes.

**Moments worth seeing**, defined once for the forecast, the advice and the backtest:

| | |
|---|---|
| tense | tension at 70 or more |
| swing | win chance 20 points or more from where it was when the fan left |
| wicket | a batter on 30 or more is out |
| cluster | three wickets in 15 deliveries |
| last over | the last over of the chase starts with the win chance between 8% and 92% |
| milestone | a fifty or a hundred (favourites only, if the fan has any) |

The first, second and fifth count for everyone. Wickets and milestones count for fans whose profile says they care.

## 2. Win chance and tension

Both are the existing formulas.

**Win chance.** Runs still to come from *b* balls with *w* wickets in hand follow the shape DLS uses, F_w(1 − e^(−kb/F_w)), scaled to the competition's scoring level. A logistic step turns the gap to the target, in standard deviations, into a probability.

**Tension**, from 0 to 100, for win chance *p*:

```
closeness = 1 − |2p − 1|
stage     = 0.25 + 0.35·progress  in the first innings,  0.4 + 0.6·progress  in the chase
leverage  = min(1, |p(after a six) − p(after a wicket)| / 0.2)
tension   = 100 · (½·closeness·stage + ½·leverage·(0.4 + 0.6·closeness)·stage),  + 6 just after a wicket
```

It is the same for every fan. Nothing personal goes into it.

## 3. What can the next ball be?

A softmax model over ten outcomes: 0, 1, 2, 3, 4, 6, wicket, wide, no-ball, bye.

P(outcome *k* | situation **x**) = exp(**β**_k·**x**) / Σ_j exp(**β**_j·**x**)

**x** holds the innings and over, wickets in hand, how long the striker has been in, the scoring level, men's or women's cricket, and pressure. In a chase, pressure is ln(runs needed / runs this position usually brings), with separate slopes above and below par in each phase.

It was fitted by L-BFGS on real deliveries. A regression was chosen over a table of counts because it copes with situations that are rare in the data: nine down in the third over still gets an answer from its parts. If the fitted file is missing, plain phase averages are used and the app says so, and predictive pings are switched off.

Two things were left out on purpose. **Momentum**: adding the last 12 balls improved log loss by 0.0009 on matches it had not seen, so it isn't there. **Player ratings**: the feeds carry none, and inventing them would be worse than going without.

## 4. Simulating the rest of the match

For each future, from a copy of the state: draw a ball; update runs, wickets, strike and the clock; score the new state with the same win and tension formulas; record moments; repeat to the end of the match. Wides and no-balls cost no legal ball. A first innings runs on through the break into the chase.

Win chance, tension and the model's row depend only on runs (or runs needed), balls left and wickets in hand, so each is worked out once and looked up after that. That is what makes 1,000 full futures per ball affordable: a few tens of milliseconds on the laptop it was measured on (RESULTS.md). Phones have not been timed, so the app works in short slices between frames, drops a forecast that a newer ball has overtaken, and plays fewer futures if it keeps falling behind.

**Anchoring.** Left to itself the simulator is too sure, because it plays every match with average players and some sides are better on the day. Where it disagreed with the win formula on 2023 matches, the formula was right: in one group the formula said 44%, the raw futures 25%, and the chase was won 48% of the time. So futures are kept in the proportion the formula gives. If it says 65%, then 65% of the futures kept are ones the chasing side wins. At most three are played for each one kept.

Each state has its own seed, so any forecast can be repeated exactly.

## 5. Predictive tension

For a horizon of *H* legal balls:

P(tension reaches 70 within *H*) = futures that reach 70 within *H* / all futures

Also reported are the mean, the median, the middle 80% and the peak; the chance of a *critical phase* (70 or more for three balls running) and when it starts; and the likeliest tense stretch of overs.

Three kinds of uncertainty are kept apart:

- **Predictive range**: how differently the match could go. It stays wide however many futures are played.
- **Sampling error**: how much a rerun would wobble, √(p(1−p)/n). More futures shrink it.
- **Confidence intervals**: how sure the backtest is of its averages. They appear only in RESULTS.md.

## 6. Safe to leave

miss risk(*T*) = futures with at least one moment in the next *T* minutes / all futures

A future counts once however much happens in it, so this is never the sum of the separate chances. Let τ be the time to the first moment. Then miss risk is the distribution function of τ, and the longest safe absence at tolerance *q* is its *q*-quantile. No search is needed.

Bands: low under 15%, moderate to 35%, high to 60%, very high above. These are product choices; RESULTS.md shows how often something was missed in each.

## 7. What if

A hypothetical is applied to a copy of the state, and both versions are simulated from the same seed, so the difference is the scenario and not luck. The answer also says how often that scenario comes up by itself. It is always labelled hypothetical.

## 8. What this fan enjoys

Nine ingredients, each scaled to 0–1: a close contest, boundaries, wickets, milestones, a favourite player, their team batting, swings, comebacks, a close finish. With weights *w_j* and amounts *a_j*:

value = 1 − Π_j (1 − *w_j a_j*)

One thing a fan loves is enough for a high score, and things they don't care about change nothing. In the 2024 World Cup final after eight overs of the chase, tension was 57 for everyone; for a fan following de Kock, who was batting, viewing value was 92.

**Learning.** Each reaction nudges the weights behind that ping by a share of the room left: "more like this" +0.16, opened +0.06, dismissed −0.05, "not for me" −0.16, ignored −0.012, because an ignored ping may only mean the phone was in a bag. Total drift is capped at ±0.3 a weight. Setting a weight by hand wipes what was learnt about it. Until there are five clear signals, the app says it doesn't know yet. It can be reset or switched off.

## 9. Planning the minutes

Each over *s* watched earns

*r_s* = minutes × (joy + importance − 0.05),  joy = value² × (1 + *w*_finish·closeness at the finish)

Squaring makes one gripping over worth more than two half-decent ones. Seeing the last ball of a close match earns up to 8 more. A call-back costs 0.3 to 1.6, depending on the fan's patience. Units are minutes of perfect cricket.

Maximise expected total reward, subject to minutes ≤ budget, call-backs ≤ limit, and visits no shorter than the minimum.

This is a sequential decision. Away, the fan can wait or be called; watching, they can stay or go. The state is (over, condition, minutes left, call-backs left, watching or not). The condition is how tense the over starts, and whether a favourite is batting. With *m* for minutes left and *k* for call-backs:

```
V_s(x, m, k, away)     = max( E[V_{s+1}(x′, m, k, away)],
                              −cost + r_s(x) + E[V_{s+1}(x′, m − t_s, k − 1, watching)] )
V_s(x, m, k, watching) = max( E[V_{s+1}(x′, m, k, away)],
                              r_s(x) + E[V_{s+1}(x′, m − t_s, k, watching)] )
```

The chances of moving from *x* to *x′*, the rewards and the lengths of overs are read off the simulated futures of this very match. Thinly covered conditions lean on their over's average. It is solved backwards on a small grid in a few milliseconds, and solved again as the match moves.

The point of doing it this way is that waiting is worth what the fan can still do later with the minutes saved, adapting as they go. It is not just what later overs average. That is why the plan can pass up a tense 11th over.

This is receding-horizon stochastic dynamic programming. No reinforcement learning is involved.

## 10. Should this ping be sent?

Every candidate answers the same questions: wanted? significant, to the match or the fan? are they away? any viewing time left? already told? too soon? under the limit? is the prediction solid? is it worth the interruption? At most one ping goes out per ball, and every answer is kept.

- "Likely to get tense soon" needs 70% of futures, allowing for sampling error, and can't fire again until the chance has dropped below 35%. Without that gap it would flicker around the line.
- On a budget, "come and watch" pings must agree with the plan.
- The last ping is held back for the finish.
- Facts, predictions and advice are labelled differently.

## 11. Explanations, and what AI may do

Each recommendation is an object holding the decision, the figures behind it and the main factors. A template turns it into a sentence. That is what the app shows with no AI connected.

If a language model is connected it receives those figures and the finished answer, with instructions to reword and add nothing. It never produces a score, a probability, a risk, a plan or a result.

## 12. How it was tested

- **Split by date.** Fitted on matches to 2022, tuned on 2023, tested once on 2024 onwards. The win formula was refitted on IPL seasons to 2022 for this, because the app's own version has seen later seasons.
- **Rivals.** Random visits; an ordinary score app; Dip In before this upgrade; the best tuned rules that don't look ahead; and the habit of just watching the last few overs. That last one needs no app, and it turned out to be the hardest to beat.
- **Yardsticks.** Joy is our own definition, so the main claims also rest on moments read off the scorecard alone.

Development looked only at 2023. What changed because of it:

| Seen on 2023 | Change |
|---|---|
| Plans ran out of minutes before close finishes | Seeing the last ball earns a bonus, raised from 2.5 to 8 |
| Raw futures were overconfident | Anchored to the win formula |
| Momentum pings fired as matches died | They now need the swing to make the match closer |
| The "watch the end" habit was set up badly and looked weak | It was tuned as well, and became the strongest rival |

## What is new here, and what isn't

Monte Carlo simulation, win probability, excitement scores, optimal stopping and dynamic programming are all established, in cricket as elsewhere. DLS dates from the 1990s. None of them is claimed as new.

The contribution is the problem and how the pieces fit it: treating a spectator's minutes as a budget to be spent under uncertainty; using one set of ball-level futures to forecast excitement, price an absence and plan those minutes together; and testing that against reactive rivals on matches it had not seen. No survey of prior work has been done, so this is not claimed to be the first system of its kind.

## Limits

- Minutes are estimates until a feed has real clock times.
- It doesn't know players, pitches, weather or injuries.
- A favourite who hasn't come in yet isn't forecast, because the batting order isn't known.
- First-innings forecasts lean on a projected chase, which is less certain. Tension rarely reaches 70 before the chase, by design.
- Rain-revised matches are forecast with their new length and target, but only completed 20-over matches were scored.
- Matches are replays and the lock screen is simulated. Going live needs a ball-by-ball feed, a server to run this while the phone sleeps, and push notifications.
- With simulated futures the planner sometimes starts on a tense middle and runs out before a close finish. Planning from historical averages sees more finishes and captures a little less overall (RESULTS.md). Getting both is the obvious next step.
- The viewers in the tests are simulated. Whether real fans enjoy matches more is still to be shown.
