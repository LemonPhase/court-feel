// Plays the Mini Rally in the real app with an autopilot in the player's seat, and measures what
// the clock does when only the player's touches move it (today) and when everyone's do (the
// `?everyone=` prototype switch): how much of real time runs slowed, and how often the play holds.
//
// Run from the repository root with a dev server up:
//   npx vite --port 5199 --strictPort &
//   node experiments/multiplayer/shared-clock/measure.mjs [seconds] [position]
import process from 'node:process';
import { chromium } from 'playwright';

const seconds = Number(process.argv[2] ?? 600);
const pos = process.argv[3] ?? 'OH';
const base = `http://localhost:5199/?mode=rally&pos=${pos}&bot=perfect`;

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const rows = [];
for (const everyone of ['off', 'set', 'stop', 'all']) {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  await page.addInitScript(() => localStorage.setItem('courtfeel.settings.v1', JSON.stringify({ quality: 'low' })));
  await page.goto(everyone === 'off' ? base : `${base}&everyone=${everyone}`);
  await page.waitForFunction(() => window.__court && !window.__court.inMenu, null, { timeout: 60_000 });
  const out = await page.evaluate((frames) => {
    const g = window.__court;
    // the page's own clock is held: every frame below is 1/60 s of real time, however slow this machine draws
    g.manual = true;
    g.holdRender = true;
    g.settings.replays = false;
    const dt = 1 / 60;
    const s = { real: 0, slowed: 0, held: 0, holds: 0, dips: 0, frames: 0, sim0: g.simTime, longestClear: 0 };
    let wasHeld = false;
    let wasSlow = false;
    let clear = 0;
    for (let f = 0; f < frames; f++) {
      g.tick(dt, false);
      s.frames++;
      s.real += dt;
      const held = g.hitStop > 0;
      const slow = g.slowmo < 0.97;
      if (held) s.held += dt;
      if (slow) s.slowed += dt;
      if (held && !wasHeld) s.holds++;
      if (slow && !wasSlow) s.dips++;
      clear = held || slow ? 0 : clear + dt;
      s.longestClear = Math.max(s.longestClear, clear);
      wasHeld = held;
      wasSlow = slow;
    }
    return { ...s, sim: g.simTime - s.sim0 };
  }, seconds * 60);
  rows.push({ everyone, ...out });
  await page.close();
}
await browser.close();

console.log(
  '| everyone | real s | fps | sim s / real s | slowed % of real time | dips / min | holds / min | held ms / min | longest clear s |',
);
console.log('|---|---|---|---|---|---|---|---|---|');
for (const r of rows) {
  const perMin = 60 / r.real;
  console.log(
    `| ${r.everyone} | ${r.real.toFixed(0)} | ${(r.frames / r.real).toFixed(0)} | ${(r.sim / r.real).toFixed(2)} | ${((100 * r.slowed) / r.real).toFixed(1)} | ${(r.dips * perMin).toFixed(1)} | ${(r.holds * perMin).toFixed(1)} | ${(r.held * 1000 * perMin).toFixed(0)} | ${r.longestClear.toFixed(1)} |`,
  );
}
