import { playRallies } from './rally';
import type { Recording } from './record';

// The rallies every experiment that needs them plays: the Mini Rally with twelve brains, from these
// seeds, this long each. Experiments B, C and E play the same ones (the same seed gives the same
// play), each in its own run, so each file can be run alone.

export const RALLY_SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
/** seconds of play from each seed (points and the waits between them) */
export const RALLY_SECONDS = 300;

export function eachRecording(o: { paceFacts?: boolean }, each: (rec: Recording, seed: number) => void): void {
  for (const seed of RALLY_SEEDS) {
    const { rec } = playRallies({ seed, seconds: RALLY_SECONDS, paceFacts: o.paceFacts });
    each(rec!, seed);
  }
}
