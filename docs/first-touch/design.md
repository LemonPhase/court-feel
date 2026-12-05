# First touch: design (serve receive and digs vary with the ball)

2026-12-05. PR stacked on #203 (`feat/setter-system`). Research: `first-touch-research.md` (this folder).

## Intent

MatusGib (player): "On a perfect pass the ball's height, spin and location is always identical", and
the pass does not depend on the serve. Digs of hard hits mostly land in the perfect spot. Real first
touches vary: even a very good pass varies in height, pace to the net and spin; many more passes are a
bit to the side or off the net; a spin serve is usually passed higher; a hard-driven ball dug well goes
high and stays near the digger. The aim: first touches as realistic as possible, the spread set by the
ball that comes in, but still enjoyable. **A Perfect press always gives a good ball.**

## Goals

- Every first touch (serve receive, free ball, dig) comes out according to the incoming ball
  (speed, spin, a float's break), how it was played (timing grade, off the middle of the arms, moving,
  low, side / dive / hands) and where it was aimed.
- A Perfect pass varies in apex, depth off the net, side along the net, pace and spin; its spread grows
  with the ball's difficulty. A Perfect press is never worse than semi-system and never shanked.
- Outcome shares per serve kind and speed are much closer to the real ones (table below), with a stated
  gameplay allowance.
- A topspin serve is passed higher and a bit shorter than a float of the same speed; the pass's spin
  comes from the serve's.
- Digs aim at a dig target (high, off the net, middle), not the setter's pass spot; a hard dig played
  well goes up high and near the digger; a slow tip or roll is played to the setter like a free ball.

## Non-goals

- No user aiming of the first touch: the aim is automatic (setter target for passes, dig target for
  digs). In real life you watch the ball and aim with the arms; the game cannot simulate that.
- No change to serve flight, to the setter's choices off the pass (#203's zones and calls read the new
  spread as they are), to the levels of play (#165, not on this base) or to blocks / covers / dives'
  existing models beyond reading the new difficulty.

## Anti-goals

- A Perfect press that ends out of system or shanked (frustrating, feels unfair).
- Outcomes that look like dice: every bad pass must have a visible cause (a hard ball, a float that
  moved, a passer who ran, an edge of the arms).
- Breaking determinism (all randomness through the seeded `h.rand()`).

## Approach (chosen: C)

- A. Outcome table (grade x difficulty -> zone -> spot): exact percentages, but dice-like, height and
  spin would need special cases.
- B. Real bounce off an angled platform: most honest physics, but percentages only indirect and a
  Perfect press could still go bad.
- **C. Aimed pass plus the ball's own bounce (picked by MatusGib, 2026-12-05):** keep the solver-aimed
  pass, give it a natural spread scaled by difficulty, mix in a share of the ball's real rebound
  (bigger for hard balls and worse timing), take the spin from the incoming spin, and tune to the real
  table with bot probes.

## Design (in `ContactSystem.tryPass`, numbers in `config` `CONTACT.firstTouch`)

1. **Difficulty `d`** (0 easy, 1 the hardest a passer meets; can exceed 1), one function, unit-tested:
   speed term (0 at ~55 km/h, 1 at ~100 km/h: the real break is 84-92 km/h), topspin term, float term
   (a float that is breaking at contact), moving term (the existing `moving`, weighted for forward/back
   movement: Paulo 2016 OR 10.6 per m), low-contact and form terms (side, dive, hands), off-centre
   (`dBest / r`). Replaces the scattered `pressure` / `formErr` multipliers.
2. **Spread of the aim**, gaussian, separate axes (not a disc): depth off the net, side along the net,
   apex, flight time. Sigma = base(grade) x (1 - skill share) x f(d). A Perfect press has a small base
   (a perfect pass on a float: within ~0.4 m, apex +-0.4 m; on a 100 km/h spin serve up to ~1.5 m off),
   and its landing is clamped to semi-system (`AI.zones.semiMax`) and inside the court on our side.
3. **The ball's bounce**: the rebound of the incoming ball off a platform facing the aim (normal from
   the solved outgoing velocity), with restitution and a spin kick from friction (a topspin ball's
   surface slides down the arms and kicks it up: higher, shorter, back over the passer). Blend share
   `b = b(grade) x g(d)`: ~0 for an easy ball, large for a hard spike. Perfect blends little and is
   still clamped as in 2. Generalises today's `overControl` (third balls) for first touches.
4. **Spin off the arms**: from the incoming spin (partly reversed by the contact, `CONTACT.firstTouch.spinKeep`)
   plus a small random part, instead of today's +-3 rad/s at random.
5. **Dig target** (`firstBallTarget` in Mini Rally, `passTarget` in drills): for an attack (spike) the
   aim is the dig target, proposed **x 0.5 (setter's side of middle), 2.5 m off the net, apex 5.5 m**
   (coaches: 4.6-6.1 m up, 2.1-3.6 m off the net, the middle). Blended to the setter target for slow
   attacks (a tip, a roll shot: <= ~12 m/s full setter target, >= ~20 m/s full dig target). Serves and
   free balls keep the setter target. "Dig" vs "pass" by what the ball is (an attack), not only its speed.
6. **Shanks**: unchanged for Good and worse; a Perfect press never shanks (today it can, up to ~9% on a
   hard ball off the edge of the arms). The AI-digging-your-spike playability rule stays.

## Calibration (the numbers to tune to)

Zone of the pass by `passZone` (in <= 1.5 m, semi <= 3.5 m, out beyond) plus over the net and
ace / shank, from all-AI Mini Rally probes bucketed by serve kind and speed, several seeds. Baseline
measured on #203 first. Proposed targets (real, then target with the gameplay allowance ~+10 points
in system):

| Serve | Real (in / semi / out / over+ace) | Target |
|---|---|---|
| Standing float (~50 km/h) | 63 / 25 / 7 / 5 | 65-70 / 22 / 7 / <= 4 |
| Jump float (~60-75 km/h, breaking) | 40-51 / 24-36 / 10-36 / 3 | 50-55 / 30 / 12 / <= 5 |
| Jump topspin (90-105 km/h) | 15 / 35 / 24 / 26 | 25-30 / 35 / 20 / 15 |

Digs: share of controlled digs (to a hand set) vs kept up vs lost, by attack speed; the all-AI kill
rate before/after is reported (it will move: digs no longer all go to the setter's spot).
The user's own Perfect press: in system ~90% on a float, ~55-65% on a hard spin serve, never out.

## Tests (named as facts, `tests/firstTouch.test.ts`, using the `scene` harness from `reception.test.ts`)

- two Perfect passes of the same serve land in different places at different heights
- a Perfect pass of a jump topspin serve spreads wider than one of a float, and never past semi-system
- a topspin serve is passed higher than a float of the same speed
- the pass's spin follows the serve's spin
- a hard spike dug on time goes up high toward the dig target; a slow tip is played to the setter
- a Perfect press is never shanked
- existing reception tests keep passing (update any that pinned the old fixed spot, never delete)

## Docs

PR description: report, root cause, fix, measurements (baseline vs after, per serve kind). Decisions in
doc comments on `CONTACT.firstTouch` and an ADR in `docs/adr/` (Perfect caps at semi-system; the
gameplay allowance; the dig target). README "how the feel works" if it describes the pass. An issue
first (gameplay change), drafted for MatusGib's OK.

## Left to the builder

Exact curve shapes and constants (tuned by probe), how the float term reads the ball's break (from
`BALL.float` state), refactoring `overControl` into the shared bounce.
