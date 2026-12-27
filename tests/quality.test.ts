import { describe, expect, it } from 'vitest';
import { DETAIL_SECTION_IDS, DETAIL_SECTIONS, GRAPHICS_LEVEL_IDS, GRAPHICS_SETTINGS, QUALITY, type QualityLevel } from '../src/config';
import { autoStep, detailFor, pixelRatioFor, QualityGovernor } from '../src/app/quality';

// The picture gets cheaper when the machine cannot keep up, so the play never does: a slow frame
// costs timing, a soft edge does not. And it gets richer again when the machine can: a phone that
// had one slow moment should not play soft for the rest of the session.

/** the step of Auto's that draws a level as it is (under Very low there is one more, at fewer pixels) */
const L = autoStep;
/** the last step: Very low at one screen pixel per CSS pixel */
const LAST = 0;
/** where Auto starts, and the richest level it climbs to under a frame-rate cap */
const TOP = L(QUALITY.autoTop);
/** the richest level Auto climbs to */
const CEILING = L(QUALITY.autoCeiling);

/** a machine: the frame rate it draws at each level (cheapest first) */
type Machine = (level: number) => number;
const steady =
  (fps: number): Machine =>
  () =>
    fps;

/**
 * run `seconds` of frames on `machine` and return every level the governor changed to. `calm`: the
 * frames are a menu, the pause or a dead ball (true), or play (false), or a function of the time
 */
function run(g: QualityGovernor, machine: Machine, seconds: number, calm: boolean | ((t: number) => boolean) = true): number[] {
  const asked: number[] = [];
  for (let t = 0; t < seconds;) {
    const dt = 1 / machine(g.level);
    t += dt;
    const next = g.frame(dt, typeof calm === 'function' ? calm(t) : calm);
    if (next !== null) asked.push(next);
  }
  return asked;
}

/** seconds for the start-up hold and `n` whole windows after it */
const windows = (n: number) => QUALITY.window * (Math.ceil(QUALITY.startCooldown / QUALITY.window) + n);

describe('the quality governor (Graphics: Auto)', () => {
  it('starts at High, the level phones and laptops had before there was a setting', () => {
    expect(QUALITY.autoTop).toBe('high');
    const g = new QualityGovernor();
    expect(g.level).toBe(L('high'));
  });

  it("a device that keeps up goes on to Very high (a phone's own pixels), and stays", () => {
    expect(QUALITY.autoCeiling).toBe('veryHigh');
    const g = new QualityGovernor();
    expect(run(g, steady(60), windows(QUALITY.upWindows) + 1)).toEqual([CEILING]);
    expect(run(g, steady(60), 1200)).toEqual([]);
    // a 120 Hz phone that draws its own pixels at 80 fps keeps them: 80 fps plays as well as 120
    const fast = new QualityGovernor();
    expect(run(fast, (l) => (l === CEILING ? 80 : 120), 1200)).toEqual([CEILING]);
  });

  it('never steps up in the middle of a rally: it waits for a calm moment (a dead ball, a menu, the pause)', () => {
    const g = new QualityGovernor();
    expect(run(g, steady(60), 600, false)).toEqual([]);
    expect(g.level).toBe(TOP);
    // the ball goes dead: up at once, the run of fast windows was already there
    expect(run(g, steady(60), 0.1, true)).toEqual([CEILING]);
    // rallies of 10 s with 3 s dead balls between them: every step up lands in a dead ball
    const h = new QualityGovernor();
    const machine: Machine = (l) => (l >= TOP ? 30 : 60);
    const dead = (t: number) => t % 13 > 10;
    let t0 = 0;
    for (let s = 0; s < 900; s++) {
      const before = h.level;
      run(h, machine, 1, (t) => dead(t0 + t));
      t0 += 1;
      if (h.level > before) expect(dead(t0)).toBe(true);
    }
  });

  it('a step up that turns out slow comes back after one window, and waits twice as long to try again', () => {
    // fast at High, slow at Very high (a laptop drawing a 3x phone screen: 33 fps, measured)
    const g = new QualityGovernor();
    const machine: Machine = (l) => (l === CEILING ? 33 : 60);
    for (let s = 0; g.level !== CEILING && s < 600; s++) run(g, machine, 0.1);
    expect(g.level).toBe(CEILING);
    let slowFor = 0;
    while (g.level === CEILING && slowFor < 60) {
      run(g, machine, 0.1);
      slowFor += 0.1;
    }
    expect(g.level).toBe(TOP);
    expect(slowFor).toBeLessThanOrEqual(QUALITY.probeCooldown + 2 * QUALITY.window + 0.2);
    // the next try waits for twice the run of fast windows
    expect(run(g, machine, QUALITY.window * QUALITY.upWindows * 1.5)).toEqual([]);
    expect(run(g, machine, QUALITY.window * QUALITY.upWindows)).toEqual([CEILING, TOP]);
  });

  it('climbs back after a long run of fast windows (a phone that had one slow moment)', () => {
    const g = new QualityGovernor();
    // a hot phone: slow at High for a while
    expect(run(g, (l) => (l >= TOP ? 30 : 55), windows(QUALITY.slowWindows))).toEqual([TOP - 1]);
    // cooled down: back up after the run of fast windows (and the hold after the step down), not before
    let back = 0;
    while (g.level < TOP && back < 600) {
      run(g, steady(60), 1);
      back++;
    }
    const run40 = QUALITY.window * QUALITY.upWindows;
    expect(back).toBeGreaterThanOrEqual(run40);
    expect(back).toBeLessThanOrEqual(run40 + QUALITY.changeCooldown + 2 * QUALITY.window);
    // and on to Very high after another run, then no further
    expect(run(g, steady(60), 600)).toEqual([CEILING]);
  });

  it('steps down one level after two slow windows in a row', () => {
    const g = new QualityGovernor();
    // the first windows fall in the start-up hold (loading costs frames): they do not count
    const machine: Machine = (l) => (l >= L('high') ? 30 : 55);
    expect(run(g, machine, windows(QUALITY.slowWindows))).toEqual([L('medium')]);
  });

  it('starts the count again when a fast window comes between two slow ones', () => {
    const g = new QualityGovernor();
    run(g, steady(55), windows(0));
    for (let i = 0; i < 4; i++) {
      expect(run(g, steady(30), QUALITY.window)).toEqual([]);
      expect(run(g, steady(55), QUALITY.window)).toEqual([]);
    }
    expect(g.level).toBe(TOP);
  });

  it('leaves a level alone right after a change: the change itself costs frames', () => {
    const g = new QualityGovernor();
    const machine: Machine = (l) => (l >= L('high') ? 30 : 40);
    expect(run(g, machine, windows(QUALITY.slowWindows))).toEqual([L('medium')]);
    // slow for less than the hold and the windows it then needs: no second step
    expect(run(g, machine, QUALITY.changeCooldown)).toEqual([]);
    expect(g.level).toBe(L('medium'));
  });

  it('keeps stepping down while each step helps: through every level, then fewer pixels, and stops there', () => {
    const g = new QualityGovernor();
    const machine: Machine = (l) => 20 + 6 * (TOP - l);
    expect(run(g, machine, 120)).toEqual([L('medium'), L('low'), L('veryLow'), LAST]);
    expect(run(g, machine, 120)).toEqual([]);
    expect(QUALITY.autoSteps[g.level]).toEqual({ level: 'veryLow', resolution: '1x' });
  });

  it('a phone capped at 30 fps (low power mode) keeps its picture: a cheaper one did not help', () => {
    const g = new QualityGovernor();
    // one step down to find out, then back, and never again: not on to Very high either (a capped
    // phone is saving power or heat, and 4 times the pixels would cost it both)
    expect(run(g, steady(30), 600)).toEqual([L('medium'), TOP]);
    expect(g.cap).toBeCloseTo(30, 0);
    // a real drop under the cap still steps down
    const sinks: Machine = (l) => (l >= TOP ? 22 : 30);
    expect(run(g, sinks, 30)).toEqual([L('medium')]);
  });

  it('forgets the cap when the frame rate comes back in play (low power mode off)', () => {
    const g = new QualityGovernor();
    run(g, steady(30), 60);
    expect(g.cap).not.toBeNull();
    expect(run(g, steady(60), 10, false)).toEqual([]);
    expect(g.cap).toBeNull();
  });

  it('a menu faster than play does not clear the cap (a phone whose processor is the limit)', () => {
    const g = new QualityGovernor();
    // play is held at 45 fps by the processor, whatever the picture
    run(g, steady(45), 60, false);
    expect(g.cap).toBeCloseTo(45, 0);
    // the menu runs at 60: the cap stays, so the next rally does not test a cheaper picture again
    run(g, steady(60), 20, true);
    expect(g.cap).toBeCloseTo(45, 0);
    expect(run(g, steady(45), 600, false)).toEqual([]);
  });

  it('climbs back under a cap: a phone that stepped down for a reason, then went into low power mode', () => {
    const g = new QualityGovernor();
    // a hot phone: High is too much
    expect(run(g, (l) => (l >= TOP ? 42 : 60), windows(QUALITY.slowWindows))).toEqual([L('medium')]);
    expect(run(g, steady(60), 10, false)).toEqual([]);
    // then low power mode: 30 fps on every level. A step down does not help, the cap is found
    expect(run(g, steady(30), 30, false)).toEqual([L('low'), L('medium')]);
    expect(g.cap).toBeCloseTo(30, 0);
    // High holds the same 30 fps: back to High after the run of windows that hold the cap, no further
    expect(run(g, steady(30), 600)).toEqual([TOP]);
  });

  it('under a cap, a step up that costs frames goes back (a phone whose processor holds it at 45)', () => {
    const g = new QualityGovernor();
    // Medium at 45 (its processor), High at 38: High is a step too far
    expect(run(g, (l) => (l >= TOP ? 38 : 45), windows(QUALITY.slowWindows) + 30, false)).toEqual([L('medium'), L('low'), L('medium')]);
    expect(g.cap).toBeCloseTo(45, 0);
    const asked = run(g, (l) => (l >= TOP ? 38 : 45), 1200);
    // it tries High now and then, and comes straight back each time
    expect(asked.filter((l) => l === TOP).length).toBeGreaterThan(0);
    expect(asked.filter((l) => l === TOP).length).toBeLessThanOrEqual(6);
    expect(g.level).toBe(L('medium'));
  });

  it('after a lost graphics context above High, Auto stays at High', () => {
    const g = new QualityGovernor();
    g.lostContext();
    expect(run(g, steady(60), 1200)).toEqual([]);
    expect(g.level).toBe(TOP);
    // picking Auto again does not forget it
    g.start();
    expect(run(g, steady(60), 1200)).toEqual([]);
  });

  it('a constant frame rate between slow and fast never moves it', () => {
    const g = new QualityGovernor();
    expect(run(g, steady((QUALITY.slowFps + QUALITY.fastFps) / 2), 1200)).toEqual([]);
  });

  it('never flickers on the edge between two levels: each failed climb waits twice as long', () => {
    // fast at Medium, slow at High: it tries High, finds it slow, and tries less and less often
    const g = new QualityGovernor();
    const machine: Machine = (l) => (l >= TOP ? 42 : 60);
    run(g, machine, windows(QUALITY.slowWindows));
    expect(g.level).toBe(TOP - 1);
    const ups: number[] = [];
    let atTop = 0;
    const minutes = 20;
    for (let s = 0; s < minutes * 60; s++) {
      const before = g.level;
      run(g, machine, 1);
      if (g.level === TOP && before !== TOP) ups.push(s);
      if (g.level === TOP) atTop++;
    }
    expect(ups.length).toBeGreaterThan(1);
    expect(ups.length).toBeLessThanOrEqual(6);
    const gaps = ups.slice(1).map((t, i) => t - ups[i]);
    for (let i = 1; i < gaps.length; i++) expect(gaps[i]).toBeGreaterThanOrEqual(gaps[i - 1] - 2 * QUALITY.window);
    // the slow level is tried, not played: under 5% of the time
    expect(atTop / (minutes * 60)).toBeLessThan(0.05);
    expect(g.level).toBe(TOP - 1);
  });

  it('a level the player fixed turns it off', () => {
    const g = new QualityGovernor();
    g.fix(L('veryHigh'));
    expect(run(g, steady(20), 120)).toEqual([]);
    expect(g.level).toBe(L('veryHigh'));
    // back to Auto: it starts again from High, with nothing learned
    g.start();
    expect(g.level).toBe(TOP);
    expect(g.auto).toBe(true);
  });
});

/** a machine by its graphics card: the ms each step takes. It keeps the frame rate asked for as long as the card can */
function runCard(
  g: QualityGovernor,
  ms: (level: number) => number,
  target: number,
  seconds: number,
  calm: (t: number) => boolean = () => true,
  /** only in a calm moment is the card read (a browser with no timer of its own) */
  onlyCalm = false,
): number[] {
  g.target = target;
  g.load = null;
  const asked: number[] = [];
  let read = 0;
  for (let t = 0; t < seconds;) {
    const dt = Math.max(1 / target, ms(g.level) / 1000);
    t += dt;
    if (calm(t) || !onlyCalm) read++;
    g.load = read > 30 ? (ms(g.level) / 1000) * target : null;
    const next = g.frame(dt, calm(t));
    if (next !== null) {
      asked.push(next);
      read = 0;
      g.load = null;
    }
  }
  return asked;
}

describe('Auto keeps the graphics card busy, but not flat out (70 to 90% of a frame)', () => {
  const at60 = (share: number) => (share * 1000) / 60;

  it('a strong card goes up to Very high and stays, with room to spare', () => {
    const g = new QualityGovernor();
    expect(runCard(g, (l) => (l === CEILING ? 5 : 3), 60, 600)).toEqual([CEILING]);
  });

  it('a card at 70 to 90% stays where it is: more is tried only seldom, and comes straight back', () => {
    for (const share of [0.72, 0.8, 0.88]) {
      const g = new QualityGovernor();
      const asked = runCard(g, (l) => at60(share * (l > TOP ? 1.4 : 1)), 60, 1800);
      expect(asked.filter((l) => l !== TOP).every((l) => l === CEILING)).toBe(true);
      expect(asked.length).toBeLessThanOrEqual(6);
      expect(g.level).toBe(TOP);
    }
  });

  it('a strong card that slows its clock when it has little to do still goes up', () => {
    // it always looks 80% busy: the clock follows the work
    const g = new QualityGovernor();
    expect(runCard(g, () => at60(0.8), 60, 600)).toEqual([CEILING]);
  });

  it('a card over 90% gets less to do, though the frame rate still holds', () => {
    const g = new QualityGovernor();
    expect(runCard(g, (l) => at60(l >= TOP ? 0.95 : 0.6), 60, windows(QUALITY.slowWindows) + 1)).toEqual([TOP - 1]);
  });

  it('...but not in the middle of a rally: a busy card that keeps up can wait for the ball to go dead', () => {
    const g = new QualityGovernor();
    const card = (l: number) => at60(l >= TOP ? 0.95 : 0.6);
    expect(runCard(g, card, 60, 120, () => false)).toEqual([]);
    expect(runCard(g, card, 60, 8, () => true)).toEqual([TOP - 1]);
  });

  it('a picture that is slow in play waits for a dead ball only so long', () => {
    const g = new QualityGovernor();
    const machine: Machine = (l) => (l >= TOP ? 30 : 60);
    expect(run(g, machine, windows(QUALITY.slowInPlay - 1) - 1, false)).toEqual([]);
    expect(run(g, machine, 2, false)).toEqual([TOP - 1]);
  });

  it('a richer level that fills the card comes straight back, and is tried less and less often', () => {
    const g = new QualityGovernor();
    // Very high would take 95%: it holds 60 frames a second, but runs hot
    const card = (l: number) => at60(l === CEILING ? 0.95 : 0.5);
    for (const onlyCalm of [false, true]) {
      g.start();
      // dead balls of 3 s between rallies of 10
      const asked = runCard(g, card, 60, 1200, (t) => t % 13 > 10, onlyCalm);
      expect(g.level).toBe(TOP);
      expect(asked.filter((l) => l === CEILING).length).toBeGreaterThan(0);
      expect(asked.filter((l) => l === CEILING).length).toBeLessThanOrEqual(6);
    }
  });

  it('does not go up before the card has been read', () => {
    const g = new QualityGovernor();
    g.load = null;
    expect(run(g, steady(60), 600)).toEqual([]);
    g.load = 0.3;
    expect(run(g, steady(60), 1)).toEqual([CEILING]);
  });

  it('a limit of 30 frames a second is not a slow machine: it climbs as it would at 60', () => {
    const g = new QualityGovernor();
    expect(runCard(g, () => 6, 30, 600)).toEqual([CEILING]);
    // and a card that needs 31 of a frame's 33 ms gets less to do
    const h = new QualityGovernor();
    expect(runCard(h, (l) => (l >= TOP ? 31 : 20), 30, 20)).toEqual([TOP - 1]);
  });

  it('for more than 60 frames a second it gives up detail only down to Medium', () => {
    const g = new QualityGovernor();
    // 12 ms a frame at any level: 83 a second on a 120 Hz screen. Very low for a few frames more is no bargain
    runCard(g, () => 12, 120, 600);
    expect(g.level).toBe(L('medium'));
    // too slow for 50 a second, it goes on down as ever
    const h = new QualityGovernor();
    runCard(h, (l) => 16 + 3 * l, 120, 120);
    expect(h.level).toBeLessThan(L('medium'));
  });
});

describe('the graphics levels', () => {
  const levels = GRAPHICS_LEVEL_IDS.map((id) => QUALITY.levels[id]);

  it('the setting offers Auto and every level, cheapest first, each with its own label', () => {
    expect(GRAPHICS_SETTINGS).toEqual(['auto', ...GRAPHICS_LEVEL_IDS]);
    expect(new Set(levels.map((q) => q.label)).size).toBe(levels.length);
  });

  it('each level draws at least as much as the one below it, and something more', () => {
    for (let i = 1; i < levels.length; i++) {
      const [a, b] = [levels[i - 1], levels[i]];
      expect(b.pixelRatio).toBeGreaterThanOrEqual(a.pixelRatio);
      expect(b.msaa).toBeGreaterThanOrEqual(a.msaa);
      expect(b.shadowMap).toBeGreaterThanOrEqual(a.shadowMap);
      expect(b.mirror).toBeGreaterThanOrEqual(a.mirror);
      const how = ['flat', 'plain', 'full'];
      for (const k of ['venueSurface', 'floorSurface', 'bodySurface'] as const)
        expect(how.indexOf(b[k])).toBeGreaterThanOrEqual(how.indexOf(a[k]));
      for (const k of ['seats', 'props', 'boards', 'bloom'] as const) expect(Number(b[k])).toBeGreaterThanOrEqual(Number(a[k]));
      expect(b.bodyDetail).toBeGreaterThanOrEqual(a.bodyDetail);
      if (a.crowd === 'fans') expect(b.crowd).toBe('fans');
      expect({ ...b, label: '' }).not.toEqual({ ...a, label: '' });
    }
  });

  it('a lower level draws less detail, not a softer picture: only Very high is sharper than the rest', () => {
    const { veryHigh, ...rest } = QUALITY.levels;
    for (const q of Object.values(rest)) expect(q.pixelRatio).toBe(1.5);
    expect(veryHigh.pixelRatio).toBeGreaterThan(1.5);
  });

  it('a part of the picture set on its own takes that level, and only that part', () => {
    expect(detailFor('high')).toEqual(QUALITY.levels.high);
    const q = detailFor('high', { floor: 'veryLow' });
    expect(q).toEqual({ ...QUALITY.levels.high, floorSurface: 'flat', boards: false, mirror: 0 });
    expect(detailFor('veryLow', { resolution: 'full' })).toEqual({ ...QUALITY.levels.veryLow, pixelRatio: 3 });
    // the levels' own rows are left as they are
    expect(QUALITY.levels.high.boards).toBe(true);
  });

  it('every number of a level but its name and MSAA belongs to one part, and a part offers no two levels that draw the same', () => {
    const keys = DETAIL_SECTION_IDS.flatMap((id) => DETAIL_SECTIONS[id].keys);
    const all = (Object.keys(QUALITY.levels.high) as (keyof QualityLevel)[]).filter((k) => !['label', 'msaa', 'pixelRatio'].includes(k));
    expect([...keys].sort()).toEqual([...all].sort());
    for (const id of DETAIL_SECTION_IDS) {
      const seen = DETAIL_SECTIONS[id].levels.map((l) => JSON.stringify(DETAIL_SECTIONS[id].keys.map((k) => QUALITY.levels[l][k])));
      expect(new Set(seen).size).toBe(seen.length);
    }
  });

  it('every level draws the court lines: MSAA stays on (without it a 5 cm line far away drops out)', () => {
    for (const q of levels) expect(q.msaa).toBeGreaterThan(0);
  });

  it('every number is one a phone GPU can draw', () => {
    for (const q of levels) {
      // a phone screen has 3 pixels per CSS pixel; under half a pixel the court is mush
      expect(q.pixelRatio).toBeGreaterThanOrEqual(0.5);
      expect(q.pixelRatio).toBeLessThanOrEqual(3);
      expect([0, 4]).toContain(q.msaa);
      // a power of two every WebGL 2 phone can hold (MAX_TEXTURE_SIZE is at least 4096 there)
      expect(Math.log2(q.shadowMap) % 1).toBe(0);
      expect(q.shadowMap).toBeGreaterThanOrEqual(512);
      expect(q.shadowMap).toBeLessThanOrEqual(4096);
      expect(q.mirror).toBeGreaterThanOrEqual(0);
      expect(q.mirror).toBeLessThanOrEqual(1);
    }
  });
});

describe('how many pixels a level draws', () => {
  const q = QUALITY.levels;

  it("Very high draws a phone's own pixels (844x390 at 3x is 2532x1170)", () => {
    expect(pixelRatioFor(q.veryHigh, 3, 844, 390)).toBe(3);
    expect(pixelRatioFor(q.veryHigh, 3, 932, 430)).toBe(3);
  });

  it('no level draws more pixels than the screen has', () => {
    for (const id of GRAPHICS_LEVEL_IDS) expect(pixelRatioFor(q[id], 1, 1280, 720)).toBeLessThanOrEqual(1);
    expect(pixelRatioFor(q.high, 1.25, 1536, 864)).toBe(1.25);
  });

  it('no level draws a buffer over a 4K frame (a desktop at 2x with a large window)', () => {
    const r = pixelRatioFor(q.veryHigh, 2, 2560, 1440);
    expect(r).toBeLessThan(2);
    expect(2560 * r * 1440 * r).toBeLessThanOrEqual(QUALITY.maxPixels + 1);
    // High on a 1080p screen is untouched
    expect(pixelRatioFor(q.high, 1, 1920, 1080)).toBe(1);
  });
});
