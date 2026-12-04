# Court Feel

A 3D volleyball feel sandbox that runs in the browser: TypeScript, Vite and three.js, client-only, no backend. Every change is judged against one principle, **true to the court**: would someone who has played on a real court recognise it? Fun but wrong is a bug ([README.md](README.md#the-principle)).

## Commands

Node 22 (`.nvmrc`), `npm ci` when `node_modules` is missing.

```bash
npm run check          # typecheck, lint, format check, unit tests. Run before every commit.
npm run trace          # for a change to the simulation, a drill or what is drawn: must print `repeatable`
npm run trace:compare  # for anything that is not a feat or a fix: must print `same play`
npm run e2e            # for a change to a drill, the autopilots, input, touch or the menus. Several minutes.
```

## What rests on you

- **A number's doc comment.** A tunable number goes in its owner's file in `src/config/`. Say what it is, when its name does not, and where it comes from: the rules, a measurement, a video, a coach, your own play. If you bend reality to make something playable, say so and say why.
- **Assist may help the player's body, never the ball**, and it is fully off at 0.
- **Effects amplify, they never replace.** They scale with the quality and power of the touch, never hide the ball, and there are no full-screen flashes.
- **Units and frame:** metres, seconds, kilograms, radians (km/h is for display only). Y is up, the net is the plane z = 0, the home team plays on +z facing -z, and facing -z the right hand is +x.

## Before changing a mechanic

The reason a mechanic works the way it does is written down: in the doc comments on its numbers in `src/config/` and on its code, in the unit tests that state its real-court facts, and in [docs/adr/](docs/adr/README.md). Read them, then check the change against the five rules of [the principle](README.md#the-principle).

When you make a call that someone would otherwise argue about again, write the reason down: in a doc comment next to the code, saying what was turned down, or as a record in `docs/adr/` when no single place in the code can hold it.
