import { describe, expect, it } from 'vitest';
import type { TeamAI } from '../src/ai/team';
import type { MiniRally } from '../src/game/modes/miniRally';
import { SET_PLAYS } from '../src/game/plays';
import { headlessGame } from './headlessGame';

/**
 * A whole Mini Rally with nobody watching, you the opposite on Back: played until our setter has
 * called a pass in system, the moment a route you call is too late for this ball.
 */
function calledInSystem() {
  const h = headlessGame('rally', 'OPP', 3);
  const rally = h.mode as MiniRally;
  const home = (rally as unknown as { home: TeamAI }).home;
  const plays = SET_PLAYS.OPP!;
  const back = plays.findIndex((p) => p.short === 'Back');
  const back1 = plays.findIndex((p) => p.short === 'Back 1');
  rally.selectCall(back);
  let called = false;
  for (let i = 0; i < 60 * 60 && !called; i++) {
    h.frame();
    called = home.callLocked && home.read?.call === 'in' && home.read.touch === h.sim.ball.lastTouch;
  }
  expect(called).toBe(true);
  return { ...h, rally, home, plays, back, back1 };
}

describe('a route called after the setter has called the pass is shown as the next ball (Mini Rally)', () => {
  it('the hint, the route strip and the score line keep to the ball the setter is setting', () => {
    const { rally, home, said, plays, back, back1 } = calledInSystem();
    rally.selectCall(back1);
    expect(home.userPlay).toBe(plays[back]);
    expect(said.filter((x) => x.startsWith('message ')).at(-1)).toContain(`Calling ${back1 + 1}: ${plays[back1].name} · next ball`);
    // the hint does not tell you to run the quick the setter never called
    expect(rally.hint()).not.toMatch(/QUICK/);
    // the strip: this ball's route on, the one you called next
    const v = rally.routes()!;
    expect(v.on).toBe(back);
    expect(v.next).toBe(back1);
    // the score line: this ball's call, and the next
    const score = said.filter((x) => x.startsWith('score ')).at(-1)!;
    expect(score).toContain(`call ${back + 1}: ${plays[back].name} · next: ${plays[back1].name}`);
  });

  it('once the ball the setter called is played out, the route you called is on: the strip and the score line say it', () => {
    const { rally, home, said, frame, plays, back1 } = calledInSystem();
    rally.selectCall(back1);
    for (let i = 0; i < 60 * 20 && home.userPlay !== plays[back1]; i++) frame();
    expect(home.userPlay).toBe(plays[back1]);
    const v = rally.routes()!;
    expect(v.on).toBe(back1);
    expect(v.next).toBeUndefined();
    const score = said.filter((x) => x.startsWith('score ')).at(-1)!;
    expect(score).toContain(`call ${back1 + 1}: ${plays[back1].name}`);
    expect(score).not.toContain('next:');
  });

  it('calling again the route the setter is setting takes the next-ball call back: no "next ball"', () => {
    const { rally, said, back, back1 } = calledInSystem();
    rally.selectCall(back1);
    rally.selectCall(back);
    expect(said.filter((x) => x.startsWith('message ')).at(-1)).not.toMatch(/next ball/);
    expect(rally.routes()!.next).toBeUndefined();
  });
});
