import { describe, expect, it } from 'vitest';
import { headlessGame } from './headlessGame';
import { HELP_LEVEL_IDS, SET_LEVEL_IDS, type Settings } from '../src/config';
import { applyHelpLevel } from '../src/core/helpLevel';
import type { MiniRally } from '../src/game/modes/miniRally';
import { idleIntent, type UserAction } from '../src/game/intent';
import { handSign } from '../src/game/athlete';

/** a small seeded random source of the test's own (the game's `Rng` stays the game's) */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const BOOLS = [
  'slowmoAssist',
  'setSlowmo',
  'runUpGuide',
  'autoSprint',
  'keepSetPick',
  'landingMarker',
  'spikeCollar',
  'setRing',
  'autoJumpSet',
  'autoHelp',
  'flashbackTip',
  'firstPerson',
] as const;

/** `secs` of `id` with random hands and random changes; what went wrong, by sim time */
function soak(id: 'rally' | 'spike', pos: 'OH' | 'OPP' | 'MB' | 'S' | 'L', seed: number, secs: number) {
  const game = headlessGame(id, pos, seed);
  const s = game.host.settings as Settings;
  s.approachAssist = 1;
  const r = rng(seed * 7 + pos.length);
  const me = game.seat.athlete;
  const problems: string[] = [];
  let held: UserAction | null = null;
  let heldUntil = 0;
  let airSince = -1;
  let stick = { x: 0, z: 0, until: 0 };
  const mode = game.mode as MiniRally;
  const phaseOf = () => (mode as unknown as { phase: string }).phase;
  for (let f = 0; f < secs * 60; f++) {
    const now = game.sim.simTime;
    // a change at a random moment
    if (r() < 1 / 45) {
      const k = Math.floor(r() * 7);
      if (k === 0) s.approachAssist = [0, 0.3, 0.6, 1][Math.floor(r() * 4)]!;
      else if (k === 1) s.aimAssist = r();
      else if (k === 2) s.setLevel = SET_LEVEL_IDS[Math.floor(r() * SET_LEVEL_IDS.length)]!;
      else if (k === 3) applyHelpLevel(s, HELP_LEVEL_IDS[Math.floor(r() * HELP_LEVEL_IDS.length)]!);
      else if (k === 4) {
        s.hand = r() < 0.5 ? 'left' : 'right';
        me.hand = handSign(s.hand);
      } else if (k === 5) {
        const b = BOOLS[Math.floor(r() * BOOLS.length)]!;
        s[b] = !s[b];
      } else if (id === 'rally') mode.selectCall(Math.floor(r() * 5));
    }
    const hands = { ...idleIntent(), yaw: game.seat.intent.yaw };
    if (now > stick.until) {
      const on = r() < 0.4;
      const a = r() * Math.PI * 2;
      stick = { x: on ? Math.cos(a) : 0, z: on ? Math.sin(a) : 0, until: now + 0.2 + r() * 0.8 };
    }
    hands.moveX = stick.x;
    hands.moveZ = stick.z;
    hands.steering = stick.x !== 0 || stick.z !== 0;
    hands.sprint = r() < 0.5;
    if (held && now >= heldUntil) {
      hands.released = [held];
      held = null;
    } else if (held) hands.held = [held];
    else if (r() < 1 / 40) {
      const acts: UserAction[] = ['jump', 'attack', 'block', 'pass', 'set', 'toss'];
      held = acts[Math.floor(r() * acts.length)]!;
      heldUntil = now + 0.05 + r() * 0.5;
      hands.pressed = [held];
      hands.held = [held];
    }
    try {
      game.frame(hands);
    } catch (e) {
      problems.push(`${now.toFixed(2)} threw ${(e as Error).stack?.split('\n').slice(0, 4).join(' / ')}`);
      break;
    }
    const bad = (v: { x: number; y: number; z: number }) => !Number.isFinite(v.x) || !Number.isFinite(v.y) || !Number.isFinite(v.z);
    for (const a of game.sim.athletes) if (bad(a.pos) || bad(a.vel)) problems.push(`${now.toFixed(2)} ${a.role} non-finite`);
    if (bad(game.sim.ball.pos)) problems.push(`${now.toFixed(2)} ball non-finite`);
    if (!Number.isFinite(me.cmd.moveX) || !Number.isFinite(me.cmd.moveZ)) problems.push(`${now.toFixed(2)} cmd non-finite`);
    if (Math.abs(me.pos.x) > 15 || Math.abs(me.pos.z) > 18)
      problems.push(`${now.toFixed(2)} me off the floor ${me.pos.x.toFixed(1)},${me.pos.z.toFixed(1)}`);
    if (me.state === 'air') {
      if (airSince < 0) airSince = now;
      else if (now - airSince > 3) problems.push(`${now.toFixed(2)} in the air 3 s`);
    } else airSince = -1;
    if (id === 'rally' && phaseOf() !== 'live' && mode.userAttack()) problems.push(`${now.toFixed(2)} run between points (${phaseOf()})`);
    if (id === 'rally' && phaseOf() !== 'live' && mode.runGuide()) problems.push(`${now.toFixed(2)} rings between points (${phaseOf()})`);
    if (id === 'rally') {
      const sit = mode.home.situation;
      const t = mode.userAttack();
      if (t && (sit === 'theirSet' || sit === 'theirFirstBall' || sit === 'theirServe'))
        problems.push(`${now.toFixed(2)} pulled while they play it (${sit}, ${t.kind})`);
      if (t && (pos === 'S' || pos === 'L') && t.kind === 'start') problems.push(`${now.toFixed(2)} ${pos} sent on a hitter's run`);
    }
    if (problems.length > 5) break;
  }
  return problems;
}

describe('changes made in the middle of play: a call, a help level, any assist, the hand', () => {
  // Random hands and, at random moments (in a run, in a transition, through a serve, between points),
  // a new call, a help level, one assist or the hitting hand changed, as from the pause menu. Found
  // on its first runs (2026-12-11): the rings and the path of a run played out stayed up after the
  // point was over; a run was held between points and through the serve.
  it('the Mini Rally plays on in every position: no crash, nobody off the floor or stuck in the air, no run or rings between points, nobody pulled off the net while they set', () => {
    const all: string[] = [];
    for (const pos of ['OH', 'OPP', 'MB', 'S', 'L'] as const) all.push(...soak('rally', pos, 1, 90).map((p) => `${pos}: ${p}`));
    expect(all).toEqual([]);
  }, 120_000);
  it('the Spike Drill plays on for every hitter', () => {
    const all: string[] = [];
    for (const pos of ['OH', 'OPP', 'MB'] as const) all.push(...soak('spike', pos, 1, 60).map((p) => `${pos}: ${p}`));
    expect(all).toEqual([]);
  }, 120_000);
});
