// Put RESULTS.md together: the hand-written part (results-head.md: the conclusion, how to rerun,
// the assumptions) followed by the tables the experiments wrote under out/, each one level down.
// Run it after the experiments: `node experiments/multiplayer/server-lag-comp/assemble.mjs`.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const here = new URL('./', import.meta.url);
const read = (name) => readFileSync(new URL(name, here), 'utf8');
const parts = ['a-arrival', 'b-rewind', 'c-cost', 'd-checks', 'e-compare', 'f-local']
  .filter((name) => existsSync(new URL(`out/${name}.md`, here)))
  .map((name) =>
    read(`out/${name}.md`)
      .trim()
      .replace(/^(#+) /gm, '#$1 '),
  );
writeFileSync(
  new URL('RESULTS.md', here),
  [read('results-head.md').trim(), '', '# The tables', '', ...parts.flatMap((p) => [p, ''])].join('\n'),
);
