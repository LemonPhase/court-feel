# What one step of the simulation costs

Run from the repository root:

```bash
npx vitest run --config experiments/multiplayer/tick-cost/vitest.config.ts --reporter=verbose
```

Each drill is built with `tests/headlessGame.ts` (the real simulation, the real drill, one seat
whose hands do nothing), warmed up for 20 s of play and then timed for 120 s: 14,400 steps of
1/120 s. Measured in Node 22.23 on one core of a 2.1 GHz Xeon (a shared cloud machine).

| Drill | Athletes | Mean per step | Median | 99th percentile | Worst | Times faster than real time |
|---|---|---|---|---|---|---|
| Mini Rally, as setter | 12 | 50 µs | 26 µs | 613 µs | 9.6 ms | 159 |
| Mini Rally, as outside | 12 | 46 µs | 23 µs | 589 µs | 14.4 ms | 178 |
| Receive | 7 | 16 µs | 6 µs | 60 µs | 6.8 ms | 500 |
| Spike | 3 | 10 µs | 3 µs | 22 µs | 6.5 ms | 785 |
| Serve | 4 | 6 µs | 5 µs | 24 µs | 1.4 ms | 1276 |

## What it says

- A full 6v6 rally uses about 0.6% of one core at 120 Hz. The step is not what limits any design.
- Re-playing 24 steps in one frame (a correction after a 200 ms round trip) costs about 1.2 ms on
  average. The 99th percentile step is 0.6 ms, so a bad burst of 24 could reach about 14 ms, most
  of a 60 fps frame. The slow steps are the ones that predict a ball flight afresh after a touch.
- One core could step on the order of a hundred rooms, if a server ever ran them.
- A phone will be several times slower than this machine. Even at ten times slower a rally step
  is 0.5 ms, still well inside a frame.

## What it does not say

- The cost in a browser on a phone was not measured.
- The seat's hands do nothing here, so the home side loses each rally at the player's touch.
  Rallies are short, and long rallies with many predictions may cost more per step.
- Whether the simulation's state can be saved and restored was not tried. That, not the step
  cost, is what stands between this code and any design that replays steps.
