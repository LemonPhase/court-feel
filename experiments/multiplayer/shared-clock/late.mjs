// Checks the `?late=<ms>` prototype switch in the real app: how far the drawn ball is from the
// real one while someone else's touch is still unseen, and that it is on the real ball otherwise.
//
// Run from the repository root with a dev server up:
//   npx vite --port 5199 --strictPort &
//   node experiments/multiplayer/shared-clock/late.mjs
import { chromium } from 'playwright';

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
console.log('| late, ms | frames with a ball in play | frames with a touch still unseen | share | median gap, m | largest gap, m |');
console.log('|---|---|---|---|---|---|');
for (const late of [0, 50, 100, 150]) {
  const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
  await page.addInitScript(() => localStorage.setItem('courtfeel.settings.v1', JSON.stringify({ quality: 'low' })));
  await page.goto(`http://localhost:5199/?mode=rally&pos=OH&bot=perfect${late ? `&late=${late}` : ''}`);
  await page.waitForFunction(() => window.__court && !window.__court.inMenu, null, { timeout: 60_000 });
  const out = await page.evaluate(() => {
    const g = window.__court;
    g.manual = true;
    g.settings.replays = false;
    const gaps = [];
    let frames = 0;
    let drawn = 0;
    for (let f = 0; f < 60 * 300; f++) {
      const unseen = g.ball.active && g.simTime < g.unseenUntil;
      // drawing is slow on a machine with no graphics card: only a few of the late frames are drawn
      const draw = unseen && drawn < 40;
      g.tick(1 / 60, draw);
      if (!g.ball.active || g.hitStop > 0) continue;
      frames++;
      if (g.simTime >= g.unseenUntil) continue;
      const real = g.ball.state.p;
      const shown = draw ? g.ball.rpos : g.unseen.p;
      if (draw) drawn++;
      gaps.push(Math.hypot(shown.x - real.x, shown.y - real.y, shown.z - real.z));
    }
    gaps.sort((a, b) => a - b);
    return { frames, off: gaps.length, median: gaps[Math.floor(gaps.length / 2)] ?? 0, max: gaps[gaps.length - 1] ?? 0 };
  });
  console.log(
    `| ${late} | ${out.frames} | ${out.off} | ${((100 * out.off) / out.frames).toFixed(1)}% | ${out.median.toFixed(2)} | ${out.max.toFixed(2)} |`,
  );
  await page.close();
}
await browser.close();
