// A `WeakMap` that can be read back.
//
// Two pieces of the game's state live in `WeakMap`s nothing outside can walk: which side each AI
// player is passing each team-mate on (`sides`, a module's own, in src/ai/giveWay.ts) and which
// ball each athlete's set press was for (`ContactSystem.setPressFor`). A copy of the game that
// leaves the first out is not the game: put back without it, the Mini Rally plays other touches
// within seconds (checked in c-cost.exp.ts).
//
// This file must be the first import of an experiment that copies a whole game. It replaces the
// global `WeakMap` with one that also remembers its keys, before the game's modules are loaded, so
// the maps they make can be copied and put back like any other state (./snapshot.ts). The game's
// own behaviour is unchanged: the maps answer exactly as before. Nothing in `src/` is touched.

/** the real one, for a map that must not keep its keys alive */
export const PlainWeakMap = globalThis.WeakMap;
const Real = PlainWeakMap;

export class ReadableWeakMap<K extends WeakKey, V> extends Real<K, V> {
  /** the keys in it (held strongly: an experiment's game is thrown away whole) */
  readonly held = new Set<K>();
  /** where it was made (the module, for one made as a module is loaded) */
  readonly madeAt: string;

  constructor(entries?: readonly (readonly [K, V])[] | null) {
    super();
    this.madeAt = new Error().stack ?? '';
    made.push(new WeakRef(this as unknown as ReadableWeakMap<WeakKey, unknown>));
    if (entries) for (const [k, v] of entries) this.set(k, v);
  }

  override set(key: K, value: V): this {
    this.held?.add(key);
    return super.set(key, value);
  }

  override delete(key: K): boolean {
    this.held?.delete(key);
    return super.delete(key);
  }

  entries(): [K, V][] {
    return [...this.held].map((k): [K, V] => [k, this.get(k) as V]);
  }

  clear(): void {
    for (const k of [...this.held]) this.delete(k);
  }
}

/** every one made since this file was loaded (held weakly: a game that is thrown away takes its maps with it) */
const made: WeakRef<ReadableWeakMap<WeakKey, unknown>>[] = [];

globalThis.WeakMap = ReadableWeakMap as unknown as WeakMapConstructor;

/** the maps made by a module whose path has `part` in it, as it was loaded */
export function mapsMadeIn(part: string): ReadableWeakMap<WeakKey, unknown>[] {
  return made.map((r) => r.deref()).filter((m): m is ReadableWeakMap<WeakKey, unknown> => !!m && m.madeAt.includes(part));
}
