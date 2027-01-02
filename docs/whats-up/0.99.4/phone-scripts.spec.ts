// « What's up ? », item `phone-scripts` (its story is phone-scripts.story.md): the phone filmed at 390×600 on the right, each caption beside
// it on the left, so none can cover anything. Master copy: `CLIP=docs/whats-up/0.99.4/phone-scripts.spec.ts apps/site/capture/run-phone.sh`
// copies it into apps/mobile/e2e with zz-rec.ts and zz-phone.ts, runs it and removes them.
import { devices, expect, test, type Browser } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { ago, copy, film, finger, paired, tap, world, zz } from './zz-phone';
import { VIDEO } from './zz-rec';

test.skip(({ browserName }) => browserName !== 'chromium', 'chromium only');
const { defaultBrowserType: _p, ...iPhone13 } = devices['iPhone 13'];
const PHONE = { width: 390, height: 600 };
/** Where the phone stands in the 864×540 clip. */
const AT = { x: 488, y: 12, w: 336, h: 516, r: 26 };
test.use({ ...iPhone13, viewport: PHONE, deviceScaleFactor: 2, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark', launchOptions: { args: ['--force-device-scale-factor=2', '--disable-gpu', '--disable-gpu-compositing', '--disable-software-rasterizer'] } });

const SAID = {
  home: 'Rex a répondu, mais son script tourne encore : ça se voit',
  map: 'Dans l’Atelier aussi, il reste au travail',
  chat: 'Touche la ligne pour voir tous ses scripts',
  write: 'Tu peux lui écrire sans attendre la fin'
};
type Step = keyof typeof SAID;

/** The clip's own drawings, transparent where the screen or nothing stands: a ground with a hole for the screen, and the captions. */
async function drawings(browser: Browser, dir: string) {
  const font = readFileSync(createRequire(import.meta.url).resolve('@fontsource-variable/geist/files/geist-latin-wght-normal.woff2')).toString('base64');
  const ctx = await browser.newContext({ viewport: { width: 864, height: 540 }, deviceScaleFactor: 1, isMobile: false }), page = await ctx.newPage();
  const draw = async (name: string, body: string) => {
    await page.setContent(`<style>@font-face{font-family:G;src:url(data:font/woff2;base64,${font});font-weight:100 900}body{margin:0;width:864px;height:540px;overflow:hidden;position:relative;color:#f4efe9;font-family:G}div{position:absolute;box-sizing:border-box}</style>${body}`);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: `${dir}/${name}.png`, omitBackground: true });
  };
  await draw('ground', `<div style="left:${AT.x}px;top:${AT.y}px;width:${AT.w}px;height:${AT.h}px;border-radius:${AT.r}px;box-shadow:inset 0 0 0 1.5px #5b524a,0 0 0 900px #15120f"></div>`);
  for (const [k, text] of Object.entries(SAID)) await draw(k, `<div style="left:48px;top:0;width:392px;height:540px;display:flex;align-items:center;font-size:36px;line-height:1.2;font-weight:600;letter-spacing:-.02em;text-wrap:balance">${text}</div>`);
  await ctx.close();
}

test('what\'s up: phone-scripts', async ({ page, browser }) => {
  test.setTimeout(240_000);
  const dir = `${VIDEO}.phone-scripts`, h = await world(browser);
  try {
    // Rex's turn is over, two scripts he launched still run.
    h.daemon.sessions = h.daemon.sessions.filter(x => ['ada', 'bo', 'rex', 'iris', 'sam'].includes(x.id)).map(x => {
      if (x.id !== 'rex') return x;
      const { doing: _done, ...rest } = x;
      return { ...rest, state: 'idle' as const, lastActivityAt: ago(4), background: [{ id: 'b1', label: 'Serveur de la boutique', since: ago(25) }, { id: 'b2', label: 'Tests du catalogue', since: ago(4) }],
        lastReply: { text: 'Le tri par date est prêt. Je lance tous les tests.', at: ago(4) } };
    });
    h.daemon.threads.rex = [
      { kind: 'prompt', id: 'r1', at: ago(20), turn: 1, text: 'Trie les avis par date, les plus récents d’abord.', typed: 'person' },
      { kind: 'tool', id: 'r2', at: ago(12), turn: 1, tool: 'Edit', label: 'src/avis.ts', status: 'success', files: [] },
      { kind: 'reply', id: 'r3', at: ago(4), turn: 1, text: 'Le tri par date est prêt, vingt avis par page. Je lance tous les tests du catalogue : je te dis ce qu’ils donnent dès qu’ils sont finis.' }
    ];
    const cdp = await paired(page, h);
    await finger(page);
    await page.waitForTimeout(700);
    const phone = await film(page, cdp, `${dir}/phone`, PHONE);
    await drawings(browser, dir);
    const at: { name: Step; from: number }[] = [];
    const step = (name: Step) => { at.push({ name, from: phone.now() }); };
    const nav = page.getByRole('navigation', { name: copy.nav.label });

    step('home');
    await expect(page.locator('.agent-row', { hasText: 'Rex' })).toContainText('Script en cours · 4 min');
    await page.waitForTimeout(3800);
    step('map');
    await tap(page, nav.getByRole('link', { name: copy.nav.atelier }), 3000);
    step('chat');
    await tap(page, page.locator('[data-agent="rex"]'), 1500);
    await tap(page, page.getByRole('button', { name: /^Scripts en cours/ }), 2600);
    await tap(page, page.getByRole('dialog', { name: copy.home.scripts.title }).getByRole('button', { name: copy.chat.bar.close }), 300);
    step('write');
    const field = page.getByRole('textbox');
    await tap(page, field, 200);
    await field.pressSequentially('Ajoute aussi le tri par note', { delay: 45 });
    await page.waitForTimeout(300);
    await tap(page, page.getByRole('button', { name: 'Envoyer à Rex' }), 500);
    await zz(page, 'show', false);
    await page.waitForTimeout(2200);
    const first = at[0]!.from, end = await phone.stop();

    // ffmpeg: the film in its place under its ground, each caption faded in and out, one after the other.
    const inputs = ['-f', 'concat', '-safe', '0', '-i', `${dir}/phone.txt`];
    for (const i of ['ground', ...at.map(a => a.name)]) inputs.push('-loop', '1', '-framerate', '30', '-t', '60', '-i', `${dir}/${i}.png`);
    const graph = [`[0:v]fps=30,trim=start=${first.toFixed(3)}:end=${end.toFixed(3)},setpts=PTS-STARTPTS,scale=${AT.w}:${AT.h}:flags=lanczos,setsar=1,pad=864:540:${AT.x}:${AT.y}:0x15120f,format=rgba[s]`, '[s][1:v]overlay=shortest=1[p0]'];
    at.forEach((a, i) => {
      const from = a.from - first, to = (at[i + 1]?.from ?? end) - first;
      graph.push(`[${2 + i}:v]format=rgba,${i ? `fade=in:st=${from.toFixed(3)}:d=0.25:alpha=1,` : ''}fade=out:st=${(to - 0.2).toFixed(3)}:d=0.2:alpha=1[c${i}]`, `[p${i}][c${i}]overlay=shortest=1:enable='between(t,${from.toFixed(3)},${to.toFixed(3)})'[p${i + 1}]`);
    });
    graph.push(`[p${at.length}]format=yuv420p[v]`);
    const FFMPEG = process.env.ZZ_FFMPEG ?? '/usr/bin/ffmpeg', clip = `${VIDEO}phone-scripts.mp4`;
    execFileSync(FFMPEG, ['-y', '-loglevel', 'error', ...inputs, '-filter_complex', graph.join(';'), '-map', '[v]', '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-movflags', '+faststart', '-an', clip]);
    execFileSync(FFMPEG, ['-y', '-loglevel', 'error', '-ss', '1.2', '-i', clip, '-frames:v', '1', `${VIDEO}phone-scripts-poster.png`]);
    console.log(`phone-scripts: ${(end - first).toFixed(1)} s`, at.map(a => `${a.name} ${(a.from - first).toFixed(1)}`).join(', '));
  } finally { await h.close(); rmSync(dir, { recursive: true, force: true }); }
});
