import type { Snapshot } from '../src/game/snapshot';

interface Kept {
  o: object;
  keys?: readonly unknown[];
  items: ArrayLike<unknown>;
}

const held = (s: Snapshot) => new Map((s as unknown as { saved: Kept[] }).saved.map((k) => [k.o, k]));
const list = (a?: ArrayLike<unknown>) => (a ? Array.from(a) : []);

/** two snapshots of one moment: how many objects the second holds, and how many of either the other lacks or holds otherwise */
export function snapshotsApart(a: Snapshot, b: Snapshot): { objects: number; odd: number } {
  const [x, y] = [held(a), held(b)];
  let odd = [...x.keys()].filter((o) => !y.has(o)).length;
  for (const [o, k] of y) {
    const l = x.get(o);
    const [p, q] = [
      [...list(k.keys), ...list(k.items)],
      [...list(l?.keys), ...list(l?.items)],
    ];
    if (!l || p.length !== q.length || p.some((v, i) => !Object.is(v, q[i]))) odd++;
  }
  return { objects: y.size, odd };
}
