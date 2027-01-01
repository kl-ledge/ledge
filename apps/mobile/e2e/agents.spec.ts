// « Agents », the home by project (rework of 2027-01-01), and the three tabs around it: on a phone, a tablet upright and on its side,
// light and dark. SHOTS=<dir> saves a capture of each screen there. Every name and sentence here is invented.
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
const fleet = (): PhoneSession[] => [
  at('ada', 2, { name: 'Ada', label: 'Panier', state: 'waiting_input', pending: { key: 'q1', kind: 'question', text: 'Le code promo s’applique avant ou après les frais de port ? Les deux se défendent, et le ticket ne le dit pas.', source: 'hook', risk: 'low', riskReason: 'question' } }),
  at('bo', 6, { name: 'Bo', tool: 'codex', state: 'waiting_permission', pending: { key: 'p1', kind: 'permission', text: 'pnpm test', tool: 'Bash', source: 'hook', risk: 'low', riskReason: 'read_only_command' } }),
  at('cleo', 0, { name: 'Cleo', tool: 'cursor', state: 'working', doing: { tool: 'Edit', label: 'src/pages/catalogue.tsx', since: ago(0) }, lastReply: { text: 'Je reprends la page du catalogue : les vignettes passent sur deux colonnes, puis je vérifie les prix barrés.', at: ago(1) }, helpers: [{ id: 'h', kind: 'Explore', task: 'lit', state: 'working' }] }),
  at('dan', 47, { name: 'Dan', tool: 'omp', lastReply: { text: '**Terminé** : les trois pages sont en ligne sur la préproduction.', at: ago(47) } }),
  at('eli', 180, { name: 'Eli', state: 'exited', exitedAt: ago(180) }),
  at('fia', 1, { name: 'Fia', label: 'Reprise des notes et de leur classement', tool: 'agy', project: 'carnet', projectId: 'carnet', state: 'working' }),
  at('gus', 12, { name: 'Gus', project: 'carnet', projectId: 'carnet', asks: { text: 'Je publie la note telle quelle ?' }, lastReply: { text: 'La note est prête. Je publie la note telle quelle ?', at: ago(12) } })
];

async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
}
async function pair(page: Page, theme: 'dark' | 'light') {
  h.daemon.sessions = fleet();
  h.daemon.projects = [{ id: 'boutique', name: 'boutique', color: 'green' }, { id: 'carnet', name: 'carnet', color: 'violet' }];
  await page.addInitScript(t => { try { localStorage.setItem('ledge.theme', t); } catch { /* ignore */ } }, theme);
  await page.goto(h.url);
  await page.getByRole('link', { name: copy.login.github }).click();
  await page.getByRole('button', { name: copy.recover.code }).click();
  await h.pc.code();
  await page.getByRole('button', { name: copy.compare.same }).click();
  h.pc.ok();
  await page.getByRole('link', { name: copy.compare.seePending }).click();
  await expect(page.locator('[data-banner]')).toHaveText(copy.home.waiting(3));
}
/** Nothing runs past the screen's width. */
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.tab-main')].every(m => m.scrollWidth <= m.clientWidth));

const SIZES = [['phone', 390, 844], ['upright', 820, 1180], ['side', 1180, 820]] as const;
for (const theme of ['light', 'dark'] as const) {
  for (const [size, width, height] of SIZES) {
    test.describe(`${size}, ${theme}`, () => {
      test.use({ viewport: { width, height }, hasTouch: true });
      test('the home, its tabs, Réglages and back', async ({ page }) => {
        await pair(page, theme);
        const phone = size === 'phone';
        const nav = page.getByRole('navigation', { name: copy.nav.label });
        await expect(nav.getByRole('link')).toHaveText([/^Agents/, 'Atelier', /^OpenRig/, ...(phone ? [] : ['Réglages'])]);
        await expect(nav.getByRole('link', { name: 'Agents, 3 en attente de toi' })).toHaveAttribute('aria-current', 'page');
        await expect(page.getByRole('region', { name: 'boutique' }).getByRole('link')).toHaveText([/Panier/, /Bo/, /Cleo/, /Dan/, /Eli/]);
        expect(await fits(page)).toBe(true);
        await shot(page, `agents-${size}-${theme}`);

        // A decision whose session is gone from the list: first on the home, answered on its own screen.
        h.daemon.taskAnswer = true;
        h.daemon.tasks = [{ id: 't1', title: 'Garder l’ancien logo sur les factures ?', text: 'Les deux existent.', owner: 'ledge', ownerName: 'Ledge', giver: 'parti', giverName: 'Hana', state: 'open', at: ago(30), updatedAt: ago(30) }];
        await page.reload();
        await expect(page.locator('[data-banner]')).toHaveText(copy.home.waiting(4));
        await expect(page.locator('[data-banner]')).toHaveAttribute('href', '#/thread/parti');
        await shot(page, `decision-${size}-${theme}`);
        await page.getByRole('link', { name: /Hana/ }).click();
        // By its element: on a tablet the thread sits in a section, where a footer has no « contentinfo » role.
        await expect(page.locator(`footer[aria-label="${copy.cards.decision}"]`)).toContainText('Garder l’ancien logo sur les factures ?');
        await shot(page, `decision-open-${size}-${theme}`);
        h.daemon.tasks = [];
        await page.evaluate(() => { location.hash = '#/sessions'; });
        await page.reload();
        await expect(page.locator('[data-banner]')).toHaveText(copy.home.waiting(3));

        // The banner opens the first who waits; on a phone the chat takes the whole height.
        await page.locator('[data-banner]').click();
        await expect(page.locator('[data-route]')).toHaveAttribute('data-route', 'thread');
        await expect(nav).toHaveCount(phone ? 0 : 1);
        await shot(page, `thread-${size}-${theme}`);
        if (phone) { await page.locator('a[data-back]').click(); await expect(page.locator('[data-banner]')).toBeVisible(); }

        await nav.getByRole('link', { name: 'Atelier' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'Atelier' })).toBeVisible();
        expect(await fits(page)).toBe(true);
        await shot(page, `atelier-${size}-${theme}`);
        await nav.getByRole('link', { name: /^OpenRig/ }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'OpenRig' })).toBeVisible();
        await shot(page, `openrig-${size}-${theme}`);
        await nav.getByRole('link', { name: /^Agents/ }).click();
        await page.getByRole('link', { name: copy.nav.settings }).click();
        await expect(page.getByRole('heading', { level: 1, name: copy.nav.settings })).toBeVisible();
        await expect(nav).toHaveCount(phone ? 0 : 1);
        await shot(page, `reglages-${size}-${theme}`);
      });
    });
  }
}
