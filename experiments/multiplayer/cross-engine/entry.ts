import { MATH_CASES, mathRun } from './mathFunctions';
import { SCENARIOS } from './scenarios';

// The one bundle every engine runs. It defines `CrossEngine` on the global object and does nothing
// else: no console, no files, no clock. Whoever loads it asks for one scenario or one function at
// a time and gets a line of JSON back, so the same file runs in Node, Bun, Deno, a browser page and
// a bare engine shell.

const api = {
  scenarios: (): string[] => SCENARIOS.map((s) => s.name),
  run(name: string): string {
    const s = SCENARIOS.find((x) => x.name === name);
    if (!s) throw new Error(`no such scenario: ${name}`);
    return JSON.stringify(s.run());
  },
  mathNames: (): string[] => MATH_CASES.map((m) => m.name),
  math: (name: string): string => JSON.stringify(mathRun(name)),
  /** which Math this bundle runs on: the engine's own, or the portable one (entry.portable.ts) */
  math_kind: (): string => (globalThis as { __portableMath?: string }).__portableMath ?? "the engine's own Math",
};

(globalThis as { CrossEngine?: typeof api }).CrossEngine = api;
