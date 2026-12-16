# Install the app

Home has an `Install the app` pill beside the build label, shown only where the browser can install Court Feel as an app. In Chrome and Edge it opens the browser's own install dialog, once the browser has offered it. On an iPhone, an iPad, a Mac in Safari 17 or later and Firefox on Android it opens a note with the steps in the browser's own menus. Firefox on a computer, the installed app itself and Chrome or Edge before their offer show no pill. A production build plays offline once it has loaded.

## Sub-features

- `install-hidden` shows no pill where the browser cannot install the app, or has not offered to yet.
- `install-prompt` shows the pill once Chrome or Edge offers the install, and a press opens the browser's dialog.
- `install-steps` shows the pill on an iPhone, an iPad, a Mac in Safari and Firefox on Android; a press opens the note with the steps, and a second press, Esc or a press anywhere else puts it away.
- `install-offline` plays the production build with the network off once it has loaded, quick-start links included.

## How to get to it (user POV)

- Open the app with no parameters: Home, under the welcome or the Continue card and the three doors.
- Press `Install the app` (`.install-btn`).
- Open the installed app from its icon: it has no pill.

## Driving it with court.mjs

Preconditions:

- A desktop session is running and `court doctor` ends with `HEALTHY`.

- **Hidden in Chromium before the offer.** Run `court open --fresh`, then `court eval 'document.querySelector(".install-pick").hidden'`. It gives `true`: headless Chromium on the dev server has made no install offer.
- **The offer.** Stand in for the browser's offer: run `court eval '(() => { window.__installed = false; const e = new Event("beforeinstallprompt"); e.prompt = () => { window.__installed = true; return Promise.resolve(); }; e.userChoice = Promise.resolve({ outcome: "accepted" }); dispatchEvent(e); return document.querySelector(".install-pick").hidden; })()'`. It gives `false`. Run `court shot install-offer`: the pill `Install the app` with its download arrow, to the right of the build label.
- **The dialog.** Run `court click '.install-btn'`, then `court eval 'window.__installed'`. It gives `true`: the press called the offer's `prompt()`. Run `court eval 'document.querySelector(".install-pick").hidden'`: `true`, since an offer can be used once.
- **Proof.** Run `court errors`: `"count": 0`.

## Gotchas

- The helper drives the dev server, which has no service worker and runs Chromium only. The steps note (`install-steps`) and the offline play (`install-offline`) need a production build and another browser's user agent: build with `npx vite build`, serve `dist/` with any static server, and in Playwright open it with an iPhone device (`devices['iPhone 15 Pro landscape']`) or a Safari 17 user agent on a 1280x720 window. Press `.install-btn`: `.install-pick` gets the class `open` and `.install-tip` reads `Add Court Feel to your Home Screen` (iPhone, iPad) or `Add Court Feel to your Dock` (Mac). For offline play, wait for `navigator.serviceWorker.ready` and a cache of nine files, then `context.setOffline(true)` and reload: the start screen and its 3D court come back, and so does a link such as `?mode=serve&pos=OH`.
- `court eval` takes one expression: the stand-in's statements are wrapped in a function that is called at once.
- The `beforeinstallprompt` event in the recipe is a stand-in: real Chrome sends it only for a production build over HTTPS or localhost, with the service worker running. `Page.getInstallabilityErrors` over the DevTools protocol gives `[]` for such a build.
- An iPad asks for desktop pages and says `Macintosh`: it counts as an iPad only with a touch screen (`maxTouchPoints` above 1).
- The note opens upwards, over the doors. In a phone held sideways, scroll Home to its foot first (`scrollIntoViewIfNeeded`).
