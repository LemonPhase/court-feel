import './ui/styles.css';
import { BUILD_ID } from './core/build';
import { ErrorReporter, type ErrorReport } from './core/errors';
import { parseLaunchParams, parseVenueParam } from './app/launch';
import { defaultSettings, loadSettings, resetSettings, saveSettings, systemPrefersReducedMotion } from './app/settings';
import { lessonStore } from './app/lessonStore';
import { playbookStorage } from './app/playbook';
import { usePlaybookStore } from './game/playbook';
import { Game } from './app/game';
import { PauseFlow } from './app/pauseFlow';
import { cameBack, countsHere, UsageStats, vercelSender } from './app/usage';
import { Menu } from './ui/menu';
import type { ModeId } from './game/modes/mode';
import type { PositionId } from './config';
import { showCrashScreen } from './ui/crashScreen';
import { TouchControls, wantsTouch } from './ui/touchControls';
import { RouteHud } from './ui/routeHud';
import { isLesson, readServeLessons, readTutorialFlag, resumeStep, tutorialOffer, writeTutorialFlag, type Lesson } from './game/tutorial';
import { helpLevelOf, suggestHelpLevel } from './core/helpLevel';

const app = document.getElementById('app')!;

// ------------------------------------------------------------ errors
// installed first, so even a failed start-up (no WebGL, a bad build) ends on a readable screen
const reporter = new ErrorReporter({ build: BUILD_ID, endpoint: import.meta.env.VITE_ERROR_REPORT_URL || undefined });
window.__errors = reporter;
let booted = false;
/** the anonymous usage stats, or null where nobody is counted (or before the settings are read) */
let usage: UsageStats | null = null;
const crashScreen = (r: ErrorReport) => {
  usage?.failed(r.kind, r.message);
  const webgl = r.kind === 'startup' && /webgl/i.test(r.message);
  showCrashScreen(app, {
    title: r.kind === 'startup' ? "Court Feel couldn't start" : 'Something went wrong',
    body: webgl
      ? 'Your browser could not start 3D graphics (WebGL). Turn on hardware acceleration in the browser settings, update the browser, or try another one.'
      : r.kind === 'startup'
        ? 'The game failed while loading. Reloading usually fixes it. If it keeps happening, copy the details and send them to whoever runs Court Feel.'
        : 'The game hit an error and had to stop. Reloading usually fixes it. If it keeps happening, copy the details and send them to whoever runs Court Feel.',
    details: ErrorReporter.details(r),
  });
};
window.addEventListener('error', (e) => {
  const r = reporter.report(booted ? 'error' : 'startup', e.error ?? e.message, 'uncaught');
  if (!booted) crashScreen(r);
});
window.addEventListener('unhandledrejection', (e) => {
  reporter.report('rejection', e.reason, 'promise');
});

// your plays (start screen, Plays) are kept in this browser
usePlaybookStore(playbookStorage);
const settings = loadSettings();
// before the game is built, so a browser it cannot start in is counted too, and before anything is saved
try {
  if (countsHere({ build: __USAGE_STATS__, webdriver: navigator.webdriver, search: location.search })) {
    const on = () => settings.usageStats;
    usage = new UsageStats({ on, send: vercelSender(on) });
    usage.visit(cameBack(lessonStore()));
  }
} catch {
  /* counting must never stop the game */
}
const game = new Game(app, settings, parseVenueParam(location.search), saveSettings);
window.__court = game;
// game keys stay with the browser while a menu or the crash screen is up (Tab, Space and the arrows work on its controls)
game.input.captureKeys = () => flow.capturesKeys();
// reduced motion: a still menu camera (shake and replays default off in loadSettings, CSS animations in styles.css)
try {
  const rm = matchMedia('(prefers-reduced-motion: reduce)');
  game.rig.reducedMotion = rm.matches;
  rm.addEventListener('change', () => (game.rig.reducedMotion = rm.matches));
} catch {
  /* no matchMedia */
}
game.onError = (err, where, fatal) => {
  // errors the game caught are not logged by the browser: keep them visible in the console
  console.error(`[court-feel] error in ${where}${fatal ? ' (game stopped)' : ''}`, err);
  const r = reporter.report(fatal ? 'crash' : 'error', err, where);
  if (fatal) {
    // the game is over: silence it (the crowd bed loops forever) and stay silent
    game.fx.audio.shutdown();
    crashScreen(r);
  }
};

let lastPlay: { mode: ModeId; pos: PositionId; at?: number | null } = { mode: 'spike', pos: 'OH' };

// Once the game has stopped (crash screen), every handler below leaves input alone: a pause menu or a
// pointer lock on a dead game would hide the crash screen's buttons or take the mouse away from them.

/** a person starts a game: how everyone else hits is dealt anew (`Game.gameLooks`) */
function dealLooks(): void {
  game.gameLooks = Math.floor(Math.random() * 2 ** 31);
}

/**
 * start a lesson: the spike (from where it was left, or `replay` from the top), or a serve's. The
 * spike lesson from its start first asks how much the player has played games like this, which
 * sets every assist (a lesson picked up part way, and a serve's, start at once).
 */
function startTutorial(replay: boolean, lesson: Lesson = 'spike'): void {
  game.fx.audio.unlock();
  if (lesson === 'spike' && (replay || resumeStep(readTutorialFlag(lessonStore())) === 0)) {
    menu.askHelpLevel(() => beginTutorial(replay, lesson));
    return;
  }
  beginTutorial(replay, lesson);
}

function beginTutorial(replay: boolean, lesson: Lesson): void {
  if (game.stopped) return;
  lastPlay = { mode: lesson === 'spike' ? 'spike' : 'serve', pos: 'OH' };
  menu.showStart(false);
  menu.showPause(false);
  dealLooks();
  game.beginTutorial({ replay, lesson });
  game.paused = false;
  game.hud.setVisible(true);
  game.input.requestLock();
  if (touch.enabled) goFullscreen();
}

/** a skip click releases pointer lock; don't also open the pause menu for that */
let skipNavAt = 0;

const menu = new Menu(app, settings, {
  resetSettings: () => resetSettings(settings, defaultSettings(systemPrefersReducedMotion())),
  play(mode, pos, at) {
    if (game.stopped) return;
    game.fx.audio.unlock();
    lastPlay = { mode, pos, at };
    menu.showStart(false);
    dealLooks();
    game.startMode(mode, pos, at);
    // the key that pressed PLAY (Space, Enter) must not also act in the drill
    game.input.clearEdges();
    game.paused = false;
    game.hud.setVisible(true);
    game.input.requestLock();
    if (touch.enabled) goFullscreen();
  },
  playTutorial() {
    startTutorial(false);
  },
  replayTutorial() {
    startTutorial(true);
  },
  skipTutorial() {
    game.tutorial.requestSkip();
  },
  tutorialOffer() {
    return tutorialOffer(readTutorialFlag(lessonStore()));
  },
  declineTutorial() {
    writeTutorialFlag('skipped', lessonStore());
  },
  tutorialActive() {
    return game.tutorial.active;
  },
  playServeLesson(kind) {
    startTutorial(true, kind);
  },
  serveLessonsDone() {
    return readServeLessons(lessonStore());
  },
  playing() {
    return game.inMenu ? null : lastPlay;
  },
  resume: () => flow.resume(),
  restart() {
    if (game.stopped) return;
    menu.showPause(false);
    dealLooks();
    // restarting during the lesson restarts the rep it is on
    if (game.tutorial.active) game.beginTutorial({ step: game.tutorial.step, lesson: game.tutorial.lesson });
    // (in the row you had changed to, not the one you started in)
    else game.startMode(lastPlay.mode, lastPlay.pos, game.mode?.courtPlace?.() ?? lastPlay.at);
    game.input.clearEdges();
    game.paused = false;
    game.input.requestLock();
  },
  quit() {
    if (game.stopped) return;
    menu.showPause(false);
    game.stopMode();
    enterMenu();
  },
  matchEnd() {
    return game.inMenu ? null : (game.mode?.matchReport?.() ?? null);
  },
  playAgain,
  settingsChanged() {
    saveSettings(settings);
    game.applySettings();
    touch.setEnabled(wantsTouch(settings.touchControls));
  },
  venue: () => game.venue,
  pickVenue: (id) => game.pickVenue(id),
  venueListOpened: () => game.paintFloorsAhead(),
});
window.__menu = menu;
// pausing, and counting back in. Every pause, however it came: the click that takes the mouse back is not a lesson's swing.
const flow = new PauseFlow(game, game.input, menu, () => {
  if (game.tutorial.active) game.tutorial.onPause();
});

// touch controls (phones / tablets): on-screen stick and hold buttons through the same input path
const touch = new TouchControls(app, game, {
  pause() {
    if (game.inMenu) return;
    flow.pause();
  },
});
window.__touch = touch;
reporter.context = () => ({
  mode: game.mode ? game.modeId : 'none',
  pos: game.position,
  menu: game.inMenu,
  cam: game.rig.mode,
  quality: game.quality,
  touch: touch.enabled,
});
touch.setEnabled(wantsTouch(settings.touchControls));
// a hybrid device in auto mode: the first touch turns the controls on
window.addEventListener(
  'touchstart',
  () => {
    if (settings.touchControls === 'auto' && !touch.enabled) touch.setEnabled(true);
  },
  { passive: true, capture: true },
);
const routes = new RouteHud(game.hud.root);
// the route panel sits under the touch layer: a finger scrolls it and taps a route through the controls
touch.sheet = routes;
game.onFrame = () => {
  touch.update();
  routes.update(game.routeView(), game.routesOpen);
  // the free mouse steers: its cursor is not for clicking
  app.classList.toggle('steering', game.input.freeLook);
  usage?.frame(performance.now() / 1000, {
    playing: !game.inMenu && !game.paused && !game.stopped,
    mode: game.modeId,
    lesson: game.tutorial.active ? { id: game.tutorial.lesson, step: game.tutorial.step } : null,
  });
};

/** phones: fullscreen and landscape when the browser allows it (must come from a tap) */
function goFullscreen(): void {
  try {
    const d = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
    const p = d.requestFullscreen ? d.requestFullscreen({ navigationUI: 'hide' }) : d.webkitRequestFullscreen?.();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch {
    /* not allowed here */
  }
  try {
    const o = screen.orientation as (ScreenOrientation & { lock?: (o: string) => Promise<void> }) | undefined;
    const p = o?.lock?.('landscape');
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch {
    /* not supported */
  }
}

function enterMenu(): void {
  flow.leave();
  game.inMenu = true;
  game.paused = false;
  game.rig.setMode('menu');
  game.hud.setVisible(false);
  menu.showStart(true);
  game.input.exitLock();
  game.startAttract();
  // a link that opened a drill straight away left the update's notes for the menu
  if (booted) menu.showWhatsNewIfDue();
}

// pointer lock delivers clicks to the canvas; Skip is hit from the integrated travel instead
game.input.onLockedClick = (x, y) => {
  if (!game.hud.skipHit(x, y)) return false;
  game.tutorial.requestSkip();
  return true;
};

game.onTutorialSkipped = (where) => {
  usage?.lessonEnded(game.tutorial.lesson, 'skipped');
  skipNavAt = performance.now();
  if (where === 'menu') {
    menu.showPause(false);
    game.paused = false;
    game.stopMode();
    enterMenu();
  } else flow.resume();
  menu.syncTutorial();
};

// the lesson's three balls are done: say so and offer what to do next (carry on here, or choose a drill).
// The drill underneath is paused, with the mouse free for the buttons.
game.onTutorialDone = (clean, lesson) => {
  if (game.stopped) return;
  usage?.lessonEnded(lesson, 'done');
  flow.leave();
  game.paused = true;
  // (a lesson begun at the full-speed rep has no record of the reps you drive: nothing to suggest)
  const solo = game.tutorial.director.soloRecord;
  menu.showFinished(clean, lesson, lesson === 'spike' && solo ? suggestHelpLevel(helpLevelOf(settings), solo) : null);
  menu.syncTutorial();
  game.input.exitLock();
};

// a match is over, and its banner has had its moment: the game stops and the end screen comes up, with
// the mouse free for its buttons. It is the pause dialog (`Menu.showPause` shows a match that is over
// as its end), so Esc, another window and the touch button behave as they do in any pause.
game.events.on('matchEnd', () => {
  if (game.stopped || game.inMenu) return;
  flow.pause();
  // the screen says who won from here on: the banner is not left up under it, or over what is played next
  game.hud.clearFlash();
  // a key held as the last point ended (N for a re-serve) is not a press on the screen
  game.input.clearEdges();
  game.input.exitLock();
});
/** the end screen's PLAY AGAIN, and N while it is up: another match as the same player, played at once */
function playAgain(): void {
  if (game.stopped || !menu.pauseVisible) return;
  // (a match that is over starts another on a restart, as N does on the court)
  game.mode?.restartRep();
  // the result is not left up over the new match's first serve
  game.hud.clearFlash();
  flow.resume();
}
game.onPlayAgain = playAgain;

game.input.onPointerLockChange = (locked) => {
  if (locked) return flow.lockGranted();
  if (!game.inMenu && !game.input.dragLook && !game.stopped) {
    if (performance.now() - skipNavAt < 500) return;
    // Esc during a replay ends the replay (the pause menu still opens: the browser dropped the lock)
    if (game.fx.replaying) game.fx.endReplay();
    flow.pause();
  }
};
game.input.onLockRefused = (fallback) => flow.lockRefused(fallback);
// a hidden tab: silence the audio and pause play (touch devices have no pointer lock whose loss would pause it)
document.addEventListener('visibilitychange', () => {
  game.fx.audio.setHidden(document.hidden);
  if (document.hidden) flow.hidden();
});
window.addEventListener('blur', () => flow.blur());
window.addEventListener('keydown', (e) => {
  if (e.code !== 'Escape' || e.repeat || game.inMenu || game.stopped) return;
  if (game.fx.replaying) game.fx.endReplay();
  flow.escDown();
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'Escape') flow.escUp();
});
window.addEventListener('pointerdown', () => game.fx.audio.unlock(), { once: false });
window.addEventListener('keydown', () => game.fx.audio.unlock());
app.addEventListener('mousedown', () => {
  if (!game.inMenu && !game.paused && !game.stopped && !game.input.pointerLocked && !game.input.dragLook && !game.input.freeLook)
    game.input.requestLock();
});

// quick-start links for automation and sharing a drill: ?mode=spike&pos=OH&bot=perfect&cam=fp&hand=left
// ?tutorial=N starts the first-run lesson at that step (replay, so it runs even after done),
// and &lesson=float|jumpFloat|jump the lesson for that serve instead
enterMenu();
const q = new URLSearchParams(location.search);
if (q.get('tutorial') !== null) {
  const n = Number(q.get('tutorial'));
  const cam = q.get('cam');
  const l = q.get('lesson');
  const lesson: Lesson = isLesson(l) ? l : 'spike';
  const mode = lesson === 'spike' ? 'spike' : 'serve';
  menu.showStart(false);
  menu.selectPos('OH');
  menu.selectMode(mode);
  lastPlay = { mode, pos: 'OH' };
  if (cam === 'fp' || cam === 'tp') settings.firstPerson = cam === 'fp';
  game.beginTutorial({ replay: true, step: Number.isFinite(n) ? n : 0, lesson });
  game.hud.setVisible(true);
} else {
  const launch = parseLaunchParams(location.search);
  if (launch) {
    if (launch.cam) settings.firstPerson = launch.cam === 'fp';
    if (launch.hand) {
      settings.hand = launch.hand;
      game.applyUserBody();
    }
    if (launch.level) settings.level = launch.level;
    menu.showStart(false);
    menu.selectPos(launch.pos);
    if (launch.at) menu.selectPlace(launch.pos, launch.at);
    lastPlay = { mode: launch.mode, pos: launch.pos, at: launch.at };
    dealLooks();
    game.startMode(launch.mode, launch.pos, launch.at);
    game.hud.setVisible(true);
    if (launch.bot) game.enableBot(launch.bot);
  }
}
// robustness: a lost GL context pauses the game and offers a reload
const canvas = game.renderer.domElement;
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  // a count running would play on under the overlay
  flow.leave();
  game.paused = true;
  const m = document.createElement('div');
  m.className = 'ctx-lost';
  m.innerHTML = 'The graphics context was lost.<br><button>Reload</button>';
  m.querySelector('button')!.addEventListener('click', () => location.reload());
  app.append(m);
});
game.start();
booted = true;
// the update's notes, once, on the start screen (not over a drill a link opened)
menu.showWhatsNewIfDue();
