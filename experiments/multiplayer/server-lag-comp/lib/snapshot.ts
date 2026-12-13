// A copy of part of a running simulation, taken and put back from outside.
//
// The simulation has no way to save and restore itself, and a server that places a touch into the
// past needs one. This is the stand-in: it walks the objects it is given, keeps every plain value
// they hold (numbers, strings, flags, references, the contents of arrays, typed arrays, maps and
// sets) and writes them back into the same objects later, so every reference anything else holds
// stays good. Functions and getters are left alone, and so is whatever `leaf` or `skipKey` say is
// somebody else's.
//
// It is reflection, not an interface: it works because the simulation keeps its state in ordinary
// properties. Two things it cannot see are listed in RESULTS.md (a `WeakMap` cannot be walked, and
// a value captured in a closure is not a property).

type Typed = Float32Array | Float64Array | Uint8Array | Uint32Array | Int32Array | Uint16Array | Int16Array | Int8Array;

type Saved =
  | { k: 'o'; keys: string[]; vals: unknown[] }
  | { k: 'a'; items: unknown[] }
  | { k: 't'; data: Typed }
  | { k: 'm'; entries: [unknown, unknown][] }
  | { k: 's'; items: unknown[] };

export interface Snap {
  objs: Map<object, Saved>;
  /** how many values it holds (a measure of how much state there is) */
  size: number;
  skipKey?: WalkOptions['skipKey'];
}

export interface WalkOptions {
  /** a property that is not part of this copy (the owner is given too) */
  skipKey?: (key: string, owner: object) => boolean;
  /** an object that is referred to but not copied (somebody else's state) */
  leaf?: (o: object) => boolean;
}

const ownData = (o: object, skipKey?: WalkOptions['skipKey']): string[] => {
  const keys: string[] = [];
  for (const key of Object.keys(o)) {
    const desc = Object.getOwnPropertyDescriptor(o, key);
    if (!desc || !('value' in desc) || typeof desc.value === 'function') continue;
    if (skipKey?.(key, o)) continue;
    keys.push(key);
  }
  return keys;
};

/** keep everything reachable from `roots` */
export function capture(roots: readonly object[], o: WalkOptions = {}): Snap {
  const objs = new Map<object, Saved>();
  let size = 0;
  const stack: object[] = [];
  const visit = (v: unknown, root = false): void => {
    if (v === null || typeof v !== 'object') return;
    // (a root is copied even if `leaf` would stop at it)
    if (objs.has(v) || (!root && o.leaf?.(v))) return;
    if (v instanceof WeakMap || v instanceof WeakSet) return;
    // (claimed before it is walked, so a cycle ends)
    if (ArrayBuffer.isView(v)) {
      const data = (v as Typed).slice();
      objs.set(v, { k: 't', data });
      size += data.length;
      return;
    }
    if (Array.isArray(v)) objs.set(v, { k: 'a', items: v.slice() });
    else if (v instanceof Map) objs.set(v, { k: 'm', entries: [...v.entries()] });
    else if (v instanceof Set) objs.set(v, { k: 's', items: [...v.values()] });
    else {
      const keys = ownData(v, o.skipKey);
      objs.set(v, { k: 'o', keys, vals: keys.map((key) => (v as Record<string, unknown>)[key]) });
    }
    stack.push(v);
  };
  for (const r of roots) visit(r, true);
  while (stack.length) {
    const s = objs.get(stack.pop()!)!;
    if (s.k === 'o') {
      size += s.vals.length;
      for (const v of s.vals) visit(v);
    } else if (s.k === 'a' || s.k === 's') {
      size += s.items.length;
      for (const v of s.items) visit(v);
    } else if (s.k === 'm') {
      size += s.entries.length * 2;
      for (const [a, b] of s.entries) {
        visit(a);
        visit(b);
      }
    }
  }
  return { objs, size, skipKey: o.skipKey };
}

/** write a copy back into the objects it was taken from */
export function restore(snap: Snap): void {
  for (const [obj, s] of snap.objs) {
    if (s.k === 't') (obj as Typed).set(s.data);
    else if (s.k === 'a') {
      const a = obj as unknown[];
      a.length = s.items.length;
      for (let i = 0; i < s.items.length; i++) a[i] = s.items[i];
    } else if (s.k === 'm') {
      const m = obj as Map<unknown, unknown>;
      m.clear();
      for (const [a, b] of s.entries) m.set(a, b);
    } else if (s.k === 's') {
      const set = obj as Set<unknown>;
      set.clear();
      for (const v of s.items) set.add(v);
    } else {
      const rec = obj as Record<string, unknown>;
      for (let i = 0; i < s.keys.length; i++) if (rec[s.keys[i]] !== s.vals[i]) rec[s.keys[i]] = s.vals[i];
      // a property the object has gained since (an optional field) goes again
      const now = ownData(obj, snap.skipKey);
      if (now.length !== s.keys.length) for (const key of now) if (!s.keys.includes(key)) delete rec[key];
    }
  }
}
