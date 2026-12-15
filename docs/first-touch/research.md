# First touch: what the real court does (research for the serve receive / dig PR)

2026-12-05. Research for a PR stacked on #203: make serve receive and digs vary the way real ones do,
driven by the ball that comes in, how it is played and where it is aimed.

## 1. How far real passes are from perfect

**Petr & Vencúrik 2024, men's Czech Extraliga, 1,270 jump topspin serves, radar-measured speed**
([Physical Activity Review 12(2)](https://www.physactiv.eu/index.php/par/article/view/79)).
Reception graded Perfect (#: between zones II and III, the right height, every combination open),
Good (+: front zone but off the ideal spot and "as a rule the height is not right"; all hitters, less
time and space), Negative (-: only a high ball to IV or II), Half error (/: over the net, a free
ball), Ace (=). Table 2, serve errors removed, per speed band (my percentages):

| Serve speed | n | Perfect | Good | Negative | Over the net | Ace / error |
|---|---|---|---|---|---|---|
| < 69 km/h | 103 | **63%** | 25% | 7% | 2% | 3% |
| 70-83 km/h | 198 | **51%** | 36% | 10% | 2% | 1% |
| 84-97 km/h | 382 | **16%** | 42% | 20% | 7% | 15% |
| > 98 km/h | 247 | **14%** | 28% | 27% | 9% | 23% |

Mean serve speed by outcome: Perfect 78.6 ± 14.4, Good 88.2, Negative 92.8, Half error 93.9,
Ace 95.2 km/h. The break is around 84-92 km/h: below it a pro passes most balls perfectly, above it
under one in six.

**Other levels and serve types**
- Men's international, overall: 62-72.6% "perfect" receptions (men), 53-70.5% (women), on lenient
  scales ([Palao & Valadés, The Sport Journal](https://thesportjournal.org/article/normative-profiles-for-serve-speed-for-the-training-of-the-serve-and-reception-in-volleyball/)).
- On strict scales the perfect share is much lower: 26% for 24 elite outside hitters
  ([Frontiers in Physiology 2026](https://pmc.ncbi.nlm.nih.gov/articles/PMC13318771/)); 27.4% of
  ~4,900 passes in the Pro Volleyball Federation
  ([volleyballanalytics, Medium](https://volleyballanalytics.medium.com/decoding-setter-strategies-insights-from-the-pro-volleyball-federation-part-1-126f8799467c)).
- Float vs jump: Croatian league reception efficiency 19-20% against floats, 5% against jump serves
  ([ResearchGate](https://www.researchgate.net/publication/339467134_Current_trends_of_the_serve_skill_in_relation_to_the_in-game_roles_of_the_elite_volleyball_players_Comparison_between_genders));
  Romanian national team: floats received better, jump serves 30% perfect and 29% error-type
  ([Lumen](https://lumenpublishing.com/journals/index.php/rrem/article/download/7174/5142/24761)).
- Jump floats received by high-level players, ball-tracked (Paulo et al. 2016,
  [PMC5089979](https://pmc.ncbi.nlm.nih.gov/articles/PMC5089979/)): only **39.7% effective** (every
  option), 24.3% "out" (setter forced off the ideal zone), 36% error (one option or none). What
  predicted a bad pass: the serve's speed (OR 2.25 per m/s), **how far the receiver had to move
  along the court** (OR 10.6 per m) and how far sideways the target was (OR 2.4 per m). 21% of jump
  floats were taken overhand, more from zone 5 (31%) than zone 1 (14%), and more by receivers
  standing deep.

**What that means here.** The game's pass grade is timing; the real spread is set mostly by the
ball. At club pace (floats, 40-75 km/h) a good passer is in system about 60% of the time and
nearly always playable. Against a hard topspin serve (90-105 km/h) even a pro is perfect about one
time in six, and a quarter of passes are out of system or worse.

## 2. Serve speeds and times (what comes in)

[Palao & Valadés](https://thesportjournal.org/article/normative-profiles-for-serve-speed-for-the-training-of-the-serve-and-reception-in-volleyball/):

| | Share (men) | Speed (men) | Time to read | Share (women) | Speed (women) |
|---|---|---|---|---|---|
| Standing float | 7% | 42-55 km/h | 0.98-1.29 s | 46% | 43-61 km/h |
| Jump float | 41% | 40-75 km/h | 0.72-1.35 s | 38% | 40-61 km/h |
| Jump topspin | 52% | 73-104 km/h (top 10% > 105) | 0.52-0.74 s | 17% | 66-89 km/h |

Ball-tracked jump floats ([PMC5089979](https://pmc.ncbi.nlm.nih.gov/articles/PMC5089979/)):
15.5 ± 1.8 m/s off the hand, flight 1.05 s, 0.93 ± 0.63 m sideways movement in flight; receivers
start 6.8 m off the net, move 0.44 m forward/back and 0.57 m sideways. A standing float spins about
1 rev/s, 14 m/s ([J-STAGE](https://www.jstage.jst.go.jp/article/jjpehss/64/2/64_19008/_article/-char/en)).

## 3. What a pass looks like (height, place, spin)

No paper has measured the pass's own apex, speed or spin; these come from coaching sources and
the rating scales:
- A perfect pass lands between zones II and III at "the appropriate height" (Petr & Vencúrik); a
  good one is in the front zone but off the spot and its height usually wrong. Coaching targets: a
  high, looping ball that drops into the setter's hands; ~1-2 m off the net; beach coaches ask for a
  15 ft (4.6 m) apex ([Better at Beach](https://www.betteratbeach.com/blog/howtopassavolleyball)).
- Setting efficacy falls with the reception: first tempo is played mostly off perfect passes; from a
  "non-acceptable" setting zone only 5.6% of sets are perfect
  ([PMC7040554](https://pmc.ncbi.nlm.nih.gov/articles/PMC7040554/)).
- Topspin serves dip late and are misjudged in depth; heavy topspin with a poorly angled platform
  "often creates an overpass or a pass off the net" ([VolleyballXL](https://volleyballxl.com/topspin-serve-volleyball/)).
  Physics (our own reasoning, to be measured in the sim, not a published number): the topspin
  ball's surface slides down the platform at contact, friction kicks it up the arms, so a spin serve
  comes off higher and shorter (back over the passer) than a float of the same speed, with its spin
  partly reversed. MatusGib's own experience says the same: "a spin serve usually results in a higher
  receive".
- A float's late break means the contact is off the middle of the arms more often: the error is
  sideways (it goes a bit to the side) and lower/flatter, not higher.

## 4. Digs

- The coaching target for a dig is **not** the setter's pass target: 15-20 ft up (4.6-6.1 m), 7-12 ft
  (2.1-3.6 m) off the net, near the middle; higher beats lower, off the net beats tight, middle beats
  the sideline ([Coaches Insider](https://coachesinsider.com/volleyball/digging-tactics),
  [USA Volleyball](https://usavolleyball.org/resource/the-most-important-skill-in-volleyball/),
  [Art of Coaching, dig to the middle](https://www.theartofcoachingvolleyball.com/jim-stones-dig-to-the-middle-drill/)).
- Men dig about 35% of attacks (women 44%), NCAA D1; only part of those are dug well enough for a
  hand set ([Alex Simons, Substack](https://alexsimons947623.substack.com/p/turns-out-volleyball-is-volleyball)).
  Dig-to-hand-set rate predicts winning (r = 0.59) far better than raw dig rate (r = 0.23).
- Rally win % by dig quality (one club, 2,690 digs): perfect 68%, positive 63%, neutral 61%,
  negative 55%, shank/over 47% ([The Volleyball Analyst](https://thevolleyballanalyst.wordpress.com/2026/04/02/how-to-measure-defensive-performance-in-volleyball-a-deep-dive-into-dig-metrics/)):
  keeping it up is most of the value.
- Higher levels dig better mainly against slow attacks
  ([Motriz 2016](https://scielo.br/j/motriz/a/sPX9GCygNztGhRTGHrNkztg/?lang=en)): a hard-driven ball
  is hard for everyone. What a hard ball does off the arms: it leaves at a good share of its own pace
  and mostly where the platform faces, so a well-angled dig of a hard spike goes **high and stays near
  the digger** (they absorb and send it up), not across to the setter's spot.

## 5. What the game did before (#203, `ContactSystem.tryPass`)

Before this change (the after is in §8):

- Every pass was aimed at one fixed target: `SETTER_TARGET` (x 1.0, 0.9 m off the net, met at 2.35 m),
  apex 4.1 m, **digs included**.
- A Perfect grade had the apex exactly 4.1 m and landed within `passErrPerfect` 0.15 m (scaled by skill,
  pressure, form): the "robotic" identical perfect pass.
- The spread was a disc around the target (radius from grade x skill x speed x moving x form); the
  apex only varied off a non-Perfect grade. Spin off the arms was a random +-3 rad/s, nothing to do
  with the incoming ball.
- The serve's kind mattered only through its speed (`passSpeedErr`) and the float's break (which
  makes the passer reach). Its spin did not change the pass.

## 6. Elite men: more sources (added 2026-12-05, for the calibration)

MatusGib asked for the numbers of high-level men's volleyball. What could be read from here (several
hosts are blocked from the build container: the FIVB/VNL technical data reports, ResearchGate,
Frontiers, academia.edu; those are named below as unread and not used):

- **Men's European Championship 2011, 3,292 serves, 16 national teams** (Valhondo et al. 2018,
  [J Hum Kinet 61, PMC5873346](https://pmc.ncbi.nlm.nih.gov/articles/PMC5873346/)). Serve efficacy on
  the FIVB three-level scale: the reception *permits attacking* with every option, *does not permit*
  it (no first tempo), or the serve wins the *point or a free ball*. In sets between good teams:

  | Serve | Permits attacking (all options) | Limits it (no quick) | Point or free ball |
  |---|---|---|---|
  | Jump topspin | **35.5%** | 50.5% | **14.0%** |
  | Jump float | **50.7%** | 43.7% | 5.7% |

  A serve received at the sides or deep is a point or free ball 37.7% of the time (4.7 times the
  odds of one to the central back court); a ball passed overhand 2.1%, with the forearms 10%.
- **Men's European Championship 2019, the top four, 619 side-outs** (Millán-Sánchez et al. 2020,
  [IJERPH 17, PMC7504473](https://pmc.ncbi.nlm.nih.gov/articles/PMC7504473/)). Video-measured setter
  position. The setter set from **1.3-2.0 m** from the ideal spot on average (team means; the
  depth of the set 1.6-2.4 m off the net), after moving 1.1-1.8 m from where they stood at the
  reception. The middle's first tempo was on for 85.6% of side-outs the setter set. By how far off
  the net the setter took the ball: first tempo available **0.98 at 1-2 m, 0.85 at 3 m, 0.47 at
  4 m, 0.23 at 5 m**. Side-out won 52.1% with first tempo on, 41.6% without. This is where
  `AI.zones` sits: in system to 1.5 m, semi-system (the quick still possible) to 3.5 m.
- **Men's World Championship, 12 best teams, 1,371 receptions** (González-Silva et al. 2020,
  [PMC7040554](https://pmc.ncbi.nlm.nih.gov/articles/PMC7040554/)): off a *positive* reception (all
  options, but the quick a risk) 36.6% of sets were perfect; off a *negative* one (no quick) 5.8%.
- **Spanish men's Superliga 2, 2023-24, 3,530 serves** (Maneiro et al. 2026,
  [PMC12867788](https://pmc.ncbi.nlm.nih.gov/articles/PMC12867788/)): 63.9% jump floats, 35.5% jump
  serves, 0.6% standing floats. Of the 3,064 serves in play: ace **5.9%**, perfect (#) **27.2%**,
  positive (+) 28.7%, negative (-) 33.3%, overpass **5.0%**. (A lower level than the others: a
  ceiling for the reception, not a floor.)
- **24 elite outside hitters, national Super League 2025** (Frontiers in Physiology 2026,
  [PMC13318771](https://pmc.ncbi.nlm.nih.gov/articles/PMC13318771/)): perfect (#) 26.3 ± 6.5% of their
  receptions, from 14.5% to 36.4%, on the five-level DataVolley scale.
- Not read (blocked from here): the VNL 2024/2025 technical data reports (a search summary quotes the
  men's 2025 "reception positivity" as 46.1%, perfect plus positive, which agrees with the rest), the
  PlusLiga reception reviews, and the papers on digging technique in men's internationals.

### How these map onto the game's zones

| Scale (source) | Game |
|---|---|
| Perfect `#` / "all options, setter in the zone" (Petr & Vencúrik) | **in system** (`passZone` in or tight: within 1.5 m of the net, right of x -2.5) |
| Good `+` / positive / "permits attacking" but off the spot | **semi-system** (to 3.5 m: every hitter gets a set, the quick only near the net) |
| Negative `-` / "does not permit" / only a high ball | **out of system** (HIGH!) |
| Half error `/` / overpass | **over the net** |
| Ace / reception error `=` | **error or ace** (a shank, a ball that nobody gets to, a serve nobody touched) |

The scales are not identical: Valhondo's "permits attacking" is about the setter's options and
counts some of our semi-system balls; Petr & Vencúrik's Perfect is strict. Where the two disagree the
target is a range.

## 7. Targets (real, then with the gameplay allowance)

Elite men's real shares, the receiving team's view, and what the all-AI Mini Rally is tuned to. The
allowance (MatusGib, 2026-12-05): about **+10 points in system**, taken mostly from out of system and
errors, because a game where a third of passes go wrong feels broken before it feels real. The
Mini Rally's serves, measured: every standing float leaves the hand under 70 km/h (it meets the
passer at about 12 m/s); a jump float under 84 km/h (14-16 m/s at the passer); the AI jump serve
either hard, 84-97 km/h (about 19.5 m/s at the passer, 60% of them), or a softer one under 70 km/h
(15.5 m/s). None reaches 98 km/h, the speed of an elite men's hardest jump serve (73-104 km/h): a
known gap, not changed here (closed since: "Serves at every speed", §9). So the targets are read per
speed band, and the ≥ 98 km/h row has no serves to measure.

| Serve (hand speed) | Real: in / semi / out / over / err+ace | Target |
|---|---|---|
| Standing float (< 70 km/h) | 63 / 25 / 7 / 2 / 3 (Petr < 69) | 68-78 / 18-25 / 3-8 / ≤ 3 / ≤ 3 |
| Jump float (60-83 km/h) | 40-51 / 24-36 / 10-24 / 1-2 / 3-6 (Paulo, Valhondo, Petr 70-83) | 52-62 / 25-32 / 6-12 / ≤ 3 / ≤ 5 |
| Jump topspin < 84 km/h | 51 / 36 / 10 / 2 / 1 (Petr 70-83) | 55-65 / 25-32 / 5-10 / ≤ 4 / ≤ 4 |
| Jump topspin 84-97 km/h | 16 / 42 / 20 / 7 / 15 (Petr) | 24-34 / 33-42 / 14-22 / 5-9 / 8-14 |
| Jump topspin ≥ 98 km/h | 14 / 28 / 27 / 9 / 23 (Petr) | 20-28 / 28-36 / 18-26 / 6-10 / 12-20 |

The player's own Perfect press (stood in for here by the AI's Perfect-graded receptions): about 90%
in system on floats, 55-65% on a hard jump serve, the rest semi-system: never out, over or shanked.

Digs (no clean elite-men distribution could be read from here): men's NCAA defences dig about 35% of
attacks; kill rate of elite men's attacks about 50-56% (Castro et al. 2011, World Cup 2007: 55.6% for
the winning teams, 50.0% for the losers, by search summary). The dig target is the coaches' (§4): high,
off the net, the middle. Tuned so that a hard spike dug well goes up high near the digger and the
all-AI kill rate does not fall below the baseline's (39-41%). Moving it toward the elite's 50% is a
question of how many attacks the defence reaches at all (positions, reactions), not of what a dig
does once it is touched: left for another change.

## 8. Measured: before and after

All-AI Mini Rally, the probe in `tests/firstTouch.probe.test.ts` (`PROBE=1`), 15,000 s of play on
each of 12 seeds: six with the game's own serves (40% standing float, 60% jump serve) and six with
the three serves in turn. Before: #203 (23aa530), 11,861 rallies. After: this change, 11,737. Where
the setter takes the pass (`passZone`): in / semi / out / over the net / error (a shank, or a ball
nobody got to). There are still no aces: the AI receivers always reach the serve (not changed here).

| Serve (hand speed) | n | Before | After | Target (§7) |
|---|---|---|---|---|
| Standing float (< 70 km/h) | 4,266 | 98 / 1 / 0 / 0 / 0 | **77** / 18 / 3 / 2 / 0 | 68-78 / 18-25 / 3-8 / ≤ 3 / ≤ 3 |
| Jump float (< 70 km/h) | 1,271 | 94 / 4 / 1 / 1 / 1 | 68 / 23 / 4 / 4 / 1 | |
| Jump float (70-83 km/h) | 711 | 73 / 11 / 10 / 1 / 5 | 37 / 34 / 21 / 3 / 4 | |
| Jump float, all | 1,982 | 87 / 6 / 4 / 1 / 2 | **57** / 27 / 10 / 3 / 2 | 52-62 / 25-32 / 6-12 / ≤ 3 / ≤ 5 |
| Jump serve (< 70 km/h) | 2,173 | 83 / 10 / 3 / 2 / 2 | **50** / 32 / 9 / 7 / 2 | 55-65 / 25-32 / 5-10 / ≤ 4 / ≤ 4 |
| Jump serve (84-97 km/h) | 3,315 | 44 / 25 / 10 / 12 / 9 | **37** / 27 / 16 / 10 / 10 | 24-34 / 33-42 / 14-22 / 5-9 / 8-14 |

The Perfect-graded receptions (what the player's own Perfect press gets), in system, the rest
semi-system; before, 100% in system on every serve:

| Serve | n | After: in system | Target |
|---|---|---|---|
| Standing float | 2,525 | 91% | about 90% |
| Jump float | 719 | 84% (61% at 70-83 km/h) | |
| Jump serve < 70 km/h | 703 | 68% | |
| Jump serve 84-97 km/h | 244 | 63% | 55-65% |

Never out of system, over the net or shanked (0 of 4,191). A Perfect pass's apex had an sd of
0.01-0.02 m before; now 0.34 m on a float, 0.63 m on a jump float and 1.03 m on a jump serve, whose
Perfect pass comes off 0.5 m higher on average (4.62 m against 4.08 m): the spin's kick.

Digs, by the attack's speed at the defender, the next touch (a hand set / kept up otherwise / over
the net / lost):

| Attack | Before | After |
|---|---|---|
| < 12 m/s (tips and rolls) | 94 / 3 / 0 / 2 | 93 / 4 / 0 / 2 |
| 17-22 m/s | 72 / 15 / 6 / 8 | 63 / 18 / 6 / 12 |
| 22-27 m/s | 62 / 13 / 12 / 13 | 59 / 12 / 10 / 19 |
| 27+ m/s | 60 / 11 / 14 / 15 | 41 / 14 / 18 / 27 |

Free balls (the first touch of a ball the other side sent over without attacking it: the probe's
`freeShape`), in / semi / out / over the net, and how far the pass comes down from its aim, 1 sd
off the net and along it:

| | n | Before | After |
|---|---|---|---|
| All free balls | 2,608 / 2,573 | 95 / 4 / 1 / 0 | 93 / 7 / 0 / 0 |
| Timed Good | 1,326 / 1,368 | 0.19 m, 0.28 m | 0.31 m, 0.26 m |
| Timed Perfect | 977 / 881 | 0.06 m, 0.07 m (apex 0.01 m) | 0.17 m, 0.17 m (apex 0.18 m) |

A free ball is passed by the ball's own difficulty (`CONTACT.firstTouch.easy`): with the spread of a
float serve's pass it was 68% in system and 6% over the net (8,000 s on 12 seeds, the game's serves).

A dig of an attack over 20 m/s went up to 4.3 m on average before, aimed at the setter's spot; now
5.9 m (p10 3.3, p90 8.0), aimed at the dig target. All-AI kill rate: 39.0% before, 40.1% after with
the game's serves; 40.6% and 41.6% with the serves in turn (39.8% and 40.8% together).

Off target: the slow jump serve (< 70 km/h) is passed about 5 points worse than its target and goes
over a little more often (7%, target ≤ 4%); the fast one (84-97 km/h) 3 points better. The kill rate is short of elite men's 50% (§7).

## 9. The grades in order (2026-12-15)

Reported (MatusGib, from the review of #204): past Perfect the timing barely changed where a pass or
dig went. Causes: Good, Early and Late had the same spread off the net (1.7 m), Early and Late grew
slower with the difficulty than Good (0.8 against 1.2) and Perfect 15 times as fast; a dig of a ball
over 22 m/s timed Good was marked Late (a rule from the first version, before the difficulty counted
the pace), so "Late" was every hard dig and was tuned as one; and the AI passer drew its timing error
again on every step until it pressed, so it pressed on the first step whose draw was early enough
and was nearly always early on a fast ball (54% of its receptions of a fast jump serve Early, 6%
Perfect).

Now one `grow` for every grade (1.25), the grades spaced (1 sd off the net: Perfect 0.34 m, Good
1.05, Early and Late 2.0, Miss 2.75), the 22 m/s rule gone, the AI's error drawn once a ball, and
its pressure on a fast ball split: `AI.passPressure` 3.5 on a serve, `AI.digPressure` 1.0 on
anything else. The median miss of the draw from the aim (ball control 0.8, no bounce, no cap):

| Difficulty | Perfect | Good | Early/Late | Miss |
|---|---|---|---|---|
| 0.2 (an easy float) | 0.27 m | 0.75 m | 1.61 m | 2.21 m |
| 0.6 | 0.38 m | 1.05 m | 2.21 m | 3.03 m |
| 1.0 (a hard serve or spike) | 0.59 m | 1.61 m | 3.44 m | 4.70 m |
| 1.3 | 0.81 m | 2.24 m | 4.75 m | 6.56 m |

All-AI Mini Rally (the probe, 4,000 s on each of 12 seeds, six with the game's serves, six with the
three in turn), before (#204 at 00be3d7) and after: in / semi / out / over / error.

| Serve | Before | After | Target (§7) |
|---|---|---|---|
| Standing float | 86 / 11 / 1 / 1 / 0 | 90 / 10 / 0 / 0 / 0 | 68-78 / 18-25 / 3-8 / ≤ 3 / ≤ 3 |
| Jump float | 60 / 25 / 9 / 4 / 2 | 68 / 23 / 6 / 1 / 1 | 52-62 / 25-32 / 6-12 / ≤ 3 / ≤ 5 |
| Jump serve < 70 km/h | 55 / 28 / 8 / 5 / 3 | 60 / 25 / 7 / 3 / 2 | 55-65 / 25-32 / 5-10 / ≤ 4 / ≤ 4 |
| Jump serve 84-97 km/h | 36 / 29 / 18 / 10 / 8 | 36 / 18 / 13 / 8 / 8 | 24-34 / 33-42 / 14-22 / 5-9 / 8-14 |

By grade, a fast jump serve's reception in system, and a hard dig (22 m/s and more) to a hand set:

| | Perfect | Good | Early | Late |
|---|---|---|---|---|
| Fast jump serve, before | 64% | 29% | 41% | 38% |
| Fast jump serve, after | 86% | 46% | 30% | 29% |
| Hard dig, before | 81% | 45% | | 50% |
| Hard dig, after | 96% | 70% | | 34% |

Digs to a hand set: 22-27 m/s 51% before, 54% after; 27+ m/s 36% and 36%. All-AI kill rate 45.8%
before, 46.5% after. Off target as before: the float is passed better than its target (already so
before this change), the jump float 6 points better, and the fast jump serve's misses are fewer
semi-system and more out than the real shares.

### A little wider (2026-12-15)

With that, the AI passed every serve better than its target, and nearly every Perfect pass of a float
was in system. MatusGib: "tone it down to match real life better, dont overfit and force values if it
is unnatural". So Perfect's and Good's base spread went up a little (0.34 to 0.5 m and 1.05 to 1.2 m),
the same for every ball: no serve is tuned by itself. The grades keep their order, and a Perfect pass
of a free ball is now eased too (`easy.share` 0.4): it had come off no nearer its aim than a Good one.
All-AI Mini Rally, 2,000 s on each of 12 runs, the late passer's fix (`AI.passLatest`) in both: in
system, before and after.

| Serve | Before | After | Target (§7) |
|---|---|---|---|
| Standing float | 88% | 85% | 68-78% |
| Jump float | 72% | 67% | 52-62% |
| Jump serve < 84 km/h | 63% | 61% | 55-65% |
| Jump serve 84-97 km/h | 41% | 36% | 24-34% |
| A Perfect press on a fast jump serve | 87% (of 87) | 81% (of 64) | 55-65% |

Hard digs (22-27 m/s) to a hand set 52% before, 48% after; kill rate 37.3% and 37.7% of attacks.
Still above the targets on floats and on a Perfect press: left there on purpose. The target for a
standing float is borrowed from slow jump serves (no elite men's study of standing floats was found),
and reaching the last points would take a rule for one kind of serve.

### Serves at every speed (2026-12-15)

MatusGib: "a slow jump serve is very easy to pass, easier than the same speed float, but it gets a lot
more difficult with a hard one". Measured first (1,141 AI receptions): topspin made a ball as much
harder at any speed, so a jump serve reaching the passer at 52-56 km/h was harder (0.45) than a jump
float as fast (0.33); and the AI's jump serve left the hand at 65-70, 85-90 or 90-95 km/h, by its
timing grade, never in between (0 of 545 at 72-84).

Now topspin counts from 54 km/h at the passer and fully from 72 (`CONTACT.firstTouch.topspinSpeed`),
and an AI serve has a pace of its own (`AI.serve.pace`): a jump serve 68-100 km/h, about one in 40 over
100 and one in 200 over 115, 125 at most (as the server means it; one not aimed at a deep corner is eased to about 116). The ball's difficulty (`ballDifficulty`), jump serves by
speed off the hand (and at the passer):

| Off the hand | 70-75 | 80-85 | 90-95 | 100-105 | 110-115 | 115+ km/h |
|---|---|---|---|---|---|---|
| At the passer | 58 | 64 | 71 | 77 | 84 | 87 km/h |
| Difficulty | 0.36 | 0.59 | 0.83 | 0.97 | 1.11 | 1.18 |

At 52-56 km/h at the passer a jump serve is now 0.24, a jump float 0.36. Receptions, in / semi / out /
over / error (after: 30,000 s with the game's serves; the last row 18,000 s with every jump serve a
rare hard one, as they are too rare to count otherwise):

| Jump serve | Before (#217) | After | n | Target (§7) |
|---|---|---|---|---|
| < 84 km/h | 62 / 26 / 9 / 3 / 0 | **54** / 26 / 10 / 5 / 4 | 761 | 55-65 / 25-32 / 5-10 / ≤ 4 / ≤ 4 |
| 84-97 km/h | 38 / 25 / 17 / 10 / 9 | **34** / 25 / 20 / 11 / 10 | 374 | 24-34 / 33-42 / 14-22 / 5-9 / 8-14 |
| ≥ 98 km/h | none | **25** / 16 / 23 / 17 / 19 | 578 | 20-28 / 28-36 / 18-26 / 6-10 / 12-20 |

(The first row before is all 65-70 km/h serves; after, nearly all are 70-83, so the two are not the same
serves.) No other number of the pass was changed: the bands came out near their targets. Off them: the
hardest serves go back over the net too often (17%) and fewer are semi-system. There are still no aces:
the AI receivers reach every serve, the hardest too (#206).

### Jump serves passed a little better (2026-12-15)

MatusGib: "make the passing a bit better the passes seem to be too bad right now on the jump serves".
Two causes: a missed pass drifted too far toward the net, so too many hard serves came straight back
over it, and topspin counted for a lot on top of the speed. So `tight` went from 0.5 to 0.35 and
`topspinW` from 0.3 to 0.2, for your passes and the AI's alike. Tried and left alone: a lower `grow`
(1.0 with the rest: 51% in system at 84-97 km/h, more than a bit), the bounce off the arms (less of it
gave no fewer overpasses).
All-AI Mini Rally with a quarter of the jump serves over 100 km/h, so that there are enough to count
(18,000 s before, 24,000 s after): in / semi / out / over / error.

| Jump serve | Before | After | Target (§7) |
|---|---|---|---|
| < 84 km/h | 50 / 30 / 10 / 5 / 4 | **60** / 27 / 9 / 2 / 2 | 55-65 / 25-32 / 5-10 / ≤ 4 / ≤ 4 |
| 84-97 km/h | 35 / 23 / 22 / 12 / 9 | **48** / 24 / 16 / 6 / 7 | 24-34 / 33-42 / 14-22 / 5-9 / 8-14 |
| ≥ 98 km/h | 29 / 15 / 27 / 12 / 16 | **30** / 23 / 22 / 10 / 14 | 20-28 / 28-36 / 18-26 / 6-10 / 12-20 |

Standing floats as before (86% in system). Hard spikes (22-27 m/s) are dug to a hand set 56% of the
time, from 49%; kills stay at 39% of attacks (12 seeds × 1,500 s). The 84-97 km/h band is now passed
better than elite men pass it: the player's call, over the study. The difficulties in the table of the
section above are now 0.34, 0.53, 0.74, 0.88, 1.01 and 1.08; at 52-56 km/h at the passer still 0.24 for
a jump serve and 0.36 for a jump float.
