import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// What the experiments leave behind: a Markdown file of tables and a CSV file of the numbers under
// `out/`, one pair per experiment. RESULTS.md is put together from the Markdown (../assemble.mjs).

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'out');

export function writeOut(name: string, text: string): void {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, name), text);
}

export type Cell = string | number;

/** a CSV file's text: a header line and a line a row */
export function csv(head: string[], rows: (string | number | boolean | null)[][]): string {
  const cell = (c: string | number | boolean | null): string => {
    const t = c === null ? '' : String(c);
    return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  return [head, ...rows].map((r) => r.map(cell).join(',')).join('\n') + '\n';
}

/** a Markdown table */
export function table(head: Cell[], rows: Cell[][]): string {
  const line = (cells: Cell[]): string => `| ${cells.map((c) => String(c)).join(' | ')} |`;
  return [line(head), line(head.map(() => '---')), ...rows.map(line)].join('\n');
}

/** the p-th percentile (0..100) of a list, by linear interpolation; NaN for an empty one */
export function pct(values: readonly number[], p: number): number {
  if (!values.length) return NaN;
  const s = [...values].sort((a, b) => a - b);
  const k = ((s.length - 1) * p) / 100;
  const lo = Math.floor(k);
  const hi = Math.ceil(k);
  return s[lo] + (s[hi] - s[lo]) * (k - lo);
}

export const mean = (values: readonly number[]): number => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : NaN);

/** the share (0..1) of a list that passes */
export const share = <T>(values: readonly T[], ok: (v: T) => boolean): number =>
  values.length ? values.filter(ok).length / values.length : NaN;

export const f0 = (v: number): string => (Number.isFinite(v) ? v.toFixed(0) : '–');
export const f1 = (v: number): string => (Number.isFinite(v) ? v.toFixed(1) : '–');
export const f2 = (v: number): string => (Number.isFinite(v) ? v.toFixed(2) : '–');
export const pc = (v: number): string => (Number.isFinite(v) ? `${(v * 100).toFixed(0)}%` : '–');
export const pc1 = (v: number): string => (Number.isFinite(v) ? `${(v * 100).toFixed(1)}%` : '–');
