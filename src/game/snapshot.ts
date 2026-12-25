/**
 * The whole state of a running game at one moment, kept in place: every object reachable from the
 * roots keeps its identity, and putting the snapshot back writes into each what it held then (an
 * object's own fields, an array's items, a map's entries, a set's members, a typed array's numbers).
 * An object made after the snapshot is dropped by itself: nothing that is put back points at it.
 *
 * Kept by reference and never walked: functions (a brain's closures read the objects they close
 * over, which are put back), accessors, read-only fields, frozen objects, and whatever `skip` names
 * (the drawing, the page, the host that runs the game). A snapshot is only as whole as its roots: a
 * value held in a module's own variable or a closure's `let` is not in it, and neither is an ES
 * `#private` field (no reflection reaches it: game state goes in a TypeScript `private` field).
 *
 * A `WeakMap` or `WeakSet` cannot be walked (it has no keys to list), so it could never be put back:
 * `take` throws on one it can reach, and names where it is. Use a `Map` or a `Set` for game state
 * (ContactSystem's set presses were in WeakMaps, and going back to before your set left RMB dead, #62).
 *
 * A running game is kept four times a second (`Flashback`), and from one time to the next most of it
 * has not changed: a body standing still, settings, where one object points to another. So `take` is
 * given the last snapshot. It goes on along the objects that one found (`Found`) and looks for new ones
 * only where something points somewhere else, and what an object held then and holds now is kept once,
 * by both (`Saved` is never written to). It changes what a snapshot costs, never what it holds.
 */
type Saved =
  | { readonly kind: 'array'; readonly o: unknown[]; readonly items: readonly unknown[] }
  | { readonly kind: 'map'; readonly o: Map<unknown, unknown>; readonly keys: readonly unknown[]; readonly items: readonly unknown[] }
  | { readonly kind: 'set'; readonly o: Set<unknown>; readonly items: readonly unknown[] }
  | { readonly kind: 'typed'; readonly o: Numbers; readonly items: ArrayLike<number> }
  /** `plain`: every own field is a listed one with a value that can be written, so `keys` are all of them */
  | {
      readonly kind: 'object';
      readonly o: Fields;
      readonly keys: readonly PropertyKey[];
      readonly items: readonly unknown[];
      readonly plain: boolean;
    };

type Fields = Record<PropertyKey, unknown>;
type Numbers = ArrayLike<number> & { slice(): ArrayLike<number>; set(a: ArrayLike<number>): void };

/**
 * An object a walk came to: what it held then, and the objects that points to. `saved` is null for one
 * with nothing to put back (`skip`, frozen). `walk`: the last walk that came here.
 */
interface Found {
  readonly o: object;
  readonly held: boolean;
  saved: Saved | null;
  to: readonly Found[];
  walk: number;
}

/** what the snapshots of one game have found, handed from each to the next */
interface Trail {
  walk: number;
  all: Map<object, Found>;
}

const isObject = (v: unknown): v is object => typeof v === 'object' && v !== null;
const NOWHERE: readonly Found[] = [];

export class Snapshot {
  private constructor(
    private readonly saved: readonly Saved[],
    private trail: Trail | null,
  ) {}

  /** how many objects it holds */
  get size(): number {
    return this.saved.length;
  }

  /** how many of its objects are the very ones `other` wrote down: they had not changed in between */
  sharedWith(other: Snapshot): number {
    const theirs = new Set(other.saved);
    return this.saved.filter((s) => theirs.has(s)).length;
  }

  /**
   * `last`: the snapshot taken before this one, of the same game with the same `skip`: this one goes on from it.
   * @throws on a `WeakMap` or `WeakSet` it can reach (it could not put it back), saying where it is
   */
  static take(roots: readonly object[], skip: (o: object) => boolean = () => false, last: Snapshot | null = null): Snapshot {
    const { walk, all } = last?.trail ?? { walk: 0, all: new Map<object, Found>() };
    if (last) last.trail = null;
    const now = walk + 1;
    const saved: Saved[] = [];
    const find = (o: object): Found => {
      let f = all.get(o);
      if (!f) {
        if (!skip(o) && !Object.isFrozen(o) && (o instanceof WeakMap || o instanceof WeakSet)) throw new Error(refusal(o, roots, skip));
        f = { o, held: skip(o), saved: null, to: NOWHERE, walk };
        all.set(o, f);
      }
      return f;
    };
    let met = 0;
    const todo = roots.map(find);
    while (todo.length) {
      const f = todo.pop()!;
      if (f.walk === now) continue;
      f.walk = now;
      met++;
      if (f.held || Object.isFrozen(f.o)) continue;
      const was = f.saved;
      const is = save(f.o, was);
      if (!is) continue;
      saved.push(is);
      if (is !== was) {
        f.saved = is;
        if (!was || !samePointers(was, is)) f.to = pointers(is).map(find);
      }
      for (let i = 0; i < f.to.length; i++) if (f.to[i].walk !== now) todo.push(f.to[i]);
    }
    // (what nothing points to any more is let go, once there is as much of it as of the rest)
    if (all.size > 2 * met) for (const [o, f] of all) if (f.walk !== now) all.delete(o);
    return new Snapshot(saved, { walk: now, all });
  }

  /** put everything back as it was when the snapshot was taken (it can be put back again later) */
  restore(): void {
    for (const s of this.saved) {
      switch (s.kind) {
        case 'array':
          s.o.length = s.items.length;
          s.items.forEach((v, i) => (s.o[i] = v));
          break;
        case 'map':
          s.o.clear();
          s.keys.forEach((k, i) => s.o.set(k, s.items[i]));
          break;
        case 'set':
          s.o.clear();
          for (const v of s.items) s.o.add(v);
          break;
        case 'typed':
          s.o.set(s.items);
          break;
        case 'object': {
          const keep = new Set(s.keys);
          for (const k of Reflect.ownKeys(s.o)) {
            const d = Object.getOwnPropertyDescriptor(s.o, k)!;
            if (!keep.has(k) && 'value' in d && d.writable && d.configurable) delete s.o[k];
          }
          s.keys.forEach((k, i) => (s.o[k] = s.items[i]));
          break;
        }
      }
    }
  }
}

/** the objects it points to */
function pointers(s: Saved): object[] {
  if (s.kind === 'typed') return [];
  const to = s.items.filter(isObject);
  return s.kind === 'map' ? [...s.keys.filter(isObject), ...to] : to;
}

/** does it point to the same objects as it did, in the same places? */
function samePointers(a: Saved, b: Saved): boolean {
  if (a.kind === 'typed') return true;
  if (a.kind === 'map' && b.kind === 'map' && !same(a.keys, b.keys)) return false;
  if (a.items.length !== b.items.length) return false;
  for (let i = 0; i < a.items.length; i++) {
    const [x, y] = [a.items[i], b.items[i]];
    if (x !== y && (isObject(x) || isObject(y))) return false;
  }
  return true;
}

/** the same items in the same order (`Object.is`: a NaN is a NaN, and -0 is not 0) */
function same(a: ArrayLike<unknown>, b: ArrayLike<unknown>): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return false;
  return true;
}

/** what `o` holds now: `was` itself when that is what it held then. Null for what has nothing to put back */
function save(o: object, was: Saved | null): Saved | null {
  if (was?.kind === 'object') return saveFields(was.o, was);
  if (Array.isArray(o)) return was?.kind === 'array' && same(o, was.items) ? was : { kind: 'array', o, items: o.slice() };
  if (o instanceof Map) {
    const keys = [...o.keys()];
    const items = [...o.values()];
    return was?.kind === 'map' && same(keys, was.keys) && same(items, was.items) ? was : { kind: 'map', o, keys, items };
  }
  if (o instanceof Set) {
    const items = [...o];
    return was?.kind === 'set' && same(items, was.items) ? was : { kind: 'set', o, items };
  }
  if (ArrayBuffer.isView(o)) {
    if (o instanceof DataView) return null;
    const numbers = o as unknown as Numbers;
    return was?.kind === 'typed' && same(numbers, was.items) ? was : { kind: 'typed', o: numbers, items: numbers.slice() };
  }
  return saveFields(o as Fields, null);
}

function saveFields(o: Fields, was: (Saved & { kind: 'object' }) | null): Saved {
  // (asking what each field is costs many times what reading it does: an object that was plain, with the same fields, still is)
  if (was?.plain && same(Object.keys(o), was.keys)) {
    const items = Object.values(o);
    return same(items, was.items) ? was : { kind: 'object', o, keys: was.keys, items, plain: true };
  }
  const own = Reflect.ownKeys(o);
  const keys: PropertyKey[] = [];
  const items: unknown[] = [];
  for (const k of own) {
    const d = Object.getOwnPropertyDescriptor(o, k)!;
    if (!('value' in d) || !d.writable) continue;
    keys.push(k);
    items.push(d.value);
  }
  return { kind: 'object', o, keys, items, plain: keys.length === own.length && same(own, Object.keys(o)) };
}

/** why a weak one cannot be kept, and where it is: the walk again, this time writing down how each object was reached */
function refusal(weak: object, roots: readonly object[], skip: (o: object) => boolean): string {
  const via = new Map<object, Via>();
  const seen = new Set<object>();
  const todo: object[] = [...roots];
  while (todo.length && !seen.has(weak)) {
    const o = todo.pop()!;
    if (seen.has(o)) continue;
    seen.add(o);
    if (o === weak || skip(o) || Object.isFrozen(o) || o instanceof WeakMap || o instanceof WeakSet) continue;
    const visit = (v: unknown, how: Via['how'], key?: unknown) => {
      if (typeof v !== 'object' || v === null || seen.has(v)) return;
      if (!via.has(v)) via.set(v, { from: o, how, key });
      todo.push(v);
    };
    const s = save(o, null);
    if (s?.kind === 'array') s.items.forEach((v, i) => visit(v, 'item', i));
    else if (s?.kind === 'set') s.items.forEach((v) => visit(v, 'member'));
    else if (s?.kind === 'object') s.items.forEach((v, i) => visit(v, 'field', s.keys[i]));
    else if (s?.kind === 'map')
      s.items.forEach((v, i) => {
        visit(s.keys[i], 'mapKey');
        visit(v, 'mapValue', s.keys[i]);
      });
  }
  const [is, use] = weak instanceof WeakMap ? ['WeakMap', 'Map'] : ['WeakSet', 'Set'];
  return `Snapshot: a ${is} at ${where(weak, via)} cannot be put back (nothing can list what it holds): make it a ${use}`;
}

/** how an object was first reached: a field of `from`, an item of an array, a key or a value of a map, a member of a set */
interface Via {
  from: object;
  how: 'field' | 'item' | 'mapKey' | 'mapValue' | 'member';
  key?: unknown;
}

/** a value as a path shows it: a string or a number as it is, an object by its class */
const name = (k: unknown): string => (typeof k === 'object' && k !== null ? (k.constructor?.name ?? 'object') : String(k));

/** one step of a path, as code would write it */
function stepOf({ how, key }: Via): string {
  switch (how) {
    case 'field':
      return typeof key === 'symbol' ? `[${key.toString()}]` : `.${String(key)}`;
    case 'item':
      return `[${String(key)}]`;
    case 'mapValue':
      return `.get(${name(key)})`;
    case 'mapKey':
      return '.keys()';
    case 'member':
      return '.values()';
  }
}

/** the way from a root to `o`, the root named by its class: `Simulation.contact.setPressFor` */
function where(o: object, via: Map<object, Via>): string {
  const steps: string[] = [];
  let at = o;
  for (let v = via.get(at); v; v = via.get(at)) {
    steps.unshift(stepOf(v));
    at = v.from;
  }
  return name(at) + steps.join('');
}
