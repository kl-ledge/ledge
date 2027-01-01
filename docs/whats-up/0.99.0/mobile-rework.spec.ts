// « What's up ? », item `mobile-rework` (its story is mobile-rework.story.md): the phone filmed at 390×600 on the right, each caption beside it
// on the left, so none can cover anything; then a tablet under its caption. Master copy: `CLIP=docs/whats-up/0.99.0/mobile-rework.spec.ts
// apps/site/capture/run-phone.sh` copies it into apps/mobile/e2e with zz-rec.ts and zz-phone.ts, runs it and removes them.
import { devices, expect, test, type Browser } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { copy, film, finger, paired, story, tap, world, type Step } from './zz-phone';
import { VIDEO } from './zz-rec';

test.skip(({ browserName }) => browserName !== 'chromium', 'chromium only');
const { defaultBrowserType: _p, ...iPhone13 } = devices['iPhone 13'];
const PHONE = { width: 390, height: 600 }, TABLET = { width: 1024, height: 600 };
/** Where each screen stands in the 864×540 clip. */
const ON_PHONE = { x: 488, y: 12, w: 336, h: 516, r: 26 }, ON_TABLET = { x: 24, y: 50, w: 816, h: 478, r: 14 };
test.use({ ...iPhone13, viewport: PHONE, deviceScaleFactor: 2, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark', launchOptions: { args: ['--force-device-scale-factor=2', '--disable-gpu', '--disable-gpu-compositing', '--disable-software-rasterizer'] } });

const SAID: Record<Step, string> = {
  home: 'Ceux qui t’attendent se voient tout de suite',
  chat: 'Le message d’Ada se lit en entier',
  mockup: 'Ouvre sa maquette et essaie-la',
  reply: 'Réponds sans la quitter',
  pair: 'Un lien montre ce que deux agents se disent',
  mission: 'Une mission attend ta réponse'
};
const SIDE = 'Sur une tablette, le chat s’ouvre à côté';

/** The clip's own drawings, transparent where a screen or nothing stands: a ground with a hole for the screen, and a caption. Not a mobile page: without a viewport tag one is laid out 980 px wide. */
async function drawings(browser: Browser, dir: string) {
  const font = readFileSync(createRequire(import.meta.url).resolve('@fontsource-variable/geist/files/geist-latin-wght-normal.woff2')).toString('base64');
  const ctx = await browser.newContext({ viewport: { width: 864, height: 540 }, deviceScaleFactor: 1, isMobile: false }), page = await ctx.newPage();
  const draw = async (name: string, body: string) => {
    await page.setContent(`<style>@font-face{font-family:G;src:url(data:font/woff2;base64,${font});font-weight:100 900}body{margin:0;width:864px;height:540px;overflow:hidden;position:relative;color:#f4efe9;font-family:G}div{position:absolute;box-sizing:border-box}</style>${body}`);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: `${dir}/${name}.png`, omitBackground: true });
  };
  const hole = (o: typeof ON_PHONE) => `<div style="left:${o.x}px;top:${o.y}px;width:${o.w}px;height:${o.h}px;border-radius:${o.r}px;box-shadow:inset 0 0 0 1.5px #5b524a,0 0 0 900px #15120f"></div>`;
  await draw('ground-phone', hole(ON_PHONE));
  await draw('ground-tablet', hole(ON_TABLET));
  for (const [k, text] of Object.entries(SAID)) await draw(k, `<div style="left:48px;top:0;width:392px;height:540px;display:flex;align-items:center;font-size:36px;line-height:1.2;font-weight:600;letter-spacing:-.02em;text-wrap:balance">${text}</div>`);
  await draw('side', `<div style="left:0;top:0;width:864px;height:50px;display:flex;align-items:center;justify-content:center;font-size:24px;font-weight:600;letter-spacing:-.01em">${SIDE}</div>`);
  await ctx.close();
}

test('what\'s up: mobile-rework', async ({ page, browser }) => {
  test.setTimeout(240_000);
  const dir = `${VIDEO}.mobile-rework`, h = await world(browser);
  try {
    const cdp = await paired(page, h);
    await finger(page);
    await page.waitForTimeout(700);
    const phone = await film(page, cdp, `${dir}/phone`, PHONE);
    await drawings(browser, dir);
    const at: { name: string; from: number }[] = [];
    await story(page, async s => { at.push({ name: s, from: phone.now() }); });
    const first = at[0]!.from, phoneEnd = await phone.stop();

    // The tablet: the map, and a chat beside it.
    await page.setViewportSize(TABLET);
    await page.evaluate(() => { location.hash = '#/atelier'; });
    await expect(page.locator('.map-node').first()).toBeVisible();
    await page.waitForTimeout(900);
    const tablet = await film(page, cdp, `${dir}/tablet`, TABLET);
    await page.waitForTimeout(900);
    await tap(page, page.locator('[data-agent="cleo"]'), 2600);
    await expect(page.getByRole('complementary', { name: copy.atelier.session('Cléo') })).toBeVisible();
    const tabletEnd = await tablet.stop();

    // ffmpeg: each film in its place under its ground, each caption faded in and out, one after the other.
    const inputs = [`${dir}/phone.txt`, `${dir}/tablet.txt`].flatMap(f => ['-f', 'concat', '-safe', '0', '-i', f]);
    const images = ['ground-phone', 'ground-tablet', ...at.map(a => a.name), 'side'];
    for (const i of images) inputs.push('-loop', '1', '-framerate', '30', '-t', '60', '-i', `${dir}/${i}.png`);
    const place = (i: number, o: typeof ON_PHONE, end: number, ground: number, out: string, skip = 0) =>
      `[${i}:v]fps=30,trim=start=${skip.toFixed(3)}:end=${end.toFixed(3)},setpts=PTS-STARTPTS,scale=${o.w}:${o.h}:flags=lanczos,setsar=1,pad=864:540:${o.x}:${o.y}:0x15120f,format=rgba[s${i}];[s${i}][${ground}:v]overlay=shortest=1[${out}]`;
    const graph = [place(0, ON_PHONE, phoneEnd, 2, 'p0', first), place(1, ON_TABLET, tabletEnd, 3, 't0')];
    at.forEach((a, i) => {
      const from = a.from - first, to = (at[i + 1]?.from ?? phoneEnd) - first;
      graph.push(`[${4 + i}:v]format=rgba,${i ? `fade=in:st=${from.toFixed(3)}:d=0.25:alpha=1,` : ''}fade=out:st=${(to - 0.2).toFixed(3)}:d=0.2:alpha=1[c${i}]`, `[p${i}][c${i}]overlay=shortest=1:enable='between(t,${from.toFixed(3)},${to.toFixed(3)})'[p${i + 1}]`);
    });
    graph.push(`[t0][${4 + at.length}:v]overlay=shortest=1[t1]`, `[p${at.length}][t1]concat=n=2:v=1,format=yuv420p[v]`);
    const FFMPEG = process.env.ZZ_FFMPEG ?? '/usr/bin/ffmpeg', clip = `${VIDEO}mobile-rework.mp4`;
    execFileSync(FFMPEG, ['-y', '-loglevel', 'error', ...inputs, '-filter_complex', graph.join(';'), '-map', '[v]', '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-movflags', '+faststart', '-an', clip]);
    execFileSync(FFMPEG, ['-y', '-loglevel', 'error', '-ss', '1.2', '-i', clip, '-frames:v', '1', `${VIDEO}mobile-rework-poster.png`]);
    console.log(`mobile-rework: ${(phoneEnd - first + tabletEnd).toFixed(1)} s`, at.map(a => `${a.name} ${(a.from - first).toFixed(1)}`).join(', '));
  } finally { await h.close(); rmSync(dir, { recursive: true, force: true }); }
});
