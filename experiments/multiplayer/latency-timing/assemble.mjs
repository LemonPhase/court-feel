// Put RESULTS.md together: the hand-written part (results-head.md: the conclusion, how to rerun,
// the assumptions) followed by the tables the five experiments wrote under out/, each one level
// down. Run it after the experiments: `node experiments/multiplayer/latency-timing/assemble.mjs`.
import { readFileSync, writeFileSync } from 'node:fs';

const here = new URL('./', import.meta.url);
const read = (name) => readFileSync(new URL(name, here), 'utf8');
const parts = ['a-arrival', 'b-notice', 'c-snap', 'd-delivery', 'e-shared-clock'].map((name) =>
  read(`out/${name}.md`)
    .trim()
    .replace(/^(#+) /gm, '#$1 '),
);
writeFileSync(
  new URL('RESULTS.md', here),
  [read('results-head.md').trim(), '', '# The tables', '', ...parts.flatMap((p) => [p, ''])].join('\n'),
);
