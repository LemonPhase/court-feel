// State the game keeps where nothing outside can reach it, made reachable.
//
// Three pieces of the game's state are not in any object a copy can walk to:
// - which side each AI player is passing each team-mate on (`sides`, a module's own `WeakMap`, in
//   src/ai/giveWay.ts);
// - which ball each athlete's set press was for (`ContactSystem.setPressFor`, a `WeakMap`);
// - the stand-in athletes a hitter's run is planned with (`_sim` and `_peak`, a module's own
//   `Map`s, in src/game/approach.ts): they are reused from one plan to the next, and something
//   of the last plan is left in them.
// A copy of the game that leaves any of them out is not the game: put back without them, the Mini
// Rally plays other touches within seconds (measured in c-cost.exp.ts).
//
// This file must be the first import of an experiment that copies a whole game. Before the game's
// modules are loaded it replaces the global `WeakMap` with one that also remembers its keys, and,
// until `loaded()` is called, the global `Map` with one that notes where it was made, so the maps
// the game makes can be found, copied and put back like any other state (./snapshot.ts). The
// game's own behaviour is unchanged: the maps answer exactly as before. Nothing in `src/` is
// touched.

const Real = globalThis.WeakMap;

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

const RealMap = globalThis.Map;
/** the `Map`s made while the game's modules were being loaded, and where */
const loading: { map: Map<unknown, unknown>; at: string }[] = [];

class NotedMap<K, V> extends RealMap<K, V> {
  constructor(entries?: Iterable<readonly [K, V]> | null) {
    super(entries);
    loading.push({ map: this as Map<unknown, unknown>, at: new Error().stack ?? '' });
  }
}

globalThis.Map = NotedMap as unknown as MapConstructor;

/** the game's modules are loaded: `Map` is the real one again */
export function loaded(): void {
  globalThis.Map = RealMap;
}

/** the `Map`s a module whose path has `part` in it made as it was loaded */
export function moduleMaps(part: string): Map<unknown, unknown>[] {
  return loading.filter((m) => m.at.includes(part)).map((m) => m.map);
}

/** the maps made by a module whose path has `part` in it, as it was loaded */
export function mapsMadeIn(part: string): ReadableWeakMap<WeakKey, unknown>[] {
  return made.map((r) => r.deref()).filter((m): m is ReadableWeakMap<WeakKey, unknown> => !!m && m.madeAt.includes(part));
}
