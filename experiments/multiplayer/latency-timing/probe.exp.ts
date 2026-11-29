import { it } from 'vitest';
import { playRallies } from './lib/rally';

it('probe', () => {
  for (const seed of [1, 2, 3]) {
    const bare = playRallies({ seed, seconds: 300, bare: true });
    const app = playRallies({ seed, seconds: 300, paceFacts: true, readAsTheAppDoes: true });
    let first = -1;
    for (let i = 0; i < Math.max(bare.lines.length, app.lines.length); i++)
      if (bare.lines[i] !== app.lines[i]) {
        first = i;
        break;
      }
    console.log(seed, bare.lines.length, app.lines.length, 'first differing touch', first, bare.lines[first], '|', app.lines[first]);
  }
});
