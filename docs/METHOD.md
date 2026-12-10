# How Dip In works

**Dip In: A Predictive, Risk-Aware and Personalized Attention Optimization Framework for Cricket Spectators**

This explains the algorithms and why they are built this way. Measured results are in [RESULTS.md](RESULTS.md).

## The problem

A T20 lasts over three hours, and most fans have a fraction of that. Score apps ping on events: a wicket, a fifty, a result. That leaves three questions open.

1. **Will it get good?** An event ping says something has happened. By then the fan has missed it.
2. **Can I leave?** Nobody tells a fan what ten minutes away would cost them.
3. **What is my half hour worth, and when?** A ping in the 11th over spends minutes the fan may want in the 20th.

Dip In answers: given my time, my taste and what could still happen, when should I watch?

## The pipeline

```
ball ─► match state ─► win chance, tension ─► 1,000 simulated futures ─┬─► forecast of tension
        state.js       engine.js              outcomes.js, simulate.js  ├─► risk of stepping away
                                                                        ├─► value for this fan
        the fan's minutes, visits and pings ───────────────────────────►└─► plan for the minutes left
        session.js                                                                  │
                        page ◄─ explanation ◄─ ping, or not ◄────────────────────────┘
                                explain.js     notify.js
```

| Part | File | Standing |
|---|---|---|
| Win chance and objective tension | `engine.js` | Unchanged |
| Match state, time, what counts as a moment | `intel/state.js` | Tested |
| Ball-outcome model | `intel/outcomes.js`, `data/outcomes.js` | Tested |
| Monte Carlo simulator | `intel/simulate.js` | Tested |
| Predictive tension and close finishes | `intel/forecast.js` | Tested |
| Safe to leave | `intel/risk.js` | Tested; "until the end" rebuilt in this revision |
| Viewing rules: minutes, visits, call-backs | `intel/session.js` | New; used by the app, the planner and the backtest |
| Fan profile, viewing value | `intel/fan.js` | Tested with simulated fans |
| Learning from reactions | `intel/fan.js` | Bounded and tested for safety. Whether it helps real people is not known |
| Attention planner | `intel/plan.js` | Revised, checked against exhaustive search, tested on fresh matches |
| Notification decisions | `intel/notify.js` | Tested alone and inside the whole app |
| What if | `intel/whatif.js` | Rebuilt: refuses what cannot happen |
| Explanations and answers | `intel/explain.js`, `intel/ask.js` | Templates over the engines' numbers |
| The whole policy for one ball | `intel/brain.js` | `react()` is what the app runs and the backtest scores |

One set of futures feeds every engine, so they cannot contradict each other. None of them touches the page, and none needs an AI or a server.

## 1. State, and not peeking

A replay has the whole match in memory. `state.js` reads only balls 0 to *i* and the scoreboard as it stood at ball *i*. A new batter is unknown until they face. Tests check that a loaded replay and a match still being played give identical answers, and that corrupting future balls changes nothing.

**Time.** Cricsheet has no clock times, so minutes are *estimated*: a legal ball is 0.6 minutes, an extra 0.3, a wicket adds 1, a change of ends 0.5 and the innings break 20. The change of ends comes before the next ball, so it counts when a fan leaves between overs. A feed with recorded times sets `realClock`, the pace is then learnt from its last 30 balls, and the page says which kind it is using. Replay speed never enters: minutes always mean match minutes.

**Moments worth seeing**, defined once for the forecast, the advice and the backtest:

| | |
|---|---|
| tense | tension at 70 or more after at least one ball |
| swing | win chance 20 points or more from where it was when the fan left |
| wicket | a batter on 30 or more is out |
| cluster | three wickets in 15 deliveries |
| last over | the last over of the chase starts with the win chance between 8% and 92% |
| milestone | a fifty or a hundred (favourites only, if the fan has any) |

The first, second and fifth count for everyone. Wickets and milestones count for fans whose profile says they care.

## 2. Win chance and tension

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

A softmax (multinomial logistic) model over ten outcomes: 0, 1, 2, 3, 4, 6, wicket, wide, no-ball, bye.

P(outcome *k* | situation **x**) = exp(**β**_k·**x**) / Σ_j exp(**β**_j·**x**)

**x** holds the innings and over, wickets in hand, how long the striker has been in, the scoring level, men's or women's cricket, and pressure. In a chase, pressure is ln(runs needed / runs this position usually brings), with separate slopes above and below par in each phase. The largest exponent is subtracted before exponentiating, so it cannot overflow.

It was fitted by L-BFGS with a light pull towards zero. A regression was chosen over a table of counts because it copes with situations that are rare in the data: nine down in the third over still gets an answer from its parts. If the fitted file is missing, plain phase averages are used, the app says so, predictive pings are switched off, and "safe until the end" is never said.

**What it simplifies.** A wicket brings no runs. Byes and leg byes are one class. A five counts as a four. After a no-ball there is no free hit. A non-striker's run-out happens at its average rate. Retirements do not happen. A tie ends the match with the scores level; super overs are not played. The scoreboard engine itself handles all of these when they really happen.

**Left out on purpose.** Momentum: adding the last 12 balls improved log loss by 0.0009 on matches it had not seen. Player ratings, bowlers and match-ups: the feeds carry none, and per-player figures would have to be rebuilt as they stood before every historical ball to avoid leaking the future. That is future work.

## 4. Simulating the rest of the match

For each future, from a copy of the state: draw a ball; update runs, wickets, strike and the clock; score the new state with the same win and tension formulas; record moments; repeat to the end of the match. Wides and no-balls cost no legal ball. A first innings runs on through the break into the chase.

Win chance, tension and the model's row depend only on runs (or runs needed), balls left and wickets in hand, so each is worked out once and looked up after that.

**Keeping in step with the win formula.** Left to itself the simulator is too sure, because it plays every match with average players and some sides are better on the day. So futures are kept in the proportion the formula gives: if it says 65%, then 65% of the futures kept are ones the chasing side wins. At most three are played for each one kept; if that is not enough it stops short, and records by how much.

This was compared with leaving the futures alone, with weighting them instead of throwing any away, and with going only halfway (RESULTS.md, "The models underneath"). Weighting would need every engine to carry weights and makes some futures count for little, so it would have to be clearly better to be worth it.

One consequence is easy to miss. The futures are in the order they were kept, and the rarer result piles up at the end of the list. Anything that looks at only some of them must spread its picks across all of them.

**Repeatable.** Each state has its own seed. The same state and seed always give the same futures.

**Cost.** Time is O(*N·B*) for *N* futures of up to *B* balls, at most three times over for the ones thrown away. Memory is O(*N·B*).

## 5. Predictive tension

Every figure counts *legal* balls, and these are different things:

| | |
|---|---|
| Turns tense within *H* | tension is 70 or more after at least one of the next *H* balls |
| A tense phase starts within *H* | three legal balls running at 70 or more, the first of them within *H* |
| A tense phase completes within *H* | and the third of them too |
| Average tension over *H* | with 0 for any balls after the match has ended |
| Average while it's on | the same, over the balls that are played |
| Peak over *H* | the highest of the next *H* |
| Close finish | won by 8 runs or fewer, or with 4 balls or fewer to spare |

Each chance is futures where it happens / all futures. The close finish has one more step. The simulator plays every match with average sides, so finishes look closer than they turn out: where it said 44%, 36% were close. The less cricket is left, the less that matters. So the share *p* is corrected to σ(logit *p* − *ℓ*(1.136 + 0.710·logit *p*)), where *ℓ* is the share of the 40 overs still to come, and the correction fades to nothing by the last ball. Both numbers were fitted on 2023. The plan does not use it. The page, the pings and the backtest use these words for these things and nothing else.

Four kinds of uncertainty are kept apart:

- **Predictive range**: how differently the match could go. The middle 80% of futures. It stays wide however many are played.
- **Sampling error**: how much a rerun would wobble. √(p(1−p)/n) in the middle, and a Wilson interval where it matters, because it stays right near 0 and 1. Something that came up in none of 300 futures may still have a 1 in 80 chance.
- **Model error**: whether the simulator is right at all. Only the calibration on real matches speaks to that.
- **Confidence intervals**: how sure the backtest is of its averages. They appear only in RESULTS.md.

## 6. Safe to leave

miss risk(*T*) = futures with at least one moment in the next *T* minutes / all futures

A future counts once however much happens in it, so this is never the sum of the separate chances. Let τ be the time to the first moment. Miss risk is the distribution function of τ, so it can only rise with *T*, and the longest safe absence at tolerance *q* is its *q*-quantile.

**"Until the end"** is a claim about the whole rest of the match, so it has its own test. All of these must hold: every future was played to the finish; the fitted model is loaded; and the upper 95% limit on P(τ < ∞), the chance of any moment before the match is over, is within the tolerance. It used to be said whenever the safe window reached the *median* time left, which broke the fan's limit in 68 of 356 positions tried, by up to 18 points.

Bands: low under 15%, moderate to 35%, high to 60%, very high above. These are product choices. None of it is a guarantee: told to allow 15%, it should be wrong about 15% of the time.

## 7. What if

A hypothetical is checked before it is played. *Feasible*: it can happen as stated. *Ends early*: the innings or the match would be over first, such as 18 more runs when 5 win it. *Impossible*: two wickets with one left, or six balls with two to go. *Unsupported*: more than sixes could score. Only feasible ones are simulated; nothing is trimmed until it fits.

Each scenario has one exact meaning, and the chance shown is the chance of exactly that, with the everyday reading beside it: "exactly 4 off the next over, no wicket" and "4 runs or fewer". After one ball, strike and scores follow the laws. Over several, who scored what is not part of the question, so runs and balls are split between the pair.

The same seed does not make two simulations comparable: as soon as one draws an extra number, they part ways. So each future has its own stream of luck, and future 17 from one state meets the same luck as future 17 from the other for as long as they stay in step. That removes part of the noise in the difference, and the error that is left is shown.

## 8. What this fan enjoys

Nine ingredients, each scaled to 0–1: a close contest, boundaries, wickets, milestones, a favourite player, their team batting, swings, comebacks, a close finish. With weights *w_j* and amounts *a_j*:

value = 1 − Π_j (1 − *w_j a_j*)

One thing a fan loves is enough for a high score, and things they don't care about change nothing.

**Learning.** Each reaction nudges the weights behind that ping by a share of the room left: "more like this" +0.16, opened +0.06, dismissed −0.05, "not for me" −0.16, ignored −0.012, because an ignored ping may only mean the phone was in a bag. Total drift is capped at ±0.3 a weight. Setting a weight by hand wipes what was learnt about it. Until there are five clear signals, the app says it doesn't know yet. It can be reset or switched off.

## 9. Planning the minutes

### The rules

`intel/session.js` holds them, and the app, the planner and the backtest all use it.

- **Minutes** count only play that is watched: not the innings break, not a paused replay. Away, less than a minute counts as used up, because it isn't worth calling anyone back for. Someone already watching has theirs to the last second: a last ball takes 0.6 minutes. At zero, a *strict* budget ends all advice to watch and every ping but the break and the result. Otherwise the limit is *advice*: the page says it is used up and counts the minutes over, and a live last over may still ping, saying it would take the fan over. Nothing stops anyone watching.
- **Visits** that a ping started last at least the minimum, counted across every replan, unless the minutes, the innings or the match run out first. Someone who opens the app unprompted can be told to go at once. A visit ends at the break: coming back for the chase is a new one.
- **Pings**: calls to watch and news both count. The break, the result and notes to someone already watching do not. News cannot use up the calls the plan still expects to make, nor the last ping.

### The reward

Each over *s* watched earns

*r_s* = minutes × (joy + importance − 0.05) + *μ* × moments,  joy = value² × (1 + *w*_finish·closeness at the finish)

Squaring makes one gripping over worth more than two half-decent ones. Seeing the last ball of a close match earns *ε* × 8 × *w*_finish × closeness. A call-back costs 0.3 to 1.6, depending on the fan's patience. Units are minutes of perfect cricket.

- ***μ* = 1 is the price of missing something.** Moments are a set batter out, a cluster, a milestone and a live last over, weighted by how much this fan cares. Charging *μM* for each moment missed, or paying *μM* for each one seen, differ by *μ* × all the moments there are, which no choice can change. So the cost of a miss goes in as a reward for being there.
- ***ε* = 4 is how much more the planner wants the last ball than the yardstick does.** The results count it once.

### The recursion

This is a sequential decision. The state is (over *s*, condition *x*, minutes left *m*, call-backs left *k*, visit *v*). The condition is how tense the over starts, in eight bins, and whether a favourite is batting. *v* is away, watching and free to go, or watching with so many overs still owed.

```
skip  = E[ V_{s+1}(x′, m, k, away) ]
watch = r_s(x) + last_s(x, m) + E[ V_{s+1}(x′, m − t_s, k, v′) ]          if watching
watch = −cost + λ·r_s(x) + last_s(x, m) + E[ V_{s+1}(x′, m − λt_s, k − 1, v′) ]   if called back
V     = watch             if overs are owed
      = max(watch, skip)  otherwise
V     = 0 once the match is over;  v′ = away across the innings break
```

λ is the share of the over a fan called now is there for, given the minute it takes them to come. With fewer minutes than the over needs, they see that part of it. *last* is what the last ball is worth, times the chance of still being there for it. That chance comes from the futures with a finish worth seeing: when their last ball comes, and how much that varies. With minutes *m* left, the last ball coming after *t* on average and a spread (standard deviation) of *σ*, it is taken as (*m* − *t* + √3*σ*) / 2√3*σ*, kept between 0 and 1. Minutes, rewards and the chances of moving from *x* to *x′* are read off the simulated futures of this very match. Each decision uses only how the over starts, never what a future holds later.

It is solved backwards, and solved again as the match moves: receding-horizon stochastic dynamic programming. No reinforcement learning is involved. A switch must be worth a little more than staying put, so the advice doesn't dither: 0.3 to call a fan back, 0.3 to tell one they can go, and 0.5 to take that back.

**Cost.** With *S* ≤ 40 overs, *X* = 8 or 16 conditions, *G* = 20 to 120 steps of minutes, *K* ≤ 20 call-backs and *W* visit states, time is O(*S·X²·G·K·W*) and memory O(*S·X·G·K·W*). Call-backs beyond the number of visits that could fit are not worked through; tests check that this changes nothing.

**What is approximate.** It is the best plan for that grid, not for real life. Overs are watched or skipped whole, so the last few balls of one look almost free. The next over depends on this one only through *x*. Minutes left are interpolated between steps of 20 seconds, coarser for budgets over 40 minutes and for the most demanding settings. Overs before the last are taken to last their average.

**Is it right?** Small made-up matches are solved twice: by the planner, and by trying every choice there is, with separate code and separate accounts. 300 problems, including ones across the break and ones where overs vary in length, agree to nine decimal places. Rules were also broken on purpose, one at a time, to see that the tests notice. On the three matches in the app, the advice is compared with a grid several times finer. With 15 minutes it never differs; with 30 it differs 0.4% of the time, and with 60, 1.3%. With the 90-second steps used before, it differed 9% of the time with 30.

### The risk of following it

The plan is walked through the same futures, under the same rules, to say when it expects the fan to watch. That also gives the risk of the very absence it recommends: the share of futures where a moment comes before the plan would have them back. Thirty minutes cannot cover a three-hour match, so that risk is often above what the fan said they accept. When it is, the app says so and why this is still the best use of the time. It does not quietly go over the budget to fix it.

### What was tried

The earlier planner often started on a tense middle and ran out before a close finish. On 2023 matches only, by a rule fixed after the first round (RESULTS.md, "How the planner was chosen"):

| Idea | Outcome |
|---|---|
| Let go of a fading match sooner | Kept, at 0.3. It also mattered for the app: with the old setting of 1, a fan who was watching would have been told to stay on all 246 balls tried |
| Hold back minutes outright for the last overs, all of them or in proportion to the chance of a close finish | Helped, but less than the next one |
| Value the last ball more (a soft reserve) | Kept, at 4 times |
| A price on moments missed | Kept, at 1 |
| Mix in historical averages | About as good on 2023, for a bigger download and another moving part. Not used |
| A hard limit on the risk of each absence | Not used: with a small budget no plan meets it, so it could only be reported, as above |
| Finer steps in minutes | Kept. Whether the fan is still there for the last ball turns on a minute or two |
| Read when the last ball comes off the futures | Kept. Before, 0.8 minutes more than an average last over counted as certain to see it, but 3 close finishes in 10 took longer. The coarse steps had been hiding that |
| Take each over as a long one or a short one, not its average | No better than the idea above on its own. The two together hold back more minutes than a finish needs |
| Take every over as 5% or 10% longer | Sees as many finishes, for less joy |
| Lighter smoothing of rare conditions | Kept. With 300 futures the old smoothing hid a fifth of what the rest of the match was worth. Once the last ball counts 4 times, though, it makes no measurable difference to the results |

## 10. Should this ping be sent?

Every candidate answers the same questions: wanted? significant, to the match or the fan? are they away? any viewing time left? already told? too soon? under the limit? is the prediction solid? is it worth the interruption? At most one ping goes out per ball, and every answer is kept.

- "Likely to get tense soon" needs the *lower* end of the sampling range to reach 70% of futures, and can't fire again until the chance has dropped below 35%. Without that gap it would flicker around the line.
- On a budget, "come and watch" pings must agree with the plan.
- News about a favourite stands on its own. A follower hears that their player is out, though the overs after that are worth less to them.
- A forecast for another ball is ignored.
- If a ball cannot be forecast, everything that happened is still told, up to the result. Only the predictions are missing.

The lock screen here is simulated. A web page cannot be relied on to run or buzz while a phone sleeps; that needs a server and push notifications.

## 11. Explanations, and what AI may do

Each recommendation is an object holding the decision, the figures behind it and the main factors. A template turns it into a sentence. That is what the app shows with no AI connected.

If a language model is connected it receives those figures and the finished answer, with instructions to reword and add nothing. It never produces a score, a probability, a risk, a plan or a result. Its replies are shown as plain text, and so is everything in a match file.

## 12. How it was tested

- **Fresh matches.** 2019 to 2022 had only ever been used for training. Every model was refitted on matches to 2018, and the planner was scored on them, three times in all. Reading the first run turned up the coarse steps. Reading the second showed the whole app falling behind its planner, because of how both treated the last minute or two. Each fix was settled on 2023 before everything was run again. Reading the third showed a fault in the scoring. About 1 match in 40 had been cut short by rain equally for both sides and scored as if it had 20 overs, which the rivals suffered from and Dip In didn't. Those matches now count nowhere in the results. RESULTS.md gives every run. Last, each chance was checked across its whole range rather than on average. That showed two more: the simulator's clock had left out the change of ends between overs, and the first correction to the close-finish chance said too little when one was likely. Neither touches the plan.
- **A second look.** 2024 onwards, with models to 2022. An earlier version had been scored there and the results prompted this revision, so it is reported as reused.
- **All choices on 2023.**
- **The app, not just the planner.** `Brain.react`, the function the app calls, is run on every ball with a simulated fan answering, including slow ones and ones who ignore pings. This is what caught the second fault: the planner on its own, called once an over, had looked fine.
- **Rivals.** Random visits; an ordinary score app; classic pings; the best tuned rules that don't look ahead; planning from historical averages; and the habit of just watching the last few overs. That last one needs no app, and it is the hardest to beat.
- **Checked twice.** The labels, the counts and the "watch the end" viewings of the fresh test were worked out again from the raw files by a separate program in another language, `tools/check-results.py`, and agreed. So did 456 viewings by the app on every 20th match, replayed from nothing but the calls it made (`tools/app-timeline.js`).
- **Yardsticks.** Joy is our own definition, and the planner is built to collect something like it. So the main claims also rest on moments read off the scorecard alone, and on measures the planner was not built for.

## What is new here, and what isn't

Monte Carlo simulation, win probability, excitement scores, optimal stopping and dynamic programming are all established, in cricket as elsewhere. DLS dates from the 1990s. None of them is claimed as new.

The contribution is the problem and how the pieces fit it: treating a spectator's minutes as a budget to be spent under uncertainty; using one set of ball-level futures to forecast excitement, price an absence and plan those minutes together; and testing that against simple rivals on matches it had not seen. No survey of prior work has been done, so this is not claimed to be the first system of its kind.

## Limits

- Minutes are estimates until a feed has real clock times.
- It doesn't know players, bowlers, pitches, weather or injuries.
- A favourite who hasn't come in yet isn't forecast, because the batting order isn't known.
- First-innings forecasts lean on a projected chase, which is less certain. Tension rarely reaches 70 before the chase, by design.
- Shortened matches are forecast with their new length and target, but only full 20-over matches were scored.
- Matches are replays and the lock screen is simulated. Going live needs a ball-by-ball feed, a server to run this while the phone sleeps, and push notifications.
- Phones have not been timed. On a slow one the app plays fewer futures and drops a forecast that a newer ball has overtaken.
- The viewers in the tests are simulated. Whether real fans enjoy matches more is still to be shown.
