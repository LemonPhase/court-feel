import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// What these experiments leave behind: a Markdown file of tables under `out/`, one per experiment.
// RESULTS.md is put together from them (../assemble.mjs). The table and number helpers are the
// latency experiments' own; only the place the files go is this folder's.

export { csv, f0, f1, f2, mean, pc, pc1, pct, share, table, type Cell } from '../../latency-timing/lib/report';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'out');

export function writeOut(name: string, text: string): void {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, name), text);
}

/** one fixed step, in milliseconds */
export const TICK_MS = 1000 / 120;

/** the round trips asked for (ms) */
export const ROUND_TRIPS = [20, 50, 100, 150];

/**
 * A delay in whole fixed steps: a command that takes `ms` to arrive is played on the first step
 * after it gets there, so the delay is rounded up (20 ms is 3 steps, 25 ms of play).
 */
export const ticksOf = (ms: number): number => Math.ceil(ms / TICK_MS - 1e-9);

export const msOf = (ticks: number): number => ticks * TICK_MS;
