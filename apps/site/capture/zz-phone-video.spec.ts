// TEMPORARY: the phone app for the marketing site: phone.mp4 (its frames and their list, which run-phone.sh assembles) and the stills
// phone-poster.png (the video's poster, Ada's chat), phone-sessions.png (the home), phone-mockup.png (her mockup, open in the app) and
// phone-rig-detail.png (a mission's question), 1170×2532. Its world and its story are zz-phone.ts's.
// Master copy in apps/site/capture; run-phone.sh copies it into apps/mobile/e2e with zz-rec.ts and zz-phone.ts, runs it and removes them.
// ZZ_LANG=en: the app and every fixture text in English.
import { devices, expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { copy, film, finger, fontsReady, inMockup, MISSIONS, paired, story, tap, world } from './zz-phone';
import { EN, VIDEO } from './zz-rec';

const { defaultBrowserType: _p, ...iPhone13 } = devices['iPhone 13'];
test.skip(({ browserName }) => browserName !== 'chromium', 'chromium only');

const GPU = ['--disable-gpu', '--disable-gpu-compositing', '--disable-software-rasterizer'];
const SIZE = { width: 390, height: 844 };
const base = { ...iPhone13, locale: EN ? 'en-GB' : 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' as const, viewport: SIZE };
const only = process.env.ONLY ?? '';
test.use({ launchOptions: { args: ['--force-device-scale-factor=2', ...GPU] } });

test.describe('stills', () => {
  test.use({ ...base, deviceScaleFactor: 3, reducedMotion: 'reduce' });
  test('stills', async ({ page, browser }) => {
    test.skip(only !== '' && only !== 'stills');
    test.setTimeout(180_000);
    mkdirSync(VIDEO, { recursive: true });
    const h = await world(browser);
    try {
      await paired(page, h);
      const snap = async (name: string) => { await fontsReady(page); await page.waitForTimeout(500); await page.screenshot({ path: `${VIDEO}${name}.png` }); };
      await snap('phone-sessions');
      await page.getByRole('link', { name: /Ada/ }).first().click();
      const cards = page.getByRole('group', { name: copy.mockups.title });
      await expect(cards.locator('img')).toHaveCount(1);
      await snap('phone-poster');
      await cards.getByRole('button').first().click();
      await expect(inMockup(page).getByRole('button')).toBeVisible();
      await snap('phone-mockup');
      await page.goBack();
      await page.evaluate(id => { location.hash = `#/mission/${id}`; }, MISSIONS.PAY);
      await expect(page.locator('.or-need img')).toHaveCount(1);
      await snap('phone-rig-detail');
    } finally { await h.close(); }
  });
});

test.describe('video', () => {
  test.use({ ...base, deviceScaleFactor: 2 });
  test('video', async ({ page, browser }) => {
    test.skip(only !== '' && only !== 'video');
    test.setTimeout(180_000);
    mkdirSync(VIDEO, { recursive: true });
    const h = await world(browser);
    try {
      const cdp = await paired(page, h);
      await finger(page);
      await page.waitForTimeout(800);
      const reel = await film(page, cdp, `${VIDEO}phone-frames`, SIZE);
      // No caption to read here: shorter rests than in the clip.
      await story(page, undefined, 0.55);
      // Back to the home, calmer: the video loops.
      await tap(page, page.getByRole('link', { name: copy.nav.backTo.rigs! }), 300);
      await tap(page, page.getByRole('navigation', { name: copy.nav.label }).getByRole('link', { name: new RegExp(`^${copy.nav.sessions}`) }), 1300);
      await reel.stop();
    } finally { await h.close(); }
  });
});
