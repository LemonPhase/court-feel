# What the clock does when everyone's touches move it

The prototype switch `?everyone=set|stop|all` (in `src/app/game.ts`, `src/fx/effects.ts` and
`src/main.ts`, marked PROTOTYPE) makes every athlete on court move the clock the way the player's
own touch does today: `set` is the set slow-mo, `stop` the hit-stop, `all` both. It stands in for
a shared session in which every human player's assisted touch slows or holds the play for the
whole room. An AI's set is one touch with no load in the hands, so the switch holds the load's
slow-down (0.15 s of play at quarter speed) straight after it.

Run from the repository root:

```bash
npx vite --port 5199 --strictPort &
node experiments/multiplayer/shared-clock/measure.mjs 600 OH
node experiments/multiplayer/shared-clock/measure.mjs 600 S
```

The real app plays the Mini Rally in headless Chromium with the `perfect` autopilot in the
player's seat, on a held clock: every frame is 1/60 s, so the numbers do not depend on how fast
the machine draws. Ten minutes of play for each row, default settings (set slow-mo on, slow-mo
assist off). The minutes include the pauses between points.

| Player's seat | Whose touches move the clock | Share of real time slowed | Slow-downs a minute | Holds a minute | Held, ms a minute | Longest stretch at full speed |
|---|---|---|---|---|---|---|
| Outside hitter | the player's (today) | 0.0% | 0.0 | 1.0 | 117 | 189 s |
| Outside hitter | everyone's sets | 9.1% | 4.4 | 1.0 | 117 | 27 s |
| Outside hitter | everyone's Perfects and stuff blocks | 0.1% | 0.1 | 4.3 | 455 | 55 s |
| Outside hitter | both | 8.3% | 4.0 | 3.5 | 353 | 26 s |
| Setter | the player's (today) | 6.6% | 2.9 | 0.0 | 0 | 48 s |
| Setter | everyone's sets | 13.2% | 5.8 | 0.0 | 0 | 23 s |
| Setter | everyone's Perfects and stuff blocks | 5.9% | 2.5 | 6.4 | 687 | 21 s |
| Setter | both | 12.6% | 5.6 | 5.5 | 595 | 21 s |

## What it says

- Sharing the clock is a small change to the code. The whole switch is about forty lines: the
  frame loop already decides how much play a frame of real time is worth, in one place.
- A shared set slow-mo is the intrusive one. With every set on both sides slowing the play, a
  tenth of all real time is slowed and a slow-down comes every 10 to 15 seconds, each about a
  second long, most of them for a touch that is not the player's.
- A shared hit-stop is cheap in time. Even with every Perfect and every stuff block on court
  holding the play, it is 4 to 6 holds a minute and half a second a minute in total.
- This is the upper bound: all twelve athletes count. A room with two or four people would see
  a share of it in proportion to how many of the sets and Perfects are theirs.

## What it does not say

- How it feels. That is what the switch is for: play the preview with `?everyone=all`.
- Anything about latency. Here every touch is known the instant it happens. The latency
  measurements are in `../latency-timing/`.
- The autopilot's touches are not a person's: an AI's Perfect rate and a person's differ.
