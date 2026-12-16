# Match

A match is the Mini Rally played by the rules: sets to 25 with two clear (the deciding set to 15), over one set, best of three or best of five. Both teams rotate when they win the serve back, so the player serves when their turn comes and plays the front row and the back row. Each team has seven: the libero plays the back row for a middle, and the one who is off stands at the side. After a set the teams change ends. Everything a rally itself does is in [Mini Rally](./mini-rally.md).

## Sub-features

- `match-length` picks one set, best of 3 or best of 5 under Play (`saved.settings.bestOf` is `1`, `3` or `5`); the title says it (`Match · best of 3 · ...`).
- `match-start` puts fourteen athletes in the game, six a side on the court in rotation 1 (setter at 1) and one a side at the side of the court, with the first serve decided by a toss.
- `match-place` says where the player stands in the order in the title (`at 2, right front`) and, after a rotation, in a line (`Rotate · you are at 1, right back`).
- `match-rotation` turns a team one place clockwise when it wins the serve back; the player at 1 serves. Until the serve is hit the receiving team stands in rotational order; the serving team does not have to (FIVB 7.4 as changed for 2025-2028) and stands where it defends from, its middle in the middle of the net, with only the server behind the end line. The whistle waits for the receivers to be on their places and the server on theirs. Between points the players walk to their places for the next serve, those of the new rotation when their team has turned: nobody is put on a place as the ball is set up, but a player still more than 1.5 m off it at the whistle.
- `match-server` has an AI server go back behind the end line as the point before ends and wait there for the whistle, where the serve starts from: 1.1 m behind the line for a float, 4.5 m for a jump serve (`g.mode.server(g.mode.servingSide).pos.z` is past 9 or -9 before the whistle). The whistle waits for a server still on the way, at most 4 s more. An AI server hits the serve it tosses, whoever serves, a middle's jump serve too: none is taken again.
- `match-your-serve` gives the player the serve when they are at 1, and says so from the end of the point before it until the toss: `YOUR SERVE` at the top of the screen (`.hud-topcall.show`), `YOU SERVE` on the score line in place of `your serve` and of the route, no route strip (`state` has no `route`), the title ending `at 1, right back` at once, and `Rotate · you are at 1, right back · you serve` as the ball is set up. Then they are walked behind the end line, `1` `2` `3` pick the serve, `q` tosses, the left mouse button hits. The number keys are the serve's from the end of the point before (while its banner shows) until the toss: they call no route then. Eight seconds from the whistle, one toss; `8 SECONDS`, `TOSS NOT HIT` (called as the toss touches the floor) and `FOOT FAULT` are their point.
- `match-libero` takes the back-row middle off for the libero, and the libero off while a middle serves. The one who goes off walks to the side as the point ends, and the one who comes on runs to their place. A player who is off takes nothing from the stick or the buttons; the title says `off the court`. From the side they watch the ball (`g.mode.benched(1).gaze` is `null`), the player's own body too.
- `match-setter-front` has the setter block at right front for three rotations of six, with the opposite in the back row hitting the D. The back-row opposite is never sent to the net: off a semi-system pass it is not on a fast back (the outside still runs its go or hut), a ball over the tape for one hand goes to the middle or the outside, and it is set the D off every pass.
- `match-faults` calls `BACK-ROW ATTACK` (a back-row player attacking above the net after a take-off in the front zone), `BACK-ROW BLOCK` and `LIBERO ATTACK`, the player's too.
- `match-set` ends a set with a banner (`SET 1 · YOURS · 25 : 21`), starts the next at 0 : 0 from the line-up with the other team serving, and shows `sets 1 : 0`, `SET POINT` and `MATCH POINT` on the score line.
- `match-your-run` gives the approach assist and the run-up guide by the player's place in the rotation: in the front row a hitter runs for their own set, in the back row an outside runs for the pipe and an opposite for the D. A player who is off the court, and a middle who served and plays the back row for that rally, get neither. The setter's calls go by the same place: off a semi-system pass (the gold bubble) a back-row outside is called `BIC!` or `BACK BIC!`, the pipe the pass allows, not the front-row outside's `GO!` or `HUT!`; and after a blocked attack that the team covers, the `HIGH!` off the cover is the front-row pin hitter's only: a back-row opposite keeps the D.
- `match-ends` changes ends after a set (and at 8 in the deciding set): the hall is turned half a turn round the court, the referee's stand and the player who is off change sides. The stand is solid where it is seen: a player walks round it and a dive stops short of it on that side, and not where it stood before.
- `match-over` ends the match with a banner (`MATCH · YOU WIN · 25 : 21 · 25 : 19`); nothing more is served, the timing rings of a run are taken down, and `n` starts another.

## How to get to it (user POV)

- On the start screen open Play, click the Match row, choose a length and a position and start with `PLAY`, or double-click the Match row.
- Open a quick-start link: `?mode=match&pos=S`, with `OH`, `OPP`, `MB`, `S` or `L`.
- In the pause menu of a running match choose `Restart drill`.

## Driving it with court.mjs

Preconditions:

- A desktop session is running and `court doctor` ends with `HEALTHY`.
- The recipe uses the manual clock, the autopilot for the player's athlete and `eval` on the running match (test hooks). Name them in the proof.

Steps:

- **Pick it under Play.** Run `court open --fresh`, `court click 'role=button[name="Skip to the drills"]'`, `court click 'role=button[name="Play"]'` and `court click '.view.on .row:has(.row-t:text-is("Match"))'`. The state line shows `"section":"play"` and `"drill":"Match"`. Run `court click 'role=button[name="Best of 3"]'` and `court state`: `saved.settings.bestOf` is `3`. The Mini Rally row shows no length chips.
- **Start by link.** Run `court open '?mode=match&pos=S&bot=good' --fresh --manual`. The state line shows `"title":"Match · one set · Setter · at 1, right back"` and a score starting `YOU 0 : 0 THEM`. Run `court eval 'g.athletes.length'`: `14`.
- **Rotation.** Run `court step 200 --until 'g.mode.rotation(1).turns >= 1'` and `court step 3`. The title now ends `at 6, middle back`, and the message is `Rotate · you are at 6, middle back`. Run `court eval 'g.mode.server(g.mode.servingSide).role'`: the role of the player at 1 of the serving team.
- **Your serve.** Run `court eval '(g.mode.newMatch(1), 1)'` (our serve first: the setter starts at 1) and `court step 20 --until 'window.__verify.events.some(e => e.type === "contact" && e.who === "me" && e.kind === "serve")'`. `court events` shows a `contact` by `me` with `"kind": "serve"`: the autopilot tossed with `q` and hit with the mouse button.
- **The eight seconds.** Run `court bot off`, `court eval '(g.mode.newMatch(1), 1)'` and `court step 9.8`. The state line shows the banner `POINT THEM · 8 SECONDS` and a score of `YOU 0 : 1 THEM · their serve` (the whistle comes 1.6 s after the teams are set, and the point is theirs 8 s after it).
- **A toss not hit.** Run `court bot off`, `court eval '(g.mode.newMatch(1), 1)'`, `court step 2.5`, `court key q`, `court step 0.2` and `court step 3 --until 'g.mode.scoreAway === 1'`. It stops within two seconds of the toss, well before the eight are up, with the banner `POINT THEM · TOSS NOT HIT`.
- **A set and the change of ends.** Run `court bot good`, `court eval '(g.settings.bestOf = 3, g.mode.newMatch(-1), g.mode.match.away = 24, 1)'` and `court step 300 --until 'g.mode.match.sets.length >= 1'`. The state line shows a banner starting `SET 1 · THEIRS` and a score with `sets 0 : 1`. Run `court eval 'g.arena.group.rotation.y'`: `0`. Run `court step 8` and the same `eval`: `3.141592653589793`, and `court eval 'g.mode.ends'` is `-1`. Run `court shot match-ends`.
- **Off the court.** Run `court open '?mode=match&pos=MB&bot=good' --fresh --manual`, `court eval '(g.mode.newMatch(-1), 1)'`, `court step 400 --until 'g.mode.benched(1) === g.me'` and `court step 7`. The title ends `off the court` and the message was `The libero is on for you · you go back on when you rotate to the front row`. Run `court eval 'Math.abs(g.me.pos.x) > 5.5'`: `true`, the player stands outside the sideline. Run `court shot match-off-court`.
- **Proof.** Run `court errors`: `"count": 0`.

## Gotchas

- The toss for the first serve is a roll of the game's seeded dice. `g.mode.newMatch(1)` or `(-1)` calls it, and starts the match again from 0 : 0.
- A set takes about ten minutes of game time (about 45 points at 12 s each). Set the score with `eval` (`g.mode.match.away = 24`) to reach a set's end; the HUD's own count follows at the next point.
- As a middle the autopilot is off the court for about half the rotations and touches nothing then. As an opposite or an outside in the back row it rarely gets the pipe or the D.
- The hall is nearly the same from both ends in the Indoor hall. To see the turn, use `&venue=seaside` (the sea is at one end) or look for the referee's stand: it is on the right of the net from the home side before the change and on the left after it.
- Leaving the match (another drill, the start screen) turns the hall back.
- On a touch session the serve is picked with the `SERVE` chips and tossed with `TOSS`, which show only while the serve is the player's: [Touch controls](./touch-controls.md) drives it. Tap a chip with `court touch start` and `court touch end`; `court tap` waits for a chip that is not a button and times out.
