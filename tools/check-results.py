# A second opinion on a backtest, from outside the project. Reads the raw
# Cricsheet files and the rows tools/backtest.js wrote, and works out again,
# without any of the project's code:
#   which matches belong in the test
#   how each is labelled: close, one-sided, who won, how long, how many moments
#   every viewing by the rival that just watches the last overs
#   given a timeline from tools/app-timeline.js, every viewing by the app on those
#   matches, from nothing but the calls it made
#   that nobody went over their minutes or their pings
# and adds up the main figures of docs/RESULTS.md.
#   python tools/check-results.py <results.json> <cricsheet root> [timeline.json]
import json
import os
import sys
from collections import Counter, defaultdict

if len(sys.argv) < 3:
    sys.exit('usage: python tools/check-results.py <results.json> <cricsheet root> [timeline.json]')
with open(sys.argv[1], encoding='utf8') as f:
    results = json.load(f)
ROOT = sys.argv[2]
FIRST, LAST = ('2019-01-01', '2022-12-31') if results['cut'] == 2018 else ('2024-01-01', '9999')
differences = Counter()
example = {}


def differs(what, where):
    differences[what] += 1
    example.setdefault(what, where)


def fair(d):  # a legal ball
    return not {'wides', 'noballs'} & set(d.get('extras', {}))


def dismissals(d):
    return [w for w in d.get('wickets', []) if w['kind'] not in ('retired hurt', 'retired not out')]


def innings(m):
    return [x for x in m['innings'] if x.get('overs') and not x.get('super_over')]


# ---------- 1. completed matches of 20 overs a side, with a winner ----------
def full(m):
    info, out, inns = m['info'], m['info'].get('outcome', {}), innings(m)
    if info['match_type'] != 'T20' or info.get('overs') != 20 or len(inns) < 2:
        return False
    if 'winner' not in out or 'method' in out or 'result' in out:
        return False
    if 'overs' in inns[1].get('target', {}):  # rain can cut both sides to the same length with no rain rule
        return inns[1]['target']['overs'] >= 20
    balls = [d for o in inns[0]['overs'] for d in o['deliveries']]
    return sum(map(fair, balls)) >= 114 or sum(len(d.get('wickets', [])) for d in balls) >= 9


raw, seen = {}, set()
for folder in sorted(os.listdir(ROOT)):
    if not os.path.isdir(os.path.join(ROOT, folder)):
        continue
    for name in os.listdir(os.path.join(ROOT, folder)):
        if not name.endswith('.json') or name in seen:
            continue
        seen.add(name)
        with open(os.path.join(ROOT, folder, name), encoding='utf8') as f:
            m = json.load(f)
        if FIRST <= m['info']['dates'][0] <= LAST and full(m):
            raw[name] = m
rows = {r['file'].replace('\\', '/').split('/')[-1]: r for r in results['rows']}
for name in set(raw) ^ set(rows):
    differs('in the test or not', name)
print(f'{len(raw):,} matches belong in the test, {len(rows):,} were tested')


# ---------- 2. each match, ball by ball, and what it is called ----------
def play(m):
    balls, t = [], 0.0
    for k, inn in enumerate(innings(m)[:2]):
        t += 20 * k  # the break
        scored, out = Counter(), 0
        for over in inn['overs']:
            legal = 0
            for d in over['deliveries']:
                legal += fair(d)
                t += 0.6 if fair(d) else 0.3
                t += 1 if d.get('wickets') else 0
                before = scored[d['batter']]
                scored[d['batter']] += d['runs']['batter']
                now = scored[d['batter']]
                gone = dismissals(d)
                out += len(gone)
                balls.append({'inn': k + 1, 't': round(t, 2), 'legal': over['over'] * 6 + min(6, legal), 'runs': d['runs']['total'], 'wkts': out,
                              'landmark': before < 50 <= now or before < 100 <= now, 'out': bool(gone), 'set': bool(gone) and scored[gone[0]['player_out']] >= 30})
            t += 0.5
    return balls


def labels(m, balls):
    by, spare = m['info']['outcome']['by'], 120 - balls[-1]['legal']
    won_by_runs = by.get('runs')
    falls, last, inn, clusters = [], -99, 0, 0
    for i, b in enumerate(balls):
        if b['inn'] != inn:
            inn, falls = b['inn'], []
        if b['out']:
            falls.append(i)
            if len(falls) > 2 and i - falls[-3] < 15 and i - last > 14:
                clusters, last = clusters + 1, i
    close = won_by_runs <= 8 if won_by_runs else spare <= 4
    return {'close': close, 'tight': won_by_runs <= 3 if won_by_runs else spare <= 1, 'oneSided': won_by_runs >= 30 if won_by_runs else spare >= 24 or by['wickets'] >= 7,
            'finish': int(close), 'milestone': sum(b['landmark'] for b in balls), 'wicket': sum(b['set'] for b in balls), 'cluster': clusters}


played, unsound = {}, []
for name, r in rows.items():
    if name not in raw:
        continue
    m, balls = raw[name], play(raw[name])
    x = labels(m, balls)
    played[name] = balls
    if len(balls) != r['balls'] or abs(balls[-1]['t'] - r['length']) > 0.011:
        differs('how long it was', name)
    for k in ('close', 'tight', 'oneSided'):
        if x[k] != bool(r[k]):
            differs(k, name)
    for k in ('finish', 'milestone', 'wicket', 'cluster'):
        if x[k] != r['total'].get(k, 0):
            differs(f'number of moments: {k}', name)
    chasing = innings(m)[1]['team']
    if (m['info']['outcome']['winner'] == chasing) != bool(r['chaseWon']):
        runs = [sum(b['runs'] for b in balls if b['inn'] == k) for k in (1, 2)]
        if m['info']['outcome']['winner'] == chasing and runs[1] <= runs[0]:
            unsound.append(name)  # its own balls stop short of its own result
        else:
            differs('who won', name)
print(f'labels, lengths and moments of {len(played):,} matches worked out again' + (f'; {len(unsound)} whose own balls don\'t add up to its result ({", ".join(unsound)})' if unsound else ''))


# ---------- 3. the rival with no app: turns up for the last overs, stays until the minutes are gone ----------
def watch_the_end(balls, budget, overs):
    spent, here, came, saw = 0.0, False, False, set()
    for i, b in enumerate(balls):
        if here:
            dt = b['t'] - balls[i - 1]['t']
            if dt > budget - spent + 1e-9:
                spent, here = budget, False
            else:
                spent += dt
                saw.add(i)
        if not came and b['inn'] == 2 and b['legal'] >= 120 - 6 * overs:
            here = came = True
    return spent, saw


viewings = 0
for b, overs in results['tuned']['ending'].items():
    for name, balls in played.items():
        s = rows[name]['sys'][b]['ending']
        spent, saw = watch_the_end(balls, int(b), overs)
        viewings += 1
        if abs(spent - s['minutes']) > 0.02:
            differs('minutes watched', f'{name}, {b} minutes')
        if rows[name]['close']:
            n = len(balls)
            from_ = max(0, n - 12)
            if (n - 1 in saw and 2 * sum(i in saw for i in range(from_, n)) >= n - from_) != bool(s['by']['finish'][0]):
                differs('finish seen', f'{name}, {b} minutes')
print(f'{viewings:,} viewings of the last overs played again')


# ---------- 3b. the app, from nothing but its own calls (a timeline from tools/app-timeline.js) ----------
def finish_seen(balls, saw):
    n = len(balls)
    from_ = max(0, n - 12)
    return n - 1 in saw and 2 * sum(i in saw for i in range(from_, n)) >= n - from_


def told(balls, budget, events):  # comes a minute after a call; goes when told, at the break, or when the minutes are gone
    ev = defaultdict(list)
    for i, what in events:
        ev[i].append(what)
    spent, here, due, saw, sat, short, calls, news = 0.0, False, None, set(), 0.0, 0, 0, 0
    for i, b in enumerate(balls):
        if here:
            if balls[i - 1]['inn'] != b['inn']:
                here = False
            else:
                dt = b['t'] - balls[i - 1]['t']
                if dt > budget - spent + 1e-9:
                    spent, here = budget, False
                else:
                    spent += dt
                    sat += dt
                    saw.add(i)
        if b['inn'] == 1 and (b['wkts'] >= 10 or b['legal'] >= 120):
            here, due = False, None
        if due is not None and b['t'] >= due:
            due = None
            if budget - spent >= 1:
                here, sat = True, 0.0
        for what in ev[i]:
            if what == 'call':
                calls += 1
                if due is None:
                    due = b['t'] + 1
            elif what == 'news':
                news += 1
            else:  # told it can go: a visit shorter than 4 minutes, with time left, was cut short
                if sat < 4 - 0.011 and budget - spent >= 0.05:
                    short += 1
                here = False
    return spent, saw, calls, news, short


if len(sys.argv) > 3:
    with open(sys.argv[3], encoding='utf8') as f:
        timeline = json.load(f)
    replayed = 0
    for entry in timeline:
        name = entry['file'].replace('\\', '/').split('/')[-1]
        if name not in played:
            differs('app: a match that is not in the test', name)
            continue
        balls = played[name]
        close = labels(raw[name], balls)['close']
        for b, events in entry['fans'].items():
            replayed += 1
            s = rows[name]['sys'][b]['app']
            spent, saw, calls, news, short = told(balls, int(b), events)
            if abs(spent - s['minutes']) > 0.02:
                differs('app: minutes watched', f'{name}, {b} minutes')
            if close and finish_seen(balls, saw) != bool(s['by']['finish'][0]):
                differs('app: finish seen', f'{name}, {b} minutes')
            if calls != s['calls'] or news != s['news']:
                differs('app: pings', f'{name}, {b} minutes')
            if short != s['cutShort']:
                differs('app: visits cut short', f'{name}, {b} minutes')
            if spent > int(b) + 1e-6 or calls + news > results['rules']['pings']:
                differs('app: a limit broken', f'{name}, {b} minutes')
    print(f'{replayed:,} viewings by the app played again from its own calls')

# ---------- 4. limits, and the main figures ----------
R = list(rows.values())
for r in R:
    for b, systems in r['sys'].items():
        for who in ('app', 'planned'):
            s = systems.get(who)
            if s and (s['minutes'] > int(b) + 1e-6 or s.get('interruptions', s['pings']) > results['rules']['pings'] or s['cutShort']):
                differs('a limit broken', f'{r["file"]}, {who}, {b} minutes')
close = [r for r in R if r['close']]
names = {'app': 'Dip In, the whole app', 'planned': 'its planner alone', 'asItWas': 'its planner before', 'ending': 'just watch the end'}
print('\nminutes  system                  close finishes   joy     minutes used')
for b in results['tuned']['ending']:
    for who, label in names.items():
        if all(who in r['sys'][b] for r in R):
            mean = lambda k: sum(r['sys'][b][who][k] for r in R) / len(R)
            print(f'{b:>7}  {label:22}  {100 * sum(r["sys"][b][who]["by"]["finish"][0] for r in close) / len(close):13.1f}%   {mean("gain"):5.2f}   {mean("minutes"):5.1f}')
bins = defaultdict(lambda: [0.0, 0])
forecasts = [f for r in R for f in r['fc']]
for f in forecasts:
    c = bins[min(9, int(10 * f['miss'][2]))]
    c[0] += f['miss'][2]
    c[1] += f['missY'][2]
print(f'\nmissing something in 10 minutes: off by {100 * sum(abs(p - y) for p, y in bins.values()) / len(forecasts):.1f} points on average, over {len(forecasts):,} forecasts')
for i, q in enumerate((0.05, 0.15, 0.35)):
    print(f'safe windows at {q:.0%} risk were interrupted {100 * sum(f["first"] <= f["safe"][i] for f in forecasts) / len(forecasts):.1f}% of the time')

if differences:
    print('\nDIFFERENCES')
    for what, n in differences.items():
        print(f'  {what}: {n}, for example {example[what]}')
    sys.exit(1)
print('\nno differences')
