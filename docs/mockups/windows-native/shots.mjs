// Captures of docs/mockups/ledge-windows-native.html (Desktop's native mode on Windows without WSL), each in a fresh browser context.
// Usage: node shots.mjs <path to a playwright-core package> [name filter]   (CHROME=<path> for a Chromium already installed)
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, '..');
const url = pathToFileURL(resolve(out, 'ledge-windows-native.html')).href;
const { chromium } = createRequire(import.meta.url)(process.argv[2]);
const only = process.argv[3];
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const errors = [];

/** `wait`: what must be drawn before the capture; `clip`: the element captured alone at 2×. */
async function shot(name, query, { wait = '.ide', clip, size = [1440, 900] } = {}) {
  if (only && !name.includes(only)) return;
  const context = await browser.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: clip ? 2 : 1 });
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(`${name}: ${e.message}`));
  await page.goto(`${url}?${query}`);
  await page.locator(wait).first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1200);
  await page.mouse.move(2, size[1] - 2);
  await page.waitForTimeout(300);
  const path = resolve(out, `ledge-windows-native-${name}.png`);
  if (clip) {
    const box = await page.locator(clip).first().boundingBox();
    await page.screenshot({ path, clip: { x: box.x - 6, y: box.y - 6, width: box.width + 12, height: box.height + 12 } });
  } else await page.screenshot({ path });
  await context.close();
}

const SCENES = [
  ['premier-lancement', 'scene=start&daemon=starting', { wait: '.set-well' }],
  ['accueil', 'scene=home', { wait: '.ide-welcome' }],
  ['session', 'scene=session', {}],
  ['agents', 'scene=agents&agents=codex-missing', { wait: '.set-card' }],
  ['agents-installation', 'scene=agents&agents=codex-missing&install=running', { wait: '.set-card', clip: '.set-card' }],
  ['agents-installe', 'scene=agents&agents=codex-missing&install=done', { wait: '.set-card', clip: '.set-card' }],
  ['agents-echec', 'scene=agents&agents=codex-missing&install=failed', { wait: '.set-card', clip: '.set-card' }],
  ['lancer', 'scene=launch&agents=codex-missing', { wait: '.launch-modal' }],
  ['agents-npm', 'scene=agents&agents=codex-npm', { wait: '.set-card', clip: '.set-card' }],
  ['lancer-npm', 'scene=launch&agents=codex-npm', { wait: '.launch-modal', clip: '.launch-modal' }],
  ['machines', 'scene=machines', { wait: '.set-card' }],
  ['openrig-ec2', 'scene=rigs', {}],
  ['ledge-arrete', 'scene=down&daemon=down', { wait: '.set-well' }],
  ['sans-wsl-manquant', 'scene=nowsl&daemon=noruntime', { wait: '.set-well' }],
  ['a-propos-sans-wsl', 'scene=about&kind=no-wsl', { wait: '.set-card' }]
];
for (const theme of ['dark', 'light']) for (const [name, query, o] of SCENES) await shot(`${name}-${theme}`, `theme=${theme}&${query}`, o);
for (const [name, query, o] of SCENES.filter(([n]) => ['accueil', 'agents', 'lancer', 'ledge-arrete', 'agents-npm', 'sans-wsl-manquant', 'a-propos-sans-wsl'].includes(n))) await shot(`${name}-dark-en`, `theme=dark&lang=en&${query}`, o);
await browser.close();
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log('ok');
