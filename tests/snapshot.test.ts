import { describe, expect, it } from 'vitest';
import { Snapshot } from '../src/game/snapshot';
import { headlessGame } from './headlessGame';
import { snapshotsApart } from './snapshotsApart';

// A flashback puts the whole game back (this file and tests/flashback.test.ts). A Mini Rally put back
// at a moment plays on exactly as it did, so every piece of game state has to be reachable from the
// snapshot's roots, the simulation and the drill (src/game/snapshot.ts). `Snapshot.take` refuses a
// `WeakMap` or a `WeakSet` it can reach, since nothing can list what one holds to put it back, and its
// error names the path from its root (`Simulation.contact.setPressFor`): every test that takes a
// snapshot of a game, and the app's flashback, fails on one. What it cannot tell: a value in a
// module's own `let`, a `let` inside a closure or an ES `#private` field is not in the snapshot and
// raises nothing, and a weak one only the app reaches, through the drawn bodies, fails in the
// browser, not in Node. No check holds those three yet:
// - a module's own `let`: a lint rule against a module-level `let` in src/game, src/ai and
//   src/physics would. Today `athlete.ts`'s `nextId` and the playbook's store (`playbook.ts`, the
//   plays you saved, which stay as they are now like a setting) are the only ones there, and neither
//   is play. Review holds the rest.
// - a `let` inside a closure: review only, no tool sees what a closure keeps. A rally put back and
//   compared step by step (here and in tests/flashback.test.ts) catches one that the play it reaches
//   depends on.
// - an ES `#private` field: a lint rule (`no-restricted-syntax` on `PrivateIdentifier`) in the
//   simulation's folders would: no reflection reaches one, so a snapshot cannot. None is in src/
//   today; game state goes in a TypeScript `private` field.

describe('a snapshot puts the game back as it was, in place', () => {
  it('every object keeps its identity and gets back its fields, items, entries and numbers; what came after is gone', () => {
    class Body {
      pos = { x: 1, z: 2 };
      tag: string | undefined = 'a';
      get double(): number {
        return this.pos.x * 2;
      }
    }
    const body = new Body();
    const team = { bodies: [body], byName: new Map([['b', body]]), seen: new Set([body]), samples: new Float32Array([1, 2, 3]) };
    const root = { team, self: null as unknown };
    root.self = root;
    const snap = Snapshot.take([root]);
    const pos = body.pos;
    body.pos.x = 9;
    body.tag = undefined;
    (body as unknown as { extra: number }).extra = 4;
    team.bodies.push(new Body());
    team.byName.clear();
    team.seen.add(new Body());
    team.samples[1] = 7;
    snap.restore();
    expect(body.pos).toBe(pos);
    expect(body.pos.x).toBe(1);
    expect(body.tag).toBe('a');
    expect('extra' in body).toBe(false);
    expect(body.double).toBe(2);
    expect(team.bodies).toEqual([body]);
    expect(team.byName.get('b')).toBe(body);
    expect([...team.seen]).toEqual([body]);
    expect([...team.samples]).toEqual([1, 2, 3]);
    expect(root.self).toBe(root);
  });

  it('what `skip` names is held by reference, never walked or put back', () => {
    const host = { score: 1 };
    const root = { host, n: 1 };
    const snap = Snapshot.take([root], (o) => o === host);
    host.score = 2;
    root.n = 2;
    snap.restore();
    expect(root.host).toBe(host);
    expect(host.score).toBe(2);
    expect(root.n).toBe(1);
  });

  it('one taken after another shares what has not changed, and each still puts back what it saw', () => {
    const table = { pose: [1, 2, 3], samples: new Float32Array([1, 2]) };
    const body = { pos: { x: 1 }, table, seen: new Set(['a']), calls: new Map([['b', 1]]) };
    const first = Snapshot.take([body]);
    body.pos.x = 2;
    body.seen.add('c');
    body.calls.set('b', 2);
    table.samples[0] = -0;
    (body as Record<string, unknown>).late = 5;
    const second = Snapshot.take([body], undefined, first);
    body.pos.x = 3;
    table.pose.push(4);
    table.samples[0] = 0;
    const third = Snapshot.take([body], undefined, second);
    expect([first, second, third].map((s) => s.size)).toEqual([7, 7, 7]);

    second.restore();
    expect(body.pos.x).toBe(2);
    expect([...body.seen]).toEqual(['a', 'c']);
    expect(body.calls.get('b')).toBe(2);
    expect(table.pose).toEqual([1, 2, 3]);
    expect(table.samples[0]).toBe(-0);
    expect((body as Record<string, unknown>).late).toBe(5);
    first.restore();
    expect(body.pos.x).toBe(1);
    expect([...body.seen]).toEqual(['a']);
    expect(body.calls.get('b')).toBe(1);
    expect(table.samples[0]).toBe(1);
    expect('late' in body).toBe(false);
    third.restore();
    expect(body.pos.x).toBe(3);
    expect(table.pose).toEqual([1, 2, 3, 4]);
  });

  it('a Mini Rally kept again a step later writes down only what the step changed', () => {
    const game = headlessGame('rally', 'L', 31, { autoUser: true });
    for (let f = 0; f < 60 * 5; f++) game.frame();
    const skip = (o: object) => o === game.host;
    const first = Snapshot.take([game.sim, game.mode], skip);
    game.frame();
    const second = Snapshot.take([game.sim, game.mode], skip, first);
    expect(second.size).toBeGreaterThan(500);
    expect(second.sharedWith(first)).toBeGreaterThan(second.size / 2);
  });

  it('one that goes on from the last holds exactly what one taken afresh does, all through a Mini Rally', () => {
    const game = headlessGame('rally', 'S', 12, { autoUser: true });
    const roots = [game.sim, game.mode];
    const skip = (o: object) => o === game.host;
    let last: Snapshot | null = null;
    let odd = 0;
    let objects = 0;
    for (let n = 0; n < 60; n++) {
      for (let f = 0; f < 15; f++) game.frame();
      last = Snapshot.take(roots, skip, last);
      const d = snapshotsApart(last, Snapshot.take(roots, skip));
      objects += d.objects;
      odd += d.odd;
    }
    expect(odd).toBe(0);
    expect(objects).toBeGreaterThan(30_000);
  });

  it('one that goes on from the last finds what is new, lets go of what is gone, and still refuses a WeakMap', () => {
    const root: { on: object | null; list: object[] } = { on: { a: 1 }, list: [] };
    const first = Snapshot.take([root]);
    const late = { deep: { x: 1 } };
    root.on = late;
    const second = Snapshot.take([root], undefined, first);
    expect(second.size).toBe(4);
    late.deep.x = 2;
    second.restore();
    expect(late.deep.x).toBe(1);
    root.on = null;
    const third = Snapshot.take([root], undefined, second);
    expect(third.size).toBe(2);
    root.list.push({ seen: new WeakMap() });
    expect(() => Snapshot.take([root], undefined, third)).toThrow(/WeakMap at Object\.list\[0\]\.seen/);
  });

  it('a WeakMap or WeakSet it can reach is one it cannot put back: it refuses, and says where it is', () => {
    class Contact {
      setPressFor = new WeakMap<object, unknown>();
    }
    const game = { sim: { contact: new Contact() } };
    expect(() => Snapshot.take([game])).toThrow(/WeakMap at Object\.sim\.contact\.setPressFor/);
    const team = { bodies: [{ seen: new WeakSet<object>() }] };
    expect(() => Snapshot.take([team])).toThrow(/WeakSet at Object\.bodies\[0\]\.seen/);
    const byName = new Map([['b', { seen: new WeakSet<object>() }]]);
    expect(() => Snapshot.take([byName])).toThrow(/WeakSet at Map\.get\(b\)\.seen/);
    // (what `skip` names is not walked: a WeakMap there is none of its business)
    expect(() => Snapshot.take([game], (o) => o === game.sim)).not.toThrow();
  });

  it('a Mini Rally put back at a touch plays on exactly as it did: every touch, every call, every point, at the same moment', () => {
    const game = headlessGame('rally', 'L', 31, { autoUser: true });
    const roots = [game.sim, game.mode];
    const skip = (o: object) => o === game.host;
    // well into the rally: the fourth touch of the game
    let f = 0;
    while (game.touches.length < 4 && f++ < 60 * 60) game.frame();
    expect(game.touches.length).toBe(4);
    const at = { touches: game.touches.length, outcomes: game.outcomes.length, t: game.sim.simTime };
    const snap = Snapshot.take(roots, skip);
    const where = () =>
      game.sim.athletes.map((a) => `${a.pos.x.toFixed(6)},${a.pos.z.toFixed(6)}`).join(' ') + ` ${game.sim.ball.pos.y.toFixed(6)}`;
    const first: string[] = [];
    for (let i = 0; i < 60 * 40; i++) {
      game.frame();
      first.push(where());
    }
    const played = { touches: game.touches.slice(at.touches), outcomes: game.outcomes.slice(at.outcomes) };
    expect(played.outcomes.length).toBeGreaterThan(0);
    snap.restore();
    expect(game.sim.simTime).toBe(at.t);
    game.touches.length = at.touches;
    game.outcomes.length = at.outcomes;
    const again: string[] = [];
    for (let i = 0; i < 60 * 40; i++) {
      game.frame();
      again.push(where());
    }
    expect(game.touches.slice(at.touches)).toEqual(played.touches);
    expect(game.outcomes.slice(at.outcomes)).toEqual(played.outcomes);
    expect(again).toEqual(first);
  }, 60_000);
});
