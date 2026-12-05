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

## 5. What the game does today (#203, `ContactSystem.tryPass`)

- Every pass is aimed at one fixed target: `SETTER_TARGET` (x 1.0, 0.9 m off the net, met at 2.35 m),
  apex 4.1 m, **digs included**.
- A Perfect grade has the apex exactly 4.1 m and lands within `passErrPerfect` 0.15 m (scaled by skill,
  pressure, form): the "robotic" identical perfect pass.
- The spread is a disc around the target (radius from grade x skill x speed x moving x form); the
  apex only varies off a non-Perfect grade. Spin off the arms is random +-3 rad/s, nothing to do with
  the incoming ball.
- The serve's kind matters only through its speed (`passSpeedErr`) and the float's break (which makes
  the passer reach). Its spin does not change the pass.
