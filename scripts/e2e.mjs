// End-to-end check: `npm run e2e` (Playwright is a dev dependency; `npx playwright install chromium` once).
// Starts a Vite dev server, drives every drill with the autopilot bots through
// the real input path, takes FP/TP screenshots of key moments, and checks:
//   - no console errors or warnings, no page errors
//   - every drill's bot makes its contacts, mostly Perfect; rallies produce points
//   - spike-drill set calls take effect (each call sets its own play); the serve drill's three serves too
//   - the Perfect-spike replay starts; touch controls drive the athlete
//   - with nobody playing for the player: the feet step onto a set and the body goes up for it (and neither at
//     their settings' 0 and off), and a player who is not back on their spot in time is put there with a dip
//   - bad quick-start links and corrupted saved settings still load and play; menus are keyboard-usable;
//     a page whose game file is missing loads again by itself;
//     a crash leaves the crash screen in control of the keyboard and mouse
//   - GPU resources (geometries, textures, shader programs) do not grow over a soak
// Frame time, draw calls and heap are reported, not asserted (software rendering here).
// SOAK sets the soak's length in simulated seconds (120) and PERF_FRAMES the frames the perf numbers are
// taken over (120); CI runs shorter ones (see .github/workflows/ci.yml).
// The simulation is stepped manually at a fixed dt, so results do not depend on machine speed.
// Wall-clock limits do depend on it: see "fresh pages on a software GPU" below before adding a page or a limit.
// Exit code 1 on any failed check. Output: scripts/out/*.png and scripts/out/report.json
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'scripts', 'out');
fs.mkdirSync(out, { recursive: true });
const PORT = Number(process.env.E2E_PORT ?? 5199);
const soakSeconds = Number(process.env.SOAK ?? 120);
const perfFrames = Number(process.env.PERF_FRAMES ?? 120);

// own process group, so stopping it also stops the vite child that npx starts
const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], { cwd: root, stdio: 'pipe', detached: true });
const stopServer = () => {
  try {
    process.kill(-server.pid, 'SIGTERM');
  } catch {
    server.kill();
  }
};
process.on('exit', stopServer);
await new Promise((res, rej) => {
  const t = setTimeout(() => rej(new Error('vite did not start')), 30000);
  server.stdout.on('data', (d) => {
    if (String(d).includes('Local')) {
      clearTimeout(t);
      res();
    }
  });
});

const browser = await chromium.launch({
  args: [
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--enable-precise-memory-info',
    '--js-flags=--expose-gc',
  ],
});

// ---- where the time goes: seconds per phase, printed at the end and kept in the report
const phaseSeconds = {};
let phaseName = 'start-up';
let phaseStart = Date.now();
const phase = (name) => {
  phaseSeconds[phaseName] = +((phaseSeconds[phaseName] ?? 0) + (Date.now() - phaseStart) / 1000).toFixed(1);
  phaseName = name;
  phaseStart = Date.now();
};

// ---- fresh pages on a software GPU
// SwiftShader draws a frame in 0.6 s on a good machine and 2 s on a slow CI runner, and WebGL does not wait
// for it: draw calls only queue work for the browser's GPU process. Two things then wait for that queue to
// empty, however long it is:
//   - a page's first drawn frame, which compiles every shader and blocks the page's main thread (and with
//     it every evaluate and all requestAnimationFrame polling) until the GPU has caught up;
//   - closing a browser context, which blocks the browser's own main thread until the GPU has drawn all it
//     was sent, by any page. Nothing that goes through the browser moves meanwhile: a new context, a
//     navigation, an answer from another page.
// So a page opened or closed right after a phase that queued frames used to spend its own time limit on
// those frames. At 2 s a frame the perf phase leaves 43 s of them and the soak 66 s (it never waits for a
// render), against limits of 30 and 60 s. The rules that keep a limit about the thing it names:
//   - a fresh page holds rendering until it is up (`newHeldPage` + `comeUp`), then draws (`startRendering`);
//   - a page that draws by itself is paced to the GPU (`paceRendering`), so it never queues more than a
//     frame or two. That is also most of the suite's speed: unpaced, some 55 s of a 4 min run went on
//     drawing queued frames nobody looked at;
//   - after a phase that queued frames (the soak renders from one long evaluate, which pacing cannot
//     reach), and before a context is closed, wait for the GPU (`gpuIdle`, `closeIdle`). Those waits sit in
//     evaluates, which have no limit of their own, under a generous one.
/** for a fresh page to load and construct the game with rendering held: 1 to 4 s here, 23 s on a single core */
const FRESH_PAGE_MS = 120000;
/** for the GPU to draw what it was sent: the default 120 s soak leaves 128 renders, over 4 min at 2 s a frame */
const GPU_MS = 600000;
/** `promise`, or an error naming `what` after `ms` (for waits that have no limit of their own) */
const within = (promise, ms, what) => {
  let timer;
  const late = new Promise((_, rej) => {
    timer = setTimeout(() => rej(new Error(`${what}: not done after ${ms / 1000} s`)), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
};
/** runs in the page before its scripts: the game holds rendering from its very first frame */
const holdRendering = () => {
  let game;
  Object.defineProperty(window, '__court', {
    configurable: true,
    get: () => game,
    set: (g) => {
      game = g;
      g.holdRender = true;
    },
  });
};
/**
 * runs in the page before its scripts: animation frames wait for the GPU, the way a display that is not
 * ready holds a real page back. Left alone, the page renders some twenty frames ahead of the software GPU,
 * and every screenshot, every `gpuIdle` and the closing of the page then waits for frames nobody looks at.
 * Here an animation frame is skipped (all of its callbacks, so they stay in step) while `ahead` frames the
 * game rendered from earlier ones are still not drawn.
 */
const paceRendering = (ahead) => {
  const raf = window.requestAnimationFrame.bind(window);
  /** one fence per frame the game rendered from an animation frame and the GPU has not drawn yet, oldest first */
  const fences = [];
  let frameTime = -1;
  let open = true;
  const gpuReady = () => {
    const gl = window.__court?.renderer.getContext();
    while (fences.length && (gl.isContextLost() || gl.getSyncParameter(fences[0], gl.SYNC_STATUS) === gl.SIGNALED)) {
      gl.deleteSync(fences.shift());
    }
    return fences.length < ahead;
  };
  window.requestAnimationFrame = (callback) =>
    raf(function run(time) {
      // one decision per animation frame: every callback of a frame gets the same timestamp
      if (time !== frameTime) {
        frameTime = time;
        open = gpuReady();
      }
      if (!open) {
        raf(run);
        return;
      }
      const renderer = window.__court?.renderer;
      const before = renderer?.info.render.frame;
      callback(time);
      if (renderer && renderer.info.render.frame !== before) {
        const gl = renderer.getContext();
        fences.push(gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0));
        gl.flush();
      }
    });
};
/** a page in its own context whose game will hold rendering; `init` runs in the page before its scripts */
const newHeldPage = async (contextOptions, init) => {
  const ctx = await browser.newContext(contextOptions);
  await ctx.addInitScript(holdRendering);
  // one frame in flight keeps the GPU busy while the page prepares the next; more only builds a queue
  await ctx.addInitScript(paceRendering, 2);
  if (init) await ctx.addInitScript(init);
  return { ctx, p: await ctx.newPage() };
};
/** load `url` and wait until `ready` holds in the page (timer polling: animation frames stall behind the GPU) */
const comeUp = async (p, url, ready) => {
  await p.goto(`http://localhost:${PORT}/${url}`, { timeout: FRESH_PAGE_MS });
  await p.waitForFunction(ready, null, { timeout: FRESH_PAGE_MS, polling: 250 });
};
/**
 * resolves once the GPU has drawn everything this page's game has sent it so far (a fence, polled).
 * With `after`, the wait is printed: in a CI log it tells how much work that phase had left queued.
 */
const gpuIdle = async (p, after) => {
  const t0 = Date.now();
  await within(
    p.evaluate(async () => {
      const gl = window.__court?.renderer.getContext();
      if (!gl || gl.isContextLost()) return;
      const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      while (!gl.isContextLost() && gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED) {
        await new Promise((r) => setTimeout(r, 100));
      }
      gl.deleteSync(fence);
    }),
    GPU_MS,
    'waiting for the GPU to draw the queued frames',
  );
  if (after) console.log(`gpu queue after ${after}: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
};
/** release a held page and wait until its first two frames (the first compiles every shader) are drawn */
const startRendering = async (p) => {
  await within(
    p.evaluate(async () => {
      window.__court.holdRender = false;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    }),
    GPU_MS,
    "waiting for a fresh page's first frames",
  );
  await gpuIdle(p);
};
/** close a page's context once its game has stopped drawing and the GPU has drawn what it sent */
const closeIdle = async (ctx, p) => {
  const hold = p.evaluate(() => {
    if (window.__court) window.__court.holdRender = true;
  });
  await within(hold, GPU_MS, 'waiting for a page to stop drawing');
  await gpuIdle(p);
  await ctx.close();
};

const { p: page } = await newHeldPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${m.type()}] ${m.text()}`);
});
page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message));
await comeUp(page, '', () => window.__court && window.__menu);
// the first frames compile the shaders before we start capturing (a fixed 6 s of frames used to follow:
// with the frames paced, the two that `startRendering` waits for are the ones that did the work)
await startRendering(page);
// render on demand only: continuous SwiftShader frames starve screenshot capture
await page.evaluate(() => {
  window.__court.holdRender = true;
});
await gpuIdle(page, 'the warm-up');
const failures = [];
/** record a failed expectation (the run continues so one report shows every failure) */
const check = (ok, what, detail) => {
  if (!ok) failures.push(detail === undefined ? what : `${what}: ${JSON.stringify(detail)}`);
  return ok;
};
const report = { modes: {}, shots: [], perf: {}, errors, failures };

const shot = async (name) => {
  await page.evaluate(() => window.__court.renderNow(1 / 60));
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await page.screenshot({ path: path.join(out, name + '.png'), timeout: 90000 });
      report.shots.push(name);
      return;
    } catch (e) {
      console.log('screenshot retry', name, String(e).slice(0, 80));
    }
  }
};
phase('screenshots');
await shot('00_menu');

// helpers inside the page
await page.evaluate(() => {
  const g = window.__court;
  g.manual = true;
  g.holdRender = true;
  window.until = (fn, max) => {
    for (let i = 0; i < max; i++) {
      g.play(1 / 60);
      if (fn()) return i;
    }
    return -1;
  };
  window.start = (mode, pos, fp, bot = 'perfect', call = 0, at = null) => {
    g.settings.firstPerson = fp;
    // every run starts from the same random state: what a run does can't depend on how long the
    // menu's autopilot ran before the test took over (machine speed) or on the drills run before it
    g.rng.reseed(2024);
    g.startMode(mode, pos, at);
    window.__menu.showStart(false);
    if (call) g.mode.selectCall?.(call);
    g.hud.setVisible(true);
    if (bot) g.enableBot(bot);
    window.log = [];
    window.offs?.forEach((f) => f());
    window.offs = [
      g.events.on('contact', (e) =>
        window.log.push({
          who: e.athlete.isUser ? 'me' : e.athlete.role + (e.athlete.side === 1 ? 'H' : 'A'),
          kind: e.kind,
          grade: e.grade,
          kmh: Math.round(e.speed * 3.6),
        }),
      ),
      g.events.on('outcome', (o) => window.log.push({ outcome: o.kind, side: o.side })),
    ];
  };
});

// ---- spike drill: TP and FP perfect spikes, impact, replay
for (const fp of [false, true]) {
  const tag = fp ? 'fp' : 'tp';
  await page
    .evaluate((fp) => {
      window.start('spike', 'OH', fp);
      window.hit = null;
      window.impact = null;
      const g = window.__court;
      g.events.on('contact', (e) => {
        if (e.athlete === g.me && !window.hit) window.hit = e.grade;
      });
      g.events.on('ballEvent', (e) => {
        if (e.kind === 'floor' && window.hit && !window.impact) window.impact = true;
      });
      window.until(() => window.hit !== null, 1200);
      if (fp) g.rig.pitch = 0.55;
      g.play(2 / 60);
      return window.hit;
    }, fp)
    .then((grade) => check(grade === 'Perfect', `spike drill (${tag}): the perfect bot's spike is Perfect`, grade));
  await shot(`10_spike_contact_${tag}`);
  await page.evaluate(() => window.__court.play(0.1));
  await shot(`11_spike_flight_${tag}`);
  await page.evaluate(() => {
    window.until(() => window.impact, 200);
    window.__court.play(0.08);
  });
  await shot(`12_spike_impact_${tag}`);
  if (!fp) {
    const replayAt = await page.evaluate(() => {
      const g = window.__court;
      const at = window.until(() => g.fx.replaying, 200);
      g.play(1.1);
      return at;
    });
    check(replayAt >= 0, 'a Perfect spike that lands starts the automatic replay');
    await shot('13_replay_hitter');
    await page.evaluate(() => window.__court.play(1.25));
    await shot('14_replay_contact');
    await page.evaluate(() => window.__court.play(2.0));
    await shot('15_replay_impact');
  }
}

// ---- V in the middle of a hit: the body that comes into view is where it would be had you watched it all along
{
  const off = await page.evaluate(() => {
    const g = window.__court;
    const body = (fp) => {
      window.start('spike', 'OH', fp);
      window.until(() => g.me.state === 'air', 1500);
      g.play(0.25);
      if (fp) g.toggleCamera();
      g.play(1 / 60);
      const { bones } = g.views.get(g.me).rig;
      return Object.values(bones).map((b) => b.getWorldPosition(g.me.pos.clone()).sub(g.me.pos));
    };
    const [seen, own] = [body(false), body(true)];
    return Math.max(...seen.map((p, i) => p.distanceTo(own[i])));
  });
  check(off < 0.15, 'spike drill: V in mid-air shows the hit you are in the middle of', off);
}

// ---- every drill with its bot (and the rally both all-AI and with the user)
phase('drills');
const runs = [
  ['spike', 'OH'],
  ['spike', 'OPP'],
  ['spike', 'MB'],
  ['spike', 'S'],
  ['spike', 'L'],
  // spike drill set calls (keys 2 and 3): go / inside 3, shoot / back quick, fast back / back 2
  ['spike', 'OH', 1],
  ['spike', 'OH', 2],
  ['spike', 'MB', 1],
  ['spike', 'MB', 2],
  ['spike', 'OPP', 1],
  ['spike', 'OPP', 2],
  // from the back row (the fourth value is the place in the rotation): the outside's pipe and bic, the opposite's D and Fast D
  ['spike', 'OH', 0, 6],
  ['spike', 'OH', 1, 6],
  ['spike', 'OPP', 0, 1],
  ['spike', 'OPP', 1, 1],
  ['block', 'MB'],
  ['receive', 'L'],
  ['setter', 'S'],
  // serve drill: the standing float, and keys 2 and 3 (jump float, jump serve)
  ['serve', 'OH'],
  ['serve', 'OH', 1],
  ['serve', 'OH', 2],
  ['free', 'OH'],
  ['rally', 'MB'],
  ['rally', 'L'],
  ['match', 'OH'],
  ['match', 'S'],
];
for (const [mode, pos, call = 0, at = null] of runs) {
  const r = await page.evaluate(
    ([mode, pos, call, at]) => {
      window.start(mode, pos, false, 'perfect', call, at);
      const g = window.__court;
      for (let i = 0; i < 60 * 30; i++) g.play(1 / 60);
      // a rally plays on (up to 4 min) until the user has played the ball and a point has ended: whether
      // the setter picks the user on the first sets, and how long the first rally lasts, are rolls of the
      // seeded dice, which any AI change re-rolls (a middle gets about 7 balls in 4 min, but the first
      // has come anywhere from 7 to 136 s in, over 20 seeds; the L run's first rally has lasted 30 s)
      const played = () => window.log.some((l) => l.who === 'me') && window.log.some((l) => l.outcome);
      for (let i = 0; (mode === 'rally' || mode === 'match') && i < 60 * 210 && !played(); i++) g.play(1 / 60);
      // the block drill plays on (up to 2 min in all) until the bot has touched three: 30 s has only one or two
      // of its blocks in it, and the odd one is Late (2 of 80 over 24 minutes)
      const blocks = () => window.log.filter((l) => l.who === 'me' && l.kind === 'block').length;
      for (let i = 0; mode === 'block' && i < 60 * 90 && blocks() < 3; i++) g.play(1 / 60);
      const mine = window.log.filter((l) => l.who === 'me');
      const grades = {};
      for (const m of mine) grades[m.kind + ':' + m.grade] = (grades[m.kind + ':' + m.grade] || 0) + 1;
      return {
        score: g.mode.score,
        reps: g.mode.reps,
        home: g.mode.scoreHome,
        away: g.mode.scoreAway,
        // the set call in effect (spike drill): proves selectCall reached the drill
        play: g.mode.play?.name ?? null,
        // the serve picked (serve drill), and how hard the user's serves were hit
        serve: mode === 'serve' ? g.mode.kind : null,
        serveKmh: Math.max(0, ...mine.filter((m) => m.kind === 'serve').map((m) => m.kmh)),
        myContacts: grades,
        outcomes: window.log.filter((l) => l.outcome).length,
        events: window.log.length,
      };
    },
    [mode, pos, call, at],
  );
  const key = `${mode}_${pos}${at ? `_at${at}` : ''}${call ? `_call${call + 1}` : ''}`;
  report.modes[key] = r;
  console.log(mode, pos + (at ? ` at ${at}` : '') + (call ? ` call${call + 1}` : ''), JSON.stringify(r));
  // what each drill's bot has to touch; the perfect bot should mostly grade Perfect
  const kind = { spike: 'spike', free: 'spike', block: 'block', receive: 'pass', setter: 'set', serve: 'serve' }[mode];
  const count = (k, grade) =>
    Object.entries(r.myContacts)
      .filter(([g]) => g.startsWith(k + ':') && (!grade || g.endsWith(':' + grade)))
      .reduce((n, [, c]) => n + c, 0);
  if (kind) {
    const all = count(kind);
    check(all >= 1, `${key}: the bot makes ${kind} contacts`, r.myContacts);
    check(count(kind, 'Perfect') * 2 >= all, `${key}: at least half of the bot's ${kind} contacts are Perfect`, r.myContacts);
  }
  if (mode === 'spike' || mode === 'block' || mode === 'receive' || mode === 'setter' || mode === 'serve')
    check(r.reps >= 1, `${key}: at least one rep completes`, r);
  // a served ball is rated by the pass it forces: clean serves at a team in serve receive score at least 1 each
  if (mode === 'serve') check(r.score >= r.reps, `${key}: the bot's serves are in and rated`, r);
  if (mode === 'rally' || mode === 'match') {
    check(r.outcomes >= 1, `${key}: the rally produces points`, r);
    check(Object.keys(r.myContacts).length >= 1, `${key}: the user's athlete plays the ball`, r);
  }
}
// a match: the player serves when their turn comes (the autopilot through the real keys), and the
// end of a set turns the hall round the court (the teams change ends) and puts it back afterwards
{
  const m = await page.evaluate(() => {
    window.start('match', 'S', false, 'perfect', 0);
    const g = window.__court;
    const bestOf = g.settings.bestOf;
    g.settings.bestOf = 3;
    // our serve first: the setter starts at 1, so the first serve is the player's
    g.mode.newMatch(1);
    const mine = () => window.log.filter((l) => l.who === 'me' && l.kind === 'serve').length;
    for (let i = 0; i < 60 * 20 && !mine(); i++) g.play(1 / 60);
    const served = mine();
    const before = g.arena.group.rotation.y;
    // their set point: the next point of theirs ends the set
    g.mode.match.away = 24;
    for (let i = 0; i < 60 * 600 && !g.mode.match.sets.length; i++) g.play(1 / 60);
    // the result stays up, then the next set is set up at the other end
    for (let i = 0; i < 60 * 10; i++) g.play(1 / 60);
    const r = {
      served,
      before,
      turned: g.arena.group.rotation.y,
      ends: g.mode.ends,
      sets: g.mode.match.sets.length,
      turns: [g.mode.rotation(1).turns, g.mode.rotation(-1).turns],
    };
    g.settings.bestOf = bestOf;
    // any other drill finds the hall the way it was built
    window.start('spike', 'OH', false, 'perfect', 0);
    return { ...r, after: g.arena.group.rotation.y };
  });
  report.modes.match_set = m;
  console.log('match set', JSON.stringify(m));
  check(m.served >= 1, 'match: the player serves when their turn comes', m);
  check(m.sets === 1 && m.ends === -1, 'match: a set ends and the teams change ends', m);
  check(m.before === 0 && Math.abs(m.turned - Math.PI) < 1e-6, 'match: the hall is turned half a turn round the court', m);
  check(m.after === 0, 'match: the next drill finds the hall as it was built', m);
}
// a match's end: the banner has its moment, then the game stops under the end screen, which says who won and
// shows the player's own numbers. PLAY AGAIN (a real click) and N (a real key) each start another from 0 : 0
{
  /** plays a one-set match to its last point (theirs, from set point) and on until the end screen is up */
  const playOut = () =>
    page.evaluate(() => {
      const g = window.__court;
      const m = g.mode.match;
      // their set point with two clear: the next point of theirs ends the match
      m.home = Math.min(m.home, 20);
      m.away = 24;
      for (let i = 0; i < 60 * 600 && m.over === null; i++) g.play(1 / 60);
      const upAtOnce = g.paused;
      const overAt = g.simTime;
      for (let i = 0; i < 60 * 20 && !g.paused; i++) g.play(1 / 60);
      const shown = (e) => getComputedStyle(e).display !== 'none';
      const text = (sel) => [...document.querySelectorAll(sel)].filter(shown).map((e) => e.textContent);
      const stats = g.mode.stats;
      const graded = Object.values(stats.timing).reduce((n, c) => n + Object.values(c).reduce((a, b) => a + b, 0), 0);
      return {
        over: m.over,
        last: m.sets[m.sets.length - 1],
        upAtOnce,
        waitedS: g.simTime - overAt,
        paused: g.paused,
        up: window.__menu.pauseVisible,
        name: document.querySelector('.pause').getAttribute('aria-label'),
        title: text('.pause .pause-t')[0],
        score: text('.pause .end-score')[0],
        // (a button's own words: the gold one carries its key cap too)
        buttons: [...document.querySelectorAll('.pause-main button')]
          .filter(shown)
          .map((b) => [...b.childNodes].map((n) => (n.nodeType === Node.TEXT_NODE ? n.textContent : '')).join('')),
        who: text('.pause-side .end-who')[0],
        tiles: text('.pause-side .end-tile > .eyebrow'),
        timing: text('.pause-side .end-timing > .eyebrow')[0],
        legend: text('.pause-side .end-legend li'),
        graded,
        banner: document.querySelector('.hud-banner').classList.contains('show'),
      };
    });
  /** the match being played after a press on the end screen */
  const after = () =>
    page.evaluate(() => {
      const g = window.__court;
      g.play(1 / 60);
      const m = g.mode.match;
      const graded = Object.values(g.mode.stats.timing).reduce((n, c) => n + Object.values(c).reduce((a, b) => a + b, 0), 0);
      return { paused: g.paused, up: window.__menu.pauseVisible, over: m.over, points: m.home + m.away, sets: m.sets.length, graded };
    });
  // The end screen gives the mouse back (`exitLock`), and the browser lets it go a moment later. A press in
  // between finds it still held, so it asks for nothing, and the release then lands on the new match and
  // pauses it, and every drill after this one with it. A person cannot press that soon; the test waits too.
  const released = () => page.waitForFunction(() => !document.pointerLockElement);
  const bestOf = await page.evaluate(() => {
    const g = window.__court;
    const was = g.settings.bestOf;
    g.settings.bestOf = 1;
    window.start('match', 'OH', false, 'perfect', 0);
    g.mode.newMatch(1);
    // a few rallies first: there are numbers of theirs to show
    for (let i = 0; i < 60 * 45; i++) g.play(1 / 60);
    return was;
  });
  const end = await playOut();
  report.modes.match_end = end;
  console.log('match end', JSON.stringify(end));
  check(end.over === -1 && !end.upAtOnce, 'match end: the last point is played out before anything stops', end);
  check(end.paused && end.up && end.name === 'Match over', 'match end: the game stops and the end screen comes up', end);
  check(Math.abs(end.waitedS - 3) < 0.1, 'match end: the end screen comes up three seconds after the last point', end);
  check(
    end.title === 'THEY WIN' && end.score === `${end.last.home} : ${end.last.away}`,
    'match end: it says who won, and the points of the one set',
    end,
  );
  check(
    end.buttons.join() === 'PLAY AGAIN,Change position,Quit to menu',
    'match end: PLAY AGAIN, Change position and Quit to menu are its buttons',
    end,
  );
  check(
    end.who === 'Your match · Outside Hitter' && end.tiles.join() === 'Attack,Pass,Serve,Block',
    "match end: an outside hitter's numbers are the attack, the pass, the serve and the block",
    end,
  );
  check(
    end.graded >= 1 && end.timing === `Your timing · ${end.graded} ${end.graded === 1 ? 'touch' : 'touches'}`,
    "match end: the timing bar counts the player's graded touches",
    end,
  );
  check(
    end.legend.length === 5 && ['Perfect', 'Good', 'Early', 'Late', 'Miss'].every((w, i) => end.legend[i].startsWith(w)),
    'match end: every grade of the timing bar is named in words, with its count',
    end,
  );
  check(!end.banner, 'match end: the banner is not left up under the end screen', end);
  await released();
  await page.click('.pause .play-btn');
  const again = await after();
  check(
    !again.paused && !again.up && again.over === null && again.points === 0 && again.sets === 0 && again.graded === 0,
    'match end: PLAY AGAIN starts a new match from 0 : 0, with nothing counted',
    again,
  );
  const second = await playOut();
  check(second.paused && second.name === 'Match over', 'match end: the next match ends on the end screen too', second);
  await released();
  await page.keyboard.press('n');
  const byKey = await after();
  check(
    !byKey.paused && !byKey.up && byKey.over === null && byKey.points === 0,
    'match end: N on the end screen starts a new match',
    byKey,
  );
  // every drill after this one plays on from here: a release of the mouse landing late must not leave it paused
  await page.waitForTimeout(300);
  const settled = await page.evaluate(() => ({ paused: window.__court.paused, locked: !!document.pointerLockElement }));
  check(!settled.paused, 'match end: once the mouse has settled after N, the new match is still in play', settled);
  await page.evaluate((bestOf) => {
    window.__court.settings.bestOf = bestOf;
    window.start('spike', 'OH', false, 'perfect', 0);
  }, bestOf);
}
// the three set calls of a position set three different plays
for (const pos of ['OH', 'MB', 'OPP']) {
  const plays = [report.modes[`spike_${pos}`], report.modes[`spike_${pos}_call2`], report.modes[`spike_${pos}_call3`]].map((m) => m?.play);
  check(new Set(plays).size === 3 && plays.every(Boolean), `spike drill ${pos}: calls 1 / 2 / 3 set different plays`, plays);
}

// keys 1 / 2 / 3 pick three different serves, each hit harder than the one before
{
  const serves = [report.modes.serve_OH, report.modes.serve_OH_call2, report.modes.serve_OH_call3];
  check(
    serves.map((m) => m?.serve).join() === 'float,jumpFloat,jump',
    'serve drill: keys 1 / 2 / 3 pick the float, the jump float and the jump serve',
    serves.map((m) => m?.serve),
  );
  check(
    serves[0]?.serveKmh < serves[1]?.serveKmh && serves[1]?.serveKmh < serves[2]?.serveKmh,
    'serve drill: the jump float is faster than the float, and the jump serve faster than both',
    serves.map((m) => m?.serveKmh),
  );
}

// ---- the spike autopilot as a hitter in the Mini Rally: it hits most of the sets it gets, as it does in the
// Spike Drill. A set there comes off a pass, so the hitter has to have gone to the start of its approach on
// the pass; one still on its serve-receive spot is 6 m off the net when the set is up, and swings late.
phase('rallySpikes');
{
  const r = await page.evaluate(() => {
    window.start('rally', 'OH', false, 'perfect', 0);
    const g = window.__court;
    for (let i = 0; i < 60 * 150; i++) g.play(1 / 60);
    const spikes = window.log.filter((l) => l.who === 'me' && l.kind === 'spike');
    return {
      spikes: spikes.length,
      missed: spikes.filter((l) => l.grade === 'Miss').length,
      home: g.mode.scoreHome,
      away: g.mode.scoreAway,
    };
  });
  report.rallySpikes = r;
  console.log('rally OH spikes', JSON.stringify(r));
  check(r.spikes >= 4, 'mini rally OH: the perfect bot is set at least 4 times in 150 s', r);
  check(r.missed * 2 < r.spikes, 'mini rally OH: the perfect bot hits most of the sets it gets (fewer than half are a Miss)', r);
}

// ---- what the game does for a person and not for an autopilot: the last steps onto a set, the jump set, the walk back
// An autopilot says where its feet go outright, so none of this runs in a drill it plays. Here nobody
// plays for the player: no autopilot, and real keys where there are any. These are the facts that hold
// whatever the code looks like; that a refactor leaves them exactly as they were is the trace's to say
// (the runs with a person's keys in scripts/trace.mjs).
phase('keys');
{
  // The Setter Drill with the hands off everything, for half a minute. Every pass, as it comes down to the
  // hands: how far it was from them as they stood when it left the passer (`from`, m), how far it is
  // from them now (`at`, m), and whether the body is in the air. `moved`: the furthest the feet got
  // from where they started (m). `offFloor`: frames the body was off the floor.
  const handsOff = (settings) =>
    page.evaluate((settings) => {
      const g = window.__court;
      const kept = { ...g.settings };
      Object.assign(g.settings, { replays: false }, settings);
      window.start('setter', 'S', false, null);
      const me = g.me;
      const start = { x: me.pos.x, z: me.pos.z };
      const passes = [];
      let stood = null;
      let down = false;
      let moved = 0;
      let offFloor = 0;
      // where the hands are: a little in front of the feet (HANDS_FWD, HANDS_UP in src/game/setJump.ts)
      const hands = (feet) => ({ x: feet.x - Math.sin(me.yaw) * 0.14, z: feet.z - Math.cos(me.yaw) * 0.14 });
      for (let f = 0; f < 30 * 60; f++) {
        g.play(1 / 60);
        const b = g.ball.state;
        if (me.state !== 'ground') offFloor++;
        moved = Math.max(moved, Math.hypot(me.pos.x - start.x, me.pos.z - start.z));
        if (!g.mode.userSetsNext()) {
          stood = null;
          down = false;
          continue;
        }
        stood ??= hands(me.pos);
        if (down || b.v.y >= 0 || b.p.y > me.pos.y + me.height + 0.17) continue;
        down = true;
        const now = hands(me.pos);
        passes.push({
          from: +Math.hypot(b.p.x - stood.x, b.p.z - stood.z).toFixed(3),
          at: +Math.hypot(b.p.x - now.x, b.p.z - now.z).toFixed(3),
          air: me.state === 'air',
        });
      }
      Object.assign(g.settings, kept);
      return { passes, moved: +moved.toFixed(4), offFloor };
    }, settings);

  // Set aim assist at 1 reaches ASSIST.setStep.radius (1.2 m) from the spot: a pass that comes down within
  // 0.9 m of the hands is well inside it, and the feet stop within ASSIST.setStep.stop (3 cm) of the spot
  const full = await handsOff({ setAimAssist: 1, autoJumpSet: false });
  const near = full.passes.filter((p) => p.from < 0.9);
  check(near.length >= 3, 'setter, hands off: passes come down within 0.9 m of the setter', full);
  check(
    near.every((p) => p.at < 0.1),
    'setter, hands off, Set aim assist 1: the feet step onto every pass within 0.9 m, and the hands are under it when it arrives',
    full,
  );
  check(full.offFloor === 0, 'setter, hands off, Auto jump set off: the body stays on the floor', full);
  const none = await handsOff({ setAimAssist: 0, autoJumpSet: false });
  check(none.passes.length >= 3 && none.moved === 0, 'setter, hands off, Set aim assist 0: nothing moves the body', none);
  const jumps = await handsOff({ setAimAssist: 1, autoJumpSet: true });
  check(
    jumps.passes.filter((p) => p.air && p.at < 0.1).length >= 2,
    'setter, hands off, Auto jump set on: the body goes up for a pass in system, and the hands are under it in the air',
    jumps,
  );

  // The walk back between reps. The player runs off their spot and lets go, and from the moment they
  // are walked back keeps jumping (a body off the floor is not jogged), so the walk back cannot arrive.
  // `stick`: they also take the stick for a moment, which makes the walk back theirs. The first walk back:
  // how long it lasted (`frames`), how often the screen dipped in it, the longest way the body went in
  // one frame (m: a placement is a jump of metres) and how far from where the drill first put them it
  // ended (`fromSpot`, m).
  const walkBack = (mode, pos, stick) =>
    page.evaluate(
      ([mode, pos, stick]) => {
        const g = window.__court;
        const kept = g.settings.replays;
        g.settings.replays = false;
        window.start(mode, pos, false, null);
        let dips = 0;
        const dip = g.hud.dip;
        g.hud.dip = function (...args) {
          dips++;
          return dip.apply(this, args);
        };
        const key = (code, on) => (on ? g.input.down(code) : g.input.up(code));
        const spot = { x: g.me.pos.x, z: g.me.pos.z };
        const walks = [];
        let walk = null;
        for (let f = 0; f < 60 * 60 && !walks.length; f++) {
          key('KeyW', f >= 30 && f < 90);
          key('ShiftLeft', f >= 30 && f < 90);
          key('Space', g.userReturning && f % 4 < 2);
          key('KeyA', stick && !!walk && walk.frames >= 20 && walk.frames < 30);
          const me = g.me;
          const before = { x: me.pos.x, z: me.pos.z };
          const dipsBefore = dips;
          const walking = g.userReturning;
          g.play(1 / 60);
          if (!walking && !g.userReturning) continue;
          walk ??= { frames: 0, dips: 0, longest: 0 };
          walk.frames++;
          walk.dips += dips - dipsBefore;
          walk.longest = +Math.max(walk.longest, Math.hypot(me.pos.x - before.x, me.pos.z - before.z)).toFixed(3);
          if (g.userReturning) continue;
          walk.fromSpot = +Math.hypot(me.pos.x - spot.x, me.pos.z - spot.z).toFixed(3);
          walks.push(walk);
          walk = null;
        }
        for (const code of ['KeyW', 'ShiftLeft', 'Space', 'KeyA']) key(code, false);
        delete g.hud.dip;
        g.settings.replays = kept;
        return walks;
      },
      [mode, pos, stick],
    );
  const late = await walkBack('spike', 'OH', false);
  check(
    late.length >= 1 && late[0].dips === 1 && late[0].longest > 1 && late[0].fromSpot < 0.05,
    'spike drill: a player who is not back in time is put on their spot, and the screen dips once',
    late,
  );
  const theirs = await walkBack('spike', 'OH', true);
  check(
    theirs.length >= 1 && theirs.every((w) => w.dips === 0 && w.longest < 0.5),
    'spike drill: a player who takes the stick during the walk back is never put anywhere, and the screen does not dip',
    theirs,
  );
  check(
    late.length >= 1 && theirs.length >= 1 && theirs[0].frames > late[0].frames,
    'spike drill: the game waits longer for a player who took the stick than for one who did not',
    { late, theirs },
  );
  const rally = await walkBack('rally', 'L', false);
  check(
    late.length >= 1 && rally.length >= 1 && rally[0].dips === 1 && rally[0].frames < late[0].frames,
    'mini rally: a libero who is not back is put on their spot sooner than a drill would, and the screen dips',
    { rally, late },
  );
}

// ---- block FP + rally screenshots
phase('screenshots');
await page.evaluate(() => {
  window.start('block', 'MB', true);
  const g = window.__court;
  window.blk = null;
  g.events.on('contact', (e) => {
    if (e.athlete === g.me && !window.blk) window.blk = e.grade;
  });
  window.until(() => window.blk !== null, 1500);
  g.play(1 / 60);
});
await shot('20_block_fp');
await page.evaluate(() => {
  window.start('rally', 'OH', false, null);
  const g = window.__court;
  g.play(5);
  g.rig.setMode('cine');
  g.rig.cinePos.set(9, 7, 9);
  g.rig.cineTarget.set(0, 1, 0);
  g.rig.cineFov = 55;
  g.play(0.2);
});
await shot('21_rally_wide');

// ---- performance: real rendering frames (SwiftShader: CPU-side numbers only)
phase('perf');
const perf = await page.evaluate(async (frames) => {
  const g = window.__court;
  window.start('rally', 'MB', false, null);
  g.autoUser = false;
  g.play(3);
  g.holdRender = false;
  g.manual = false;
  const samples = [];
  const t0 = performance.now();
  await new Promise((res) => {
    let n = 0;
    const f = () => {
      n++;
      samples.push(g.frameMs);
      if (n < frames) requestAnimationFrame(f);
      else res();
    };
    requestAnimationFrame(f);
  });
  const wall = performance.now() - t0;
  g.holdRender = true;
  g.manual = true;
  const info = g.renderer.info;
  samples.sort((a, b) => a - b);
  return {
    cpuFrameMsMedian: samples[Math.floor(samples.length / 2)],
    cpuFrameMsP95: samples[Math.floor(samples.length * 0.95)],
    frames,
    swiftshaderWallMsPerFrame: wall / frames,
    drawCalls: info.render.calls,
    triangles: info.render.triangles,
    geometries: info.memory.geometries,
    textures: info.memory.textures,
  };
}, perfFrames);
report.perf.frame = perf;
console.log('perf', JSON.stringify(perf));
// the frames still queued behind the last one measured: the touch page below must not wait for them
await gpuIdle(page, 'the perf frames');

// ---- touch controls: a phone-sized touch context drives the stick, JUMP and HIT with real touch events
phase('touch');
{
  const { ctx: tctx, p: tp } = await newHeldPage({
    viewport: { width: 844, height: 390 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  tp.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') errors.push(`[touch ${m.type()}] ${m.text()}`);
  });
  tp.on('pageerror', (e) => errors.push('[touch pageerror] ' + e.message));
  const cdp = await tctx.newCDPSession(tp);
  const pts = new Map();
  const touch = async (type, id, x, y) => {
    if (type === 'touchEnd') {
      const p = pts.get(id);
      pts.delete(id);
      return cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [{ x: p.x, y: p.y, id }] });
    }
    pts.set(id, { x, y });
    return cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...pts.entries()].map(([id, p]) => ({ x: p.x, y: p.y, id })) });
  };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await comeUp(tp, '?mode=spike&pos=OH&touch=1', () => window.__court && window.__touch?.enabled);
  // from here the page draws by itself, as on a phone: the touches below go through its real frame loop
  // (its first two frames are drawn when this returns, which is what a fixed 2.5 s wait here stood in for)
  await startRendering(tp);
  const tshot = async (name) => {
    await tp.evaluate(() => {
      window.__court.holdRender = true;
      window.__court.renderNow(1 / 60);
    });
    // the capture's limit is for capturing, not for the frames the free-running loop had queued
    await gpuIdle(tp);
    await tp.screenshot({ path: path.join(out, name + '.png'), timeout: 90000 });
    report.shots.push(name);
    await tp.evaluate(() => (window.__court.holdRender = false));
  };
  await tshot('20_touch_layout');
  const snap = () =>
    tp.evaluate(() => {
      const g = window.__court;
      return {
        state: g.me.state,
        sprint: g.me.cmd.sprint,
        stick: g.input.stick.active,
        held: [...g.input.held],
        action: g.me.action?.kind ?? null,
        yaw: g.rig.yaw,
        panel: !!document.querySelector('.route-panel.open'),
      };
    });
  const btn = (sel) =>
    tp.evaluate((s) => {
      const r = document.querySelector(s).getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }, sel);
  // the software renderer runs the sim slower than real time: wait for each state rather than a fixed time
  // (a step needs a frame or a few, and a slow runner takes seconds to draw one: the limit is there for a
  // state that never comes, and how long each step took is printed)
  const stepMs = [];
  const untilSnap = async (pred, ms = 30000) => {
    const t0 = Date.now();
    let s = await snap();
    while (!pred(s) && Date.now() - t0 < ms) {
      await wait(50);
      s = await snap();
    }
    stepMs.push(Date.now() - t0);
    return s;
  };
  const t = { ok: true, steps: {} };
  await touch('touchStart', 1, 160, 300);
  await touch('touchMove', 1, 160, 300 - 90);
  t.steps.run = await untilSnap((s) => s.sprint && s.stick);
  const j = await btn('.t-jump');
  await touch('touchStart', 2, j.x, j.y);
  t.steps.load = await untilSnap((s) => s.state === 'load');
  await touch('touchEnd', 2);
  t.steps.air = await untilSnap((s) => s.state === 'air');
  await touch('touchStart', 3, 560, 140);
  await touch('touchMove', 3, 640, 150);
  t.steps.windup = await untilSnap((s) => s.action === 'windup' && s.yaw !== 0);
  await tshot('21_touch_windup');
  await touch('touchEnd', 3);
  t.steps.swing = await untilSnap((s) => s.action === 'swing');
  await touch('touchEnd', 1);
  const s = t.steps;
  t.ok =
    s.run.sprint &&
    s.run.stick &&
    s.load.state === 'load' &&
    s.load.held.includes('Space') &&
    s.air.state === 'air' &&
    !s.air.held.includes('Space') &&
    s.windup.action === 'windup' &&
    s.windup.yaw !== 0 &&
    s.swing.action === 'swing' &&
    !s.swing.held.includes('Mouse0');
  report.touch = t;
  console.log('touch', t.ok ? 'ok' : 'FAILED', JSON.stringify(s));
  console.log('touch step ms', JSON.stringify(stepMs));
  check(t.ok, 'touch controls drive run, load, jump, wind-up and swing', s);
  // the route panel is a pop-up: a touch off it closes it, and the same touch still does its job
  await untilSnap((s) => s.state === 'ground');
  const chip = await btn('.touch [data-btn="play"]');
  await touch('touchStart', 1, chip.x, chip.y);
  await touch('touchEnd', 1);
  const opened = await untilSnap((s) => s.panel);
  await touch('touchStart', 2, j.x, j.y);
  const pressed = await untilSnap((s) => !s.panel && s.state === 'load');
  await touch('touchEnd', 2);
  report.touchPanel = { opened, pressed };
  check(opened.panel && !pressed.panel && pressed.state === 'load', 'JUMP closes the open route panel and still jumps', report.touchPanel);
  // and so is the setter's play wheel: the touch that closes it calls no play. The clock is stepped by hand here:
  // PLAY opens nothing once the pass is up, and a slow runner could be that late
  const wheelAfter = (seconds) =>
    tp.evaluate((sec) => {
      const g = window.__court;
      g.play(sec);
      return { open: g.wheelOpen, state: g.me.state, calls: g.hud.callView?.items.map((i) => i.call).join() };
    }, seconds);
  await tp.evaluate(() => {
    const g = window.__court;
    g.manual = true;
    g.holdRender = true;
    g.startMode('setter', 'S');
  });
  await wheelAfter(0.4);
  const playChip = await btn('.touch [data-btn="play"]');
  await touch('touchStart', 1, playChip.x, playChip.y);
  await touch('touchEnd', 1);
  const wheelUp = await wheelAfter(0.05);
  const j2 = await btn('.t-jump');
  await touch('touchStart', 2, j2.x, j2.y);
  const wheelDown = await wheelAfter(0.1);
  await touch('touchEnd', 2);
  report.touchWheel = { wheelUp, wheelDown };
  check(
    wheelUp.open && !wheelDown.open && wheelDown.state === 'load' && !!wheelUp.calls && wheelUp.calls === wheelDown.calls,
    'JUMP closes the open play wheel, calls no play and still jumps',
    report.touchWheel,
  );
  await closeIdle(tctx, tp);
}

// ---- soak: memory and GPU resources must not grow
phase('soak');
// The soak renders to make three.js build and free resources, not to be looked at, and what gets built does
// not depend on the size of the picture: a small one costs the software GPU a fraction of the time.
// Nothing on this page is captured after this.
await page.setViewportSize({ width: 320, height: 180 });
await page.waitForFunction(() => window.__court.renderer.domElement.clientWidth === 320, null, { timeout: FRESH_PAGE_MS, polling: 100 });
const soak = await page.evaluate(async (secs) => {
  const g = window.__court;
  const mem = () => (performance.memory ? performance.memory.usedJSHeapSize / 1048576 : 0);
  const sample = () => ({
    heapMB: +mem().toFixed(1),
    geometries: g.renderer.info.memory.geometries,
    textures: g.renderer.info.memory.textures,
    programs: g.renderer.info.programs?.length ?? 0,
  });
  const modes = ['rally', 'spike', 'block', 'receive', 'setter', 'serve', 'free'];
  // warm up: every mode once (first-use shaders and pools), then measure from the rally
  for (const m of modes) {
    window.start(m, 'OH', false, 'good');
    g.play(2);
    g.renderNow(1 / 60);
  }
  window.start('rally', 'OH', false, null);
  g.play(2);
  g.renderNow(1 / 60);
  // What is built once and kept only counts once it has been drawn, and some of it stays hidden until its
  // moment (the aim ring until the athlete first winds up). Draw all of it once before the first sample:
  // otherwise its first appearance counts as growth, and when that falls depends on how the rally went.
  const shown = [];
  g.scene.traverse((o) => {
    shown.push([o, o.visible, o.frustumCulled]);
    o.visible = true;
    o.frustumCulled = false;
  });
  g.post.render();
  for (const [o, visible, frustumCulled] of shown) Object.assign(o, { visible, frustumCulled });
  const before = sample();
  let t = 0;
  let k = 0;
  while (t < secs) {
    // cycle modes to catch leaks in setup/teardown, render now and then
    if (t % 20 < 1 / 60) {
      window.start(modes[k++ % modes.length], ['OH', 'MB', 'L', 'S', 'OPP'][k % 5], k % 2 === 0, 'good');
    }
    g.play(1);
    g.renderNow(1 / 60);
    t += 1;
  }
  window.start('rally', 'OH', false, null);
  g.play(2);
  g.renderNow(1 / 60);
  if (window.gc) window.gc();
  await new Promise((r) => setTimeout(r, 500));
  const after = sample();
  return { simulatedSeconds: secs, before, after };
}, soakSeconds);
report.perf.soak = soak;
console.log('soak', JSON.stringify(soak));
// the soak's renders are only queued when it returns (it never waits for a frame): let the GPU draw them
// before the probes open and close their contexts
await gpuIdle(page, 'the soak');
for (const k of ['geometries', 'textures', 'programs']) {
  check(soak.after[k] <= soak.before[k], `soak: ${k} do not grow across mode switches`, { before: soak.before[k], after: soak.after[k] });
}

// ---- robustness: what players actually do (share links, old saved settings, keyboard-only menus)
phase('probes');
{
  // These probes check loading, settings and keys, not drawing, so rendering stays held: a fresh page's
  // first frame compiles every shader at once, which on a CI runner's software GPU blocks the page's main
  // thread (and every evaluate) for more than 30 s.
  const probe = async (label, url, init) => {
    const { ctx, p } = await newHeldPage({ viewport: { width: 1280, height: 720 } }, init);
    const errs = [];
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') errs.push('console: ' + m.text());
    });
    try {
      // ready, or on the crash screen (which never sets __menu)
      await comeUp(p, url, () => (window.__court && window.__menu) || document.querySelector('.crash'));
      // building the game queued GPU work too (the environment map): done with it before the probe's own waits
      await gpuIdle(p);
      // rendering is held, so the loop never ticks: step the simulation and the drill for a second by hand
      // (no drawing), so an error in the game loop fails the probe instead of hiding behind the hold
      await p.evaluate(() => {
        if (window.__court && !document.querySelector('.crash')) window.__court.play(1);
      });
      const st = await p.evaluate(() => ({
        mode: window.__court?.mode ? window.__court.modeId : null,
        pos: window.__court?.position,
        inMenu: window.__court?.inMenu,
        fov: window.__court?.settings.fov,
        crash: !!document.querySelector('.crash'),
      }));
      check(errs.length === 0 && !st.crash, `${label}: loads and plays a second without errors`, { errs, st });
      return { p, ctx, st, close: () => closeIdle(ctx, p) };
    } catch (e) {
      // record it and carry on, so the report still lists every other check
      check(false, `${label}: the page comes up`, { error: String(e).split('\n')[0], errs });
      // a page that never came up may never answer either: close it without asking it anything
      return { p, ctx, st: {}, close: () => ctx.close() };
    }
  };
  let r = await probe('mistyped position in a link', '?mode=spike&pos=OHH');
  check(r.st.mode === 'spike' && r.st.pos === 'OH' && !r.st.inMenu, 'a mistyped position falls back to OH and starts the drill', r.st);
  await r.close();
  r = await probe('unknown mode in a link', '?mode=spikey');
  check(r.st.inMenu, 'an unknown mode opens the menu', r.st);
  await r.close();
  r = await probe('corrupted saved settings', '', () =>
    localStorage.setItem('courtfeel.settings.v1', JSON.stringify({ fov: 'wide', volume: null })),
  );
  check(typeof r.st.fov === 'number', 'a stored setting of the wrong type falls back to its default', r.st);
  await r.close();
  // the update's notes are on Home on every visit, the first one too
  r = await probe("What's new on Home", '');
  const news = await r.p.evaluate(() => {
    const pill = document.querySelector('.home-news');
    const inSight = pill.checkVisibility();
    pill.click();
    return { inSight, sheet: document.querySelector('.sheet').dataset.sheet, releases: document.querySelectorAll('.news-rel').length };
  });
  check(news.inSight && news.sheet === 'news' && news.releases > 1, "Home's What's new opens the notes of every release", news);
  await r.close();
  // keyboard: game keys are left to the browser in the menu, captured in play
  r = await probe('keyboard', '');
  const keys = await r.p.evaluate(() => {
    const send = (code) => {
      const e = new KeyboardEvent('keydown', { code, key: code, bubbles: true, cancelable: true });
      window.dispatchEvent(e);
      window.dispatchEvent(new KeyboardEvent('keyup', { code, key: code, bubbles: true }));
      return e.defaultPrevented;
    };
    const inMenu = { tab: send('Tab'), space: send('Space') };
    const g = window.__court;
    g.startMode('spike', 'OH');
    window.__menu.showStart(false);
    const inGame = { tab: send('Tab'), space: send('Space') };
    return { inMenu, inGame };
  });
  check(!keys.inMenu.tab && !keys.inMenu.space, 'menus: Tab and Space keep their browser meaning', keys);
  check(keys.inGame.tab && keys.inGame.space, 'in play: Tab and Space are captured by the game', keys);
  await r.close();
  // the menus: a first visit is offered the lesson; past it, Train lists the drills and Enter plays the one picked
  r = await probe('menu', '');
  try {
    const m = {};
    m.welcome = await r.p.locator('.welcome').isVisible();
    await r.p.click('.welcome .ghost-btn');
    m.view = await r.p.evaluate(() => document.querySelector('.menu').dataset.view);
    await r.p.click('.row:has-text("Block Drill")');
    await r.p.click('.pos-chip[aria-label="Middle Blocker"]');
    m.keys = await r.p.locator('.view.on .keys.only-kb .key-cap').allTextContents();
    // Enter plays even when the last click left the focus on the nav
    await r.p.click('.nav-btn[aria-label=Train]');
    await r.p.keyboard.press('Enter');
    Object.assign(
      m,
      await r.p.evaluate(() => ({ mode: window.__court.modeId, pos: window.__court.position, inMenu: window.__court.inMenu })),
    );
    check(m.welcome && m.view === 'train', 'menu: a first visit is offered the lesson, and Skip lands on the drills', m);
    check(
      m.keys.includes('Right mouse') && !m.keys.includes('Left mouse'),
      "menu: a drill lists its own keys (the Block Drill's, not the spike's)",
      m,
    );
    check(m.mode === 'block' && m.pos === 'MB' && !m.inMenu, 'menu: Enter plays the drill and position picked', m);
    // paused: the dialog names the drill and its keys; Settings opens over it and Esc closes only the sheet
    const pz = await r.p.evaluate(() => {
      window.__court.paused = true;
      window.__menu.showPause(true);
      const sub = document.querySelector('.pause-s').textContent;
      const caps = [...document.querySelectorAll('.pause-side .keys.only-kb .key-cap')].map((e) => e.textContent);
      window.__menu.openSettings();
      const open = window.__menu.settingsVisible;
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
      return { sub, caps, open, closed: !window.__menu.settingsVisible, paused: window.__menu.pauseVisible };
    });
    check(
      pz.sub.includes('Block Drill') && pz.sub.includes('Middle Blocker') && pz.caps.includes('Right mouse'),
      'pause: names the drill, the position and its keys',
      pz,
    );
    check(pz.open && pz.closed && pz.paused, 'pause: Esc closes the settings and leaves the pause menu', pz);
  } catch (e) {
    check(false, 'menu: the probe runs', { error: String(e).split('\n')[0] });
  }
  await r.close();
  // the menus on a phone and in the window widths where the top bar is tightest: no panel is squeezed shorter
  // than its text, nothing runs off the side, and the settings' reset is in reach (a phone held upright and
  // sideways; desktop-height windows in each step of the top bar's pills giving up their words)
  for (const [w, h, phone] of [
    [390, 844, true],
    [844, 390, true],
    [860, 720, false],
    [900, 720, false],
    [960, 720, false],
    [1010, 720, false],
  ]) {
    const { ctx, p } = await newHeldPage(
      phone ? { viewport: { width: w, height: h }, hasTouch: true, isMobile: true } : { viewport: { width: w, height: h } },
    );
    let up = false;
    try {
      await comeUp(p, '', () => window.__court && window.__menu);
      up = true;
      await gpuIdle(p);
      if (phone) await p.tap('.welcome .ghost-btn');
      else await p.click('.welcome .ghost-btn');
      const bad = await p.evaluate(() => {
        const out = [];
        const look = (label, root) => {
          for (const e of root.querySelectorAll(
            '.panel, .row, .set-group, .set-row, .set-text, .pos-card, .body-set, .sheet-head, .topbar',
          )) {
            if (e.offsetParent === null) continue;
            const r = e.getBoundingClientRect();
            // a box that scrolls holds its content by scrolling; one inside a sideways strip may sit past the edge
            const scrolls = getComputedStyle(e).overflowY !== 'visible';
            const inStrip = !!e.closest('.rows') && getComputedStyle(e.closest('.rows')).overflowX !== 'visible';
            if (!scrolls && (e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1))
              out.push(`${label}: ${e.className} spills`);
            if (!inStrip && (r.right > innerWidth + 1 || r.left < -1)) out.push(`${label}: ${e.className} is off the side`);
          }
          // side by side, the list and its panel scroll on their own: the page behind them does not
          for (const v of root.querySelectorAll('.view-split.on, .settings-body')) {
            if (getComputedStyle(v).flexDirection === 'row' && v.scrollHeight > v.clientHeight + 1)
              out.push(`${label}: the whole page scrolls`);
          }
          // PLAY is on screen, on a foot that sits flush on the bottom of its panel (nothing shows under it)
          for (const foot of root.querySelectorAll('.view.on .panel-foot')) {
            const f = foot.getBoundingClientRect();
            const pr = foot.parentElement.getBoundingClientRect();
            if (f.bottom > innerHeight + 1) out.push(`${label}: PLAY is below the screen`);
            if (Math.abs(f.bottom - pr.bottom) > 2.5) out.push(`${label}: the panel's foot is not on its bottom edge`);
          }
        };
        look('train', document.querySelector('.menu'));
        // the top bar with the longest words its pills show: the widest venue name, then each position in turn
        document.querySelector('[aria-label^="Venue:"]').click();
        const wide = (e) => {
          const range = document.createRange();
          range.selectNodeContents(e);
          return range.getBoundingClientRect().width;
        };
        const venue = [...document.querySelectorAll('.venue-opt')].sort((a, b) => wide(b) - wide(a))[0];
        venue.click();
        for (const chip of document.querySelectorAll('.view.on .pos-chip')) {
          chip.click();
          look(`train at ${venue.textContent} as ${chip.textContent}`, document.querySelector('.menu'));
        }
        // the Spike Drill's "Stand at": whoever you are and wherever you stand, its keys, its places and PLAY stay where they are
        const spots = () => {
          const at = {};
          const note = (name, e) => {
            const r = e.getBoundingClientRect();
            at[name] = `${Math.round(r.left)},${Math.round(r.top)}`;
          };
          for (const e of document.querySelectorAll('.view.on .block-keys .key-row'))
            if (e.offsetParent) note(`key ${e.querySelector('.key-cap').textContent}`, e);
          document.querySelectorAll('.view.on .place-cell').forEach((e, i) => note(`place ${i}`, e));
          note('PLAY', document.querySelector('.view.on .play-btn'));
          return at;
        };
        const still = {};
        let stood = 0;
        for (const chip of document.querySelectorAll('.view.on .pos-chip')) {
          chip.click();
          for (const cell of document.querySelectorAll('.view.on .place-cell')) {
            if (cell.disabled) continue;
            cell.click();
            if (cell.classList.contains('on')) stood++;
            look(`train as ${chip.textContent} at ${cell.textContent}`, document.querySelector('.menu'));
            for (const [name, xy] of Object.entries(spots()))
              if ((still[name] ??= xy) !== xy) out.push(`train as ${chip.textContent} at ${cell.textContent}: ${name} moved`);
          }
          // (a libero has nowhere to stand: the panel keeps still for them too)
          for (const [name, xy] of Object.entries(spots()))
            if ((still[name] ??= xy) !== xy) out.push(`train as ${chip.textContent}: ${name} moved`);
        }
        if (stood !== 18) out.push(`train: ${stood} places could be picked, not 18`);
        for (const name of ['Play', 'Learn']) {
          document.querySelector(`.nav-btn[aria-label=${name}]`).click();
          look(name, document.querySelector('.menu'));
        }
        window.__menu.openSettings();
        look('settings', document.querySelector('.sheet'));
        // the settings tabs: one group in view at a time, and each tab shows its own
        const shown = () =>
          [...document.querySelectorAll('.sheet .set-group')].filter((g) => !g.hidden).map((g) => g.querySelector('h2').textContent);
        const first = shown();
        document.querySelector('.sheet [role=tab][aria-label=Sound]').click();
        const second = shown();
        if (first.join() !== 'Controls' || second.join() !== 'Sound') out.push(`settings: tabs show ${first} then ${second}`);
        look('settings: sound', document.querySelector('.sheet'));
        const reset = [...document.querySelectorAll('.sheet button')].find((b) => b.textContent === 'Reset to defaults');
        if (!reset || reset.offsetParent === null) out.push('settings: Reset to defaults is not shown');
        if (!document.querySelector('.sheet').contains(document.activeElement)) out.push('settings: focus is not in the sheet');
        document.querySelector('.sheet-head .ghost-btn').click();
        look('athlete', document.querySelector('.sheet'));
        // the pause menu: each side's background runs as far as what is in it, scrolled to its end too
        window.__menu.closeSettings();
        window.__court.startMode('spike', 'OH');
        window.__court.inMenu = false;
        window.__menu.showStart(false);
        window.__court.paused = true;
        window.__menu.showPause(true);
        const held = (when) => {
          for (const side of document.querySelectorAll('.pause-main, .pause-side')) {
            const sr = side.getBoundingClientRect();
            const scrolls = getComputedStyle(side).overflowY !== 'visible';
            for (const e of side.querySelectorAll('.set-row, .key-row, button')) {
              const r = e.getBoundingClientRect();
              const below = scrolls
                ? r.bottom > sr.bottom + 1 && e.offsetTop + e.offsetHeight <= side.scrollTop + side.clientHeight
                : r.bottom > sr.bottom + 1;
              if (e.offsetParent !== null && below)
                out.push(`pause ${when}: ${e.textContent.trim().slice(0, 24)} is drawn below its side's background`);
            }
          }
        };
        held('at the top');
        for (const e of document.querySelectorAll('.pause-box, .pause-main, .pause-side')) e.scrollTop = e.scrollHeight;
        held('scrolled to the end');
        const last = [...document.querySelectorAll('.pause-side .set-row')].pop();
        const side = document.querySelector('.pause-side').getBoundingClientRect();
        if (last && last.getBoundingClientRect().bottom > side.bottom + 1)
          out.push('pause: the last quick setting ends below the side panel');
        return out;
      });
      check(bad.length === 0, `menus at ${w} x ${h}: every box holds its text and stays on screen`, bad);
    } catch (e) {
      check(false, `menus at ${w} x ${h}: the probe runs`, { error: String(e).split('\n')[0] });
    }
    // a page that never came up may never answer either: close it without asking it anything
    if (up) await closeIdle(ctx, p);
    else await ctx.close();
  }
  // the game's file is missing for one load, as while an update reaches the host's servers: the page loads again by itself
  {
    const { ctx, p } = await newHeldPage({ viewport: { width: 1280, height: 720 } });
    let missed = 0;
    await p.route('**/src/main.ts*', (route) => (missed++ ? route.continue() : route.fulfill({ status: 404 })));
    try {
      await comeUp(p, '', () => window.__court && window.__menu);
      const st = await p.evaluate(() => ({ note: !!document.querySelector('#load-again'), kept: sessionStorage.length }));
      check(missed === 2 && !st.note && st.kept === 0, 'a missing game file: the page loads again by itself and the game comes up', {
        missed,
        st,
      });
      await closeIdle(ctx, p);
    } catch (e) {
      check(false, 'a missing game file: the page loads again by itself and the game comes up', {
        missed,
        error: String(e).split('\n')[0],
      });
      await ctx.close();
    }
  }
  // a script added to the page by someone else (Cloudflare's analytics) and stopped by an ad blocker: the game plays on
  {
    const what = "a blocked script that is not the game's: the game comes up and is not loaded again";
    const { ctx, p } = await newHeldPage({ viewport: { width: 1280, height: 720 } });
    let loads = 0;
    let blocked = 0;
    await p.route('https://static.cloudflareinsights.com/**', (route) => (blocked++, route.abort('blockedbyclient')));
    await p.route(
      (u) => u.pathname === '/',
      async (route) => {
        loads++;
        const response = await route.fetch();
        const added = '<script type="module" src="https://static.cloudflareinsights.com/beacon.min.js"></script></body>';
        await route.fulfill({ response, body: (await response.text()).replace('</body>', added) });
      },
    );
    try {
      await comeUp(p, '', () => window.__court && window.__menu && document.readyState === 'complete');
      const note = await p.evaluate(() => !!document.querySelector('#load-again'));
      check(blocked === 1 && loads === 1 && !note, what, { blocked, loads, note });
      await closeIdle(ctx, p);
    } catch (e) {
      check(false, what, { blocked, loads, error: String(e).split('\n')[0] });
      await ctx.close();
    }
  }
  // a crash in play: the crash screen keeps the keyboard and mouse (no pause menu or pointer lock behind it)
  r = await probe('crash screen', '?mode=spike&pos=OH');
  try {
    await r.p.evaluate(() => {
      window.__court.frame = () => {
        throw new Error('e2e: injected frame failure');
      };
    });
    await r.p.waitForSelector('.crash', { timeout: 20000 });
    await r.p.keyboard.press('Escape');
    await r.p.click('.crash .ghost-btn');
    const cs = await r.p.evaluate(() => ({
      stopped: window.__court.stopped,
      pauseMenu: window.__menu.pauseVisible,
      pointerLocked: !!document.pointerLockElement,
      focusOnCrashScreen: !!document.activeElement?.closest('.crash'),
      restInert: [...document.querySelectorAll('#app > :not(.crash)')].every((e) => e.inert),
    }));
    check(
      cs.stopped && !cs.pauseMenu && !cs.pointerLocked && cs.focusOnCrashScreen && cs.restInert,
      'crash screen: Esc and clicks leave it in control (no pause menu or pointer lock behind it)',
      cs,
    );
  } catch (e) {
    check(false, 'crash screen: shows after repeated frame errors', String(e).split('\n')[0]);
  }
  await r.close();
}

phase('done');
report.perf.phaseSeconds = phaseSeconds;
console.log('seconds per phase', JSON.stringify(phaseSeconds));
fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
console.log(errors.length ? 'CONSOLE ERRORS:\n' + errors.join('\n') : 'no console errors');
console.log(failures.length ? `FAILED CHECKS (${failures.length}):\n  ` + failures.join('\n  ') : 'all checks passed');
await browser.close();
stopServer();
process.exit(errors.length || failures.length ? 1 : 0);
