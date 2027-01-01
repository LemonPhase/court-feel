import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { COURT, MATCH, type PositionId } from '../src/config';
import { RotationLines } from '../src/fx/rotationLines';
import type { Match } from '../src/game/modes/match';
import { PLACE_SPOTS } from '../src/game/rotation';
import { rotationWord } from '../src/ui/rotationMap';
import { headlessGame } from './headlessGame';

/** a match with you as `pos`, `serve` first (1 ours, -1 theirs), run until the whistle */
function atServe(pos: PositionId, serve: 1 | -1) {
  const g = headlessGame('match', pos, 3);
  const match = g.mode as Match;
  match.newMatch(serve);
  const inside = match as unknown as { phase: string };
  for (let i = 0; i < 60 * 12 && inside.phase !== 'serve'; i++) g.frame();
  expect(inside.phase).toBe('serve');
  return { ...g, match, inside, me: g.seat.athlete };
}

describe('your rotation between rallies', () => {
  it('the places themselves: 4, 3, 2 along the net from the left and 5, 6, 1 behind them, each in the middle of its own', () => {
    const P = PLACE_SPOTS;
    expect([4, 3, 2].map((p) => P[p as 4].x)).toEqual([-3, 0, 3]);
    expect([5, 6, 1].map((p) => P[p as 5].x)).toEqual([-3, 0, 3]);
    for (const p of [4, 3, 2] as const) expect(P[p].z).toBeLessThan(COURT.attackLine);
    for (const p of [5, 6, 1] as const) expect(P[p].z).toBeGreaterThan(COURT.attackLine);
  });

  it('shows the six at their places, 1 to 6, and a line to each of the players you must stay in order with', () => {
    const g = atServe('S', -1);
    const v = g.match.rotationView()!;
    expect(v.players.map((p) => p.pos).sort()).toEqual([1, 2, 3, 4, 5, 6]);
    expect(v.players.filter((p) => p.you).map((p) => [p.pos, p.role])).toEqual([[1, 'S']]);
    // right back: behind right front, to the right of middle back (FIVB 7.4)
    expect(v.links).toEqual([
      { to: 2, keep: 'behind', ok: true },
      { to: 6, keep: 'right of', ok: true },
    ]);
    expect(v.counts).toBe(true);
    expect(rotationWord(v)).toEqual({ word: 'At 1 · in rotation', cls: 'ok' });
  });

  it('turns only the line you broke red: a setter at 1 who walks in front of the player at 2 is out, and in again once back', () => {
    const g = atServe('S', -1);
    const front = g.match.rotationView()!.players.find((p) => p.pos === 2)!;
    const was = g.me.pos.z;
    g.me.pos.z = front.z - MATCH.orderFault.slack - 0.1;
    const out = g.match.rotationView()!;
    expect(out.links.map((l) => l.ok)).toEqual([false, true]);
    expect(rotationWord(out)).toEqual({ word: 'At 1 · out of rotation', cls: 'bad' });
    g.me.pos.z = was;
    expect(g.match.rotationView()!.links.every((l) => l.ok)).toBe(true);
  });

  it('on our serve the order is not asked of us, and in the rally there is nothing to show', () => {
    const g = atServe('OH', 1);
    const v = g.match.rotationView()!;
    expect([v.serving, v.counts, v.links.length]).toEqual([true, false, 0]);
    g.inside.phase = 'live';
    expect(g.match.rotationView()).toBeNull();
    g.inside.phase = 'dead';
    expect(g.match.rotationView()).not.toBeNull();
  });

  it('the lines on the floor: one to each of them, whole in order, in pieces out of it, and gone when there is nothing to keep', () => {
    const g = atServe('S', -1);
    const scene = new THREE.Scene();
    const lines = new RotationLines(scene);
    const shown = () => (scene.children as THREE.InstancedMesh[]).filter((m) => m.visible).map((m) => m.count);
    const draw = () => {
      const v = g.match.rotationView();
      for (let i = 0; i < 60; i++) lines.update(v?.counts ? v : null, 1 / 60);
    };
    draw();
    // (each with its dark outline)
    expect(shown()).toEqual([1, 1, 1, 1]);
    g.me.pos.z = 1;
    draw();
    expect(Math.max(...shown())).toBeGreaterThan(2);
    g.inside.phase = 'live';
    draw();
    expect(shown()).toEqual([]);
  });
});
