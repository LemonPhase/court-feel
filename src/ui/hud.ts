import * as THREE from 'three';
import type { Grade } from '../game/athlete';
import { FX, TIMING } from '../config';
import { COLLAR_DEG_PER_S, collarDegrees, collarZone, CUE_NAMES, CUE_ORDER, type Cue, type CueId } from '../game/tutorial';
import type { CallSheetView } from '../game/callRuns';
import { ringFade, ringMet, ringSize } from '../game/runCue';

const GRADE_CLASS: Record<Grade, string> = {
  Perfect: 'g-perfect',
  Good: 'g-good',
  Early: 'g-early',
  Late: 'g-late',
  Miss: 'g-miss',
};

/** hint `<kbd>` names → touch button names. Combined approach keys first. */
export function translateKeyMarkup(t: string, m: Record<string, string>): string {
  t = t.replace(/<kbd>Shift<\/kbd>\+<kbd>W<\/kbd>/g, `<kbd>${m['Shift+W'] ?? 'RUN'}</kbd>`);
  // (a key range named as one button: the setter's 1-4 is the hitter chips)
  t = t.replace(/<kbd>1<\/kbd>-<kbd>4<\/kbd>/g, (all) => (m['1-4'] ? `<kbd>${m['1-4']}</kbd>` : all));
  // a key with no button is left out with its words (the camera on a phone: the pause menu's View)
  if (!('V' in m)) t = t.replace(/ · <kbd>V<\/kbd> camera/g, '');
  // (and the flashback and the slider: their buttons are in the top bar, under their own names)
  if (!('Z' in m)) t = t.replace(/ · <kbd>Z<\/kbd> 5 s back · <kbd>X<\/kbd> rewind/g, '');
  t = t.replace(/<kbd>([^<]*)<\/kbd>/g, (all, k: string) => (k in m ? `<kbd>${m[k]}</kbd>` : all));
  // a setter's chip names itself: "DUMP dump", "OH OH" read once
  t = t.replace(/(<kbd>(OH|MB|OPP|PIPE|DUMP)<\/kbd>) \2\b/gi, '$1');
  // the REPLAY button names itself: "REPLAY last attempt", not "REPLAY replay last attempt"
  t = t.replace(/(<kbd>REPLAY<\/kbd>) replay /g, '$1 ');
  return t.replace(/with the mouse/g, 'by dragging');
}

/** annular sector. Degrees are collar degrees: 0 at 12 o'clock, positive (late) to the right. */
function ringSector(a0: number, a1: number, r0: number, r1: number): string {
  const p = (deg: number, r: number) => {
    const a = ((deg - 90) * Math.PI) / 180;
    return [Math.cos(a) * r, Math.sin(a) * r];
  };
  const large = a1 - a0 > 180 ? 1 : 0;
  const [x0, y0] = p(a0, r1);
  const [x1, y1] = p(a1, r1);
  const [x2, y2] = p(a1, r0);
  const [x3, y3] = p(a0, r0);
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r1} ${r1} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)} L ${x2.toFixed(2)} ${y2.toFixed(2)} A ${r0} ${r0} 0 ${large} 0 ${x3.toFixed(2)} ${y3.toFixed(2)} Z`;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent: HTMLElement, text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  if (text) e.textContent = text;
  parent.appendChild(e);
  return e;
}

/** In-game HUD: timing grade, ball speed, streak, score line, key hints. */
export class Hud {
  readonly root: HTMLDivElement;
  private top: HTMLDivElement;
  private title: HTMLDivElement;
  private score: HTMLDivElement;
  private grade: HTMLDivElement;
  private gradeText: HTMLDivElement;
  private gradeSub: HTMLDivElement;
  private banner: HTMLDivElement;
  private speedVal: HTMLSpanElement;
  private streakBox: HTMLDivElement;
  private streakVal: HTMLSpanElement;
  private hint: HTMLDivElement;
  private sheet: HTMLDivElement;
  private sheetHtml = '';
  private msg: HTMLDivElement;
  private topCallEl: HTMLDivElement;
  /** the flashback (#62): the tip at the bottom after your own mistake, and the count */
  private flashCard: HTMLDivElement;
  private flashCount: HTMLDivElement;
  private flashVal: HTMLSpanElement;
  private cross: HTMLDivElement;
  private fadeEl: HTMLDivElement;
  private camTag: HTMLDivElement;
  private loadRing: HTMLDivElement;
  private chargeRing: HTMLDivElement;
  /** a tick on the ring, outside its mask so it reads over the court: where to let go of a held toss */
  private chargeMark: HTMLDivElement;
  private goCue: HTMLDivElement;
  private runRing: HTMLDivElement;
  private jumpRing: HTMLDivElement;
  /** the circle the timing rings close onto: a ring is at its moment when it meets it */
  private ringTarget: HTMLDivElement;
  /** the word that pops as a ring meets the circle: RUN, JUMP */
  private ringWord: HTMLDivElement;
  /** each ring's time to its moment last frame, to see the moment it is met */
  private ringWas: (number | null)[] = [null, null];
  private callout: HTMLDivElement;
  private callWho: HTMLDivElement;
  private callWord: HTMLDivElement;
  private callSub: HTMLDivElement;
  private callTimer = 0;
  /** tutorial step title stays up until the step changes (hud-msg is otherwise a toast) */
  private msgPinned = false;
  /** while the tutorial is running, setter speech bubbles stay down */
  suppressCalls = false;
  /** SKIP TUTORIAL chip (keyboard). Touch draws its own in the top row. */
  private skipBtn: HTMLButtonElement;
  onSkip: (() => void) | null = null;
  /** timing collar is in the Perfect window: touch HIT borrows this */
  collarSweet = false;
  private collar!: HTMLDivElement;
  private collarMarker!: SVGCircleElement;
  private collarZones: { el: SVGPathElement; name: string }[] = [];
  private freezeVeil!: HTMLDivElement;
  /** the lesson: the four parts of a spike, and the one to do now with its key */
  private coachStrip!: HTMLDivElement;
  private coachSteps: HTMLSpanElement[] = [];
  private coachCue!: HTMLDivElement;
  private coachKeys!: HTMLSpanElement;
  private coachText!: HTMLSpanElement;
  private coachShown = '';
  private callAnchor: ((out: THREE.Vector3) => THREE.Vector3) | null = null;
  private callP = new THREE.Vector3();
  private callV = new THREE.Vector3();
  /** the camera speech bubbles are placed with (set by the game) */
  camera: THREE.Camera | null = null;
  private gradeTimer = 0;
  private bannerTimer = 0;
  private msgTimer = 0;
  private flashTimer = 0;
  showHints = true;
  /** touch controls: key names in hints are shown as button names (null = keyboard) */
  keyLabels: Record<string, string> | null = null;
  /** the touch controls are on: the drill's intro line stays down (the touch bar draws the short score and the calls) */
  touch = false;
  /** the bare score (`3 : 5`), when the drill gives one: the touch bar shows it instead of the score line */
  scoreShort = '';
  /** the setter's calls, as last drawn (the touch bar's hitter chips read them) */
  callView: CallSheetView | null = null;

  constructor(parent: HTMLElement) {
    this.root = el('div', 'hud', parent);
    this.top = el('div', 'hud-top', this.root);
    this.title = el('div', 'hud-title', this.top);
    this.score = el('div', 'hud-score', this.top);
    this.grade = el('div', 'hud-grade', this.root);
    this.gradeText = el('div', 'hud-grade-text', this.grade);
    this.gradeSub = el('div', 'hud-grade-sub', this.grade);
    this.banner = el('div', 'hud-banner', this.root);
    const bl = el('div', 'hud-bl', this.root);
    const sp = el('div', 'hud-speed', bl);
    this.speedVal = el('span', 'hud-speed-val', sp, '--');
    el('span', 'hud-speed-unit', sp, 'km/h');
    el('div', 'hud-speed-label', bl, 'last ball');
    this.streakBox = el('div', 'hud-streak', this.root);
    el('span', 'hud-streak-label', this.streakBox, 'STREAK');
    this.streakVal = el('span', 'hud-streak-val', this.streakBox, '0');
    this.hint = el('div', 'hud-hint', this.root);
    this.sheet = el('div', 'call-sheet', this.root);
    this.msg = el('div', 'hud-msg', this.root);
    this.topCallEl = el('div', 'hud-topcall', this.root);
    this.flashCard = el('div', 'hud-flash', this.root);
    this.flashCard.append(rewindIcon());
    el('span', 'hud-flash-text', this.flashCard);
    this.flashCount = el('div', 'hud-flash-count', this.root);
    this.flashCount.append(rewindIcon());
    this.flashVal = el('span', 'hud-flash-val', this.flashCount, '0');
    el('span', 'hud-flash-label', this.flashCount, 'FLASHBACK');
    this.skipBtn = el('button', 't-tap t-skip-kb', this.root, 'SKIP TUTORIAL');
    this.skipBtn.type = 'button';
    this.skipBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.onSkip?.();
    });
    this.cross = el('div', 'crosshair', this.root);
    this.camTag = el('div', 'hud-cam', this.root, 'TP');
    this.loadRing = el('div', 'load-ring', this.root);
    this.chargeRing = el('div', 'charge-ring', this.root);
    this.chargeMark = el('div', 'charge-mark', this.root);
    this.collar = this.buildCollar();
    this.freezeVeil = el('div', 't-freeze', this.root);
    this.coachStrip = el('div', 'coach-strip', this.root);
    this.buildCoachSteps(CUE_ORDER);
    this.coachCue = el('div', 'coach-cue', this.root);
    this.coachKeys = el('span', 'coach-keys', this.coachCue);
    this.coachText = el('span', 'coach-text', this.coachCue);
    this.goCue = el('div', 'go-cue', this.root, 'GO');
    this.ringTarget = el('div', 'run-target', this.root);
    this.runRing = el('div', 'run-ring', this.root);
    this.jumpRing = el('div', 'run-ring jump', this.root);
    this.ringWord = el('div', 'ring-word', this.root);
    this.callout = el('div', 'callout', this.root);
    const bubble = el('div', 'callout-bubble', this.callout);
    this.callWho = el('div', 'callout-who', bubble);
    this.callWord = el('div', 'callout-word', bubble);
    this.callSub = el('div', 'callout-sub', bubble);
    this.fadeEl = el('div', 'fade', parent);
  }

  setVisible(v: boolean): void {
    this.root.style.display = v ? 'block' : 'none';
  }

  setTitle(t: string): void {
    this.title.textContent = t;
  }

  setScore(t: string, short = ''): void {
    this.score.textContent = t;
    this.scoreShort = short;
    this.top.classList.toggle('short', !!short);
  }

  /** `force` keeps a tutorial coach line up even when Settings → Hints is off */
  setHint(t: string, force = false): void {
    if (!this.showHints && !force) t = '';
    else if (this.keyLabels && t) t = translateKeyMarkup(t, this.keyLabels);
    if (t !== this.lastHint) {
      this.lastHint = t;
      this.hint.innerHTML = t;
    }
  }

  /** keyboard skip chip + the camera-tag nudge. Touch hides this chip in CSS. */
  setTutorialChrome(on: boolean): void {
    this.root.classList.toggle('tutoring', on);
  }

  /** the ball is waiting for the player: the court cools a little, the HUD stays */
  setFrozen(on: boolean): void {
    if (this.root.classList.contains('frozen') === on) return;
    this.root.classList.toggle('frozen', on);
    document.body.classList.toggle('frozen', on);
    this.freezeVeil.setAttribute('aria-hidden', on ? 'false' : 'true');
  }

  /** the strip of what a rep is made of (RUN › JUMP › DRAW › HIT, a serve has TOSS first) */
  private coachOrder = '';
  private buildCoachSteps(order: readonly CueId[]): void {
    this.coachOrder = order.join();
    this.coachStrip.replaceChildren();
    this.coachSteps = [];
    order.forEach((id, i) => {
      if (i) el('span', 'coach-sep', this.coachStrip, '›');
      this.coachSteps.push(el('span', 'coach-step', this.coachStrip, CUE_NAMES[id]));
    });
  }

  /**
   * The lesson's cues. The strip names the parts of the rep, a spike's four or a serve's with the
   * toss first (the ones behind you ticked, the current one lit); the cue under the crosshair is the one thing to do now, with its key.
   * It pulses while the ball waits for it. Null hides both.
   */
  setCoach(c: { stage: number; cue: Cue | null; order?: readonly CueId[] } | null): void {
    this.coachStrip.classList.toggle('show', !!c);
    const cue = c?.cue ?? null;
    this.coachCue.classList.toggle('show', !!cue);
    this.coachCue.classList.toggle('waiting', !!cue?.waiting);
    if (!c) return;
    const order = c.order ?? CUE_ORDER;
    if (order.join() !== this.coachOrder) this.buildCoachSteps(order);
    this.coachSteps.forEach((e, i) => {
      e.classList.toggle('done', i < c.stage);
      e.classList.toggle('now', i === c.stage);
    });
    if (!cue) return;
    const key = cue.keys + '|' + cue.text;
    if (key === this.coachShown) return;
    this.coachShown = key;
    this.coachKeys.innerHTML = this.keyLabels ? translateKeyMarkup(cue.keys, this.keyLabels) : cue.keys;
    this.coachText.innerHTML = this.keyLabels ? translateKeyMarkup(cue.text, this.keyLabels) : cue.text;
  }

  /** the ball has waited a while on the same cue: the cue calls harder and Skip lights up */
  setNudge(on: boolean): void {
    this.coachCue.classList.toggle('nudge', on);
    this.skipBtn.classList.toggle('nudge', on);
  }

  /**
   * Timing collar around the charge ring. `err` is how late a release now would be
   * (negative = early). Null hides it.
   */
  setTiming(err: number | null): void {
    if (err === null) {
      this.collar.style.opacity = '0';
      this.chargeRing.classList.remove('sweet');
      this.cross.classList.remove('sweet');
      this.collarSweet = false;
      document.body.classList.remove('collar');
      return;
    }
    document.body.classList.add('collar');
    this.collar.style.opacity = '1';
    const zone = collarZone(err);
    this.collarSweet = zone === 'perfect';
    this.chargeRing.classList.toggle('sweet', this.collarSweet);
    this.cross.classList.toggle('sweet', this.collarSweet);
    const deg = collarDegrees(err);
    const rad = ((deg - 90) * Math.PI) / 180;
    const mx = Math.cos(rad) * 37;
    const my = Math.sin(rad) * 37;
    this.collarMarker.setAttribute('cx', mx.toFixed(2));
    this.collarMarker.setAttribute('cy', my.toFixed(2));
    for (const z of this.collarZones) z.el.classList.toggle('lit', z.name === zone);
  }

  private buildCollar(): HTMLDivElement {
    const wrap = el('div', 'timing-collar', this.root);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '-46 -46 92 92');
    const dps = COLLAR_DEG_PER_S;
    const zones: { name: string; a0: number; a1: number }[] = [
      { name: 'wood', a0: -90, a1: -TIMING.spikeGood * dps },
      { name: 'good', a0: -TIMING.spikeGood * dps, a1: -TIMING.spikePerfect * dps },
      { name: 'perfect', a0: -TIMING.spikePerfect * dps, a1: TIMING.spikePerfectLate * dps },
      { name: 'good', a0: TIMING.spikePerfectLate * dps, a1: TIMING.spikeGoodLate * dps },
      { name: 'wood', a0: TIMING.spikeGoodLate * dps, a1: 72 },
    ];
    for (const z of zones) {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', ringSector(z.a0, z.a1, 33, 41));
      path.setAttribute('class', `tz-${z.name}`);
      svg.appendChild(path);
      this.collarZones.push({ el: path, name: z.name });
    }
    const notch = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    notch.setAttribute('x1', '0');
    notch.setAttribute('y1', '-29');
    notch.setAttribute('x2', '0');
    notch.setAttribute('y2', '-44');
    notch.setAttribute('class', 'tz-notch');
    svg.appendChild(notch);
    this.collarMarker = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    this.collarMarker.setAttribute('r', '5.2');
    this.collarMarker.setAttribute('class', 'tz-marker');
    svg.appendChild(this.collarMarker);
    wrap.appendChild(svg);
    return wrap;
  }

  /** viewport point over the keyboard Skip chip (hidden on touch, and whenever the lesson isn't up) */
  skipHit(x: number, y: number): boolean {
    if (!this.root.classList.contains('tutoring')) return false;
    const r = this.skipBtn.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    const slop = 8;
    return x >= r.left - slop && x <= r.right + slop && y >= r.top - slop && y <= r.bottom + slop;
  }

  private lastHint = '';

  /**
   * The call strip when you set, laid out like the net (outside, middle, opposite; the pipe behind
   * the middle): each hitter's key, call and colour, with a dot per call they have (the one on
   * lit). The hitter your set goes to is lit: solid once you pressed their key, an outline while it
   * is the outside by default. Once the pass is played the calls are locked (the dots dim); a
   * hitter who can't be set this ball is struck out. Null hides it.
   */
  setCallSheet(v: CallSheetView | null): void {
    this.callView = v;
    let html = '';
    if (v) {
      html = v.items
        .map((i) => {
          const cls = `cs-item cs-${i.id}${i.lit ? ' lit' : ''}${i.picked ? ' picked' : ''}${i.off ? ' off' : ''}`;
          const dots =
            i.steps > 1
              ? `<i>${Array.from({ length: i.steps }, (_, n) => `<em${n === i.step ? ' class="on"' : ''}></em>`).join('')}</i>`
              : '';
          return `<div class="${cls}" style="--c:${i.color}"><b>${i.key}</b>${i.who}${i.call ? `<span>${i.call}</span>` : ''}${dots}</div>`;
        })
        .join('');
      // the combination the calls make, named above the strip
      if (v.play) html = `<div class="cs-play">${escapeHtml(v.play)}</div>${html}`;
      this.sheet.classList.toggle('locked', v.locked);
      this.sheet.classList.toggle('pins', !v.items.some((i) => i.id === 'MB'));
    }
    if (html !== this.sheetHtml) {
      this.sheetHtml = html;
      this.sheet.innerHTML = html;
      this.sheet.style.display = html ? 'grid' : 'none';
    }
  }

  /** plain-text drill messages: key names become button names */
  private static readonly TEXT_KEYS: [RegExp, string][] = [
    [/Shift \+ W/g, 'the stick out'],
    [/\bSpace\b/g, 'JUMP'],
    [/Left mouse/g, 'HIT'],
    [/\bLMB\b/g, 'HIT'],
    [/\bRMB\b/g, 'BLOCK'],
    [/\bpress E\b/g, 'hold PASS'],
    [/\bQ\b/g, 'TOSS'],
    [/\bF feed\b/g, 'FEED feed'],
    [/\bT auto\b/g, 'AUTO auto'],
    [/with the mouse/g, 'by dragging'],
    // a hitter's routes are chips on a phone, and the route panel is the ROUTES button
    [/\b1-\d call your route\b/g, 'the chips call your route'],
    [/\bC see them\b/g, 'ROUTES see them'],
  ];

  static translateText(t: string): string {
    for (const [re, to] of Hud.TEXT_KEYS) t = t.replace(re, to);
    return t;
  }

  setCam(fp: boolean): void {
    this.camTag.textContent = fp ? 'FIRST PERSON' : 'THIRD PERSON';
    this.camTag.classList.remove('pulse');
    void this.camTag.offsetWidth;
    this.camTag.classList.add('pulse');
  }

  /** drop a grade / banner left up by the previous drill (tutorial entry, replay) */
  clearFlash(): void {
    this.topCall(null);
    this.gradeTimer = 0;
    this.bannerTimer = 0;
    this.grade.classList.remove('show');
    this.banner.classList.remove('show');
  }

  /** show the grade to one side, off the line a served ball flies down (the Serve Drill) */
  gradeAside = false;

  /** `green`: a perfectly timed set reads GREEN, in green; `pass`: your pass or dig, whose grade clears sooner (`FX.grade`) */
  showGrade(g: Grade, sub: string, green = false, pass = false): void {
    this.gradeText.textContent = green ? 'GREEN' : g === 'Miss' ? 'MISS' : g.toUpperCase();
    this.grade.className = 'hud-grade show ' + (green ? 'g-green' : GRADE_CLASS[g]) + (this.gradeAside ? ' aside' : '');
    this.gradeSub.textContent = sub;
    // restart animation
    void this.grade.offsetWidth;
    this.grade.classList.add('pop');
    this.gradeTimer = pass ? FX.grade.pass : g === 'Perfect' ? FX.grade.perfect : FX.grade.other;
  }

  showBanner(text: string, kind: 'good' | 'bad' | 'neutral' = 'neutral', dur = 1.5): void {
    this.banner.textContent = text;
    this.banner.className = 'hud-banner show b-' + kind;
    void this.banner.offsetWidth;
    this.banner.classList.add('pop');
    this.bannerTimer = dur;
  }

  flashTip(dur: number): void {
    const text = '<kbd>Z</kbd> 5 s back, or <kbd>X</kbd> pick the moment';
    if (dur) this.flashCard.querySelector('.hud-flash-text')!.innerHTML = this.keyLabels ? translateKeyMarkup(text, this.keyLabels) : text;
    this.flashCard.classList.toggle('show', dur > 0);
    this.flashTimer = dur;
  }

  flashback(used: number, taken = false): void {
    this.flashVal.textContent = String(used);
    this.flashCount.classList.toggle('show', used > 0);
    if (!taken) return;
    // the point is not played yet: its banner, your grade and the tip go, and the count counts up
    this.flashTip(0);
    this.clearFlash();
    this.flashCount.classList.remove('bump');
    void this.flashCount.offsetWidth;
    this.flashCount.classList.add('bump');
  }

  /** a title that stays until cleared (the lesson's `1 / 3 · TOGETHER` line) */
  pinMessage(text: string | null): void {
    if (!text) {
      this.msgPinned = false;
      this.msg.classList.remove('show');
      this.msgTimer = 0;
      return;
    }
    this.msgPinned = true;
    this.msg.textContent = text;
    this.msg.classList.add('show');
    this.msgTimer = 0;
  }

  message(text: string, dur = 1.5, intro = false): void {
    if (this.msgPinned || (intro && this.touch)) return;
    if (this.keyLabels) text = Hud.translateText(text);
    this.msg.textContent = text;
    this.msg.classList.add('show');
    this.msgTimer = dur;
  }

  /** a call at the very top of the screen, clear of the ball, that stays until `topCall(null)` */
  topCall(text: string | null): void {
    if (text) this.topCallEl.textContent = this.keyLabels ? Hud.translateText(text) : text;
    this.topCallEl.classList.toggle('show', !!text);
  }

  setSpeed(kmh: number | null): void {
    this.speedVal.textContent = kmh === null ? '--' : kmh.toFixed(0);
  }

  setStreak(n: number): void {
    this.streakVal.textContent = String(n);
    this.streakBox.classList.toggle('hot', n >= 3);
    this.streakBox.classList.toggle('fire', n >= 6);
  }

  /** jump load meter under the crosshair (null hides it) */
  setLoad(frac: number | null): void {
    if (frac === null) {
      this.loadRing.style.opacity = '0';
      return;
    }
    this.loadRing.style.opacity = '1';
    this.loadRing.style.setProperty('--p', `${Math.round(frac * 100)}%`);
    this.loadRing.classList.toggle('full', frac >= 0.99);
  }

  /**
   * The ring around the crosshair: the wind-up's charge, or how high a toss being held will go.
   * `mark`: a tick on the ring at that fraction (the serve's own toss height).
   */
  setCharge(frac: number | null, mark: number | null = null): void {
    if (frac === null) {
      this.chargeRing.style.opacity = '0';
      this.chargeRing.classList.remove('full');
      this.chargeMark.classList.remove('on');
      return;
    }
    this.chargeRing.style.opacity = '1';
    this.chargeRing.style.setProperty('--p', `${Math.round(frac * 100)}%`);
    this.chargeRing.classList.toggle('full', frac >= 0.999);
    this.chargeMark.classList.toggle('on', mark !== null);
    if (mark !== null) this.chargeMark.style.setProperty('--m', `${180 + mark * 360}deg`);
  }

  /**
   * The timing rings round the crosshair (first person): each closes on it at its moment (start
   * the run; press jump), lights green and fades. `null` hides a ring.
   */
  runRings(untilRun: number | null, untilJump: number | null, onScreen = true): void {
    const H = FX.runRings.hud;
    const draw = (ring: HTMLDivElement, until: number | null) => {
      if (until === null || !onScreen) {
        ring.style.opacity = '0';
        return;
      }
      const r = ringSize(until, H.from, H.to);
      ring.style.width = ring.style.height = `${2 * r}px`;
      ring.style.margin = `${-r}px 0 0 ${-r}px`;
      ring.style.opacity = `${ringFade(until)}`;
      ring.classList.toggle('now', until <= 0);
    };
    draw(this.runRing, untilRun);
    draw(this.jumpRing, untilJump);
    // the circle they close onto, there while either closes; it fills as one meets it
    const shown = [untilRun, untilJump].filter((u): u is number => u !== null);
    const t = this.ringTarget;
    const r = H.to;
    t.style.width = t.style.height = `${2 * r}px`;
    t.style.margin = `${-r}px 0 0 ${-r}px`;
    t.style.opacity = onScreen && shown.length ? `${Math.max(...shown.map(ringFade))}` : '0';
    t.classList.toggle(
      'now',
      shown.some((u) => u <= 0),
    );
    // the moment a ring meets it, its word (in both cameras: in third person the rings are on the floor)
    [untilRun, untilJump].forEach((u, i) => {
      const was = this.ringWas[i];
      if (ringMet(was, u)) {
        this.ringWord.textContent = i === 0 ? 'RUN' : 'JUMP';
        this.ringWord.classList.toggle('jump', i === 1);
        this.ringWord.classList.remove('show');
        void this.ringWord.offsetWidth;
        this.ringWord.classList.add('show');
      }
      this.ringWas[i] = u;
    });
  }

  /** approach timing cue (the Serve drill's GO) */
  go(): void {
    this.goCue.classList.remove('show');
    void this.goCue.offsetWidth;
    this.goCue.classList.add('show');
  }

  /**
   * A team-mate's call in a speech bubble over their head: `kind` 'out' is a warning
   * (orange), 'semi' the semi-system call (gold), 'in' a confirmation (cyan). `anchor` writes the point above their head and is
   * followed every frame; when they are off screen the bubble waits at the edge on their side.
   */
  call(
    who: string,
    word: string,
    sub: string,
    kind: 'in' | 'semi' | 'out',
    anchor: ((out: THREE.Vector3) => THREE.Vector3) | null,
    dur = 1.5,
  ): void {
    if (this.suppressCalls) return;
    this.callWho.textContent = who;
    this.callWord.textContent = word;
    this.callSub.textContent = sub;
    this.callAnchor = anchor;
    this.callout.className = `callout show c-${kind}`;
    this.placeCall();
    void this.callout.offsetWidth;
    this.callout.classList.add('pop');
    this.callTimer = dur;
  }

  /** take a call bubble down (the point is over) */
  clearCall(): void {
    this.callTimer = 0;
    this.callAnchor = null;
    this.callout.classList.remove('show');
  }

  private placeCall(): void {
    const cam = this.camera;
    const w = this.root.clientWidth;
    const h = this.root.clientHeight;
    const st = this.callout.style;
    if (!cam || !this.callAnchor || !w || !h) {
      st.left = '50%';
      st.top = '26%';
      this.callout.classList.add('edge');
      this.callout.classList.remove('edge-l', 'edge-r');
      return;
    }
    const p = this.callAnchor(this.callP);
    cam.updateMatrixWorld();
    const v = this.callV.copy(p).applyMatrix4(cam.matrixWorldInverse);
    let x: number;
    let y: number;
    if (v.z < -0.2) {
      p.project(cam);
      x = (p.x * 0.5 + 0.5) * w;
      y = (-p.y * 0.5 + 0.5) * h;
    } else {
      // behind the camera: wait at the edge on their side
      x = v.x < 0 ? 0 : w;
      y = h * 0.3;
    }
    // keep the whole bubble on screen (its anchor is the tip of the tail, under the bubble),
    // and on a touch screen above the thumb buttons
    const mx = Math.min(110, w * 0.2);
    const cx = Math.min(Math.max(x, mx), w - mx);
    const cy = Math.min(Math.max(y, 96), h * (this.keyLabels ? 0.42 : 0.62));
    // off screen: no tail, an arrow towards them instead
    this.callout.classList.toggle('edge', Math.abs(cx - x) > 2 || Math.abs(cy - y) > 2);
    this.callout.classList.toggle('edge-l', x < cx - 2);
    this.callout.classList.toggle('edge-r', x > cx + 2);
    st.left = `${cx.toFixed(1)}px`;
    st.top = `${cy.toFixed(1)}px`;
  }

  setCrosshair(visible: boolean, active = false): void {
    this.cross.style.display = visible ? 'block' : 'none';
    this.cross.classList.toggle('active', active);
  }

  /** soft partial dip that masks a camera snap (never a full black cut) */
  dip(): void {
    if (this.root.style.display === 'none') return;
    const f = this.fadeEl;
    f.style.opacity = '';
    f.style.transition = 'none';
    f.classList.add('dip');
    void f.offsetWidth;
    f.style.transition = '';
    requestAnimationFrame(() => f.classList.remove('dip'));
  }

  /** the picture comes up out of the dark (a flashback: the play stands still meanwhile, so nothing is missed) */
  fadeIn(): void {
    const f = this.fadeEl;
    f.style.transition = 'none';
    f.style.opacity = '1';
    void f.offsetWidth;
    // (important: the reduced-motion rule ends every transition at once, and this fade is what keeps the cut soft)
    f.style.setProperty('transition', `opacity ${FX.flashback.fade}s ease-out`, 'important');
    requestAnimationFrame(() => (f.style.opacity = ''));
  }

  update(dt: number): void {
    if (this.gradeTimer > 0) {
      this.gradeTimer -= dt;
      if (this.gradeTimer <= 0) this.grade.classList.remove('show');
    }
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.banner.classList.remove('show');
    }
    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) this.flashCard.classList.remove('show');
    }
    if (!this.msgPinned && this.msgTimer > 0) {
      this.msgTimer -= dt;
      if (this.msgTimer <= 0) this.msg.classList.remove('show');
    }
    if (this.callTimer > 0) {
      this.callTimer -= dt;
      if (this.callTimer <= 0) this.clearCall();
      else this.placeCall();
    }
  }
}

/** a circular arrow turning back on itself: take that ball again */
function rewindIcon(): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'hud-flash-icon');
  const arc = document.createElementNS(NS, 'path');
  arc.setAttribute('d', 'M4.5 12a7.5 7.5 0 1 0 2.2-5.3');
  const head = document.createElementNS(NS, 'path');
  head.setAttribute('d', 'M6.2 2.8v4.4h4.4');
  svg.append(arc, head);
  return svg;
}

/** text for innerHTML: a play's name is typed by the player (the designer), so it must not be markup */
function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
