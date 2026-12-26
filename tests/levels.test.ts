import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  AI,
  ASSIST,
  BALL,
  CONTACT,
  COURT,
  FACET_IDS,
  FACETS,
  LEVEL_IDS,
  LEVELS,
  PLAYER,
  POSITIONS,
  SET_LEVELS,
  SIM,
  TIMING,
  YOURS_AT_PRO,
  type LevelId,
} from '../src/config';
import type { Guess, MiddleBlocker } from '../src/ai/middle';
import { SLOT_ROLE, SLOTS } from '../src/ai/team';
import type { MiniRally } from '../src/game/modes/miniRally';
import { laneFor, QUICK, SETTER_SPOT, SETTER_TARGET } from '../src/game/plays';
import type { V3 } from '../src/physics/ball';
import { solveApex } from '../src/physics/solve';
import { tuningFor } from '../src/core/level';
import { scene } from './scene';
import { HitterBrain } from '../src/ai/hitter';
import { readSpots } from '../src/ai/defence';
import { Scout } from '../src/ai/scout';
import { serveAim, serveKind, servePace } from '../src/ai/server';
import { serveRun } from './serveRun';
import { Rng } from '../src/core/mathx';
import { Athlete } from '../src/game/athlete';
import type { Touch } from '../src/game/ballEntity';
import { headlessGame } from './headlessGame';
import { passZone } from '../src/game/passZone';
import { passCall } from '../src/game/callRuns';
import { setShape } from '../src/game/setTiming';
import { playLevel, poolCards, type LevelCard, type TeamCard } from './levelProbe';

// Levels of play (issues #137 and #53, docs/adr/0012 and 0018): a level is a league, written as
// overrides of the AI's named numbers, grouped by facet (body, serve, pass, set, attack, block, dig).
// Each team carries its own tuning: theirs plays the whole level, yours plays it too except for the
// facets that stay Pro (`YOURS_AT_PRO`: your team passes and digs like a Pro side at every level, so
// the points are yours to win). These are the facts a level has to keep.

type Tree = Record<string, unknown>;
const isTree = (v: unknown): v is Tree => !!v && typeof v === 'object' && !Array.isArray(v);
/** every leaf of a tree as `path -> value`: a range (`[base, per unit of skill]`) is one leaf a number (`readErr.0`, `readErr.1`) */
function leaves(t: Tree, path = '', out = new Map<string, unknown>()): Map<string, unknown> {
  for (const [k, v] of Object.entries(t)) {
    if (isTree(v)) leaves(v, `${path}${k}.`, out);
    else if (Array.isArray(v)) v.forEach((x, i) => out.set(`${path}${k}.${i}`, x));
    else out.set(`${path}${k}`, v);
  }
  return out;
}
const get = (t: unknown, path: string): unknown =>
  path.split('.').reduce<unknown>((x, k) => (isTree(x) || Array.isArray(x) ? (x as Record<string, unknown>)[k] : undefined), t);

/** every number a level tunes, at any level, and the facet it is in */
const TUNED = new Map<string, string>();
for (const id of LEVEL_IDS)
  for (const [facet, over] of Object.entries(LEVELS[id].facets)) for (const path of leaves(over as Tree).keys()) TUNED.set(path, facet);

/**
 * Which way each tuned number goes as the league gets better: +1 it rises, -1 it falls, 0 it has no
 * order (and why). A new override has to be placed here, so its direction is a decision someone
 * made, and a change that turns a lower league into a better one somewhere fails here first.
 */
const LEVEL_ORDER: Record<string, 1 | -1 | 0> = {
  // body
  'body.jump': 1,
  'body.power': 1,
  // serve
  'serve.jump': 1,
  // (no order: a standing float below Pro, a jump float at Pro)
  'serve.float': 0,
  'serve.floatErr': -1,
  'serve.seam': 1,
  // (a Club server floats it deep; from College the serve goes at the seams and short instead)
  'serve.deep': 0,
  'serve.short': 1,
  'serve.body': -1,
  'serve.middle': -1,
  'serve.weakest': 1,
  // (the serve's pace: both ends of each kind's range, and the rare big one, rise with the league)
  'serve.pace.range.float.0': 1,
  'serve.pace.range.float.1': 1,
  'serve.pace.range.jump.0': 1,
  'serve.pace.range.jump.1': 1,
  'serve.pace.big.share': 1,
  'serve.spread': -1,
  // set
  setterAccuracy: -1,
  // (a set that ends up on top of the net)
  'tightSet.share': -1,
  setToYou: 1,
  // (no order: Rec plays a semi-system pass as in system, Club as HIGH, College and Pro as one)
  semiAs: 0,
  'setWeight.outside': -1,
  // (the middle moves its quick around more the better the league: fewer 1s, more pushes, shoots and back 1s)
  'middleRoute.one': -1,
  'middleRoute.push': 1,
  'middleRoute.shoot': 1,
  'middleRoute.back': 1,
  'tempo.share': 1,
  'tempo.semi': 1,
  'pipe.inSystem': 1,
  'pipe.outOfSystem': 1,
  'plays.free': 1,
  'plays.receive': 1,
  jumpSet: 1,
  'setterSees.share': 1,
  'setterSees.isolate': 1,
  // attack: a lower league hits less hard, tips more and misses less (it plays it safe: the points are yours to win)
  hitterSkill: 1,
  attackErr: 1,
  tipChance: -1,
  // (seeing where the floor is open before tipping, and timing the push of a joust)
  'softShot.eye': 1,
  // (how long a tip may hang before they would rather swing)
  'softShot.lob': -1,
  'joust.timing': 1,
  // (a lower league plays more light hits at a defender: none at Pro)
  'lightHit.share': -1,
  openShotIn: 1,
  openShotOut: 1,
  blockAvoid: -1,
  seamShot: 1,
  toolShot: 1,
  rollShot: 1,
  recycleShot: 1,
  'offSpeed.adjust': 1,
  outOfSystemFree: -1,
  userBlockMisread: -1,
  // block
  'middle.react': -1,
  'middle.reactSd': -1,
  'middle.readErr': -1,
  'middle.commit': 1,
  'middle.cheat': 1,
  blockerSkill: 1,
  'blockHands.firm': 1,
  'blockHands.turnIn': 1,
  'blockHands.width': 1,
  'blockHands.press': 1,
  'middle.lateReach': 1,
  'wing.scout': 1,
  // (only a Pro block goes up three on a high ball)
  'wing.triple': 1,
  // a lower league's blockers react to the set later, misread it further and time the jump worse
  'blocking.react.pin.0': -1,
  'blocking.react.pin.1': -1,
  'blocking.readErr.0': -1,
  'blocking.readErr.1': -1,
  'blocking.jumpErr.0': -1,
  'blocking.jumpErr.1': -1,
  // dig
  reactionTime: -1,
  'defence.react': -1,
  'defence.reactSd': -1,
  'defence.readErr': -1,
  'defence.hitReact': -1,
  'defence.hitReactSd': -1,
  'defence.offOff': 1,
  'dive.minDist': -1,
  'dive.anyway': 1,
  digSkill: 1,
  digPressure: -1,
  'cover.share': 1,
  footSpeed: 1,
  // (a social player plays a ball well out; a Pro lets anything clearly out go)
  outJudge: -1,
  userSpikeShank: -1,
};

/** everything outside the AI's tuning, which no level may change */
const fixed = () => JSON.stringify({ AI, TIMING, SET_LEVELS, ASSIST, BALL, POSITIONS, CONTACT });

describe('the levels table', () => {
  it('Pro is the AI table as written: it overrides nothing', () => {
    expect(LEVELS.pro.facets).toEqual({});
    for (const team of ['yours', 'theirs'] as const) expect(tuningFor('pro', team)).toEqual(AI);
  });

  it('every number belongs to one facet at most', () => {
    const keys = FACET_IDS.flatMap((f) => [...FACETS[f]]);
    expect(new Set(keys).size).toBe(keys.length);
    for (const k of keys) expect(AI, k).toHaveProperty(k);
  });

  it("a level's facet only overrides that facet's numbers, and each exists in AI with the same type", () => {
    for (const id of LEVEL_IDS)
      for (const [facet, over] of Object.entries(LEVELS[id].facets)) {
        for (const k of Object.keys(over as Tree))
          expect((FACETS as Record<string, readonly string[]>)[facet], `${id}.${facet}.${k}`).toContain(k);
        for (const [path, v] of leaves(over as Tree)) expect(typeof v, `${id}: ${path}`).toBe(typeof get(AI, path));
      }
  });

  it('every tuned number has a direction in LEVEL_ORDER, and LEVEL_ORDER names nothing a level does not tune', () => {
    expect(
      [...TUNED.keys()].filter((p) => !(p in LEVEL_ORDER)),
      'missing',
    ).toEqual([]);
    expect(
      Object.keys(LEVEL_ORDER).filter((p) => !TUNED.has(p)),
      'stale',
    ).toEqual([]);
  });

  it('going up a league every tuned number moves the way LEVEL_ORDER says, or stays', () => {
    const tunings = LEVEL_IDS.map((id) => tuningFor(id, 'theirs'));
    for (const [path, sign] of Object.entries(LEVEL_ORDER)) {
      if (!sign) continue;
      for (let i = 1; i < LEVEL_IDS.length; i++) {
        const lower = Number(get(tunings[i - 1], path));
        const upper = Number(get(tunings[i], path));
        expect(sign * (upper - lower), `${path}: ${LEVEL_IDS[i - 1]} to ${LEVEL_IDS[i]}`).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('the bends toward you are off at Pro: their diggers never shank your spike more than the sport does', () => {
    const pro = tuningFor('pro', 'theirs');
    expect([pro.userSpikeShank, pro.userBlockMisread]).toEqual([0, 0]);
    // a Pro block is full size and presses as hard as the sport's: no smaller or softer hands for you
    expect([pro.blockHands.width, pro.blockHands.press]).toEqual([1, 1]);
  });
});

describe('each team carries its own tuning', () => {
  it('a tuning is a new copy every time: changing one never changes AI, another team or another level', () => {
    const before = fixed();
    const a = tuningFor('rec', 'theirs');
    const b = tuningFor('rec', 'theirs');
    expect(a).not.toBe(b);
    a.serve.jump = 0.99;
    a.defence.react = 9;
    expect(b.serve.jump).toBe(0);
    expect(tuningFor('rec', 'yours').defence.react).toBe(AI.defence.react);
    expect(fixed()).toBe(before);
  });

  it('a Rec rally leaves every config table as it was written', () => {
    const before = fixed();
    const game = headlessGame('rally', 'OH', 7, { level: 'rec', autoUser: true });
    for (let i = 0; i < 60 * 20; i++) game.frame();
    game.mode.teardown();
    expect(fixed()).toBe(before);
    expect(game.host.me.ai).toBe(AI);
  });

  it('your team passes and digs like a Pro side at every level; theirs passes and digs at the level', () => {
    for (const id of LEVEL_IDS) {
      const yours = tuningFor(id, 'yours');
      const theirs = tuningFor(id, 'theirs');
      for (const f of YOURS_AT_PRO) for (const k of FACETS[f]) expect(yours[k], `${id} yours ${k}`).toEqual(AI[k]);
      for (const [path, f] of TUNED) {
        const over = get(LEVELS[id].facets[f as keyof typeof LEVELS.rec.facets], path);
        if (over === undefined) continue;
        expect(get(theirs, path), `${id} theirs ${path}`).toEqual(over);
        if (!YOURS_AT_PRO.includes(f as (typeof YOURS_AT_PRO)[number])) expect(get(yours, path), `${id} yours ${path}`).toEqual(over);
      }
    }
  });

  it('the Mini Rally gives each team its tuning, and every AI player its team’s', () => {
    const game = headlessGame('rally', 'OH', 2024, { level: 'rec' });
    const mode = game.mode as MiniRally;
    expect(mode.home.ai).toEqual(tuningFor('rec', 'yours'));
    expect(mode.away.ai).toEqual(tuningFor('rec', 'theirs'));
    for (const a of game.sim.athletes) expect(a.ai, `${a.role} ${a.side}`).toBe(a.side === 1 ? mode.home.ai : mode.away.ai);
    game.mode.teardown();
  });

  it("an AI player plays with its team's body: theirs at the level, your team's runs at Pro speed; yours is your own", () => {
    const game = headlessGame('rally', 'OH', 2024, { level: 'rec' });
    const rec = LEVELS.rec.facets;
    const ohs = (side: 1 | -1) => game.sim.athletes.filter((a) => a !== game.seat.athlete && a.role === 'OH' && a.side === side);
    expect(ohs(-1).length).toBeGreaterThan(0);
    expect(ohs(1).length).toBeGreaterThan(0);
    for (const a of ohs(-1)) {
      expect(a.stats.jump).toBeCloseTo(POSITIONS.OH.jump * rec.body!.body!.jump!, 6);
      expect(a.stats.approachSpeed).toBeCloseTo(POSITIONS.OH.approachSpeed * rec.dig!.footSpeed!, 6);
    }
    for (const a of ohs(1)) {
      expect(a.stats.jump).toBeCloseTo(POSITIONS.OH.jump * rec.body!.body!.jump!, 6);
      expect(a.stats.approachSpeed).toBeCloseTo(POSITIONS.OH.approachSpeed, 6);
    }
    expect(game.seat.athlete.stats.jump).toBe(POSITIONS.OH.jump);
    expect(game.seat.athlete.stats.power).toBe(POSITIONS.OH.power);
    game.mode.teardown();
  });
});

describe('a level is a league: what its players do', () => {
  const passers = [
    { x: -3, z: 6 },
    { x: 0, z: 6.5 },
    { x: 3, z: 6 },
  ];

  it('serves slow down with the league: a Rec float is never over 54 km/h, a Club serve never over 80, a College jump serve over 100 only now and then', () => {
    /** the fastest of 2000 serves of `kind` at `level`, timed clean, by an opposite's arm (km/h) */
    const top = (level: LevelId, kind: 'float' | 'jump') => {
      const rng = new Rng(4);
      let most = 0;
      for (let i = 0; i < 2000; i++) most = Math.max(most, servePace(tuningFor(level, 'theirs'), kind, 0, 1.08, rng) * 3.6);
      return most;
    };
    expect(top('rec', 'float')).toBeLessThanOrEqual(54 + 1e-9);
    for (const kind of ['float', 'jump'] as const) expect(top('club', kind), kind).toBeLessThanOrEqual(80 + 1e-9);
    const rng = new Rng(4);
    const college = Array.from({ length: 4000 }, () => servePace(tuningFor('college', 'theirs'), 'jump', 0, 1, rng) * 3.6);
    const over100 = college.filter((v) => v > 100).length / college.length;
    expect(over100).toBeGreaterThan(0.02);
    expect(over100).toBeLessThan(0.06);
  });

  it("a Pro jump serve is the men's international game's: about 94 km/h on average, 3 in 10 over 98, about 1 in 8 over 105, never over 125", () => {
    // (the Czech men's top division averaged 88 km/h, 26% over 98; World League 2006: 73-104, a tenth of the servers over 105)
    const rng = new Rng(4);
    const v = Array.from({ length: 4000 }, () => servePace(tuningFor('pro', 'theirs'), 'jump', 0, 1, rng) * 3.6);
    const mean = v.reduce((a, b) => a + b, 0) / v.length;
    const share = (x: number) => v.filter((s) => s > x).length / v.length;
    expect(mean).toBeGreaterThan(92);
    expect(mean).toBeLessThan(97);
    expect(share(98)).toBeGreaterThan(0.25);
    expect(share(98)).toBeLessThan(0.38);
    expect(share(105)).toBeGreaterThan(0.08);
    expect(share(105)).toBeLessThan(0.16);
    expect(Math.max(...v)).toBeLessThanOrEqual(125 + 1e-9);
  });

  it('a Pro or College server never stands to float: a jump serve or a jump float; below College the float is a standing one', () => {
    /** how many of 2000 serves at `level` are each kind */
    const kinds = (level: LevelId) => {
      const rng = new Rng(5);
      const n: Record<string, number> = { float: 0, jumpFloat: 0, jump: 0 };
      for (let i = 0; i < 2000; i++) n[serveKind(tuningFor(level, 'theirs'), rng)]++;
      return n;
    };
    for (const level of ['college', 'pro'] as const) {
      const n = kinds(level);
      expect(n.float, level).toBe(0);
      expect(n.jumpFloat, level).toBeGreaterThan(600);
      expect(n.jump, level).toBeGreaterThan(1000);
    }
    for (const level of ['rec', 'club'] as const) expect(kinds(level).jumpFloat, level).toBe(0);
  });

  it("a Pro side's jump float is met in the air off a run-up, does not spin, and lands in", () => {
    for (const aim of [new THREE.Vector3(-3.5, 0, -7.5), new THREE.Vector3(0, 0, -6), new THREE.Vector3(3, 0, -4)]) {
      const r = serveRun({ kind: 'jumpFloat', aim });
      expect(r.jumpH, `${aim.x},${aim.z}`).toBeGreaterThan(0);
      expect(r.spin, `${aim.x},${aim.z}`).toBeCloseTo(0, 6);
      expect(r.in, `${aim.x},${aim.z}`).toBe(true);
    }
  });

  it('a ball landing 0.7 m past the end line: a Pro defence lets it go every time, a Rec one plays it', () => {
    /** how many of five such spikes, across the court, a defence at `level` touched */
    const played = (level: LevelId) => {
      let n = 0;
      for (const x of [-3, -1.5, 0, 1.5, 3]) {
        const s = scene({ seed: 3 });
        s.team(1, { ai: tuningFor(level, 'theirs'), place: 'defense' });
        const them = s.athlete('OH', -1, { x: -3, z: -1 });
        // (16 m/s from 3 m up, aimed 1.5 m out: drag brings it down about 0.7 m past the line)
        const from = { x, y: 3, z: -1 };
        const to = { x, y: BALL.radius, z: COURT.halfLength + 1.5 };
        const t = (to.z - from.z) / 16;
        const vy = (to.y - from.y + 0.5 * BALL.gravity * t * t) / t;
        s.send({ from, v: { x: 0, y: vy, z: (to.z - from.z) / t } }, { athlete: them, kind: 'spike', side: -1 });
        s.run(2, () => false);
        if (s.touches.some((e) => e.ev.athlete?.side === 1)) n++;
      }
      return n;
    };
    expect(played('pro')).toBe(0);
    expect(played('rec')).toBeGreaterThanOrEqual(2);
  });

  it('a Rec server just gets it in: mostly the middle of the court, never a seam, a corner or short', () => {
    const ai = tuningFor('rec', 'theirs');
    const rng = new Rng(5);
    let middle = 0;
    for (let i = 0; i < 400; i++) {
      const p = serveAim(ai, passers, -1, rng, false, passers[2]);
      if (Math.abs(p.x) < 2.5 && Math.abs(-p.z - 4.5) < 2.5) middle++;
    }
    expect(middle / 400).toBeGreaterThan(0.6);
    expect([ai.serve.seam, ai.serve.deep, ai.serve.short, ai.serve.weakest]).toEqual([0, 0, 0, 0]);
  });

  it('a Pro server goes at the passer who has passed worst; a Club one does not look', () => {
    const near = (p: { x: number; z: number }, q: { x: number; z: number }) => Math.hypot(p.x - q.x, -p.z - q.z) < 1.2;
    const count = (level: LevelId) => {
      const ai = tuningFor(level, 'theirs');
      const rng = new Rng(9);
      let worst = 0;
      let other = 0;
      for (let i = 0; i < 600; i++) {
        const p = serveAim(ai, passers, -1, rng, false, passers[2]);
        if (near(p, passers[2])) worst++;
        if (near(p, passers[0])) other++;
      }
      return worst - other;
    };
    expect(count('pro')).toBeGreaterThan(60);
    expect(Math.abs(count('club'))).toBeLessThan(40);
  });

  it("the server's team scouts their passers: the one whose passes came down furthest off the setter's spot, once two passes are seen", () => {
    const scout = new Scout(AI);
    const a = new Athlete('OH', -1);
    const b = new Athlete('L', -1);
    const pass = (who: Athlete, t: number): Touch => ({ athlete: who, kind: 'pass', t, side: -1 });
    scout.notePass(pass(a, 1), 2.4);
    expect(scout.weakest([a, b])).toBeNull();
    scout.notePass(pass(b, 2), 0.3);
    expect(scout.weakest([a, b])).toBe(a);
    // a pass nobody could set counts as the worst there is, not as infinitely far off
    scout.notePass(pass(b, 3), Infinity);
    expect(scout.weakest([a, b])).toBe(b);
    expect(scout.passes.get(b)!.off).toBeCloseTo(0.3 + AI.serve.worstPass, 6);
  });

  it('at Rec and Club the off-blocker stays at the net, so the tip behind the block is open; from College it drops to cover it', () => {
    const off = (level: LevelId) => readSpots(tuningFor(level, 'theirs'), { x: 3.5, off: 0.5, kind: 'pin' }).OH1!.z;
    expect(off('rec')).toBeLessThan(1.5);
    expect(off('club')).toBeLessThan(1.5);
    expect(off('college')).toBeGreaterThan(2.5);
    expect(off('pro')).toBeGreaterThan(2.5);
  });
});

describe('the higher the league the faster the sets', () => {
  it('at Pro a pin hitter runs a fast set off every good pass; at Rec never, only the high ball', () => {
    expect(tuningFor('pro', 'theirs').tempo.share).toBe(1);
    expect(tuningFor('rec', 'theirs').tempo.share).toBe(0);
    expect(tuningFor('rec', 'theirs').tempo.semi).toBe(0);
    // (the pipe is a high ball: at Rec it is set now and then, in system only)
    expect(tuningFor('rec', 'theirs').pipe.outOfSystem).toBe(0);
    expect(tuningFor('rec', 'theirs').pipe.inSystem).toBeGreaterThan(0);
  });
});

describe('the middle moves its quick around the better the league (`AI.middleRoute`)', () => {
  /** an all-AI Mini Rally at `level` for `seconds`: where each AI middle's attack was run (its quick's `inFront`, m from the setter) */
  const quicks = (level: LevelId, seconds: number, seed = 11) => {
    const game = headlessGame('rally', 'L', seed, { level, autoUser: true });
    const mode = game.mode as MiniRally;
    // (no plays: a play gives the middle its route, and this is the middle's own quick)
    for (const team of [mode.home, mode.away]) Object.assign(team.ai.plays, { free: 0, receive: 0 });
    const seen: number[] = [];
    let last: Touch | null = null;
    for (let f = 0; f < seconds * 60; f++) {
      game.frame();
      const lt = game.sim.ball.lastTouch;
      if (!lt || lt === last || (lt.kind !== 'spike' && lt.kind !== 'tip')) continue;
      last = lt;
      for (const team of [mode.home, mode.away]) {
        const mb = team.players.get('MB');
        if (mb && lt.athlete === mb) seen.push(team.brains.get(mb)!.hitter!.inFront ?? Infinity);
      }
    }
    return seen;
  };

  it('a Pro middle mixes its quicks (the 1, the push, the shoot, the back 1); a Rec middle only hits the 1', () => {
    // (Infinity: no route drawn yet, the 1 by default)
    const one = (x: number) => x === Infinity || x === QUICK.inFront;
    // (two matches: a middle hits 8 to 34 balls in one of 40 minutes, and 8 was too few to go by)
    const pro = [...quicks('pro', 2400), ...quicks('pro', 2400, 21)];
    expect(pro.length).toBeGreaterThan(8);
    // (the push and the shoot further out than the 1, the back 1 behind the setter: which ones come up depends on the passes)
    expect(pro.filter((x) => !one(x)).length).toBeGreaterThanOrEqual(3);
    const rec = quicks('rec', 2400);
    expect(rec.length).toBeGreaterThan(0);
    expect(rec.every(one)).toBe(true);
  }, 360_000);
});

/**
 * An all-AI Mini Rally at `level`, stopped before the serve: our libero passes to the setter's
 * target and the ball flies (with our team reading it) until our setter would touch it.
 */
function passToOurSetter(level: LevelId) {
  const game = headlessGame('rally', 'L', 7, { level, autoUser: true });
  const { sim, host } = game;
  const mode = game.mode as MiniRally;
  const us = mode.home;
  const them = mode.away;
  const ball = sim.ball;
  us.place('receive');
  them.place('defense');
  const from: V3 = { x: 2.4, y: 0.85, z: 6.0 };
  const v: V3 = { x: 0, y: 0, z: 0 };
  solveApex(from, { x: SETTER_TARGET.x, y: 2.5, z: SETTER_TARGET.z }, 4.1, { x: 0, y: 0, z: 0 }, v);
  ball.launch(from, v, undefined, 0, sim.simTime);
  ball.lastTouch = { athlete: us.players.get('L')!, kind: 'pass', t: sim.simTime, side: 1 };
  const setter = us.players.get('S')!;
  const DT = 1 / SIM.hz;
  for (let i = 0; i < SIM.hz * 3; i++) {
    sim.simTime += DT;
    ball.step(DT, sim.env, sim.simTime);
    us.step();
    if (ball.vel.y < 0 && ball.pos.y < setter.height + 0.62) break;
  }
  setter.place(SETTER_SPOT.x, SETTER_SPOT.z, 0);
  /** their middle shows `guess` on our pass, as their setter would see it */
  const middleShows = (guess: Guess) => {
    const m = them.brains.get(them.players.get('MB')!)!.blocker as MiddleBlocker;
    (m as unknown as { guessFor: unknown }).guessFor = ball.lastTouch;
    m.guess = guess;
  };
  /** who our setter sets, `n` times over from this pass: a share for each slot */
  const sets = (n = 400) => {
    const share: Record<string, number> = {};
    for (let i = 0; i < n; i++) {
      const to = us.callSet(host, setter).hitter;
      const slot = SLOTS.find((s) => us.players.get(s) === to) ?? 'none';
      share[slot] = (share[slot] ?? 0) + 1 / n;
    }
    return share;
  };
  return { us, them, middleShows, sets, pass: () => ball.lastTouch };
}

describe('a semi-system pass by level (`AI.semiAs`)', () => {
  // (a pass taken 2.5 m off the net, in the middle of the court: semi-system at Pro)
  const at = { x: 0.5, z: 2.5 };
  const semiAs = (level: LevelId) => tuningFor(level, 'yours').semiAs;
  it('2.5 m off the net: at Club a high ball, for the AI setter and for you; at Rec in system; at College and Pro semi-system', () => {
    expect(passZone(at, 1, semiAs('club'))).toBe('out');
    expect(passCall(at, 1, semiAs('club'))).toBe('out');
    expect(setShape(at, 1, false, 1, semiAs('club')).outOfSystem).toBe(true);
    expect(passZone(at, 1, semiAs('rec'))).toBe('in');
    expect(passCall(at, 1, semiAs('rec'))).toBe('in');
    for (const level of ['college', 'pro'] as const) expect(passZone(at, 1, semiAs(level)), level).toBe('semi');
  });

  it('past 3.5 m off the net it is a high ball at every level, and inside 1.5 m in system', () => {
    for (const level of LEVEL_IDS) {
      expect(passZone({ x: 0.5, z: 4 }, 1, semiAs(level)), level).toBe('out');
      expect(passZone({ x: 0.5, z: 1.2 }, 1, semiAs(level)), level).toBe('in');
    }
  });
});

describe("the setter's look across the net", () => {
  it('a Pro setter sets away from a middle who has committed on the quick', () => {
    // (the stand-in's middle never gets up for a quick: the setter's weights, as it looks across)
    const t = passToOurSetter('pro');
    const weights = () => {
      const options = (['OH1', 'MB', 'OPP'] as const).map((slot) => ({ slot, a: t.us.players.get(slot)!, lane: SLOT_ROLE[slot], w: 1 }));
      (t.us as unknown as { lookAcross(p: unknown, o: typeof options): void }).lookAcross(t.pass(), options);
      return Object.fromEntries(options.map((o) => [o.slot, o.w]));
    };
    const reads = weights();
    t.middleShows('quick');
    const away = weights();
    expect(away.MB).toBeCloseTo(reads.MB * t.us.ai.setterSees.away, 6);
    expect(away.OH1).toBeCloseTo(reads.OH1, 6);
  });

  it('a Pro setter sets away from a middle leaning to the outside', () => {
    const reads = passToOurSetter('pro').sets();
    const leaning = passToOurSetter('pro');
    leaning.middleShows('outside');
    expect(leaning.sets().OH1).toBeLessThan(reads.OH1 * 0.6);
  });

  it('a Club setter does not look: the quick goes as often whatever their middle shows', () => {
    const reads = passToOurSetter('club').sets();
    const fooled = passToOurSetter('club');
    fooled.middleShows('quick');
    expect(fooled.sets()).toEqual(reads);
  });

  it('a Pro setter isolates the hitter in front of the lower block', () => {
    const share = (height: number) => {
      const t = passToOurSetter('pro');
      // their blocker across from our outside's attack
      const x = laneFor('OH', 1).x;
      const b = t.them.frontRow().reduce((p, q) => (Math.abs(q.pos.x - x) < Math.abs(p.pos.x - x) ? q : p));
      b.setBody({ height, jump: 0.6 });
      return t.sets().OH1;
    };
    expect(share(1.7)).toBeGreaterThan(share(2.1) * 1.3);
  });
});

// (900 s a level is one seed of the level card: about 60 attacks a side, enough that one early swing
// more or less does not decide a fact. The rally is seeded, so it plays the same every run. These are
// the facts that hold by a wide margin; `npm run levels` plays an hour a level on four seeds and
// prints the whole card, for tuning)
describe('a league against your team (all-AI Mini Rally, 900 s a level, your slot a Pro stand-in)', () => {
  const played = new Map<string, LevelCard>();
  /** the runs of `level` on these dice, pooled (one played for another test is not played again) */
  const runs = (level: 'rec' | 'pro', seeds: number[]) =>
    poolCards(
      seeds.map((seed) => {
        const key = `${level} ${seed}`;
        const card = played.get(key) ?? playLevel(level, 900, seed);
        played.set(key, card);
        return card;
      }),
    );
  const HOUR = [7, 2024, 11, 99];
  const rec = runs('rec', [7]);
  const pro = runs('pro', [7]);
  const share = (n: number, of: number) => (of ? n / of : 0);
  // (a light hit is played as a tip contact, so the card's `tips` are the attacks played soft: tips
  // and light hits)
  const soft = (t: TeamCard) => share(t.tips, t.attacks);
  const kills = (t: TeamCard) => share(t.kills, t.attacks);

  it('a Rec side plays soft far more often than a Pro one (tips and light hits), and hardly ever hits out or into the net', () => {
    // (on all four seeds of the level card, an hour a level: one seed is about 60 attacks a side, and
    // there the dice alone can put the ratio under 2 (2026-12-20). Here, 2026-12-20: Rec played 108
    // of 263 soft, 41 tips and 67 light hits; Pro 42 of 211, all tips (Pro plays no light hit). About
    // 2.1 times as often. Rec on its tips alone (16%) is below Pro (20%): its hitters play light hits
    // in place of many tips (`AI.lightHit`). Rec's errors are judged on the same hour: 5 of 263, where
    // one error more or less is under half a point)
    const recHour = runs('rec', HOUR);
    expect(soft(recHour.theirs)).toBeGreaterThan(2 * soft(runs('pro', HOUR).theirs));
    expect(share(recHour.theirs.errors, recHour.theirs.attacks)).toBeLessThan(0.05);
  }, 300_000);

  it('a Rec side’s attack kills far less often than a Pro one’s: the points are yours to win', () => {
    expect(kills(rec.theirs)).toBeLessThan(0.7 * kills(pro.theirs));
  });

  it('against a Rec side a decent hit scores: their block is small and soft and their diggers shank it', () => {
    // (your slot is a Pro stand-in: it hits as well as it can. You attack about 15 to 20 times in one
    // run, and one run in six or so then kills under 60% by luck. It is about 71%: 69% of 316 and 73% of 358 in six
    // hours each on either side of a change to how a float is passed. So three hours: two came out at 59%)
    const { you } = runs('rec', [...HOUR, 1, 2, 3, 4, 5, 6, 8, 9]);
    expect(share(you.kills, you.attacks)).toBeGreaterThan(0.6);
    expect(share(you.kills, you.attacks)).toBeGreaterThan(share(pro.you.kills, pro.you.attacks));
    // (hardly ever stuffed. The level card has Rec at about 2%: a block that is late and soft still meets
    // a ball now and then)
    expect(you.stuffed / you.attacks).toBeLessThan(0.1);
  }, 300_000);

  it('at Rec both teams pass well: most sets are in system', () => {
    expect(share(rec.yours.inSystem, rec.yours.sets)).toBeGreaterThan(0.6);
    expect(share(rec.theirs.inSystem, rec.theirs.sets)).toBeGreaterThan(0.6);
  });

  it('a Rec middle hits its quick (as before the levels) and a Rec side never dives; at Pro both happen', () => {
    // (both setters set at the level; your team digs at Pro, so only theirs never dives)
    expect(rec.theirs.quicks + rec.yours.quicks).toBeGreaterThan(0);
    expect(rec.theirs.dives).toBe(0);
    expect(pro.theirs.quicks + pro.yours.quicks).toBeGreaterThan(0);
    expect(pro.theirs.dives).toBeGreaterThan(0);
  });

  it('a Rec hitter who cannot hit a ball sets it back over with the hands, and somebody plays it', () => {
    // (about seven in a run, none at all in one of twelve)
    const { yours, theirs } = runs('rec', HOUR);
    expect(theirs.setOvers + yours.setOvers).toBeGreaterThan(0);
    expect(theirs.setOverDrops + yours.setOverDrops).toBe(0);
  });
});

describe('a lower league hits light instead of tipping (`AI.lightHit`)', () => {
  it('a Rec light hit is a roll shot at one of your back-row defenders: about where they stand, never short', () => {
    const s = scene({ seed: 5 });
    const a = s.athlete('OH', 1, { x: -4.0, z: 1.0 });
    const brain = new HitterBrain(a, laneFor('OH', 1));
    const backs = [
      { x: -2.5, z: -6.5 },
      { x: 0, z: -7.2 },
      { x: 2.5, z: -6.5 },
    ].map((p) => s.athlete('L', -1, p));
    const front = s.athlete('OH', -1, { x: 2.0, z: -1.0 });
    brain.defenders = () => [...backs, front];
    const near: number[] = [];
    for (let i = 0; i < 300; i++) {
      const aim = brain.lightHitAim(s.sim);
      expect(Math.abs(aim.z)).toBeGreaterThanOrEqual(4.8);
      near.push(Math.min(...backs.map((b) => Math.hypot(b.pos.x - aim.x, b.pos.z - aim.z))));
    }
    const mean = near.reduce((x, y) => x + y, 0) / near.length;
    expect(mean).toBeLessThan(1.2);
    expect(near.filter((d) => d > 2.5).length / near.length).toBeLessThan(0.03);
  });

  it('Rec and Club tip less than they did, and play light hits instead; Pro never does', () => {
    expect(tuningFor('rec', 'theirs').tipChance).toBeLessThan(0.45);
    expect(tuningFor('rec', 'theirs').lightHit.share).toBeGreaterThan(tuningFor('rec', 'theirs').tipChance);
    expect(tuningFor('club', 'theirs').lightHit.share).toBeGreaterThan(0);
    expect(tuningFor('pro', 'theirs').lightHit.share).toBe(0);
  });
});

describe('a Pro block goes up three on a high ball to a pin (`AI.wing.triple`)', () => {
  /** an all-AI Mini Rally at `level`: on each high set to a pin (the hitter meets it 1.2 s or more after the set), how many blockers were up at the hit */
  const blocks = (level: LevelId, seconds: number) => {
    const game = headlessGame('rally', 'L', 13, { level, autoUser: true });
    const mode = game.mode as MiniRally;
    const ups: number[] = [];
    let set: Touch | null = null;
    let last: Touch | null = null;
    for (let f = 0; f < seconds * 60; f++) {
      game.frame();
      const lt = game.sim.ball.lastTouch;
      if (!lt || lt === last) continue;
      last = lt;
      if (lt.kind === 'set') set = lt;
      if (lt.kind !== 'spike' || !set || lt.side !== set.side || lt.t - set.t < 1.2 || Math.abs(game.sim.ball.pos.x) < 2.5) continue;
      const them = lt.side === 1 ? mode.away : mode.home;
      ups.push(them.frontRow().filter((a) => a.state === 'air' && a.action?.kind === 'block').length);
    }
    return ups;
  };

  it('a Pro triple block goes up as one wall from the pin: three up, shoulder to shoulder, nobody through anybody', () => {
    // (MatusGib, 2026-12-17: "there are gaps and overlapping players, the block should close to the
    // pin, not the middle blocker". Before: the far wing closed on our middle on its way, often 1-1.4 m
    // off it or never up, and ran through it on the floor)
    let closest = Infinity;
    let triples = 0;
    let threeUp = 0;
    const gaps: number[] = [];
    let onTime = 0;
    for (const seed of [13, 14, 15, 16, 17, 18]) {
      const game = headlessGame('rally', 'L', seed, { level: 'pro', autoUser: true });
      const mode = game.mode as MiniRally;
      let set: Touch | null = null;
      let last: Touch | null = null;
      let called = false;
      let near = Infinity;
      // the far wing, the one who comes the longest way, and when it left the floor
      let far: Athlete | null = null;
      let farUp = Infinity;
      for (let f = 0; f < 900 * 60; f++) {
        game.frame();
        const lt = game.sim.ball.lastTouch;
        if (set && lt === set) {
          // their set in the air: our triple block called, and how close any two of our front row come
          const us = set.side === 1 ? mode.away : mode.home;
          const fr = us.frontRow();
          const joins = fr.find((a) => us.tripleSpot(a) !== null);
          if (joins) {
            called = true;
            far = joins;
          }
          if (far?.state === 'air') farUp = Math.min(farUp, game.sim.simTime);
          for (let i = 0; i < fr.length; i++)
            for (let k = i + 1; k < fr.length; k++)
              near = Math.min(near, Math.hypot(fr[i]!.pos.x - fr[k]!.pos.x, fr[i]!.pos.z - fr[k]!.pos.z));
        }
        if (!lt || lt === last) continue;
        last = lt;
        if (lt.kind === 'set') {
          set = lt;
          called = false;
          near = Infinity;
          far = null;
          farUp = Infinity;
          continue;
        }
        if (lt.kind !== 'spike' || !set || lt.side !== set.side || !called) continue;
        triples++;
        if (game.sim.simTime - farUp >= 0.2) onTime++;
        closest = Math.min(closest, near);
        const us = lt.side === 1 ? mode.away : mode.home;
        const r = Math.sign(game.sim.ball.pos.x);
        const up = us
          .frontRow()
          .filter((a) => a.state === 'air' && a.action?.kind === 'block')
          .map((a) => a.pos.x)
          .sort((a, b) => r * b - r * a);
        if (up.length === 3) threeUp++;
        for (let i = 1; i < up.length; i++) gaps.push(Math.abs(up[i - 1]! - up[i]!));
      }
    }
    gaps.sort((a, b) => a - b);
    expect(triples).toBeGreaterThan(30);
    expect(threeUp / triples).toBeGreaterThan(0.95);
    // the far wing is up with them, not still on its way (MatusGib, 2026-12-19: "late a lot, which
    // leaves a gap"): off the floor at least 0.2 s before the hit. Before: 31 times in 47
    expect(onTime / triples).toBeGreaterThan(0.9);
    // hands to hands: a blocker's hands stop a ball within `handHalf` of them, so two blockers within
    // twice that leave no seam between them
    expect(gaps[gaps.length >> 1]!).toBeLessThanOrEqual(2 * AI.defence.handHalf);
    expect(gaps.filter((d) => d <= 2 * AI.defence.handHalf).length / gaps.length).toBeGreaterThan(0.6);
    // and few of them wide open. (It was nine in ten under 0.8 m, which is the same as under about 10%
    // this wide. But about 1 gap in 14 is, so other seeds of the same game went over it about 3 times
    // in 10. The higher bar and the six matches are the cure. Measured 2026-12-26: 7% of 748 gaps; with
    // the far wing late, before 2026-12-19, 18% of 447. The cost: a slip to 10-15% wide mostly gets
    // through, as with `AI.wing.short` at 1.2 m, 11%)
    expect(gaps.filter((d) => d >= 0.8).length / gaps.length).toBeLessThan(0.15);
    // and never closer than shoulder to shoulder, on the floor or in the air
    expect(closest).toBeGreaterThan(PLAYER.shoulder - 0.01);
  }, 600_000);

  it('at Pro some high pin sets meet three blockers; at College never more than two', () => {
    const pro = blocks('pro', 1200);
    expect(pro.length).toBeGreaterThan(10);
    expect(pro.filter((n) => n === 3).length).toBeGreaterThan(0);
    const college = blocks('college', 1200);
    expect(college.length).toBeGreaterThan(10);
    expect(college.every((n) => n <= 2)).toBe(true);
  }, 300_000);
});
