import {
  BEST_OF,
  ASSIST,
  BODY,
  FPS_LIMIT_IDS,
  PERF_MONITOR_IDS,
  PERF_MONITOR_LABELS,
  GRAPHICS_LEVEL_IDS,
  GRAPHICS_LEVEL_LABELS,
  GRAPHICS_PRESETS,
  GRAPHICS_SECTIONS,
  HELP_LEVEL_IDS,
  HIT_STYLES,
  hitRole,
  isPositionId,
  LEVEL_IDS,
  LEVELS,
  POSITIONS,
  RESUME,
  SERVE,
  SERVE_KINDS,
  SET_LEVEL_IDS,
  SET_LEVELS,
  SETTING_RANGES,
  VENUE_IDS,
  VENUES,
  type BodyOverride,
  type BooleanSettingKey,
  type GraphicsSection,
  type HelpLevel,
  type NumericSettingKey,
  type PositionId,
  type ServeKind,
  type Settings,
  type VenueId,
  ROTATION_LINES,
  ROTATION_MAP,
} from '../config';
import { yourHitStyle } from '../character/hitCast';
import { BUILD, BUILD_LABEL } from '../core/build';
import { isCustomBody, resolveBody, setBodyValue, spikeReach, topSpikeKmh } from '../game/body';
import type { MatchReport } from '../game/matchStats';
import { isModeId, MODE_INFO, playable, type ModeId } from '../game/modes/mode';
import { PLACES } from '../game/rotation';
import { spikePlaceFor } from '../game/spikePlaces';
import type { Lesson } from '../game/tutorial';
import { presetOf } from '../core/graphics';
import { applyHelpLevel, helpLevelOf } from '../core/helpLevel';
import { athleteStats } from './athleteStats';
import { ALL_CONTROLS, DRILL_INFO, drillKeyRows, MATCH_LENGTHS, PLAY_MODES, SETTER_CALLS, TRAIN_MODES, type KeyHint } from './drillInfo';
import { ICONS, type IconName } from './icons';
import { matchEndSide, matchEndView } from './matchEnd';
import { PlacePicker, savedPlace } from './placePicker';
import { buildPlayDesigner } from './playDesigner';
import { releasesUpTo, whatsNewDue, type Release } from './whatsNew';

/** the start screen's sections */
type View = 'home' | 'train' | 'play' | 'learn';
/** the full-screen sheets that open over the start screen or the pause menu */
type SheetId = 'settings' | 'athlete' | 'plays' | 'news';
const SHEET_NAME: Record<SheetId, string> = { settings: 'Settings', athlete: 'Athlete', plays: 'Plays', news: "What's new" };
/** the version whose What's new was last shown in this browser */
const NEWS_KEY = 'courtfeel.whatsNew';

const NAV: readonly { id: View; label: string }[] = [
  { id: 'home', label: 'Home' },
  { id: 'train', label: 'Train' },
  { id: 'play', label: 'Play' },
  { id: 'learn', label: 'Learn' },
];

const POSITION_IDS = Object.keys(POSITIONS) as PositionId[];

/** where each position starts on its own half, for the card's small court (net at the top, 46 x 46 box) */
const COURT_SPOT: Record<PositionId, { x: number; y: number }> = {
  OH: { x: 11, y: 12 },
  MB: { x: 23, y: 11 },
  OPP: { x: 36, y: 12 },
  S: { x: 29, y: 10 },
  L: { x: 12, y: 33 },
};

function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
}

/** a button that never submits and has plain text */
function btn(cls: string, text = ''): HTMLButtonElement {
  const b = h('button', cls);
  b.type = 'button';
  if (text) b.textContent = text;
  return b;
}

function txt<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text: string): HTMLElementTagNameMap[K] {
  const e = h(tag, cls);
  e.textContent = text;
  return e;
}

const INCH = 0.0254;
/** 1.95 -> 6′5″ */
const feetInches = (m: number) => {
  const i = Math.round(m / INCH);
  return `${Math.floor(i / 12)}′${i % 12}″`;
};
const BODY_FMT: Record<keyof BodyOverride, (v: number) => string> = {
  height: (v) => `${v.toFixed(2)} m · ${feetInches(v)}`,
  jump: (v) => `${Math.round(v * 100)} cm · ${Math.round(v / INCH)}″`,
  power: (v) => `${Math.round(topSpikeKmh(v))} km/h`,
};
const percent = (v: number) => (v === 0 ? 'Off' : `${Math.round(v * 100)}%`);
const netLabel = (women: boolean) => (women ? "Women's net 2.24 m" : "Men's net 2.43 m");

/**
 * The help levels in words (`HELP_LEVELS` has what each sets): a name on one ladder, Beginner to
 * Expert (MatusGib, 2026-12-11), and one short line on what it does. `novice` is recommended: it is
 * the game as it comes, with a medium hand on the run.
 */
const HELP_COPY: Record<HelpLevel, { name: string; what: string }> = {
  beginner: { name: 'Beginner', what: 'The game runs your approach. You jump and swing.' },
  novice: { name: 'Novice', what: 'Help with most of your run, and with your aim.' },
  intermediate: { name: 'Intermediate', what: 'A light hand on your run and your aim.' },
  advanced: { name: 'Advanced', what: 'Your own run. A little aim help, and the set ring.' },
  expert: { name: 'Expert', what: 'No help: you, the ball and the court.' },
};
const RECOMMENDED_LEVEL: HelpLevel = 'novice';

/** a selectable row, card or chip: the highlight and, for assistive tech, the pressed state */
function setOn(e: HTMLElement, on: boolean): void {
  e.classList.toggle('on', on);
  e.setAttribute('aria-pressed', String(on));
}

/** the build label ("v0.1.0 · abc1234"): players can name it in a bug report */
function buildTag(): HTMLElement {
  return txt('div', 'build', BUILD_LABEL);
}

/** key caps with what each does */
function keyList(keys: readonly KeyHint[], cls = ''): HTMLElement {
  const list = h('div', `keys ${cls}`.trim());
  for (const k of keys) {
    const row = h('div', 'key-row');
    row.append(txt('span', 'key-cap', k.k), txt('span', 'key-a', k.a));
    list.append(row);
  }
  return list;
}

/** a mode's keys for the keyboard and for touch: CSS shows the one for the controls in use */
function drillKeys(mode: ModeId, pos: PositionId): HTMLElement[] {
  const { keys, touch } = drillKeyRows(mode, pos);
  return [keyList(keys, 'only-kb'), keyList(touch, 'only-tc')];
}

function courtGlyph(id: PositionId, on: boolean): string {
  const s = COURT_SPOT[id];
  return `<svg class="pos-court" aria-hidden="true" viewBox="0 0 46 46" fill="none">
    <rect x="3" y="5" width="40" height="38" rx="2" stroke="rgba(255,255,255,0.45)" stroke-width="1.5"/>
    <line x1="1" y1="5" x2="45" y2="5" stroke="#f2f2f2" stroke-width="2.5" stroke-linecap="round"/>
    <line x1="3" y1="18" x2="43" y2="18" stroke="rgba(255,255,255,0.3)" stroke-dasharray="3 3"/>
    <circle cx="${s.x}" cy="${s.y}" r="5" fill="${on ? '#ffd23f' : '#4fd1ff'}"/></svg>`;
}

export interface MenuCallbacks {
  /** the settings a first visit starts with on this device (Settings, Reset) */
  defaultSettings(): Settings;
  /** `at`: the place in the rotation picked for the Spike Drill (null: the position's own) */
  play(mode: ModeId, pos: PositionId, at: number | null): void;
  /** the welcome's main button: start the lesson, or carry on from where it was left */
  playTutorial(): void;
  /** Learn's lesson button once the lesson is done or skipped: the lesson from the top */
  replayTutorial(): void;
  skipTutorial(): void;
  /** what Home offers this visitor: the lesson, the rest of it, or nothing (it is done or skipped) */
  tutorialOffer(): 'new' | 'resume' | null;
  /** the visitor chose the drills over the lesson: don't offer it again */
  declineTutorial(): void;
  tutorialActive(): boolean;
  /** Learn's serve lessons: take the one for this serve */
  playServeLesson(kind: ServeKind): void;
  /** the serve lessons finished in this browser */
  serveLessonsDone(): ServeKind[];
  /** the mode and position being played (for the pause menu), or null on the start screen */
  playing(): { mode: ModeId; pos: PositionId } | null;
  resume(): void;
  restart(): void;
  quit(): void;
  /** the match being played is over: its result and the player's numbers (null: no match, or one still being played) */
  matchEnd(): MatchReport | null;
  /** the end of a match's PLAY AGAIN: another match, as the same player */
  playAgain(): void;
  settingsChanged(): void;
  /** the venue the court is standing in: a link's `venue=` can make it differ from the saved one */
  venue(): VenueId;
  /** a venue was picked in Settings: save it, and end a link's `venue=` */
  pickVenue(id: VenueId): void;
  /** the start screen's venue list was opened: a pick is likely, so get the other venues ready */
  venueListOpened(): void;
}

/**
 * The start screen (Home, Train, Play, Learn), the pause menu, and the Settings and Athlete sheets.
 *
 * Home is one press back into the last drill (or the lesson, on a first visit). Train lists the
 * drills, Play the games, Learn the lesson and every control. A drill shows only its own keys,
 * before it starts and again on pause.
 */
export class Menu {
  readonly start: HTMLDivElement;
  readonly pause: HTMLDivElement;
  private sheet: HTMLDivElement;
  /** the mode PLAY and Continue start: the last one picked or played */
  mode: ModeId = 'spike';
  pos: PositionId = 'OH';
  /** where each position stands in the Spike Drill, once a place was picked for it */
  private places: Partial<Record<PositionId, number>> = {};
  private view: View = 'home';
  /** the drill selected under Train */
  private trainSel: ModeId = 'spike';
  /** the game picked under Play */
  private playSel: ModeId = 'rally';
  /** a drill has been started from this browser before: Home says "pick up where you left off" */
  private played = false;
  /** the drill last started: what is remembered for the next visit (a drill only picked in a list is not) */
  private lastPlayed: ModeId = 'spike';
  /** Learn's controls list: keyboard or touch (null: whichever is in use) */
  private learnDevice: 'kb' | 'touch' | null = null;
  /** every part of the screens that shows the mode, position or a setting redraws itself from here */
  private syncs: (() => void)[] = [];
  /** puts the start screen's venue list away while it is open */
  private closeVenues: (() => void) | null = null;
  private views = new Map<View, HTMLElement>();
  private navBtns = new Map<View, HTMLButtonElement>();
  /** each section's main button: Enter presses it, and it takes the focus when asked */
  private mainBtns = new Map<View, HTMLButtonElement>();

  private welcome!: HTMLElement;
  private welcomeTitle!: HTMLElement;
  private welcomeGo!: HTMLButtonElement;
  private homeBack!: HTMLElement;
  private continueBtn!: HTMLButtonElement;
  private lessonGo!: HTMLButtonElement;
  /** Learn's three serve lesson buttons */
  private serveGo = new Map<ServeKind, HTMLButtonElement>();

  private settingsOpen = false;
  /** the releases the What's new sheet shows when it opens */
  private news: Release[] = [];
  /** the Settings group in view: it is kept while the menu lives, so Settings reopens where it was left */
  private settingsTab = 0;
  /** the open Settings sheet's rows that show more than their own setting (the help level): redrawn on every change */
  private settingsRedraw: (() => void)[] = [];
  /** the button that opened the sheet: focus returns there when it closes */
  private settingsOpener: HTMLElement | null = null;

  private resumeBtn!: HTMLButtonElement;
  /** the count back into play, over the court (PauseFlow runs it) */
  private readonly count = h('div', 'count-in');
  private quitBtn!: HTMLElement;
  private skipTutorialBtn!: HTMLButtonElement;
  private pauseTitle!: HTMLElement;
  private pauseSub!: HTMLElement;
  private pauseBody!: HTMLElement;
  private pauseNote!: HTMLElement;
  /** the end of the spike lesson: a help level to try next, when the reps say so */
  private pauseAsk!: HTMLElement;
  private suggested: HelpLevel | null = null;
  /** the spike lesson's first question: how much have you played games like this */
  private levelAsk!: HTMLDivElement;
  private levelBtns = new Map<HelpLevel, HTMLButtonElement>();
  private levelGo: (() => void) | null = null;
  private pauseSide!: HTMLElement;
  /** the pause menu's buttons that the end of the lesson leaves out */
  private pauseOnly: HTMLElement[] = [];
  /** the pause dialog is showing the end of the lesson (null: it is the pause menu) */
  private finished: 'clean' | 'done' | null = null;
  /** the pause dialog is showing the end of a match: its report (null: it is the pause menu, or the lesson's end) */
  private end: MatchReport | null = null;
  /** the end of a match: MATCH OVER and its length, over the title */
  private pauseEyebrow!: HTMLElement;
  /** the end of a match: the sets won and lost, and each set's points */
  private endScore!: HTMLElement;
  private endSets!: HTMLElement;
  private changePosBtn!: HTMLButtonElement;
  /** which lesson the end-of-lesson dialog is about */
  private finishedLesson: Lesson = 'spike';

  constructor(
    parent: HTMLElement,
    private settings: Settings,
    private cb: MenuCallbacks,
  ) {
    try {
      const saved = JSON.parse(localStorage.getItem('courtfeel.menu') || '{}');
      if (isModeId(saved?.mode)) this.mode = saved.mode;
      if (isPositionId(saved?.pos)) this.pos = saved.pos;
      for (const id of POSITION_IDS) {
        const at = savedPlace(id, saved?.places?.[id]);
        if (at !== null) this.places[id] = at;
      }
      // saves from before the flag existed were only ever written by PLAY
      this.played = typeof saved?.played === 'boolean' ? saved.played : isModeId(saved?.mode);
    } catch {
      /* ignore */
    }
    this.lastPlayed = this.mode;
    if (TRAIN_MODES.includes(this.mode)) this.trainSel = this.mode;
    if (PLAY_MODES.includes(this.mode)) this.playSel = this.mode;

    // ------------------------------------------------------------ start screen
    this.start = h('div', 'menu');
    this.start.append(this.buildTopbar());
    const add = (id: View, el: HTMLElement) => {
      this.views.set(id, el);
      this.start.append(el);
    };
    add('home', this.buildHome());
    add('train', this.buildTrain());
    add('play', this.buildPlay());
    add('learn', this.buildLearn());
    parent.append(this.start);

    // ------------------------------------------------------------ pause
    this.pause = this.buildPause();
    this.levelAsk = this.buildLevelAsk();
    parent.append(this.pause, this.levelAsk, this.count);

    // ------------------------------------------------------------ settings / athlete
    this.sheet = h('div', 'sheet');
    this.sheet.setAttribute('role', 'dialog');
    this.sheet.setAttribute('aria-modal', 'true');
    this.sheet.style.display = 'none';
    parent.append(this.sheet);

    this.setView('home');
    this.sync();
    this.showStart(true);
    this.showPause(false);
    window.addEventListener('keydown', (e) => {
      if (this.start.style.display !== 'none' && !this.settingsOpen && e.key === 'Enter') {
        // Enter presses the section's main button from anywhere on it, including a focused row or chip
        // and the nav button of the section you are in (Space or a click selects those). Other focused
        // controls handle Enter themselves.
        const control = (e.target as HTMLElement | null)?.closest?.('button, input, textarea, select, a');
        if (control && !control.matches('.row, .pos-chip, .chip, .nav-btn[aria-current]')) return;
        const main = this.mainBtns.get(this.view);
        if (!main || main.offsetParent === null) return;
        e.preventDefault();
        main.click();
      }
      if (e.key === 'Escape' && this.closeVenues) {
        // Esc puts the venue list away, and nothing else
        this.closeVenues();
        e.stopImmediatePropagation();
        return;
      }
      if (e.key === 'Escape' && this.levelGo) {
        // Esc on the lesson's first question goes back to the menu, the lesson not started
        this.closeLevelAsk();
        e.stopImmediatePropagation();
        return;
      }
      if (e.key === 'Escape' && this.settingsOpen) {
        // Esc closes the sheet only (main's Esc handler would also leave the pause menu)
        this.closeSettings();
        e.stopImmediatePropagation();
      }
    });
  }

  // ---------------------------------------------------------------- shared parts

  /** redraw everything that shows the mode, the position or a setting */
  private sync(): void {
    for (const f of this.syncs) f();
  }

  private setView(v: View): void {
    this.view = v;
    this.start.dataset.view = v;
    for (const [id, el] of this.views) el.classList.toggle('on', id === v);
    for (const [id, b] of this.navBtns) {
      b.classList.toggle('on', id === v);
      if (id === v) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    }
    this.views.get(v)?.scrollTo?.(0, 0);
  }

  private buildTopbar(): HTMLElement {
    const bar = h('div', 'topbar');
    const brand = h('button', 'brand', 'COURT<b>FEEL</b>');
    brand.type = 'button';
    brand.setAttribute('aria-label', 'Court Feel: home');
    brand.onclick = () => this.setView('home');
    const nav = h('nav', 'nav');
    nav.setAttribute('aria-label', 'Sections');
    for (const { id, label } of NAV) {
      const b = h('button', 'nav-btn', `${ICONS[id]}<span>${label}</span>`);
      b.type = 'button';
      b.setAttribute('aria-label', label);
      b.onclick = () => this.setView(id);
      this.navBtns.set(id, b);
      nav.append(b);
    }
    const right = h('div', 'top-right');
    const athlete = btn('pill athlete-pill');
    athlete.onclick = () => this.openSheet('athlete', athlete);
    this.syncs.push(() => {
      const p = POSITIONS[this.pos];
      athlete.innerHTML = `<b>${p.short}</b><span>${p.name}</span>`;
      athlete.setAttribute('aria-label', `Athlete: ${p.name}`);
    });
    const set = h('button', 'pill settings-pill', `${ICONS.settings}<span>Settings</span>`);
    set.type = 'button';
    set.setAttribute('aria-label', 'Settings');
    set.onclick = () => this.openSettings(set);
    // your own plays for the play wheel (when you set)
    const plays = h('button', 'pill pill-plays', `${ICONS.court}<span>Plays</span>`);
    plays.type = 'button';
    plays.setAttribute('aria-label', 'Plays: design your own for the play wheel');
    plays.onclick = () => this.openSheet('plays', plays);
    right.append(this.venuePicker(), plays, athlete, set);
    const name = h('div', 'brand-row');
    name.append(brand, this.betaBadge());
    bar.append(name, nav, right);
    return bar;
  }

  /**
   * The early-beta tag under the name: a press, a tap or (with a mouse) a hover opens the note that says what
   * that means. It sits in the top bar rather than in a strip across the screen (turned down: it took a row of
   * the menu all the time). It is on the start screen only, never over a drill, so it never covers the ball.
   */
  private betaBadge(): HTMLElement {
    const wrap = h('div', 'beta-pick');
    const tag = h('button', 'beta-tag', '<span>Beta</span>');
    tag.type = 'button';
    tag.setAttribute('aria-label', 'Early beta: what that means');
    tag.setAttribute('aria-expanded', 'false');
    const tip = h('div', 'beta-tip');
    tip.id = 'beta-tip';
    tip.append(
      txt('b', '', 'Really early beta'),
      txt('span', '', 'Court Feel is still being built: expect rough edges, and things will change.'),
    );
    // the notes of this build and the ones before, opened again by hand
    if (releasesUpTo(BUILD.version).length) {
      const news = btn('ghost-btn quiet beta-news', "What's new");
      news.onclick = () => {
        open(false);
        this.openNews(tag);
      };
      tip.append(news);
      // Tab on the tag opens the note before the focus moves, so it lands on What's new. Shown by :focus-visible
      // alone, the note hid as the focus left the tag, before the button could take it, and the focus fell to the page
      tag.addEventListener('keydown', (e) => {
        if (e.key === 'Tab' && !e.shiftKey) open(true);
      });
    }
    // a disclosure, not a tooltip: the note holds a button
    tag.setAttribute('aria-describedby', tip.id);
    tag.setAttribute('aria-controls', tip.id);
    const open = (on: boolean) => {
      wrap.classList.toggle('open', on);
      tag.setAttribute('aria-expanded', String(on));
    };
    tag.onclick = () => open(!wrap.classList.contains('open'));
    // a press anywhere else, the focus leaving or Esc puts the note away
    window.addEventListener('pointerdown', (e) => {
      if (wrap.classList.contains('open') && !wrap.contains(e.target as Node)) open(false);
    });
    // only when the focus leaves the note too: a tap or a Tab onto What's new moves it from the tag to the button
    wrap.addEventListener('focusout', (e) => {
      if (e.relatedTarget && !wrap.contains(e.relatedTarget as Node)) open(false);
    });
    wrap.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      open(false);
      // the note is kept up while its button has the focus: Esc takes it back to the tag
      if (tip.contains(document.activeElement)) tag.focus({ preventScroll: true });
    });
    wrap.append(tag, tip);
    return wrap;
  }

  /**
   * Where the court stands, on the start screen itself: a pill that names the venue and opens the five to
   * choose from. The court behind the menu changes as soon as one is picked. It is the same pick as the
   * Venue row in Settings (Court), which stays for a change mid-drill.
   */
  private venuePicker(): HTMLElement {
    const wrap = h('div', 'venue-pick');
    const pill = btn('pill');
    pill.setAttribute('aria-haspopup', 'menu');
    pill.setAttribute('aria-expanded', 'false');
    const list = h('div', 'venue-menu');
    list.setAttribute('role', 'menu');
    list.setAttribute('aria-label', 'Venue');
    list.hidden = true;
    const opts = VENUE_IDS.map((id) => {
      const o = btn('venue-opt', VENUES[id].name);
      o.setAttribute('role', 'menuitemradio');
      o.onclick = () => {
        this.cb.pickVenue(id);
        this.cb.settingsChanged();
        this.sync();
        open(false);
        pill.focus({ preventScroll: true });
      };
      list.append(o);
      return o;
    });
    const open = (on: boolean) => {
      list.hidden = !on;
      pill.setAttribute('aria-expanded', String(on));
      this.closeVenues = on ? () => open(false) : null;
      if (on) {
        opts[VENUE_IDS.indexOf(this.cb.venue())].focus({ preventScroll: true });
        this.cb.venueListOpened();
      }
    };
    pill.onclick = () => open(list.hidden);
    // the arrows walk the list
    list.onkeydown = (e) => {
      const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      const at = opts.indexOf(document.activeElement as HTMLButtonElement);
      opts[(at + step + opts.length) % opts.length].focus({ preventScroll: true });
    };
    // a press anywhere else, or the focus leaving, puts the list away
    window.addEventListener('pointerdown', (e) => {
      if (!list.hidden && !wrap.contains(e.target as Node)) open(false);
    });
    wrap.addEventListener('focusout', (e) => {
      if (!list.hidden && e.relatedTarget && !wrap.contains(e.relatedTarget as Node)) open(false);
    });
    this.syncs.push(() => {
      const now = this.cb.venue();
      pill.innerHTML = `${ICONS.venue}<span>${VENUES[now].name}</span>`;
      pill.setAttribute('aria-label', `Venue: ${VENUES[now].name}`);
      opts.forEach((o, i) => {
        const on = VENUE_IDS[i] === now;
        o.classList.toggle('on', on);
        o.setAttribute('aria-checked', String(on));
      });
    });
    wrap.append(pill, list);
    return wrap;
  }

  /** the gold button that starts play, with the key that presses it */
  private playButton(label: string, go: () => void): HTMLButtonElement {
    const b = h('button', 'play-btn', `${label}<kbd class="only-kb">ENTER</kbd>`);
    b.type = 'button';
    b.onclick = go;
    return b;
  }

  /** "Play as": the five positions as chips, and a line about the one chosen */
  private posPicker(): HTMLElement {
    const wrap = h('div', 'block');
    const head = h('div', 'block-head');
    const edit = btn('link', 'Edit athlete');
    edit.onclick = () => this.openSheet('athlete', edit);
    head.append(txt('div', 'eyebrow', 'Play as'), edit);
    const chips = h('div', 'pos-chips');
    chips.setAttribute('role', 'group');
    chips.setAttribute('aria-label', 'Position');
    const buttons = new Map<PositionId, HTMLButtonElement>();
    for (const id of POSITION_IDS) {
      const b = btn('pos-chip', POSITIONS[id].short);
      b.setAttribute('aria-label', POSITIONS[id].name);
      b.onclick = () => {
        this.selectPos(id);
        this.save();
      };
      buttons.set(id, b);
      chips.append(b);
    }
    const note = h('div', 'block-note');
    this.syncs.push(() => {
      for (const [id, b] of buttons) setOn(b, id === this.pos);
      const p = POSITIONS[this.pos];
      const body = resolveBody(this.pos, this.settings.bodies[this.pos]);
      note.replaceChildren(txt('b', '', p.name), ` · ${body.height.toFixed(2)} m · ${p.blurb}`);
    });
    wrap.append(head, chips, note);
    return wrap;
  }

  /**
   * Two or three chips that set one thing; `at` reads which is on. `keep`: the group lives as long
   * as the menu and follows changes made elsewhere (a group in a sheet or the pause menu is rebuilt
   * each time it opens, so it must not be kept).
   */
  private chipGroup(
    label: string,
    options: readonly string[],
    at: () => number,
    pick: (i: number) => void,
    syncs = this.syncs,
  ): HTMLElement {
    const group = h('div', 'chips');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', label);
    const buttons = options.map((o, i) => {
      const b = btn('chip', o);
      b.onclick = () => {
        pick(i);
        draw();
        this.sync();
      };
      group.append(b);
      return b;
    });
    const draw = () => buttons.forEach((b, i) => setOn(b, i === at()));
    draw();
    syncs.push(draw);
    return group;
  }

  private viewPicker(syncs = this.syncs): HTMLElement {
    return this.chipGroup(
      'View',
      ['Third person', 'First person'],
      () => (this.settings.firstPerson ? 1 : 0),
      (i) => {
        this.settings.firstPerson = i === 1;
        this.cb.settingsChanged();
      },
      syncs,
    );
  }

  /** Graphics: each level, cheapest first, fills in every section; sections that make no level are Custom */
  private graphicsPicker(syncs: (() => void)[], changed: () => void): HTMLElement {
    const at = () => presetOf(this.settings.graphics);
    const custom = txt('span', 'chip on custom-chip', 'Custom');
    const draw = () => (custom.style.display = at() === 'custom' ? '' : 'none');
    const chips = this.chipGroup(
      'Graphics',
      GRAPHICS_LEVEL_IDS.map((id) => GRAPHICS_LEVEL_LABELS[id]),
      () => GRAPHICS_LEVEL_IDS.findIndex((id) => id === at()),
      (i) => {
        this.settings.graphics = { ...GRAPHICS_PRESETS[GRAPHICS_LEVEL_IDS[i]] };
        draw();
        changed();
      },
      syncs,
    );
    chips.append(custom);
    draw();
    syncs.push(draw);
    return chips;
  }

  // ---------------------------------------------------------------- home

  private buildHome(): HTMLElement {
    const view = h('section', 'view view-home');
    const col = h('div', 'home-col');
    col.append(h('div', 'logo', '<span>COURT</span><b>FEEL</b>'), txt('div', 'tagline', 'Approach. Plant. Explode. Feel every contact.'));

    // the update's notes, in sight on every visit: under the Beta tag alone nobody found them, and a phone held upright has no tag
    const latest = releasesUpTo(BUILD.version)[0];
    const news = btn('home-news');
    news.append(
      txt('span', 'home-news-tag', "What's new"),
      txt('span', 'home-news-v', `v${latest.version}`),
      txt('span', 'home-news-t', latest.title),
      txt('span', 'home-news-go', '›'),
    );
    news.lastElementChild!.setAttribute('aria-hidden', 'true');
    news.onclick = () => this.openNews(news);
    col.append(news);

    // the first visit: the lesson offered on its own, with one way past it
    const w = h('div', 'welcome');
    w.setAttribute('role', 'group');
    w.setAttribute('aria-label', 'Welcome');
    this.welcomeTitle = h('div', 'eyebrow cyan');
    const steps = h('ol', 'steps');
    for (const s of ['Run', 'Jump', 'Draw', 'Hit']) steps.append(txt('li', 'step', s));
    this.welcomeGo = btn('play-btn');
    this.welcomeGo.onclick = () => this.cb.playTutorial();
    const skip = btn('ghost-btn', 'Skip to the drills');
    skip.onclick = () => {
      this.cb.declineTutorial();
      this.syncTutorial();
      this.setView('train');
      this.mainBtns.get('train')?.focus({ preventScroll: true });
    };
    const row = h('div', 'welcome-row');
    row.append(this.welcomeGo, skip);
    w.append(
      this.welcomeTitle,
      txt('div', 'welcome-t', 'Learn the spike in three balls'),
      txt('div', 'welcome-b', 'About a minute. We hit the first one together: the ball waits for you.'),
      steps,
      row,
      h('div', 'welcome-n', 'You can take it again any time, under <b>Learn</b>.'),
    );
    w.style.display = 'none';
    this.welcome = w;

    // every visit after: one press back into the last drill, and the three sections
    const back = h('div', 'home-back');
    const cont = h('div', 'continue');
    const text = h('div', 'continue-text');
    const eyebrow = h('div', 'eyebrow');
    const title = h('div', 'continue-t');
    const sub = h('div', 'continue-s');
    text.append(eyebrow, title, sub);
    const go = this.playButton('CONTINUE', () => this.go(this.mode));
    this.continueBtn = go;
    cont.append(text, go);
    this.syncs.push(() => {
      eyebrow.textContent = this.played ? 'Pick up where you left off' : 'A good place to start';
      go.firstChild!.textContent = this.played ? 'CONTINUE' : 'PLAY';
      title.textContent = MODE_INFO[this.mode].title;
      const at = this.mode === 'spike' ? this.places[this.pos] : undefined;
      const where = at && at !== spikePlaceFor(this.pos)?.at ? ` · at ${at}, ${PLACES[at - 1]}` : '';
      sub.textContent = `${POSITIONS[this.pos].name}${where} · ${this.settings.firstPerson ? 'first' : 'third'} person · ${netLabel(this.settings.womenNet).toLowerCase()}`;
    });
    const doors = h('div', 'doors');
    const door = (id: View, icon: IconName, strap: string, body: string, foot: string) => {
      const d = btn('door');
      d.innerHTML = ICONS[icon];
      d.append(
        txt('span', 'door-t', NAV.find((n) => n.id === id)!.label),
        txt('span', 'door-s', strap),
        txt('span', 'door-b', body),
        txt('span', 'door-f', foot),
      );
      d.onclick = () => this.setView(id);
      doors.append(d);
    };
    door(
      'train',
      'train',
      'One skill at a time',
      'Spike, block, pass or set, rep after rep. Or open the gym and let the ball machine feed you.',
      `${TRAIN_MODES.length} drills`,
    );
    door(
      'play',
      'play',
      'Six a side',
      'Win the point in your position: open rallies, or a match to 25 with real rotations and your own serve.',
      PLAY_MODES.map((m) => MODE_INFO[m].title).join(' · '),
    );
    door(
      'learn',
      'learn',
      'The lesson and the controls',
      'The spike, taught in three balls, and every key and touch control in one place.',
      'Tutorial',
    );
    back.append(cont, doors);
    this.homeBack = back;

    col.append(w, back, buildTag());
    view.append(col);
    return view;
  }

  // ---------------------------------------------------------------- train

  private buildTrain(): HTMLElement {
    const view = h('section', 'view view-split');
    const list = h('div', 'list-col');
    list.append(txt('h1', 'view-t', 'Train'), txt('p', 'view-s', 'One skill, rep after rep. Pick a drill.'));
    const rows = h('div', 'rows');
    rows.setAttribute('role', 'group');
    rows.setAttribute('aria-label', 'Drill');
    const buttons = new Map<ModeId, HTMLButtonElement>();
    for (const id of TRAIN_MODES) {
      const b = btn('row');
      const main = h('span', 'row-main');
      main.append(txt('span', 'row-t', MODE_INFO[id].title), txt('span', 'row-s', DRILL_INFO[id].short));
      b.append(main, txt('span', 'tag', DRILL_INFO[id].tag));
      b.onclick = () => this.selectMode(id);
      b.ondblclick = () => this.go(id);
      buttons.set(id, b);
      rows.append(b);
    }
    list.append(rows);

    const panel = h('div', 'panel');
    const title = h('h2', 'panel-t');
    const about = h('p', 'panel-b');
    const scored = h('p', 'panel-n');
    const mid = h('div', 'panel-mid setup-first');
    const keys = h('div', 'block block-keys');
    const keyBox = h('div', 'key-box');
    const all = btn('link', 'All controls');
    all.onclick = () => this.setView('learn');
    // the setter's own plays (also the Plays pill in the top bar, which a phone has no room for)
    const plays = btn('link', 'Your plays');
    plays.onclick = () => this.openSheet('plays', plays);
    keys.append(txt('div', 'eyebrow', 'Keys for this drill'), keyBox, all, plays);
    const setup = h('div', 'panel-setup');
    const place = new PlacePicker();
    for (const [at, b] of place.cells)
      b.onclick = () => {
        this.selectPlace(this.pos, at);
        this.save();
      };
    place.instead.onclick = () => this.selectMode('receive');
    setup.append(this.posPicker(), place.el);
    // (side by side the keys are on the left. In a narrow window they go under what you pick, which their number then can't move)
    mid.append(setup, keys);
    const foot = h('div', 'panel-foot');
    const summary = btn('link summary');
    summary.onclick = () => this.openSettings(summary);
    const go = this.playButton('PLAY', () => this.go(this.trainSel));
    this.mainBtns.set('train', go);
    foot.append(this.viewPicker(), summary, go);
    panel.append(title, about, scored, mid, foot);
    this.syncs.push(() => {
      for (const [id, b] of buttons) setOn(b, id === this.trainSel);
      const d = DRILL_INFO[this.trainSel];
      title.textContent = MODE_INFO[this.trainSel].title;
      about.textContent = d.about;
      scored.replaceChildren(txt('b', '', 'Scored on'), ` · ${d.scored}`);
      keyBox.replaceChildren(...drillKeys(this.trainSel, this.pos));
      plays.hidden = this.trainSel !== 'setter';
      place.el.hidden = this.trainSel !== 'spike';
      place.draw(this.pos, this.places[this.pos]);
      go.disabled = !playable(this.trainSel, this.pos);
      // (the Setter Drill's assist is the set's own)
      const [name, v] =
        this.trainSel === 'setter' ? ['Set aim assist', this.settings.setAimAssist] : ['Aim assist', this.settings.aimAssist];
      summary.replaceChildren(`${netLabel(this.settings.womenNet)} · ${name} ${percent(v).toLowerCase()} · `, txt('b', '', 'Change'));
    });
    view.append(list, panel);
    return view;
  }

  // ---------------------------------------------------------------- play

  private buildPlay(): HTMLElement {
    const view = h('section', 'view view-split');
    const list = h('div', 'list-col');
    list.append(txt('h1', 'view-t', 'Play'), txt('p', 'view-s', 'Six a side, you in your position.'));
    const rows = h('div', 'rows');
    rows.setAttribute('role', 'group');
    rows.setAttribute('aria-label', 'Game');
    const buttons = new Map<ModeId, HTMLButtonElement>();
    for (const id of PLAY_MODES) {
      const b = btn('row');
      const main = h('span', 'row-main');
      main.append(txt('span', 'row-t', MODE_INFO[id].title), txt('span', 'row-s', DRILL_INFO[id].short));
      b.append(main, txt('span', 'tag', DRILL_INFO[id].tag));
      b.onclick = () => this.selectMode(id);
      b.ondblclick = () => this.go(id);
      buttons.set(id, b);
      rows.append(b);
    }
    list.append(rows);

    const panel = h('div', 'panel');
    const title = h('h2', 'panel-t');
    const about = h('p', 'panel-b');
    const scored = h('p', 'panel-n');
    const mid = h('div', 'panel-mid');
    const calls = h('div', 'block block-keys');
    const callList = h('div', 'calls');
    for (const c of SETTER_CALLS) {
      const r = h('div', 'call');
      r.append(txt('b', c.kind === 'in' ? '' : c.kind, c.word), txt('span', '', c.means));
      callList.append(r);
    }
    const all = btn('link', 'All controls');
    all.onclick = () => this.setView('learn');
    const plays = btn('link', 'Your plays');
    plays.onclick = () => this.openSheet('plays', plays);
    calls.append(
      txt('div', 'eyebrow', 'Listen for your setter'),
      callList,
      txt(
        'div',
        'block-note',
        'The keys are the ones from the drills. The hint at the bottom of the screen names the key when the ball is yours.',
      ),
      all,
      plays,
    );
    const setup = h('div', 'panel-setup');
    // a match's length (the Mini Rally has no end)
    const length = h('div', 'block');
    length.append(
      txt('div', 'eyebrow', 'Match'),
      this.chipGroup(
        'Match length',
        MATCH_LENGTHS,
        () => BEST_OF.indexOf(this.settings.bestOf),
        (i) => {
          this.settings.bestOf = BEST_OF[i];
          this.cb.settingsChanged();
        },
      ),
    );
    const net = h('div', 'block');
    net.append(
      txt('div', 'eyebrow', 'Net'),
      this.chipGroup(
        'Net height',
        ["Men's 2.43 m", "Women's 2.24 m"],
        () => (this.settings.womenNet ? 1 : 0),
        (i) => {
          this.settings.womenNet = i === 1;
          this.cb.settingsChanged();
        },
      ),
    );
    // the level of play: the league both teams play in (LEVELS)
    const level = h('div', 'block');
    const levelNote = h('div', 'block-note');
    level.append(
      txt('div', 'eyebrow', 'Level'),
      this.chipGroup(
        'Level',
        LEVEL_IDS.map((id) => LEVELS[id].label),
        () => LEVEL_IDS.indexOf(this.settings.level),
        (i) => {
          this.settings.level = LEVEL_IDS[i];
          this.cb.settingsChanged();
        },
      ),
      levelNote,
    );
    this.syncs.push(() => levelNote.replaceChildren(LEVELS[this.settings.level].note));
    setup.append(this.posPicker(), length, level, net);
    mid.append(calls, setup);
    const foot = h('div', 'panel-foot');
    const go = this.playButton('PLAY', () => this.go(this.playSel));
    this.mainBtns.set('play', go);
    foot.append(this.viewPicker(), h('span', 'foot-gap'), go);
    panel.append(title, about, scored, mid, foot);
    this.syncs.push(() => {
      for (const [id, b] of buttons) setOn(b, id === this.playSel);
      const d = DRILL_INFO[this.playSel];
      title.textContent = MODE_INFO[this.playSel].title;
      about.textContent = d.about;
      scored.replaceChildren(txt('b', '', 'Ends'), ` · ${d.scored}`);
      // (not `hidden`: a block's own display rule would win over it)
      length.style.display = this.playSel === 'match' ? '' : 'none';
    });
    view.append(list, panel);
    return view;
  }

  // ---------------------------------------------------------------- learn

  private buildLearn(): HTMLElement {
    const view = h('section', 'view view-split view-learn');
    const list = h('div', 'list-col');
    list.append(txt('h1', 'view-t', 'Learn'), txt('p', 'view-s', 'Lessons that wait for you, and every control.'));
    const lesson = h('div', 'lesson');
    const steps = h('ol', 'steps');
    for (const s of ['Run', 'Jump', 'Draw', 'Hit']) steps.append(txt('li', 'step', s));
    this.lessonGo = btn('play-btn');
    this.lessonGo.onclick = () => (this.cb.tutorialOffer() ? this.cb.playTutorial() : this.cb.replayTutorial());
    lesson.append(
      txt('div', 'eyebrow', 'Tutorial'),
      txt('div', 'lesson-t', 'The spike, in three balls'),
      txt(
        'div',
        'lesson-b',
        'One outside spike, about a minute. The first ball waits for you at each moment, the second is in slow motion, the third is the drill as it is played.',
      ),
      steps,
      this.lessonGo,
    );
    // the serve: one lesson for each serve, the same three balls on the Serve Drill
    const serve = h('div', 'lesson');
    const serveSteps = h('ol', 'steps');
    for (const s of ['Toss', 'Run', 'Jump', 'Draw', 'Hit']) serveSteps.append(txt('li', 'step', s));
    const picks = h('div', 'lesson-picks');
    for (const k of SERVE_KINDS) {
      const b = btn('ghost-btn', SERVE[k].name);
      b.onclick = () => this.cb.playServeLesson(k);
      this.serveGo.set(k, b);
      picks.append(b);
    }
    serve.append(
      txt('div', 'eyebrow', 'Tutorial'),
      txt('div', 'lesson-t', 'The serve, in three balls'),
      txt(
        'div',
        'lesson-b',
        'One lesson for each serve, from the easiest: the standing float (toss, draw, hit), then the jump float and the jump serve, which add the run and the jump. The same three balls: together, slow motion, full speed.',
      ),
      serveSteps,
      picks,
    );
    list.append(lesson, serve);

    const panel = h('div', 'panel');
    const head = h('div', 'block-head');
    const groups = h('div', 'key-groups');
    const draw = () => {
      const dev = this.learnDevice ?? (document.body.classList.contains('touchmode') ? 'touch' : 'kb');
      groups.replaceChildren(
        ...ALL_CONTROLS[dev].map((g) => {
          const box = h('div', 'block');
          box.append(txt('div', 'eyebrow', g.title), keyList(g.rows));
          return box;
        }),
      );
      return dev;
    };
    head.append(
      txt('h2', 'panel-t', 'Controls'),
      this.chipGroup(
        'Controls for',
        ['Keyboard and mouse', 'Touch'],
        () => (draw() === 'touch' ? 1 : 0),
        (i) => (this.learnDevice = i === 1 ? 'touch' : 'kb'),
      ),
    );
    const note = h('p', 'panel-n');
    const sens = btn('link', 'Sensitivity and touch settings');
    sens.onclick = () => this.openSettings(sens);
    note.append('Each drill shows only its own keys before you start, and again when you pause. ', sens);
    panel.append(head, groups, note);
    view.append(list, panel);
    return view;
  }

  // ---------------------------------------------------------------- pause

  private buildPause(): HTMLDivElement {
    const pause = h('div', 'pause');
    pause.setAttribute('role', 'dialog');
    pause.setAttribute('aria-label', 'Paused');
    const box = h('div', 'pause-box');
    const main = h('div', 'pause-main');
    this.pauseEyebrow = h('div', 'eyebrow');
    this.pauseTitle = txt('div', 'pause-t', 'Paused');
    this.endScore = h('div', 'end-score');
    this.endSets = h('div', 'end-sets');
    this.pauseSub = h('div', 'pause-s');
    this.pauseBody = h('div', 'pause-b');
    this.pauseNote = h('div', 'pause-n');
    this.pauseAsk = h('div', 'pause-ask');
    this.pauseAsk.style.display = 'none';
    this.resumeBtn = h('button', 'play-btn');
    this.resumeBtn.type = 'button';
    this.resumeBtn.onclick = () => (this.end ? this.cb.playAgain() : this.cb.resume());
    const restart = btn('ghost-btn', 'Restart drill');
    restart.onclick = () => this.cb.restart();
    // the end of a match: the start screen's Play, where the position is picked, with Match selected
    this.changePosBtn = btn('ghost-btn', 'Change position');
    this.changePosBtn.onclick = () => {
      this.selectMode('match');
      this.cb.quit();
      // (after the start screen is up: a visitor the lesson is still offered to is shown Home first)
      this.setView('play');
    };
    this.quitBtn = btn('ghost-btn quiet', 'Quit to menu');
    this.quitBtn.onclick = () => this.cb.quit();
    const sett = btn('ghost-btn', 'Settings');
    sett.onclick = () => this.openSettings(sett);
    this.pauseOnly = [sett, restart];
    this.skipTutorialBtn = btn('ghost-btn', 'Skip tutorial');
    this.skipTutorialBtn.style.display = 'none';
    this.skipTutorialBtn.onclick = () => this.cb.skipTutorial();
    main.append(
      this.pauseEyebrow,
      this.pauseTitle,
      this.endScore,
      this.endSets,
      this.pauseSub,
      this.pauseBody,
      this.pauseAsk,
      this.resumeBtn,
      restart,
      sett,
      this.skipTutorialBtn,
      this.changePosBtn,
      this.quitBtn,
      this.pauseNote,
      buildTag(),
    );
    this.pauseSide = h('div', 'pause-side');
    box.append(main, this.pauseSide);
    pause.append(box);
    return pause;
  }

  /**
   * The pause menu's right side: the keys of the drill being played, and the settings changed most
   * mid-game. At the end of a match: the player's numbers of it (src/ui/matchEnd.ts).
   */
  private drawPauseSide(): void {
    const playing = this.cb.playing();
    const side = this.pauseSide;
    side.replaceChildren();
    if (this.end) {
      const view = matchEndView(this.end);
      const { nodes, practise } = matchEndSide(view);
      const drill = view.next.drill;
      // the drill that trains it, as the position being played
      if (practise && drill)
        practise.onclick = () => {
          this.showPause(false);
          this.selectMode(drill);
          this.go(drill);
        };
      side.append(...nodes);
      return;
    }
    if (playing) {
      const keys = h('div', 'block');
      keys.append(txt('div', 'eyebrow', 'Keys for this drill'), ...drillKeys(playing.mode, playing.pos));
      side.append(keys);
    }
    const quick = h('div', 'block quick');
    quick.append(txt('div', 'eyebrow', 'Quick settings'));
    const view = h('div', 'set-row choice');
    view.append(txt('span', 'set-l', 'View'), this.viewPicker([]));
    const graphics = h('div', 'set-row choice');
    graphics.append(
      txt('span', 'set-l', 'Graphics'),
      this.graphicsPicker([], () => this.cb.settingsChanged()),
    );
    quick.append(
      view,
      graphics,
      this.sliderRow('Mouse sensitivity', 'sensitivity', (v) => v.toFixed(2), 'only-kb'),
    );
    quick.append(this.sliderRow('Touch aim sensitivity', 'touchSensitivity', (v) => v.toFixed(2), 'only-tc'));
    quick.append(this.sliderRow('Volume', 'volume', percent));
    side.append(quick);
  }

  // ---------------------------------------------------------------- actions

  private go(mode: ModeId): void {
    // no such drill for this position (a libero's Spike Drill, from CONTINUE or the end of a match): Train says why
    if (!playable(mode, this.pos)) {
      this.selectMode(mode);
      if (this.cb.playing()) this.cb.quit();
      this.setView('train');
      return;
    }
    this.mode = mode;
    this.lastPlayed = mode;
    this.played = true;
    this.save();
    // a first-time visitor who went to the drills by the nav has chosen them over the lesson, as Skip does
    if (this.cb.tutorialOffer() === 'new') this.cb.declineTutorial();
    this.cb.play(this.mode, this.pos, this.places[this.pos] ?? null);
  }

  /** remember the last drill and position for the next visit */
  private save(): void {
    try {
      localStorage.setItem(
        'courtfeel.menu',
        JSON.stringify({ mode: this.lastPlayed, pos: this.pos, played: this.played, places: this.places }),
      );
    } catch {
      /* ignore */
    }
  }

  selectPos(id: PositionId): void {
    this.pos = id;
    this.sync();
  }

  /** where `pos` stands in the Spike Drill (one it may not attack from is left as it was) */
  selectPlace(pos: PositionId, at: number): void {
    if (savedPlace(pos, at) !== null) this.places[pos] = at;
    this.sync();
  }

  selectMode(id: ModeId): void {
    this.mode = id;
    if (TRAIN_MODES.includes(id)) this.trainSel = id;
    if (PLAY_MODES.includes(id)) this.playSel = id;
    this.sync();
  }

  showStart(v: boolean): void {
    this.start.style.display = v ? 'flex' : 'none';
    if (!v) return;
    this.syncTutorial();
    this.sync();
    // the lesson is offered on Home, and its main button takes the keyboard when it comes up
    if (this.welcomeVisible) {
      this.setView('home');
      this.welcomeGo.focus({ preventScroll: true });
    }
  }

  private get welcomeVisible(): boolean {
    return this.welcome.style.display !== 'none';
  }

  showPause(v: boolean): void {
    const was = this.pauseVisible;
    this.pause.style.display = v ? 'flex' : 'none';
    if (!v) {
      this.closeSettings();
      this.finished = null;
      this.end = null;
    } else {
      // a match that is over has one thing to say, however the pause came (its own end, Esc, a lost mouse)
      this.end = this.finished ? null : this.cb.matchEnd();
      if (!was) {
        this.drawPauseSide();
        // it opens at the top, wherever it was scrolled to last time
        for (const e of this.pause.querySelectorAll('.pause-box, .pause-main, .pause-side')) e.scrollTop = 0;
        this.resumeBtn.focus();
      }
      this.syncTutorial();
    }
    this.syncPause();
  }

  /**
   * The lesson's three balls are done. The same dialog as the pause menu (so Esc, the pointer
   * and touch behave as they do there), saying so and offering what to do next: carry on in
   * the Spike Drill you are standing in, or go and choose another drill. `clean`: the last
   * ball was a Perfect or a Good.
   */
  showFinished(clean: boolean, lesson: Lesson = 'spike', suggest: HelpLevel | null = null): void {
    this.finished = clean ? 'clean' : 'done';
    this.finishedLesson = lesson;
    this.suggested = lesson === 'spike' ? suggest : null;
    this.drawLevelSuggest();
    // "Choose another drill" lands on the drills
    this.setView('train');
    this.showPause(true);
  }

  private syncPause(): void {
    const f = this.finished;
    const end = this.end ? matchEndView(this.end) : null;
    const playing = this.cb.playing();
    this.pause.setAttribute('aria-label', end ? 'Match over' : f ? 'Tutorial complete' : 'Paused');
    this.pause.classList.toggle('end', !!end);
    this.pauseEyebrow.textContent = end?.label ?? '';
    this.pauseEyebrow.style.display = end ? '' : 'none';
    this.pauseTitle.textContent = end ? end.title : f ? "You're on the court." : 'Paused';
    this.pauseTitle.classList.toggle('win', end?.won === true);
    this.pauseTitle.classList.toggle('lose', end?.won === false);
    this.endScore.textContent = end?.score ?? '';
    this.endScore.style.display = end ? '' : 'none';
    // each set's points, in the colour of who took it (and "won" or "lost" for a screen reader)
    this.endSets.replaceChildren(
      ...(end?.sets ?? []).map((s) => {
        const e = txt('span', s.won ? 'won' : 'lost', s.text);
        e.setAttribute('aria-label', `${s.text}, ${s.won ? 'won' : 'lost'}`);
        return e;
      }),
    );
    this.endSets.style.display = end?.sets.length ? '' : 'none';
    this.pauseSub.textContent = playing ? `${MODE_INFO[playing.mode].title} · ${POSITIONS[playing.pos].name}` : '';
    this.pauseSub.style.display = playing && !f && !end ? '' : 'none';
    const lesson = this.finishedLesson;
    const serve = lesson !== 'spike';
    const what = serve
      ? `the ${SERVE[lesson].name.toLowerCase()}: ${lesson === 'float' ? 'toss, draw, hit' : 'toss, run, jump, draw, hit'}`
      : 'the spike: run, jump, draw, hit';
    this.pauseBody.textContent = !f
      ? ''
      : f === 'clean'
        ? `That is ${what}. The tutorial is done.`
        : 'That is the tutorial. The timing comes with reps.';
    this.pauseBody.style.display = f ? '' : 'none';
    this.pauseNote.innerHTML = serve
      ? 'The <b>Serve Drill</b> is under Train, with all three serves, and the other serve lessons under Learn.'
      : 'The <b>Spike Drill</b> is under Train, and the <b>tutorial</b> under Learn.';
    this.pauseNote.style.display = f ? '' : 'none';
    this.pauseAsk.style.display = f && this.suggested ? '' : 'none';
    this.resumeBtn.innerHTML = end
      ? 'PLAY AGAIN<kbd class="only-kb">N</kbd>'
      : f
        ? serve
          ? 'KEEP SERVING'
          : 'KEEP HITTING'
        : 'RESUME<kbd class="only-kb">ESC</kbd>';
    this.changePosBtn.style.display = end ? '' : 'none';
    this.quitBtn.textContent = f ? 'Choose another drill' : 'Quit to menu';
    for (const b of this.pauseOnly) b.style.display = f || end ? 'none' : '';
  }

  /**
   * The end of the spike lesson offers another help level only when the reps said so
   * (`suggestHelpLevel`): one click switches, and doing nothing keeps the level as it is.
   */
  private drawLevelSuggest(): void {
    const to = this.suggested;
    if (!to) {
      this.pauseAsk.replaceChildren();
      return;
    }
    const less = HELP_LEVEL_IDS.indexOf(to) > HELP_LEVEL_IDS.indexOf(helpLevelOf(this.settings) as HelpLevel);
    const go = btn('ghost-btn', `Switch to: ${HELP_COPY[to].name}`);
    go.onclick = () => {
      applyHelpLevel(this.settings, to);
      this.cb.settingsChanged();
      go.textContent = `Now: ${HELP_COPY[to].name}`;
      go.disabled = true;
    };
    this.pauseAsk.replaceChildren(
      txt('div', 'pause-ask-q', less ? 'That came easily. Try it with less help?' : 'Want more help with your run?'),
      txt('div', 'pause-n', HELP_COPY[to].what),
      go,
      txt('div', 'pause-n', 'Change it any time in Settings, Assists.'),
    );
  }

  // ---------------------------------------------------------------- the lesson's first question

  private buildLevelAsk(): HTMLDivElement {
    const ask = h('div', 'pause level-ask');
    ask.setAttribute('role', 'dialog');
    ask.setAttribute('aria-modal', 'true');
    ask.setAttribute('aria-label', 'How much have you played games like this?');
    const box = h('div', 'level-box');
    const list = h('div', 'level-list');
    HELP_LEVEL_IDS.forEach((id, i) => {
      const c = HELP_COPY[id];
      const b = btn('level-opt');
      const name = txt('span', 'level-name', c.name);
      if (id === RECOMMENDED_LEVEL) name.append(txt('span', 'level-rec', 'Recommended'));
      // how much help, as a meter: full for a beginner, empty for an expert
      const meter = h('span', 'level-meter');
      meter.setAttribute('aria-hidden', 'true');
      const help = HELP_LEVEL_IDS.length - 1 - i;
      for (let k = 0; k < HELP_LEVEL_IDS.length - 1; k++) meter.append(h('i', k < help ? 'full' : ''));
      const words = h('span', 'level-words');
      words.append(name, txt('span', 'level-what', c.what));
      b.append(words, meter);
      b.onclick = () => {
        applyHelpLevel(this.settings, id);
        this.cb.settingsChanged();
        const go = this.levelGo;
        this.closeLevelAsk();
        go?.();
      };
      this.levelBtns.set(id, b);
      list.append(b);
    });
    const back = btn('ghost-btn quiet', 'Back');
    back.onclick = () => this.closeLevelAsk();
    box.append(
      txt('div', 'level-t', 'How much have you played games like this?'),
      txt('div', 'level-b', 'Sets how much the game helps you. Change it any time in Settings.'),
      list,
      back,
    );
    ask.append(box);
    return ask;
  }

  /**
   * The spike lesson's first question (Gran Turismo 7 asks before the first race): how much the
   * player has played games like this. Each answer sets every assist (`HELP_LEVELS`), then `go`
   * starts the lesson. The level they are on is marked, and has the keyboard.
   */
  askHelpLevel(go: () => void): void {
    this.levelGo = go;
    const at = helpLevelOf(this.settings);
    for (const [id, b] of this.levelBtns) setOn(b, id === at);
    this.levelAsk.style.display = 'flex';
    this.start.inert = true;
    this.pause.inert = true;
    this.levelBtns.get(at === 'custom' || at === 'unset' ? RECOMMENDED_LEVEL : at)?.focus({ preventScroll: true });
  }

  private closeLevelAsk(): void {
    this.levelGo = null;
    this.levelAsk.style.display = 'none';
    this.start.inert = false;
    this.pause.inert = false;
  }

  /** Home's welcome or its Continue, Learn's lesson button and the pause-menu skip, from the stored flag and the live session */
  syncTutorial(): void {
    const offer = this.cb.tutorialOffer();
    this.welcome.style.display = offer ? '' : 'none';
    this.homeBack.style.display = offer ? 'none' : '';
    if (offer) {
      this.welcomeTitle.textContent = offer === 'resume' ? 'Welcome back' : 'First time here?';
      this.welcomeGo.textContent = offer === 'resume' ? 'CONTINUE THE TUTORIAL' : 'START THE TUTORIAL';
    }
    // Enter on Home takes the lesson while it is offered
    this.mainBtns.set('home', offer ? this.welcomeGo : this.continueBtn);
    this.lessonGo.textContent = offer === 'resume' ? 'CONTINUE' : offer ? 'START' : 'TAKE IT AGAIN';
    const done = this.cb.serveLessonsDone();
    for (const [k, b] of this.serveGo) {
      b.textContent = (done.includes(k) ? '✓ ' : '') + SERVE[k].name;
      b.classList.toggle('done', done.includes(k));
    }
    this.skipTutorialBtn.style.display = this.cb.tutorialActive() ? '' : 'none';
  }

  get pauseVisible(): boolean {
    return this.pause.style.display !== 'none';
  }

  /** the count back into play: `n` big in the middle while the court fades in, null when it is over */
  showCount(n: number | null): void {
    if (n === null) return this.count.replaceChildren();
    // the dim is there for the whole count, and fades over it. The number is new each time, so it pops.
    if (!this.count.firstChild) {
      const dim = h('div', 'count-dim');
      dim.style.animationDuration = `${n * RESUME.stepS}s`;
      this.count.append(dim);
    }
    this.count.querySelector('.count-n')?.remove();
    this.count.append(h('div', 'count-n', String(n)));
  }

  /** a sheet (Settings or Athlete) is open over the start screen or the pause menu */
  get settingsVisible(): boolean {
    return this.settingsOpen;
  }

  /**
   * What's new, once per version: on the start screen only (never over a drill, which a link can
   * open straight away; it waits for the menu), and never on a first visit, where the lesson comes
   * first. Who sees what, and what is written down, is `whatsNewDue`'s (src/ui/whatsNew.ts).
   */
  showWhatsNewIfDue(): void {
    if (this.start.style.display === 'none' || this.settingsOpen) return;
    let lastSeen: string | null = null;
    try {
      lastSeen = localStorage.getItem(NEWS_KEY);
    } catch {
      /* storage blocked: read as none yet. The write below fails too, so nothing shows */
    }
    const remember = (version: string): boolean => {
      try {
        localStorage.setItem(NEWS_KEY, version);
        return true;
      } catch {
        // storage full or blocked: unwritten notes would show on every visit, so whatsNewDue shows none
        return false;
      }
    };
    const list = whatsNewDue({ lastSeen, build: BUILD.version, played: this.played, lesson: this.cb.tutorialOffer() }, remember);
    if (!list.length) return;
    this.news = list;
    this.openSheet('news');
  }

  /** every release up to this build, opened by hand (from Home or the Beta note) */
  private openNews(opener: HTMLElement): void {
    this.news = releasesUpTo(BUILD.version);
    this.openSheet('news', opener);
  }

  // ---------------------------------------------------------------- sheets

  openSettings(opener?: HTMLElement): void {
    this.openSheet('settings', opener);
  }

  private openSheet(id: SheetId, opener?: HTMLElement): void {
    // switching between the two sheets keeps the button that opened the first
    if (!this.settingsOpen) this.settingsOpener = opener ?? null;
    this.sheet.dataset.sheet = id;
    this.sheet.setAttribute('aria-label', SHEET_NAME[id]);
    this.sheet.replaceChildren(
      id === 'settings'
        ? this.buildSettings()
        : id === 'athlete'
          ? this.buildAthlete()
          : id === 'news'
            ? this.buildNews()
            : this.buildPlays(),
    );
    this.sheet.style.display = 'flex';
    this.settingsOpen = true;
    // the screens underneath are out of reach while it is open (Tab stays in the sheet)
    this.start.inert = true;
    this.pause.inert = true;
    // What's new is read, not set: GOT IT takes the keyboard, not the first Try it
    const first =
      id === 'news'
        ? undefined
        : [...this.sheet.querySelectorAll<HTMLElement>('.sheet-body input, .sheet-body button')].find((e) => e.offsetParent !== null);
    (first ?? this.sheet.querySelector<HTMLElement>('.sheet-head .play-btn'))?.focus({ preventScroll: true });
  }

  closeSettings(): void {
    if (!this.settingsOpen) return;
    this.sheet.style.display = 'none';
    this.sheet.replaceChildren();
    this.settingsOpen = false;
    this.start.inert = false;
    this.pause.inert = false;
    // the screens underneath show the position and some settings
    if (this.pauseVisible) this.drawPauseSide();
    else this.sync();
    // back to the button that opened it, if it is still on screen
    const o = this.settingsOpener;
    this.settingsOpener = null;
    if (o?.isConnected && o.offsetParent !== null) o.focus();
  }

  /**
   * The What's new sheet: each release's title, its highlights with why and a Try it into the
   * drill, then New, Changed and Fixed (a group with nothing in it is left out).
   */
  private buildNews(): HTMLElement {
    const box = h('div', 'sheet-box');
    const head = h('div', 'sheet-head');
    const done = btn('play-btn', 'GOT IT');
    done.onclick = () => this.closeSettings();
    head.append(txt('h1', 'view-t', "What's new"), h('span', 'foot-gap'), done);
    const body = h('div', 'sheet-body news-body');
    for (const r of this.news) {
      const rel = h('section', 'news-rel');
      rel.append(txt('p', 'eyebrow', `v${r.version}`), txt('h2', 'news-title', r.title));
      const hl = h('div', 'news-highlights');
      for (const x of r.highlights) {
        const card = h('div', 'news-hl');
        card.append(txt('div', 'news-hl-t', x.title), txt('div', 'news-hl-why', x.why));
        if (x.tryIt) {
          const { mode, pos } = x.tryIt;
          const go = btn('ghost-btn news-try', `Try it: ${MODE_INFO[mode].title} · ${POSITIONS[pos].short}`);
          // the way PLAY goes: the drill is remembered for CONTINUE, and a first-timer has chosen it over the lesson
          go.onclick = () => {
            this.closeSettings();
            this.selectPos(pos);
            this.selectMode(mode);
            this.go(mode);
          };
          card.append(go);
        }
        hl.append(card);
      }
      rel.append(hl);
      const groups: [string, string[] | undefined][] = [
        ['New', r.added],
        ['Changed', r.changed],
        ['Fixed', r.fixed],
      ];
      for (const [name, lines] of groups) {
        if (!lines?.length) continue;
        const g = h('div', 'news-group');
        const ul = h('ul');
        for (const l of lines) ul.append(txt('li', '', l));
        g.append(txt('h3', 'news-group-t', name), ul);
        rel.append(g);
      }
      body.append(rel);
    }
    body.append(txt('p', 'news-foot', 'Played it? Tell us how it felt.'));
    box.append(head, body);
    return box;
  }

  /** a sheet's top row: its name, the way to the other sheet, and DONE */
  private sheetHead(title: string, other: SheetId): HTMLElement {
    const head = h('div', 'sheet-head');
    const swap = btn('ghost-btn', SHEET_NAME[other]);
    swap.onclick = () => this.openSheet(other);
    const done = btn('play-btn', 'DONE');
    done.onclick = () => this.closeSettings();
    head.append(txt('h1', 'view-t', title), h('span', 'foot-gap'), swap, done);
    return head;
  }

  /** a labelled slider for one numeric setting: it applies as it moves */
  private sliderRow(label: string, key: NumericSettingKey, fmt: (v: number) => string, cls = '', help = ''): HTMLElement {
    const s = this.settings;
    const { min, max, step } = SETTING_RANGES[key];
    const row = h('label', `set-row ${cls}`.trim());
    const val = txt('span', 'set-val', fmt(s[key]));
    const inp = h('input');
    inp.type = 'range';
    inp.min = String(min);
    inp.max = String(max);
    inp.step = String(step);
    inp.value = String(s[key]);
    inp.oninput = () => {
      const v = parseFloat(inp.value);
      if (!Number.isFinite(v)) return;
      s[key] = v;
      val.textContent = fmt(v);
      this.cb.settingsChanged();
      for (const f of this.settingsRedraw) f();
    };
    row.append(this.rowText(label, help), inp, val);
    return row;
  }

  private rowText(label: string, help = ''): HTMLElement {
    const text = h('span', 'set-text');
    text.append(txt('span', 'set-l', label));
    if (help) text.append(txt('span', 'set-help', help));
    return text;
  }

  private buildSettings(): HTMLElement {
    const s = this.settings;
    const box = h('div', 'sheet-box');
    // (rows that show more than their own setting redraw on every change)
    const redraw: (() => void)[] = [];
    this.settingsRedraw = redraw;
    const changed = () => {
      this.cb.settingsChanged();
      for (const f of redraw) f();
    };
    const body = h('div', 'sheet-body settings-body');
    // one tab per group: the rail picks which group's settings are shown
    const rail = h('div', 'rail');
    rail.setAttribute('role', 'tablist');
    rail.setAttribute('aria-label', 'Settings groups');
    const panels = h('div', 'set-panels');
    const tabs: { tab: HTMLButtonElement; panel: HTMLElement }[] = [];
    const show = (n: number, focus = false) => {
      this.settingsTab = n;
      tabs.forEach(({ tab, panel }, i) => {
        const on = i === n;
        tab.classList.toggle('on', on);
        tab.setAttribute('aria-selected', String(on));
        // only the tab in use is a Tab stop; the arrow keys move between tabs
        tab.tabIndex = on ? 0 : -1;
        panel.hidden = !on;
      });
      if (focus) tabs[n].tab.focus({ preventScroll: true });
    };

    const sw = (label: string, key: BooleanSettingKey, help = '') => {
      const row = h('div', 'set-row choice');
      const b = h('button', 'switch', '<span class="switch-state"></span><span class="switch-track"><i></i></span>');
      b.type = 'button';
      b.setAttribute('role', 'switch');
      b.setAttribute('aria-label', label);
      const state = b.querySelector('.switch-state')!;
      const draw = () => {
        b.setAttribute('aria-checked', String(s[key]));
        state.textContent = s[key] ? 'On' : 'Off';
      };
      b.onclick = () => {
        s[key] = !s[key];
        draw();
        changed();
      };
      draw();
      row.append(this.rowText(label, help), b);
      return row;
    };
    /** a choice of a few: one chip each */
    const seg = (label: string, options: readonly string[], at: () => number, pick: (i: number) => void, help = '') => {
      const row = h('div', 'set-row choice');
      const chips = this.chipGroup(
        label,
        options,
        at,
        (i) => {
          pick(i);
          changed();
        },
        redraw,
      );
      row.append(this.rowText(label, help), chips);
      return row;
    };
    /** a group's part with a heading of its own: a card beside the group's other parts */
    const part = (title: string, rows: HTMLElement[]) => {
      const card = h('section', 'set-part');
      card.append(txt('h2', 'eyebrow', title), ...rows);
      return card;
    };
    /** one tab: its rows under its title, or its parts (each with its own heading) */
    const group = (icon: IconName, title: string, rows: HTMLElement[], parts: HTMLElement[] = []) => {
      const n = tabs.length;
      const id = `set-${icon}`;
      const panel = h('section', parts.length ? 'set-group parted' : 'set-group');
      panel.id = `${id}-panel`;
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', `${id}-tab`);
      if (parts.length) panel.append(...parts);
      else panel.append(txt('h2', 'eyebrow', title), ...rows);
      panels.append(panel);
      const tab = h('button', 'rail-btn', `${ICONS[icon]}<span>${title}</span>`);
      tab.type = 'button';
      tab.id = `${id}-tab`;
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-controls', panel.id);
      tab.setAttribute('aria-label', title);
      tab.onclick = () => show(n);
      tab.onkeydown = (e) => {
        const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
        if (!step) return;
        e.preventDefault();
        show((n + step + tabs.length) % tabs.length, true);
      };
      rail.append(tab);
      tabs.push({ tab, panel });
    };
    const two = (v: number) => v.toFixed(2);
    const touchModes: Settings['touchControls'][] = ['auto', 'on', 'off'];
    group('controls', 'Controls', [
      this.sliderRow('Mouse sensitivity', 'sensitivity', two),
      sw('Invert Y', 'invertY'),
      sw(
        'Auto sprint',
        'autoSprint',
        'You always move at full pace, so an approach needs only W. Hold Shift to walk. On a phone the stick sprints however far you push it.',
      ),
      seg(
        'Touch controls',
        ['Auto', 'On', 'Off'],
        () => touchModes.indexOf(s.touchControls),
        (i) => (s.touchControls = touchModes[i]),
        'Auto turns them on for touch screens.',
      ),
      this.sliderRow('Touch aim sensitivity', 'touchSensitivity', two),
      sw('Key hints', 'keyHints', 'The line at the bottom of the screen: what to press now.'),
      sw(
        'Flashback tip',
        'flashbackTip',
        'Mini Rally and Match: after your own mistake, a small tip at the bottom that you can rewind. X does it at any time, tip or not.',
      ),
    ]);
    group('camera', 'Camera', [
      seg(
        'View',
        ['Third person', 'First person'],
        () => (s.firstPerson ? 1 : 0),
        (i) => (s.firstPerson = i === 1),
        'V switches while you play (on a phone: View in the pause menu).',
      ),
      this.sliderRow('Field of view', 'fov', (v) => `${v.toFixed(0)}°`, 'only-kb'),
      this.sliderRow('Field of view', 'touchFov', (v) => `${v.toFixed(0)}°`, 'only-tc'),
      this.sliderRow('Camera shake', 'shake', percent),
      sw('Perfect-spike replays', 'replays'),
    ]);
    /** one section of the picture; the level above shows which preset they make together */
    const section = (id: GraphicsSection, help: string) => {
      const { label, options } = GRAPHICS_SECTIONS[id];
      const ids = Object.keys(options);
      return seg(
        label,
        Object.values(options).map((o) => o.label),
        () => ids.indexOf(s.graphics[id]),
        (i) => (s.graphics = { ...s.graphics, [id]: ids[i] }),
        help,
      );
    };
    const level = h('div', 'set-row choice');
    level.append(
      this.rowText('Graphics', 'Sets every section under Advanced at once. Change one there and it is Custom.'),
      this.graphicsPicker(redraw, changed),
    );
    group(
      'graphics',
      'Graphics',
      [],
      [
        part('Graphics', [
          level,
          seg(
            'Frame rate limit',
            FPS_LIMIT_IDS.map((id) => (id === 'unlimited' ? 'Unlimited' : id)),
            () => FPS_LIMIT_IDS.indexOf(s.fpsLimit),
            (i) => (s.fpsLimit = FPS_LIMIT_IDS[i]),
            'The most frames a second. Lower keeps your device cooler and quieter. Unlimited goes as fast as your screen.',
          ),
          seg(
            'Performance monitor',
            PERF_MONITOR_IDS.map((id) => PERF_MONITOR_LABELS[id]),
            () => PERF_MONITOR_IDS.indexOf(s.perfMonitor),
            (i) => (s.perfMonitor = PERF_MONITOR_IDS[i]),
            'One line in the corner while you play. Detailed adds the 1% low (the stutters) and what the CPU and the GPU take for each frame.',
          ),
        ]),
        part('Advanced', [
          section('resolution', "How sharp the picture is. Full is your screen's own pixels."),
          section('venue', 'The stands, the crowd and what is around the court.'),
          section('floor', 'The boards and the reflections. Very low is one plain colour, with every line still there.'),
          section('players', 'How finely the bodies are shaped, and how they take the light.'),
          section('effects', 'How sharp the shadows are, and the glow round bright lights.'),
        ]),
      ],
    );
    // Each control does the one thing it names, for one skill. In each part: the main control, the
    // timing help, then where to be (and, for the set, where it goes and who you pick)
    const byFeel = Math.round((ASSIST.setByFeel - 1) * 100);
    /** the help levels: one chip each sets every assist below; any one changed after is Custom */
    const helpLevel = () => {
      const row = h('div', 'set-row choice help-level');
      const chips = h('div', 'chips');
      chips.setAttribute('role', 'group');
      chips.setAttribute('aria-label', 'Help level');
      const buttons = HELP_LEVEL_IDS.map((id) => {
        const b = btn('chip', HELP_COPY[id].name);
        b.onclick = () => {
          applyHelpLevel(s, id);
          changed();
          // every row below shows its new value
          this.openSheet('settings');
          this.sheet.querySelector<HTMLElement>('.help-level .chip.on')?.focus({ preventScroll: true });
        };
        chips.append(b);
        return b;
      });
      const custom = txt('span', 'chip on custom-chip', 'Custom');
      chips.append(custom);
      const text = this.rowText('Help level', ' ');
      const help = text.querySelector<HTMLElement>('.set-help');
      const draw = () => {
        const at = helpLevelOf(s);
        buttons.forEach((b, i) => setOn(b, HELP_LEVEL_IDS[i] === at));
        custom.style.display = at === 'custom' ? '' : 'none';
        // a player who has picked no level yet is asked to pick one, not told it is Custom
        if (help)
          help.textContent =
            at === 'unset'
              ? 'No level picked yet: pick how much you have played games like this, and it sets every assist below at once.'
              : 'Sets every assist below at once, by how much you have played games like this. Change one and it is Custom.';
      };
      draw();
      redraw.push(draw);
      row.append(text, chips);
      return row;
    };
    group(
      'assists',
      'Assists',
      [],
      [
        part('All assists', [helpLevel()]),
        part('Hitting, passing and blocking', [
          this.sliderRow(
            'Aim assist',
            'aimAssist',
            percent,
            '',
            'Your body only: a little more reach, a drift towards the ball in the air, and a dive turned and timed for it. 0 is off.',
          ),
          this.sliderRow(
            'Approach assist',
            'approachAssist',
            percent,
            '',
            'Your run to a set to you: your body follows the perfect approach, slowly at low values, all of it at 100%. The jump and the swing stay yours. 0 is off.',
          ),
          sw('Spike timing collar', 'spikeCollar', 'In the air, the arc around the crosshair: gold when a swing now is Perfect.'),
          sw('Spike slow-mo', 'slowmoAssist', 'Time slows as the ball reaches you in the air.'),
          sw(
            'Run-up spot and timing',
            'runUpGuide',
            'Where to take off, and two rings that close onto a small circle: run as the white one meets it, jump as the gold one does. Spike Drill and Mini Rally; the Serve Drill shows GO.',
          ),
          sw('Landing marker', 'landingMarker', 'A ring where the ball will land. It closes in as the ball drops.'),
        ]),
        part('Setting', [
          seg(
            'Set difficulty',
            SET_LEVEL_IDS.map((id) => SET_LEVELS[id].label),
            () => SET_LEVEL_IDS.indexOf(s.setLevel),
            (i) => (s.setLevel = SET_LEVEL_IDS[i]),
            'How wide the green is. The bar and the slow-mo are the same on every level.',
          ),
          sw(
            'Set ring and bar',
            'setRing',
            `The ring on the ball says when to catch, the bar beside it when to release. Off, you set by feel: no timing cue, and every window ${byFeel}% wider.`,
          ),
          sw('Set slow-mo', 'setSlowmo', 'Time slows for the catch, and more while the ball loads in your hands.'),
          sw('Auto jump set', 'autoJumpSet', 'Off a pass in system your body jumps for the set by itself. Off: Space jumps.'),
          sw(
            'Auto help call',
            'autoHelp',
            "Mini Rally: when you can't get to a pass and a team-mate can, HELP is called for you as the setter reads it, and they take it. Off: only H calls it.",
          ),
          this.sliderRow(
            'Set aim assist',
            'setAimAssist',
            percent,
            '',
            'Your body only: the last steps onto the spot, the drift in a jump set, a little more reach. 0 is off.',
          ),
          sw('Set arc and hitter marker', 'setArc', 'Who your set goes to: their call over the hitter, and the set as a dotted arc.'),
          sw('Hitter spots on the floor', 'hitterSpots', 'A ring on the floor where each hitter hits from.'),
          sw('Keep my pick', 'keepSetPick', 'The hitter you picked stays picked for the next ball. Off: each ball starts on the outside.'),
        ]),
        part('Match', [
          seg(
            'Rotation map',
            ['Where they stand', 'Places 1 to 6', 'Off'],
            () => ROTATION_MAP.indexOf(s.rotationMap),
            (i) => (s.rotationMap = ROTATION_MAP[i]),
            'Between rallies, a small map of your side of the court, and if you are in rotation. M, or a tap on it, goes between where everyone stands and their places.',
          ),
          seg(
            'Rotation lines on the floor',
            ['Rec and Club', 'Every level', 'Off'],
            () => ROTATION_LINES.indexOf(s.rotationLines),
            (i) => (s.rotationLines = ROTATION_LINES[i]),
            'At their serve, a line to each team-mate you must stay in order with: green in rotation, red and broken when you are out.',
          ),
        ]),
      ],
    );
    group('sound', 'Sound', [this.sliderRow('Volume', 'volume', percent)]);
    group('court', 'Court', [
      seg(
        'Net height',
        ["Men's 2.43 m", "Women's 2.24 m"],
        () => (s.womenNet ? 1 : 0),
        (i) => (s.womenNet = i === 1),
      ),
      seg(
        'Venue',
        VENUE_IDS.map((id) => VENUES[id].name),
        // the venue the court is standing in, which a link's `venue=` can make differ from the saved one
        () => VENUE_IDS.indexOf(this.cb.venue()),
        (i) => this.cb.pickVenue(VENUE_IDS[i]),
        'Where the court stands. The court and the net are the same everywhere. Outdoors there is no ceiling.',
      ),
    ]);

    show(Math.min(this.settingsTab, tabs.length - 1));

    // every group back to the defaults, in two presses (the athlete is not touched)
    const reset = btn('ghost-btn', 'Reset to defaults');
    let armed = false;
    reset.onclick = () => {
      if (!armed) {
        armed = true;
        reset.textContent = 'Reset every group?';
        return;
      }
      const d = this.cb.defaultSettings();
      Object.assign(s, { ...d, bodies: s.bodies, hand: s.hand, hitStyles: s.hitStyles });
      changed();
      this.openSheet('settings');
    };
    reset.onblur = () => {
      armed = false;
      reset.textContent = 'Reset to defaults';
    };
    // under the panel: it resets every group, not only the one shown
    const foot = h('div', 'set-foot');
    foot.append(txt('p', 'rail-note', 'Height, jump, power, your hitting hand and how you hit are under Athlete.'), reset);
    const main = h('div', 'set-main');
    main.append(panels, foot);
    body.append(rail, main);
    box.append(this.sheetHead('Settings', 'athlete'), body);
    return box;
  }

  /** Plays: design your own play and put it on the play wheel (src/ui/playDesigner.ts) */
  private buildPlays(): HTMLElement {
    const box = h('div', 'sheet-box');
    box.append(this.sheetHead('Plays', 'settings'), buildPlayDesigner());
    return box;
  }

  /**
   * Athlete: your position, and your hitting hand, how you hit, height, vertical jump and spike power for it
   * (only your player, never the AI). The cards' stat bars follow the sliders.
   */
  private buildAthlete(): HTMLElement {
    const s = this.settings;
    const box = h('div', 'sheet-box');
    const body = h('div', 'sheet-body athlete-body');
    const changed = () => this.cb.settingsChanged();
    // On the start screen a card picks your position. From the pause menu the drill keeps the position it
    // started with, so a card only picks whose body the sliders edit (it opens on the one being played).
    const playing = this.cb.playing();
    let edit: PositionId = playing?.pos ?? this.pos;

    const left = h('div', 'athlete-left');
    const cards = h('div', 'pos-row');
    cards.setAttribute('role', 'group');
    cards.setAttribute('aria-label', 'Position');
    const cardOf = new Map<PositionId, HTMLButtonElement>();
    const side = h('div', 'body-set');
    const drawCards = () => {
      const stats = athleteStats(s.bodies);
      for (const [id, c] of cardOf) {
        const p = POSITIONS[id];
        const on = id === edit;
        const b = resolveBody(id, s.bodies[id]);
        setOn(c, on);
        c.innerHTML = `<span class="pos-top"><span class="pos-short">${p.short}</span>${courtGlyph(id, on)}</span>
          <span class="pos-name">${p.name}</span><span class="pos-blurb">${p.blurb}</span>
          ${stats[id]
            .map(
              (st) =>
                `<span class="stat stat-${st.tier}"><span class="stat-head"><span>${st.label}</span><b>${st.value}</b></span><span class="stat-track"><i style="width:${Math.round(st.frac * 100)}%"></i></span></span>`,
            )
            .join('')}
          <span class="pos-h">${b.height.toFixed(2)} m${isCustomBody(id, s.bodies[id]) ? ' · <b>custom</b>' : ''}${s.hand === 'left' ? ' · <b>lefty</b>' : ''}</span>`;
      }
    };
    const drawBody = () => {
      const id = edit;
      const p = POSITIONS[id];
      side.replaceChildren(
        txt('div', 'eyebrow', `Your body as ${p.name}`),
        txt('div', 'set-help', 'Only your player changes, never the AI. It applies right away.'),
      );
      // one hand for every position: spikes, tips and serves (passing, setting and blocking use both hands)
      const handRow = h('div', 'set-row choice');
      const hands = h('div', 'chips');
      hands.setAttribute('role', 'group');
      hands.setAttribute('aria-label', 'Hitting hand');
      const handBtns = (['right', 'left'] as const).map((hand) => {
        const b = btn('chip', hand === 'right' ? 'Right' : 'Left');
        b.onclick = () => {
          s.hand = hand;
          handBtns.forEach((x, n) => setOn(x, (n === 1) === (s.hand === 'left')));
          drawHits();
          drawCards();
          changed();
        };
        hands.append(b);
        return b;
      });
      handBtns.forEach((x, n) => setOn(x, (n === 1) === (s.hand === 'left')));
      handRow.append(this.rowText('Hitting hand'), hands);
      side.append(handRow);

      // how you hit, for this position: the looks only (until you pick, the one for the position and your hand)
      const hitRow = h('div', 'set-row stack');
      const hits = h('div', 'chips hit-styles');
      hits.setAttribute('role', 'group');
      hits.setAttribute('aria-label', 'Hitting style');
      const hitNote = txt('span', 'set-help', '');
      hitNote.setAttribute('aria-live', 'polite');
      const hitBtns = HIT_STYLES[hitRole(id)].map((style) => {
        const b = btn('chip', style.name);
        b.onclick = () => {
          s.hitStyles[id] = style.id;
          drawHits();
          sum();
          changed();
        };
        hits.append(b);
        return b;
      });
      const drawHits = () => {
        const mine = yourHitStyle(id, s.hand, s.hitStyles);
        HIT_STYLES[hitRole(id)].forEach((style, n) => setOn(hitBtns[n], style === mine));
        hitNote.textContent = `${mine.look}. From film of ${mine.after}. How it looks only: power, reach and timing stay the same.`;
      };
      drawHits();
      hitRow.append(this.rowText('Hitting style'), hits, hitNote);
      side.append(hitRow);

      const reach = h('div', 'reach');
      const defaults = h('div', 'set-help');
      const reset = btn('ghost-btn body-reset', `Reset ${p.short} to defaults`);
      const sum = () => {
        const b = resolveBody(id, s.bodies[id]);
        reach.replaceChildren(txt('span', '', 'Spike reach'), txt('b', '', `${spikeReach(b).toFixed(2)} m`));
        reset.disabled = !isCustomBody(id, s.bodies[id]) && !s.hitStyles[id];
      };
      const slider = (label: string, key: keyof BodyOverride) => {
        const lim = BODY[key];
        const v0 = resolveBody(id, s.bodies[id])[key];
        const row = h('label', 'set-row stack');
        const val = txt('span', 'set-val', BODY_FMT[key](v0));
        const inp = h('input');
        inp.type = 'range';
        inp.min = String(lim.min);
        inp.max = String(lim.max);
        inp.step = String(lim.step);
        inp.value = String(v0);
        inp.dataset.body = key;
        inp.oninput = () => {
          const v = parseFloat(inp.value);
          if (!Number.isFinite(v)) return;
          setBodyValue(s.bodies, id, key, v);
          val.textContent = BODY_FMT[key](v);
          sum();
          drawCards();
          changed();
        };
        const head = h('span', 'set-head');
        head.append(txt('span', 'set-l', label), val);
        row.append(head, inp);
        side.append(row);
      };
      slider('Height', 'height');
      slider('Vertical jump', 'jump');
      slider('Spike power', 'power');
      defaults.textContent = `${p.short} default: ${p.height.toFixed(2)} m · ${Math.round(p.jump * 100)} cm · ${Math.round(topSpikeKmh(p.power))} km/h`;
      reset.onclick = () => {
        delete s.bodies[id];
        delete s.hitStyles[id];
        changed();
        drawCards();
        drawBody();
        // the button was redrawn: keep the keyboard in the panel
        side.querySelector<HTMLElement>('input')?.focus({ preventScroll: true });
      };
      side.append(reach, defaults, reset);
      sum();
    };
    for (const id of POSITION_IDS) {
      const c = btn('pos-card');
      c.onclick = () => {
        edit = id;
        if (!playing) {
          this.pos = id;
          this.save();
        }
        drawCards();
        drawBody();
      };
      cardOf.set(id, c);
      cards.append(c);
    }
    const legend = h(
      'div',
      'legend',
      '<span class="stat-best"><i></i>Best of the five</span><span class="stat-strong"><i></i>Strong</span><span class="stat-base"><i></i>Not this position\'s job</span><span class="legend-n">The dot is where you start on your side of the net.</span>',
    );
    left.append(
      txt(
        'p',
        'view-s',
        playing
          ? `You are playing as ${POSITIONS[playing.pos].name}. Pick a card to set up another position's body; you change position on the start screen.`
          : 'Your position. You can still switch for a single drill from its panel.',
      ),
      cards,
      legend,
    );
    drawCards();
    drawBody();
    body.append(left, side);
    box.append(this.sheetHead('Athlete', 'settings'), body);
    return box;
  }
}
