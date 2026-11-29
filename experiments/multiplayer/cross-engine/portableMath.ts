// The stretch: every Math function an engine may answer in its own way, replaced by one written in
// JavaScript, before any of the game's code runs. What is left of the engine's Math is what IEEE 754
// fixes to the bit: + - * /, Math.sqrt, abs, floor, ceil, round, trunc, sign, min, max, fround, imul.
//
// The functions are @stdlib's ports of FreeBSD's msun / fdlibm (Apache-2.0), which are built from
// those operations and from reading and writing the two 32-bit words of a float64 through typed
// arrays. They are not a dependency of the game: build.mjs is pointed at a folder outside the
// repository that has them installed (RESULTS.md says how). `hypot` is the square root of the sum of
// the squares, which is not the engine's answer to the last bit, and here does not need to be.
import acos from '@stdlib/math-base-special-acos';
import acosh from '@stdlib/math-base-special-acosh';
import asin from '@stdlib/math-base-special-asin';
import asinh from '@stdlib/math-base-special-asinh';
import atan from '@stdlib/math-base-special-atan';
import atan2 from '@stdlib/math-base-special-atan2';
import atanh from '@stdlib/math-base-special-atanh';
import cbrt from '@stdlib/math-base-special-cbrt';
import cos from '@stdlib/math-base-special-cos';
import cosh from '@stdlib/math-base-special-cosh';
import exp from '@stdlib/math-base-special-exp';
import expm1 from '@stdlib/math-base-special-expm1';
import ln from '@stdlib/math-base-special-ln';
import log10 from '@stdlib/math-base-special-log10';
import log1p from '@stdlib/math-base-special-log1p';
import log2 from '@stdlib/math-base-special-log2';
import pow from '@stdlib/math-base-special-pow';
import sin from '@stdlib/math-base-special-sin';
import sinh from '@stdlib/math-base-special-sinh';
import tan from '@stdlib/math-base-special-tan';
import tanh from '@stdlib/math-base-special-tanh';

const sqrt = Math.sqrt;

function hypot(...v: number[]): number {
  let sum = 0;
  for (let i = 0; i < v.length; i++) sum += v[i] * v[i];
  return sqrt(sum);
}

const portable: Record<string, (...v: number[]) => number> = {
  acos,
  acosh,
  asin,
  asinh,
  atan,
  atan2,
  atanh,
  cbrt,
  cos,
  cosh,
  exp,
  expm1,
  hypot,
  log: ln,
  log10,
  log1p,
  log2,
  pow,
  sin,
  sinh,
  tan,
  tanh,
};

for (const name of Object.keys(portable)) {
  Object.defineProperty(Math, name, { value: portable[name], writable: true, configurable: true, enumerable: false });
}
// nothing in the simulation may ask the engine for a random number: one that does fails loudly here
Object.defineProperty(Math, 'random', {
  value: () => {
    throw new Error('Math.random was called');
  },
  writable: true,
  configurable: true,
});

(globalThis as { __portableMath?: string }).__portableMath = `portable Math: ${Object.keys(portable).join(', ')}`;
