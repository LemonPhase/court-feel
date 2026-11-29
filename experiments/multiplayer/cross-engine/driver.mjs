// Runs one bundle in the engine this file is started with (Node, Bun or Deno) and writes what it
// answers, one file per scenario and per function. Usage: <engine> driver.mjs <bundle.js> <out dir>
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const [bundle, out] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });

// the bundle is a plain script that defines `CrossEngine` on the global object: run it as one
(0, eval)(fs.readFileSync(bundle, 'utf8'));
const engine = globalThis.CrossEngine;

const file = (kind, name) => path.join(out, `${kind}-${name.replace(/[^A-Za-z0-9]+/g, '_')}.json`);
for (const name of engine.scenarios()) fs.writeFileSync(file('scenario', name), engine.run(name));
for (const name of engine.mathNames()) fs.writeFileSync(file('math', name), engine.math(name));

const v = process.versions;
fs.writeFileSync(
  path.join(out, 'engine.json'),
  JSON.stringify({
    runtime: v.bun ? `Bun ${v.bun}` : v.deno ? `Deno ${v.deno}` : `Node ${v.node}`,
    engine: v.bun ? `JavaScriptCore (WebKit ${v.webkit})` : `V8 ${v.v8}`,
    platform: `${process.platform} ${process.arch}`,
    math: engine.math_kind(),
  }),
);
