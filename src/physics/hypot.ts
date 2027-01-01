// `Math.hypot`, to the last bit, in about a quarter of the time. The ball takes tens of thousands of steps for one shot an
// AI hitter weighs, each with a few lengths in it. A plain
// `Math.sqrt(x * x + y * y)` is quicker still, but its last digit is another in one case of three, and a rally then
// plays out differently. So this is the sum as the browser does it (scaled by the longest side, the
// rounding carried over), and `tests/hypot.test.ts` holds the two together.

export function hypot2(x: number, y: number): number {
  const a = Math.abs(x);
  const b = Math.abs(y);
  const m = Math.max(a, b);
  if (!(m > 0 && m < Infinity)) return Math.hypot(x, y);
  const p = a / m;
  const q = b / m;
  return Math.sqrt(p * p + q * q) * m;
}

export function hypot3(x: number, y: number, z: number): number {
  const a = Math.abs(x);
  const b = Math.abs(y);
  const c = Math.abs(z);
  const m = Math.max(a, b, c);
  if (!(m > 0 && m < Infinity)) return Math.hypot(x, y, z);
  const p = a / m;
  const q = b / m;
  const r = c / m;
  // (what the second sum lost to rounding goes into the third)
  const one = p * p;
  const two = one + q * q;
  const lost = two - one - q * q;
  return Math.sqrt(two + (r * r - lost)) * m;
}
