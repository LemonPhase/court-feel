# Block Drill

In the Block Drill the opponent setter sets one of three hitters and you block: read the set, move along the net (A / D slide, step-close, the feet never crossed; with Shift the sideways approach: a jab of the lead foot, then a run along the net side-on with a runner's arms), put your hands up and time the jump. A jump pressed with the legs crossed plants on the next step. The plant is a step: the lead foot lands braking and stays put, the trail foot closes beside it, and you leave the floor from between them. It brakes the move: with the hands up you leave the floor almost still; with a swing (versions 2 and 3, planting on the move) the arms go down and back in the plant, then forward and up in front of the face (never out to the side, never behind the head), over the head just after the take-off, and you drift on and land on the lead foot first. You block with the whole body: with the jump the hands press over the net, the chest leans over it and the hips go back with the legs swung in toward it (a "<" from the side; less of it when you jump on the move). As the ball gets there the hands push through it, on over the net and a little down, and once it is touched or gone by the wrists flap down with the fingers (with no ball, on the way down). The ball comes off the hands the way it met them: into the palms it is stuffed back down, off the fingertips it goes up and on into your court, off the outer edge of your outside hand it glances away and out. The grade line after a touch names the timing, the speed, what the touch was (Stuff!, Soft block, Tooled, Off the block) and where it met your block (palm, both hands, fingers, fingertips, hand's edge, forearms, arms, head). Each rep is scored from where the ball lands.

## Sub-features

- `block-rep` plays one rep: their set, their attack, your block (or none), the outcome and the score.
- `block-touch` grades a block touch (Perfect, Good, Early, Late) and says what it was and where it met the hands, in the grade line.
- `block-shape` shapes your block while you block: `1` left, `2` right, `3` a wide Y, `4` hidden, the same key again for the plain block (on touch: hold BLOCK and slide left, right, up or down, from where the finger is when the block goes up; a resting thumb on the diagonal keeps the shape it has). Read it from `g.me.blockShape`, and how far the hands have got from `g.me.shapeTravel`.
- `block-score` scores a rep: a stuff that lands on their side (`STUFF BLOCK!` +150 off a Perfect jump, `BLOCK POINT` +100), a touch that stays in play (`SOFT BLOCK · TOUCH` +60), a ball off your hands and out (`TOOLED` +20), their error with no touch (`HITTER ERROR` +10), a kill (`KILLED`), no touch at all (`NO TOUCH`).
- `block-replay` replays the last rep with `r` once the ball is dead.
- `net-footwork` the feet, hips and arms along the net (issue #208): read `g.me.netFeet` (`stepping` is `slide`, `drive`, `cross` or `approach`, `crossed` while the legs are crossed, `role` of the step in the air), `g.me.cmd.netSteps` and `g.me.cmd.blockArms` (`traditional`, `wing`, `swing`, or `lunge` for a middle a lot late to a pin). In version 2 an AI blocker stepping into its jump faster than 0.6 m/s swings; a swing's arms go back about 80° behind the vertical in the plant, near level behind the body. An AI middle moving more than 2 m runs the sideways approach. Every AI blocker brings its hands down on the way down (`a.action.held` goes false after the top of the jump, before it lands). The AI blockers' version comes from `blockv=1|2|3` on the link (`g.sim.blockVersion`, 2 by default).

## How to get to it (user POV)

- On the start screen open Train, choose the Block Drill row and a position, and start with `PLAY`, Enter or a double-click on the row. [Start screen](./start-screen.md) drives this entry.
- Open a quick-start link: `?mode=block&pos=MB`, with `OH`, `OPP`, `MB` or `S`.
- In the pause menu of a running Block Drill choose `Restart drill`.

## Driving it with court.mjs

Preconditions:

- A desktop session is running and `court doctor` ends with `HEALTHY`.
- The recipe uses the manual clock and the autopilot (`bot=perfect`). Both are test hooks: name them in the proof. The autopilot jumps with their middle on every ball, so it only reaches the quicks (a pin set cannot be blocked from the drill's start spot: issue #54).

- **Enter by link.** Run `court open '?mode=block&pos=MB&bot=perfect' --fresh --manual`. The state line shows `"title":"Block Drill"`, `"score":"0 pts · rep 0"` and `"clock":"manual"`.
- **A block touch.** Run `court step 30 --until 'window.__verify.events.some(e => e.type === "contact" && e.who === "me")'`. The state line shows a grade such as `{"text":"PERFECT","sub":"60 km/h · Soft block · fingertips"}`: the timing, the ball's speed off your hands, what the touch was and where it met your block. Run `court shot block-touch`.
- **Score the rep.** Run `court step 6 --until 'g.mode.reps === 1'`. The state line shows the score and a banner that agrees with where the ball landed, such as `"banner":"SOFT BLOCK · TOUCH +60"`. Run `court events`: a `contact` by `MB (away)` with `"kind": "spike"`, a `contact` by `me` with `"kind": "block"` and its `note`, then an `outcome`.
- **Many reps.** Run `court step 200 --until 'g.mode.reps >= 25'`, then `court eval 'JSON.stringify(window.__verify.events.filter(e=>e.type==="contact" && e.kind==="block").map(e=>[e.grade,e.note,e.kmh]))'`. The touches differ: stuffs at different speeds and soft blocks, not one canned response.
- **Replay.** After a touched rep, run `court step 8 --until 'g.replayAvailable()'`, `court key r` and `court step 0.05`: the state line shows `"screen":"replay"`. Step through it with `court step 0.35` and `court shot block-replay-N` to see the hands pressed over the net at the touch, the body folded in a "<" behind them and, after the touch, the wrists flapped down.
- **Footwork along the net.** Run `court open '?mode=block&pos=MB' --fresh --manual`, then run `court keydown Shift`, `court keydown d` and `court step 0.4`: `court eval 'JSON.stringify({s:g.me.netFeet.stepping,x:g.me.netFeet.crossed,v:g.me.vel.x})'` shows `cross` (or `run`), and a speed below the sprint. After `court keyup Shift`, `court keyup d` and a fresh open, `keydown d` alone shows `slide`, about 2 m/s, and `crossed` is never true. `court shot net-cross` mid-move: the hips open toward the move, the shoulders square to the net, the trail foot in front.
- **Versions.** Open `?mode=block&pos=MB&blockv=1` and `&blockv=3`: `court eval 'g.sim.blockVersion'` gives `1` and `3`; a bad value (`blockv=7`) leaves `2`.
- **Proof.** Run `court errors`. It reports `"count": 0`.

## Gotchas

- The grade line is up for a few seconds of game time. Read it from the state line of the `step` that reached the touch, or from `events`.
- The autopilot's middle lines up on their middle, not on the ball: a quick cut across the block passes its hands. A miss there is the ball going round the block, not a bug.
- The block's numbers (where on the hands, how firm, how far it presses, the push and the flap) are in `BLOCK` in `src/config/skills.ts`, and the drawn body's fold in `CHARACTER.blockForm` in `src/config/display.ts`. A change there moves the speeds and the mix of outcomes; the shape of the result (a graded touch, a named part, a score that agrees with the landing) is the contract.
