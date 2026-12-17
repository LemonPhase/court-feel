# Court Feel

A 3D volleyball feel sandbox that runs in the browser: TypeScript, Vite and three.js, client-only, no backend.

## Commands

Node 22 (`.nvmrc`), `npm ci` when `node_modules` is missing.

```bash
npm run check          # typecheck, lint, format check, unit tests. Run before every commit.
npm run trace          # for a change to the simulation, a drill or what is drawn: must print `repeatable`
npm run trace:compare  # for anything that is not a feat or a fix: must print `same play`
npm run e2e            # for a change to a drill, the autopilots, input, touch or the menus. Several minutes.
```

## Pull requests

**Watch the pull requests you open.** As soon as you open one, follow it without being asked, if your tool can (its CI results, reviews and comments), until it is merged or closed: fix what fails at its cause, and answer each review comment. If your tool cannot follow a pull request, say so when you hand it over, so the person knows nobody is watching it.
