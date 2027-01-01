// The images a rig's question cites, on the phone (docs/mockups/ledge-issue-cards.html, 5). Dark and light, French, iPhone 13.
// SHOTS=<dir> saves a capture of each screen there.
import { readFileSync } from 'node:fs';
import { devices, expect, test, type Page } from '@playwright/test';
import type { HumanAsk } from '@ledge/protocol';
import { copyFor } from '../src/copy';
import { startHarness, waiting, type Harness } from './harness';
import { hasWebkit } from './webkit';

const { defaultBrowserType: _phone, ...iPhone13 } = devices['iPhone 13'];
test.skip(({ browserName }) => browserName === 'webkit' && !hasWebkit, 'WebKit is not installed');
test.describe.configure({ mode: 'serial' });
test.use(iPhone13);

const c = copyFor('fr'), at = new Date(Date.now() - 20 * 60_000).toISOString();
/** Two real captures of the repository, dark and light. */
const DATA = ['dark', 'light'].map(t => readFileSync(new URL(`../../../docs/mockups/ledge-claude-auto-mode-carte-${t}.png`, import.meta.url)));
const ID = (i: number) => String(i + 1).repeat(64);
const ask = (n: number): HumanAsk => {
  const paths = ['export-dark.png', 'export-light.png', 'a.png', 'b.png', 'c.png', 'd.png', 'e.png'].slice(0, n).map(f => `/home/moi/atelier/docs/${f}`);
  return {
    id: 'qitem-42', kind: 'decision', alert: false, priority: 'routine', from: { seat: 'pilot-lead@atelier-dev', rig: 'atelier-dev', role: 'pilot.lead' }, summary: 'Maquette de l’export CSV',
    body: `Voici l’écran de l’export, sombre et clair.\n${paths.join('\n')}`, bodyTruncated: false, detail: null, evidenceRef: null, createdAt: at, updatedAt: at,
    questions: [{ id: 'q', question: 'Je peux le coder ?', options: [{ id: 'y', label: 'Oui', recommended: true }, { id: 'n', label: 'Non', recommended: false }], answer: null }],
    images: paths.map((path, i) => ({ id: ID(i), mime: 'image/png' as const, width: DATA[i % 2]!.readUInt32BE(16), height: DATA[i % 2]!.readUInt32BE(20), bytes: DATA[i % 2]!.length, preview: true, path }))
  };
};
let h: Harness;
test.beforeEach(async () => {
  h = await startHarness();
  Object.assign(h.daemon, { sessions: [waiting()], images: Object.fromEntries(Array.from({ length: 7 }, (_, i) => [ID(i), DATA[i % 2]!.toString('base64')])) });
});
test.afterEach(async () => { await h?.close(); });

async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${process.env.SHOTS}/phone-${name}.png` });
}
async function opened(page: Page, theme: string) {
  await page.addInitScript(t => { try { localStorage.setItem('ledge.theme', t); localStorage.setItem('mobile.lang', 'fr'); } catch { /* ignore */ } }, theme);
  await page.goto(h.url);
  await page.getByRole('link', { name: c.login.github }).click();
  await page.getByRole('button', { name: c.recover.code }).click();
  await h.pc.code();
  await page.getByRole('button', { name: c.compare.same }).click();
  h.pc.ok();
  await page.getByRole('link', { name: 'Voir les agents' }).click();
  await page.getByRole('navigation', { name: c.nav.label }).getByRole('link', { name: /^OpenRig/ }).click();
  await page.getByRole('link', { name: 'Maquette de l’export CSV' }).click();
}

for (const theme of ['dark', 'light'] as const) {
  test(`a question shows its images instead of their paths, and a tap enlarges one (${theme})`, async ({ page }) => {
    h.daemon.asks = [ask(2)];
    await opened(page, theme);
    const thumbs = page.locator('[data-thumbs]');
    await expect(thumbs.locator('img')).toHaveCount(2);
    await expect(thumbs).toContainText('export-dark.png');
    await expect(page.getByText('/home/moi')).toHaveCount(0);
    await shot(page, `ask-${theme}`);
    await thumbs.locator('img').first().click();
    const view = page.getByRole('dialog', { name: c.images.view });
    await expect(view.locator('img')).toBeVisible();
    await expect(view).toContainText('export-dark.png · 1/2');
    await shot(page, `view-${theme}`);
  });
}

test('at most four thumbnails, then « + 3 » opens the rest', async ({ page }) => {
  h.daemon.asks = [ask(7)];
  await opened(page, 'dark');
  await expect(page.locator('[data-thumbs] img')).toHaveCount(4);
  await shot(page, 'more');
  await page.getByRole('button', { name: '+ 3' }).click();
  await expect(page.getByRole('dialog', { name: c.images.view })).toContainText('a.png'.replace('a', 'c'));
});

test('opened while the link is down, a question shows its images once it is back', async ({ page }) => {
  test.setTimeout(60_000);
  h.daemon.asks = [ask(2)];
  await opened(page, 'dark');
  await expect(page.locator('[data-thumbs] img')).toHaveCount(2);
  // Another question, never opened: its images are not here yet when the relay goes.
  h.daemon.asks = [{ ...ask(4), id: 'qitem-43', summary: 'Seconde maquette' }];
  await h.pc.send({ type: 'openrig.asks', channel: { state: 'ready', person: null, slack: false }, asks: h.daemon.asks });
  await page.evaluate(() => { location.hash = '#/rigs'; });
  await expect(page.getByRole('link', { name: 'Seconde maquette' })).toBeVisible();
  await h.stopRelay();
  await page.getByRole('link', { name: 'Seconde maquette' }).click();
  await expect(page.locator('[data-thumb="loading"]').first()).toBeVisible();
  await h.startRelay();
  await expect(page.locator('[data-thumbs] img')).toHaveCount(4, { timeout: 40_000 });
});
