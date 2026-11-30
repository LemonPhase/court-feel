# Quick-start links

A link with a `mode` parameter skips the start screen and starts that drill directly. Players share these links, so every value is checked: a bad drill opens the start screen, a bad position falls back to Outside Hitter, and a bad camera, autopilot or hand is ignored.

## Sub-features

- `link-mode` starts the drill named by `mode`: `free`, `spike`, `block`, `receive`, `setter`, `rally`.
- `link-pos` plays the position named by `pos`: `OH`, `OPP`, `MB`, `S`, `L`.
- `link-cam` overrides the camera with `cam=fp` or `cam=tp`.
- `link-hand` overrides the hitting hand with `hand=left` or `hand=right`.
- `link-bot` turns on the autopilot with `bot=perfect`, `good`, `sloppy` or `tip`.
- `link-venue` draws the court in the venue named by `venue`: `hall`, `games`, `seaside`, `afterhours`, `rooftop`. It works with or without `mode`, lasts for that visit and does not change the saved venue.
- `link-touch` forces the touch controls on a desktop with `touch=1`.
- `link-block` plays a block version being play-tested with `block=1`, `2` or `3` (with or without `mode`, for that visit): the block's press and hand path, for you and the AI blockers.
- `link-bad-values` handles unknown values without an error.

## How to get to it (user POV)

- Open the app URL with a query string, for example `?mode=spike&pos=OH&cam=fp`.

## Driving it with court.mjs

Preconditions:

- A desktop session is running and `court doctor` ends with `HEALTHY`.

- **Drill, position, camera and hand.** Open a block drill as a left-handed middle in first person. Run `court open '?mode=block&pos=MB&cam=fp&hand=left' --fresh`. The state line shows `"screen":"play"` and `"title":"Block Drill"`. Run `court state`: `game.mode` is `block`, `game.position` is `MB`, `game.camera` is `fp`, `hud.camera` is `FIRST PERSON` and `game.hand` is `left`.
- **The link does not take the mouse.** In the same `court state` output `game.pointerLocked` is `false`. Click the court as a player would. Run `court click '#app > canvas'` and `court state`: `game.pointerLocked` is `true`.
- **Bad position.** Open a mistyped position. Run `court open '?mode=spike&pos=OHH' --fresh`. The state line shows `"screen":"play"` and `"title":"Spike Drill · Outside high ball (4)"`. Run `court state`: `game.position` is `OH`.
- **Bad drill.** Open a mistyped drill. Run `court open '?mode=spikey' --fresh`. No drill starts: the state line shows `"screen":"welcome"`, Home as a first visit sees it. Without `--fresh`, for a player who has been here before, it shows `"screen":"start"` and `"section":"home"`.
- **Bad camera, autopilot and hand.** Run `court open '?mode=spike&pos=OPP&cam=side&bot=great&hand=both' --fresh`. The state line shows `"screen":"play"` and `"title":"Spike Drill · Opposite back set (red)"`. Run `court state`: `game.camera` is `tp`, `game.autopilot` is `false` and `game.hand` is `right`, the defaults.
- **Venue.** Open a drill at the seaside. Run `court open '?mode=spike&pos=OH&venue=seaside' --fresh`. Run `court eval 'g.env.ceiling'`: `null` (open sky). Run `court state`: `saved.settings.venue` is still `hall`. Run `court shot link-venue`: a blue court by the sea. The venue's crowd is there from the first frame: `court open '?mode=spike&venue=afterhours' --fresh`, then `court eval 'g.fx.audio.crowdShare'` gives `0` (an empty gym), and `0.6` at the seaside. In Settings the Venue row shows the venue in use, and any pick there ends the link's venue, the saved one included: after `venue=seaside` with Club hall saved, the `Seaside` chip is on, and a click on `Club hall` puts the court back in the hall (`court eval 'g.venue'` gives `hall`). An unknown venue is ignored: `court open '?mode=spike&venue=moon' --fresh`, then `court eval 'g.env.ceiling'` gives `12.5`.
- **Block version (a play-test).** Open the Block Drill with a block version. Run `court open '?mode=block&pos=MB&cam=fp&bot=perfect&block=3' --fresh --manual`, then `court step 30 --until 'window.__verify.events.some(e => e.type === "contact" && e.kind === "spike")'` and `court step 0.2`. Run `court eval "import('/src/config/index.ts').then(m => m.BLOCK.press)"`: `0.6` (today's is `0.4`), and `court eval '-g.me.action.hands[0].tip.z'`: above `0.08`, the hands still over the net coming down (today's are back on your side, below `0`). `block=1` and `block=2` likewise; an unknown value such as `block=7` plays today's block.
- **Autopilot.** Open the receive drill with the autopilot on the manual clock. Run `court open '?mode=receive&pos=L&bot=perfect' --fresh --manual`. Run `court state`: `game.autopilot` is `true`. Run `court step 30 --until 'window.__verify.events.some(e => e.who === "me")'`, then `court events`: the last entry is a `contact` by `me` with `"kind": "pass"`.
- **Touch controls on a desktop.** Run `court open '?mode=spike&pos=OH&touch=1' --fresh`. Run `court state`: `game.touchControls` is `true` and `hud.message` is empty: a phone leaves out the drill's intro line (on a desktop it names the keys). Run `court shot link-touch`: the stick ring at the bottom left and the JUMP, HIT, BLOCK and PASS buttons at the bottom right.
- **Proof.** Run `court errors`. It reports `"count": 0`.

## Gotchas

- A link starts the drill without a click, so the game does not hold the mouse. `court look` fails until `court click '#app > canvas'`. Keys and mouse buttons work at once.
- `cam` and `hand` from a link apply to this page load. They reach `saved.settings` only when something else saves the settings (the `v` key, a change in Settings or Athlete). Check `game.camera` and `game.hand`, not `saved`.
- The link leaves the remembered start-screen selection (`saved.menu`) alone, and a link-started drill on a first visit leaves the tutorial offer in place (`saved.tutorial` stays `null`).
- `?tutorial=N` starts the first-run lesson at step N. The map does not cover the lesson yet (see the index).
- `bot` is test tooling that ships in the app. It proves the link parameter works, not that a human can make the contact.
- `touch=1` on a desktop session shows the touch layout, but the session has no touch screen: `court tap` and `court touch` need `court launch --touch`. See [Touch controls](./touch-controls.md).
- A drill opened without `--manual` runs on the real clock at once, at well below real speed. Add `--manual` when the recipe plays a ball.
