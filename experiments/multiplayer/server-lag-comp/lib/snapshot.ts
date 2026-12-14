// A copy of part of a running simulation, taken and put back from outside.
//
// The simulation has no way to save and restore itself, and a server that places a touch into the
// past needs one. This is the stand-in: it walks the objects it is given, keeps every plain value
// they hold (numbers, strings, flags, references, the contents of arrays, typed arrays, maps and
// sets) and writes them back into the same objects later, so every reference anything else holds
// stays good. Getters are left alone, and so is whatever `leaf` or `skipKey` say is somebody
// else's.
//
// It is reflection, not an interface: it works because the simulation keeps its state in ordinary
// properties. Two things it cannot see: a value captured in a closure is not a property, and a
// `WeakMap` cannot be walked, unless it is one of ./weak.ts's, which remember their keys.

import { PlainWeakMap, ReadableWeakMap } from './weak';

type Typed = Float32Array | Float64Array | Uint8Array | Uint32Array | Int32Array | Uint16Array | Int16Array | Int8Array;

type Saved =
  | { k: 'o'; keys: string[]; vals: unknown[]; had: number }
  | { k: 'a'; items: unknown[] }
  | { k: 't'; data: Typed }
  | { k: 'm'; entries: [unknown, unknown][] }
  | { k: 'w'; entries: [WeakKey, unknown][] }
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

/** whether an object has a getter of its own (looked up once an object: the simulation's objects do not grow getters) */
const getters = new PlainWeakMap<object, boolean>();
const hasGetter = (o: object): boolean => {
  let g = getters.get(o);
  if (g === undefined) {
    g = Object.values(Object.getOwnPropertyDescriptors(o)).some((d) => !('value' in d));
    getters.set(o, g);
  }
  return g;
};

/**
 * The properties of an object that hold state: everything but a getter. A function counts: the
 * game switches some callbacks on and off as it plays (a hitter's `passToSetter` is a function or
 * null), so which function a property holds is state like any other. It is kept as a reference
 * and never walked into.
 */
const dataKeys = (o: object): string[] => {
  if (!hasGetter(o)) return Object.keys(o);
  const keys: string[] = [];
  for (const key of Object.keys(o)) {
    const desc = Object.getOwnPropertyDescriptor(o, key);
    if (desc && 'value' in desc) keys.push(key);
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
    if (v instanceof ReadableWeakMap) {
      objs.set(v, { k: 'w', entries: v.entries() });
      stack.push(v);
      return;
    }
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
      const all = dataKeys(v);
      const skip = o.skipKey;
      const keys = skip ? all.filter((key) => !skip(key, v)) : all;
      objs.set(v, { k: 'o', keys, vals: keys.map((key) => (v as Record<string, unknown>)[key]), had: all.length });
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
    } else if (s.k === 'm' || s.k === 'w') {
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
    } else if (s.k === 'w') {
      const m = obj as ReadableWeakMap<WeakKey, unknown>;
      m.clear();
      for (const [a, b] of s.entries) m.set(a, b);
    } else if (s.k === 's') {
      const set = obj as Set<unknown>;
      set.clear();
      for (const v of s.items) set.add(v);
    } else {
      const rec = obj as Record<string, unknown>;
      for (let i = 0; i < s.keys.length; i++) if (rec[s.keys[i]] !== s.vals[i]) rec[s.keys[i]] = s.vals[i];
      // a property the object has gained since (an optional field) goes again; one that was left out of the copy stays
      const now = dataKeys(obj);
      if (now.length !== s.had) for (const key of now) if (!s.keys.includes(key) && !snap.skipKey?.(key, obj)) delete rec[key];
    }
  }
}
