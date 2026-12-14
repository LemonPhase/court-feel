import './lib/weak';
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import { MODULE_PARTS, forkRallies, frameOf } from './lib/fork';
const say = (...a: unknown[]): void =>
  appendFileSync('/tmp/claude-0/-home-user-court-feel/38da5342-037c-553b-baaf-3987c8cce3ab/scratchpad/fork9.log', a.join(' ') + '\n');
it('fork', () => {
  say('module parts', MODULE_PARTS);
  const plain = forkRallies({ seed: 6, seconds: 300, fork: false });
  const frames = new Set(plain.lines.map((l) => frameOf(Number(l.split(' ')[0]))));
  for (const leaveOut of [undefined, 'stand-ins', 'give way'] as const) {
    const t = performance.now();
    const forked = forkRallies({ seed: 6, seconds: 300, fork: true, frames, leaveOut });
    let same = 0;
    while (same < plain.lines.length && plain.lines[same] === forked.lines[same]) same++;
    say(
      'left out',
      leaveOut,
      'same lines',
      same,
      'of',
      plain.lines.length,
      forked.lines.length,
      'forks',
      forked.forks.length,
      'missed',
      forked.missed,
      (performance.now() - t).toFixed(0),
      'ms',
      'size',
      forked.size,
    );
  }
});
