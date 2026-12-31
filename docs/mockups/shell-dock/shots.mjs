// Captures of docs/mockups/ledge-shell-dock.html (the commands tray above the reply field), each in a fresh browser context.
// Usage: node shots.mjs <path to a playwright-core package> [name filter]   (CHROME=<path> for a Chromium already installed)
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, '..');
const url = pathToFileURL(resolve(out, 'ledge-shell-dock.html')).href;
const { chromium } = createRequire(import.meta.url)(process.argv[2]);
const only = process.argv[3];
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const errors = [];

/** `zoom`: the reply area alone (tray, field), at 2×. */
async function shot(name, query, { zoom = false } = {}) {
  if (only && !name.includes(only)) return;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: zoom ? 2 : 1 });
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(`${name}: ${e.message}`));
  await page.goto(`${url}?${query}`);
  await page.locator('.session-reply').first().waitFor({ timeout: 15000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1200);
  await page.mouse.move(2, 600);
  const path = resolve(out, `ledge-shell-dock-${name}.png`);
  if (zoom) {
    const reply = await page.locator('.session-reply').first().boundingBox();
    const y = Math.max(0, reply.y - 150);
    await page.screenshot({ path, clip: { x: reply.x - 8, y, width: reply.width + 16, height: reply.y + reply.height - y + 8 } });
  } else await page.screenshot({ path });
  await context.close();
}

for (const theme of ['dark', 'light']) {
  for (const scene of ['work', 'idle', 'both', 'folded']) {
    await shot(`${scene}-${theme}`, `theme=${theme}&scene=${scene}${scene === 'folded' ? '&folded=1' : ''}`);
    await shot(`${scene}-zoom-${theme}`, `theme=${theme}&scene=${scene}${scene === 'folded' ? '&folded=1' : ''}`, { zoom: true });
  }
}
await shot('work-dark-en', 'theme=dark&lang=en&scene=work');
await shot('idle-zoom-dark-en', 'theme=dark&lang=en&scene=idle', { zoom: true });
await browser.close();
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log('ok');
