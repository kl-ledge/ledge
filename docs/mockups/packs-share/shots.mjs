// Captures of docs/mockups/ledge-packs-share.html, each in a fresh browser context.
// Usage: node shots.mjs <path to a playwright-core package> [preview | name filter]   (CHROME=<path> for a Chromium already installed)
// `preview` draws the gallery's previews of Lapins (the Atelier wearing it), which build.mjs then puts in the page: run it, build, then
// run the captures.
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, '..');
const shots = resolve(out, 'ledge-packs-share');
await mkdir(shots, { recursive: true });
const url = pathToFileURL(resolve(out, 'ledge-packs-share.html')).href;
const { chromium } = createRequire(import.meta.url)(process.argv[2]);
const only = process.argv[3];
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const errors = [];

async function open(name, query, size) {
  const context = await browser.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(`${name}: ${e.message}`));
  await page.goto(`${url}?${query}`);
  return { context, page };
}

if (only === 'preview') {
  for (const theme of ['dark', 'light']) {
    const { context, page } = await open(`apercu-${theme}`, `view=atelier&theme=${theme}&s=row`, [1280, 800]);
    await page.locator('.ide-atelier button[data-agent]').first().waitFor();
    await page.locator('html[data-pack-mascots]').waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(1500);
    await page.mouse.move(2, 2);
    // The Atelier alone, as the gallery's robot would draw it.
    await page.locator('.overview-scroll.atelier').screenshot({ path: resolve(shots, `apercu-lapins-${theme}.png`), scale: 'css' });
    await context.close();
  }
} else {
  /** `clip`: 'row' (the Pack row's card), 'modal' (the dialog), 'page'; `menu`: open a pack's ⋯ menu by its name; `click`: a step. */
  async function shot(name, query, { clip = 'row', size = [1500, 1000], menu, act } = {}) {
    if (only && !name.includes(only)) return;
    const { context, page } = await open(name, query, size);
    await page.locator('[role="radiogroup"][aria-label="Pack"]').waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(1200);
    // The page opens with that pack's menu open (`menu`, `menu-update`).
    if (menu) await page.locator('.pk-menu').waitFor();
    if (act) await act(page);
    await page.mouse.move(2, 2);
    await page.waitForTimeout(300);
    const path = resolve(shots, `${name}.png`);
    if (clip === 'page') await page.screenshot({ path });
    else {
      const el = clip === 'modal' ? page.locator('.modal.pk-dlg') : page.locator('[role="radiogroup"][aria-label="Pack"]').locator('xpath=ancestor::*[contains(@class,"set-row") or contains(@class,"row")][1]');
      const box = await el.boundingBox();
      const pad = 16;
      const h = clip === 'row' && menu ? box.height + 150 : box.height;
      await page.screenshot({ path, clip: { x: box.x - pad, y: box.y - pad, width: box.width + 2 * pad, height: h + 2 * pad } });
    }
    await context.close();
  }

  for (const theme of ['dark', 'light']) {
    const t = `theme=${theme}`;
    await shot(`rangee-${theme}`, `${t}&s=row`);
    await shot(`menu-${theme}`, `${t}&s=menu`, { menu: 'Lapins' });
    await shot(`zip-${theme}`, `${t}&s=zip-confirm`, { clip: 'page' });
    await shot(`galerie-${theme}`, `${t}&s=gallery`, { clip: 'page' });
    await shot(`galerie-pack-${theme}`, `${t}&s=gallery-detail`, { clip: 'modal' });
    await shot(`partager-${theme}`, `${t}&s=share`, { clip: 'modal' });
  }
  const d = 'theme=dark';
  await shot('vide-dark', `${d}&s=empty`);
  await shot('zip-meme-nom-dark', `${d}&s=zip-same`, { clip: 'modal', act: p => p.getByRole('button', { name: 'Garder les deux' }).click() });
  await shot('zip-refuse-dark', `${d}&s=zip-refused`, { clip: 'modal' });
  await shot('galerie-chargement-dark', `${d}&s=gallery-loading`, { clip: 'modal' });
  await shot('galerie-installation-dark', `${d}&s=gallery-installing`, { clip: 'modal' });
  await shot('galerie-installe-dark', `${d}&s=gallery-installed`, { clip: 'modal' });
  await shot('galerie-refuse-dark', `${d}&s=gallery-refused`, { clip: 'modal' });
  await shot('galerie-trop-recent-dark', `${d}&s=gallery-newer`, { clip: 'modal' });
  await shot('galerie-vide-dark', `${d}&s=gallery-empty`, { clip: 'modal' });
  await shot('galerie-hors-ligne-dark', `${d}&s=gallery-offline`, { clip: 'modal' });
  await shot('partager-coche-dark', `${d}&s=share`, { clip: 'modal', act: p => p.locator('.pk-agree input').check() });
  await shot('partager-envoye-dark', `${d}&s=share-sent`, { clip: 'modal' });
  await shot('partager-impossible-dark', `${d}&s=share-blocked`, { clip: 'modal' });
  await shot('mise-a-jour-dark', `${d}&s=update`);
  await shot('menu-mise-a-jour-dark', `${d}&s=menu-update`, { menu: 'Océan' });
  await shot('retirer-dark', `${d}&s=remove`, { clip: 'modal' });
  await shot('retirer-le-sien-dark', `${d}&s=remove-own`, { clip: 'modal' });
  await shot('daemon-ancien-dark', `${d}&s=old-daemon`);
  const e = 'theme=dark&lang=en';
  await shot('rangee-dark-en', `${e}&s=row`);
  await shot('galerie-dark-en', `${e}&s=gallery`, { clip: 'page' });
  await shot('zip-dark-en', `${e}&s=zip-confirm`, { clip: 'modal' });
  await shot('partager-dark-en', `${e}&s=share`, { clip: 'modal' });
  await shot('partager-envoye-dark-en', `${e}&s=share-sent`, { clip: 'modal' });
  await shot('galerie-hors-ligne-dark-en', `${e}&s=gallery-offline`, { clip: 'modal' });
}
await browser.close();
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log('ok');
