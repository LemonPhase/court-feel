# Serve Receive / Dig

In Serve Receive / Dig an opposing server, an opposite, floats a serve at you, each one at a pace of its own (about 45 to 63 km/h; every few reps their hitter attacks instead) and you pass with `e` to the setter's target (the ring at the net) or, on an attack rep, dig to the dig target (the ring 2.5 m off the net in the middle; a slow tip is still played toward the setter, and the ring goes there with it: once their hitter has played the ball the ring sits where a ball that fast is dug, and at your touch where the dig is aimed and rated). No two passes come off the same: the pass varies with the ball (the faster it comes the more it spreads, a hard topspin ball most of all; a slow one is easier than a float as fast; a spin serve comes off higher) and the timing, and a `PERFECT` press is never shanked or worse than semi-system. A hard ball that comes at you above the waist is dug with the arms up (the note says `Chicken wing`, `Side dig` or `Overhand dig`; never `PERFECT`), and after a hard dig at full stretch your body goes down after it until you press a direction. A serve that lands in your court untouched is an `ACE`. Once the ball is down, or the rally has been called, the ball is dead: it still bounces across the court, but nothing you do to it is a touch, so nothing is graded and no pass is rated.

## Sub-features

- `receive-start` opens the drill with the score at `0 pts · rep 0` and the server on the other side.
- `receive-ace` ends the rep with the banner `ACE` when the serve lands in your court with no pass, and counts the rep with no points.
- `receive-body` draws your body by the ball (third person, `src/character/passMotion.ts`): low in a wide base about half a second before it, the arms out just before it. A float leaves the arms where they were while the legs come up under them, upright by 0.5 s, the hands parting but staying up in front; their hitter's hard attack drives the arms down between the feet, the trunk folding after them, and the body is up by about 0.9 s. An easy ball (a slow tip) is met at the waist with the legs already rising, and the arms go on up to level. The thump, the ball's squash and the camera's nod go by the ball's speed.
- `receive-out-of-it` keeps you on a pass for a moment (`PLAYER.afterPass`): hold a direction from the touch on and you are under way at 0.2 s, at about half your speed at 0.4 s and at all of it by about 0.75 s (a hard ball: each about 0.2 s later). An AI player is 0.2 s behind that (`PLAYER.afterPass.yours`).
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
- **The body in a pass.** Run `court open '?mode=receive&pos=L&cam=tp&bot=perfect' --fresh --manual`: the autopilot passes (name it in the proof). Step to the first `contact` by `me` in `court events`, and shoot 0.3 s before it, at it, and 0.1, 0.25, 0.5 and 0.9 s after. On a serve (12 to 17 m/s) the third is as low as the touch with the arms on their line, and by the fifth the body is up, the hands apart in front of it. On an attack rep (over 20 m/s) the fourth has the hands between the feet and the back folded over them, and only the last is up.
- **Proof.** Run `court errors`. It reports `"count": 0`.

## Gotchas

- Before the dead ball was held (0.2.0 and earlier), the last recipe showed `"grade":{"text":"PERFECT","sub":"35 km/h"}` and `"banner":"3-PASS · PERFECT TO TARGET"` over the lost point, and `events` had a `contact` by `me` at 4.8 after the `outcome` at 4.725. That pair, an `outcome` and then a touch of the same ball, is the bug to look for.
- A float's landing point moves in flight (it breaks short): the landing marker and `g.ball.ensurePrediction(g.env).land` at the serve are a metre off where it comes down. Read it in the last tenth of a second, or use the numbers above.
- The libero keeps sliding after a key comes up: 0.15 s of `d` and `w` together, then 0.05 s of `d` alone, moves the feet about 0.5 m right and 0.3 m forward. Longer holds overshoot by a metre.
- The key holds are for this serve. A change to the serve's dice, the server or the libero's speed moves the numbers: read `court eval` of the platform (`g.contact.platformPoint`) against the landing and adjust the holds, so the ball lands 0.2 to 0.6 m in front of the platform.
- Pass ratings 0 to 3 and the setter and hitter finishing a good pass are not driven here yet. Add them to this file when you verify them.
