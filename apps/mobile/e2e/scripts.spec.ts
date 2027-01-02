// An agent whose turn is over while a script it launched still runs: the home, the Atelier, its chat and the list of its scripts; on a
// phone, a tablet upright and on its side, light and dark. SHOTS=<dir> saves a capture of each. Every name here is invented.
import { expect, test, type Page } from '@playwright/test';
import type { PhoneSession } from '@ledge/protocol';
import { copy } from '../src/copy';
import { startHarness, type Harness } from './harness';
import { hasWebkit } from './webkit';

test.skip(({ browserName }) => browserName === 'webkit' && !hasWebkit, 'WebKit is not installed');

let h: Harness;
test.beforeEach(async () => { h = await startHarness(); });
test.afterEach(async () => { await h?.close(); });

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const at = (id: string, min: number, over: Partial<PhoneSession>): PhoneSession => ({
  id, name: id, tool: 'claude', project: 'boutique', projectId: 'boutique', title: id, state: 'idle', helpers: [], startedAt: ago(300 - min), lastActivityAt: ago(min), unread: false, ...over
});
const ran = (id: string, min: number, label: string) => ({ id, label, since: ago(min) });
const fleet = (): PhoneSession[] => [
  at('ada', 2, { name: 'Ada', state: 'waiting_input', background: [ran('a1', 8, 'Serveur de la boutique')], pending: { key: 'q1', kind: 'question', text: 'Le code promo s’applique avant ou après les frais de port ?', source: 'hook', risk: 'low', riskReason: 'question' } }),
  at('bo', 3, { name: 'Bo', branch: 'feat/panier', background: [ran('b1', 25, 'Serveur de la boutique'), ran('b2', 12, 'Construction des images'), ran('b3', 4, 'Suite complète des tests du panier et du catalogue')], lastReply: { text: 'Les tests tournent, je reviens dès qu’ils sont finis.', at: ago(3) } }),
  at('cleo', 0, { name: 'Cleo', state: 'working', doing: { tool: 'Edit', label: 'src/pages/catalogue.tsx', since: ago(0) }, background: [ran('c1', 6, 'Serveur du catalogue')] }),
  at('dan', 47, { name: 'Dan', tool: 'codex', lastReply: { text: 'Les trois pages sont en ligne sur la préproduction.', at: ago(47) } }),
  at('fia', 1, { name: 'Fia', project: 'carnet', projectId: 'carnet', background: [ran('f1', 0, 'pnpm build')] })
];

async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${process.env.SHOTS}/scripts-${name}.png` });
}
async function pair(page: Page, theme: 'dark' | 'light') {
  Object.assign(h.daemon, { sessions: fleet(), projects: [{ id: 'boutique', name: 'boutique', color: 'green' }, { id: 'carnet', name: 'carnet', color: 'violet' }] });
  await page.addInitScript(t => { try { localStorage.setItem('ledge.theme', t); } catch { /* ignore */ } }, theme);
  await page.goto(h.url);
  await page.getByRole('link', { name: copy.login.github }).click();
  await page.getByRole('button', { name: copy.recover.code }).click();
  await h.pc.code();
  await page.getByRole('button', { name: copy.compare.same }).click();
  h.pc.ok();
  await page.getByRole('link', { name: copy.compare.seePending }).click();
  await expect(page.locator('[data-banner]')).toHaveText(copy.home.waiting(1));
}
const go = (page: Page, hash: string) => page.evaluate(x => { location.hash = x; }, hash);

const SIZES = [['phone', 390, 844], ['upright', 820, 1180], ['side', 1180, 820]] as const;
for (const theme of ['light', 'dark'] as const) for (const [size, width, height] of SIZES) {
  test.describe(`${size}, ${theme}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true });
    test('a script still running shows on the home, the map and in the chat', async ({ page }) => {
      const tag = `${size}-${theme}`;
      await pair(page, theme);
      const bo = page.locator('.agent-row', { hasText: 'Bo' });
      await expect(bo).toContainText('Script en cours · 4 min');
      await expect(page.locator('.agent-row', { hasText: 'Dan' })).toHaveAttribute('data-standing', 'free');
      await shot(page, `accueil-${tag}`);

      await go(page, '#/atelier');
      await expect(page.locator('[data-agent="bo"] .map-state')).toHaveText('Script, 4 min');
      await shot(page, `atelier-${tag}`);

      await go(page, size === 'phone' ? '#/thread/bo' : '#/atelier/bo');
      await expect(page.locator('.chat-state')).toContainText('Script en cours depuis 4 min');
      const line = page.getByRole('button', { name: /^Scripts en cours/ }), field = page.getByRole('textbox');
      await expect(field).toBeEnabled();
      // The line is above the field, whole, and as high as a finger.
      const l = (await line.boundingBox())!, f = (await field.boundingBox())!;
      expect(l.height).toBeGreaterThanOrEqual(44);
      expect(l.y + l.height).toBeLessThanOrEqual(f.y + 1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await shot(page, `chat-${tag}`);
      await line.click();
      await expect(page.getByRole('dialog', { name: 'Scripts en cours' }).getByRole('listitem')).toHaveCount(3);
      await shot(page, `liste-${tag}`);
    });
  });
}
