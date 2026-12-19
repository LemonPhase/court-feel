/**
 * The whole state of a running game at one moment, kept in place: every object reachable from the
 * roots keeps its identity, and putting the snapshot back writes into each what it held then (an
 * object's own fields, an array's items, a map's entries, a set's members, a typed array's numbers).
 * An object made after the snapshot is dropped by itself: nothing that is put back points at it.
 *
 * Kept by reference and never walked: functions (a brain's closures read the objects they close
 * over, which are put back), accessors, read-only fields, frozen objects, and whatever `skip` names
 * (the drawing, the page, the host that runs the game). A snapshot is only as whole as its roots: a
 * value held in a module's own variable or a closure's `let` is not in it.
 */
type Saved =
  | { kind: 'array'; o: unknown[]; items: unknown[] }
  | { kind: 'map'; o: Map<unknown, unknown>; entries: [unknown, unknown][] }
  | { kind: 'set'; o: Set<unknown>; items: unknown[] }
  | { kind: 'typed'; o: { set(a: ArrayLike<number>): void }; copy: ArrayLike<number> }
  | { kind: 'object'; o: Record<PropertyKey, unknown>; fields: [PropertyKey, unknown][] };

export class Snapshot {
  private constructor(private readonly saved: readonly Saved[]) {}

  /** how many objects it holds */
  get size(): number {
    return this.saved.length;
  }

  static take(roots: readonly object[], skip: (o: object) => boolean = () => false): Snapshot {
    const saved: Saved[] = [];
    const seen = new Set<object>();
    const todo: unknown[] = [...roots];
    const visit = (v: unknown) => {
      if (typeof v === 'object' && v !== null && !seen.has(v)) todo.push(v);
    };
    while (todo.length) {
      const o = todo.pop() as object;
      if (seen.has(o)) continue;
      seen.add(o);
      if (skip(o) || Object.isFrozen(o)) continue;
      if (Array.isArray(o)) {
        saved.push({ kind: 'array', o, items: o.slice() });
        o.forEach(visit);
      } else if (o instanceof Map) {
        const entries = [...o.entries()];
        saved.push({ kind: 'map', o, entries });
        for (const [k, v] of entries) {
          visit(k);
          visit(v);
        }
      } else if (o instanceof Set) {
        const items = [...o];
        saved.push({ kind: 'set', o, items });
        items.forEach(visit);
      } else if (ArrayBuffer.isView(o)) {
        if (!(o instanceof DataView)) {
          const t = o as unknown as { slice(): ArrayLike<number>; set(a: ArrayLike<number>): void };
          saved.push({ kind: 'typed', o: t, copy: t.slice() });
        }
      } else {
        const fields: [PropertyKey, unknown][] = [];
        for (const k of Reflect.ownKeys(o)) {
          const d = Object.getOwnPropertyDescriptor(o, k)!;
          if (!('value' in d) || !d.writable) continue;
          fields.push([k, d.value]);
          visit(d.value);
        }
        saved.push({ kind: 'object', o: o as Record<PropertyKey, unknown>, fields });
      }
    }
    return new Snapshot(saved);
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
          for (const [k, v] of s.entries) s.o.set(k, v);
          break;
        case 'set':
          s.o.clear();
          for (const v of s.items) s.o.add(v);
          break;
        case 'typed':
          s.o.set(s.copy);
          break;
        case 'object': {
          const keep = new Set(s.fields.map(([k]) => k));
          for (const k of Reflect.ownKeys(s.o)) {
            const d = Object.getOwnPropertyDescriptor(s.o, k)!;
            if (!keep.has(k) && 'value' in d && d.writable && d.configurable) delete s.o[k];
          }
          for (const [k, v] of s.fields) s.o[k] = v;
          break;
        }
      }
    }
  }
}
