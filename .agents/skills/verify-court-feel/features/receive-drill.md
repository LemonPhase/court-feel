# Serve Receive / Dig

In Serve Receive / Dig an opposing server, an opposite, floats a serve at you, each one at a pace of its own (about 45 to 63 km/h; every few reps their hitter attacks instead) and you pass with `e` to the setter's target (the ring at the net) or, on an attack rep, dig to the dig target (the ring 2.5 m off the net in the middle; a slow tip is still played toward the setter, and the ring goes there with it: once their hitter has played the ball the ring sits where a ball that fast is dug, and at your touch where the dig is aimed and rated). No two passes come off the same: the pass varies with the ball (the faster it comes the more it spreads, a hard topspin ball most of all; a slow one is easier than a float as fast; a spin serve comes off higher) and the timing, and a `PERFECT` press is never shanked or worse than semi-system. A serve that lands in your court untouched is an `ACE`. Once the ball is down, or the rally has been called, the ball is dead: it still bounces across the court, but nothing you do to it is a touch, so nothing is graded and no pass is rated.

## Sub-features

- `receive-start` opens the drill with the score at `0 pts · rep 0` and the server on the other side.
- `receive-ace` ends the rep with the banner `ACE` when the serve lands in your court with no pass, and counts the rep with no points.
- `receive-overhand` takes a float overhand: the right mouse (on a phone, BLOCK, which reads `HANDS`) on a ball from the server coming down onto your hands more than 1 m off the net plays it with the hands, graded like a pass (`PERFECT`, sub-line `… · Overhand`). At the net the button still blocks.
- `receive-dead-ball` shows no grade (`PERFECT`, `GOOD`, `LATE`, `MISS`) and no pass banner (`3-PASS`) for a platform that is out when the ball has already landed: a serve that drops short of the platform and bounces up through it stays an `ACE`, and `events` has no contact by `me` after the `outcome`.

## How to get to it (user POV)

- On the start screen open Train, choose the Serve Receive / Dig row and a position, and start with `PLAY`, Enter or a double-click on the row. [Start screen](./start-screen.md) drives this entry.
- Open a quick-start link: `?mode=receive&pos=L`, with `OH`, `OPP`, `MB`, `S` or `L`.
- In the pause menu of a running drill choose `Restart drill`.

## Driving it with court.mjs

Preconditions:

- A desktop session is running and `court doctor` ends with `HEALTHY`.
- The recipe uses the manual clock (a test hook: name it in the proof). The hands are real keys: `d`, `s` and `e`. No autopilot.
- The numbers are those of the first serve after `open --fresh --manual` as a libero: the same serve comes every time, a float that lands at about x 0.6, z 5.4 at 4.87 s.

- **Enter by link.** Run `court open '?mode=receive&pos=L' --fresh --manual`. The state line shows `"title":"Serve Receive / Dig"`, `"score":"0 pts · rep 0"` and `"clock":"manual"`.
- **The serve.** Run `court step 10 --until 'g.ball.active && g.ball.lastTouch && g.ball.lastTouch.kind === "serve"'`. It stops at `simTime` 3.617. Run `court events`: a `contact` by `OPP (away)` with `"kind": "serve"`.
- **An ace, hands off.** Run `court step 5 --until 'window.__verify.events.some(e => e.type === "outcome")'`. The state line shows `"banner":"ACE"` and `"score":"0 pts · rep 1 · avg 0.00"`. Run `court events`: the last entry is an `outcome` with `"kind": "in"`, `"side": "home"`, `"winner": "away"`.
- **A platform out for a ball that drops short.** Start again (`court open '?mode=receive&pos=L' --fresh --manual` and the serve step above), then stand a little too deep: `court keydown d`, `court keydown w`, `court step 0.15`, `court keyup w`, `court step 0.05`, `court keyup d`. Put the platform out a quarter of a second before the ball arrives and hold it: `court step 5 --until 'g.simTime >= 4.617'`, `court keydown e`, `court step 0.55`. The ball lands about 0.4 m in front of the platform and bounces up through it. The state line shows `"banner":"ACE"` and has no `grade`. Run `court shot receive-dead-ball`: the red `ACE` and the ball in front of the libero's arms, no grade over it. Run `court keyup e`, `court step 1` and `court events`: the last entry is still the `outcome` at 4.867, with no `contact` by `me` after it.
- **Overhand.** Start again (`court open '?mode=receive&pos=L' --fresh --manual` and the serve step above). This serve comes down through the libero's head height about 2.4 m off the net at 4.54 s, 4 m in front of where they stand: run up to it. `court keydown Shift`, `court keydown w`, `court keydown d`, `court step 0.15`, `court keyup d`, `court step 0.5`, then `court step 5 --until 'g.simTime >= 4.28'`. Press the hands a quarter of a second before the ball reaches them: `court mouse down right`, `court step 0.05`, `court mouse up right`. `court eval 'g.me.action.form'` is `"hands"`. Then `court step 0.1`, `court keyup w`, `court keyup Shift` and `court step 2 --until 'g.me.action && g.me.action.resolved'`: the state line shows `"grade":{"text":"PERFECT","sub":"22 km/h · Overhand"}` and `"banner":"3-PASS · PERFECT TO TARGET"`. Run `court shot receive-overhand`: the libero's hands up over their head, under the ball.
- **Overhand on a phone.** In a touch session (`COURT_SESSION=phone court launch --touch`), the same link and serve step, then the stick forward: `court touch start 1 200 300`, `court touch move 1 260 140`, `court step 0.15`, `court touch move 1 200 140`, `court step 0.4`. `court eval 'document.querySelector(".t-block .t-label").textContent'` is `"HANDS"`. At 4.28 s `court touch start 2 .t-block`, `court step 0.05`: `g.me.action.form` is `"hands"` and `g.me.state` stays `"ground"` (no jump is loaded). `court touch end 2`.
- **Proof.** Run `court errors`. It reports `"count": 0`.

## Gotchas

- Before the dead ball was held (0.2.0 and earlier), the last recipe showed `"grade":{"text":"PERFECT","sub":"35 km/h"}` and `"banner":"3-PASS · PERFECT TO TARGET"` over the lost point, and `events` had a `contact` by `me` at 4.8 after the `outcome` at 4.725. That pair, an `outcome` and then a touch of the same ball, is the bug to look for.
- A float's landing point moves in flight (it breaks short): the landing marker and `g.ball.ensurePrediction(g.env).land` at the serve are a metre off where it comes down. Read it in the last tenth of a second, or use the numbers above.
- The libero keeps sliding after a key comes up: 0.15 s of `d` and `w` together, then 0.05 s of `d` alone, moves the feet about 0.5 m right and 0.3 m forward. Longer holds overshoot by a metre.
- The key holds are for this serve. A change to the serve's dice, the server or the libero's speed moves the numbers: read `court eval` of the platform (`g.contact.platformPoint`) against the landing and adjust the holds, so the ball lands 0.2 to 0.6 m in front of the platform.
- Pass ratings 0 to 3 and the setter and hitter finishing a good pass are not driven here yet. Add them to this file when you verify them.
