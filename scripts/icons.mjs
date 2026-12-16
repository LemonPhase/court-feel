// The app's icons: `node scripts/icons.mjs` draws public/icons/*.png from the ball of the favicon
// (index.html, public/icons/icon.svg), in headless Chromium. Run it again when the ball changes.
//   icon-192.png, icon-512.png   the ball on its own, for a desktop's dock, taskbar and app list
//   icon-maskable-512.png        on the menu's dark, inside the safe circle Android crops to (80%)
//   apple-touch-icon.png         on the menu's dark, for the iPhone, iPad and Mac Home Screen and Dock
import { chromium } from 'playwright';
import fs from 'node:fs';

const dir = new URL('../public/icons/', import.meta.url);
const ball = fs.readFileSync(new URL('icon.svg', dir), 'utf8');
/** the menu's background (index.html theme-color) */
const DARK = '#07080c';

const icons = [
  { file: 'icon-192.png', size: 192, bg: null, ball: 1 },
  { file: 'icon-512.png', size: 512, bg: null, ball: 1 },
  { file: 'icon-maskable-512.png', size: 512, bg: DARK, ball: 0.62 },
  { file: 'apple-touch-icon.png', size: 180, bg: DARK, ball: 0.7 },
];

const browser = await chromium.launch();
const page = await browser.newPage();
for (const i of icons) {
  const px = Math.round(i.size * i.ball);
  await page.setViewportSize({ width: i.size, height: i.size });
  await page.setContent(
    `<body style="margin:0;width:${i.size}px;height:${i.size}px;display:grid;place-items:center;background:${i.bg ?? 'transparent'}">` +
      `<img style="width:${px}px;height:${px}px" src="data:image/svg+xml;base64,${Buffer.from(ball).toString('base64')}"></body>`,
  );
  await page.screenshot({ path: new URL(i.file, dir).pathname, omitBackground: !i.bg });
  console.log(i.file);
}
await browser.close();
