// A role a session proposes to change, on the phone (docs/mockups/roles/ledge-roles.html, « Téléphone »; roles spec 2026-12-31 §5.6).
// SHOTS=<dir> saves a capture of each state there; compare with the mockup.
import { devices, expect, test, type Page } from '@playwright/test';
import type { PhoneRoleProposal, PhoneSession, PhoneTask } from '@ledge/protocol';
import { copyFor } from '../src/copy';
import { createDeviceCheck } from '../test/fakePc';
import { startHarness, type Harness } from './harness';

const { defaultBrowserType: _phone, ...iPhone13 } = devices['iPhone 13'];
test.skip(({ browserName }) => browserName !== 'chromium', 'The virtual authenticator is a Chromium DevTools feature');
test.describe.configure({ mode: 'serial' });

const c = copyFor('fr');
const T = new Date(Date.now() - 5 * 60_000).toISOString();
const NOVA: PhoneSession = { id: 'nova', name: 'Relecteur-2', tool: 'claude', project: 'ledge', title: 'Relecteur-2 · ledge', state: 'idle', helpers: [], startedAt: T, lastActivityAt: T, unread: false };
const TASK: PhoneTask = {
  id: 't1', owner: 'ledge', ownerName: 'Ledge', giver: 'nova', giverName: 'Relecteur-2', title: 'Changer le rôle Relecteur ?', state: 'open', at: T, updatedAt: T,
  role: { target: { kind: 'role', role: 'relecteur' }, why: 'Tu m’as demandé deux fois un scénario d’échec et la liste de ce qui n’a pas été vérifié.' }
};
const head = '---\nlabel: Relecteur\nquand: relire un travail avant de le livrer\n---\n';
const BEFORE = ['Relis le travail des autres sans modifier leur code.', 'Classe chaque constat : bloquant, important ou mineur.', 'Cite le fichier et la ligne.', 'Vérifie toi-même au lieu de croire le compte rendu du développeur.'];
const AFTER = [...BEFORE.slice(0, 2), 'Cite le fichier et la ligne, avec un scénario d’échec concret.', BEFORE[3]!, 'Termine par ce que tu n’as pas pu vérifier.'];
const PROPOSAL: PhoneRoleProposal = { label: 'Relecteur', before: head + BEFORE.join('\n'), source: head + AFTER.join('\n'), base: 'f1', changes: [] };

let h: Harness;
test.beforeEach(async () => { h = await startHarness(); Object.assign(h.daemon, { sessions: [NOVA], taskAnswer: true, tasks: [TASK], roles: { t1: PROPOSAL } }); });
test.afterEach(async () => { await h?.close(); });

async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${process.env.SHOTS}/role-${name}.png` });
}
/** The proposal takes the height left: its foot is never pushed out of the screen. */
const footInView = async (page: Page) => expect(await page.evaluate(() => document.querySelector('.app')!.getBoundingClientRect().bottom <= innerHeight && document.documentElement.scrollHeight <= innerHeight)).toBe(true);
/** Paired with a passkey (Chromium's virtual authenticator), on the session's thread; its foot. */
async function atFoot(page: Page, theme: 'dark' | 'light', added = 2) {
  h.daemon.device = createDeviceCheck(h.url);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true } });
  await page.addInitScript(t => { try { localStorage.setItem('ledge.theme', t); localStorage.setItem('mobile.lang', 'fr'); } catch { /* ignore */ } }, theme);
  await page.goto(h.url);
  await page.getByRole('link', { name: c.login.github }).click();
  await page.getByRole('button', { name: c.recover.code }).click();
  await h.pc.code();
  await page.getByRole('button', { name: c.compare.same }).click();
  h.pc.ok();
  await page.getByRole('button', { name: c.enroll.go }).click();
  await expect(page.getByText(c.enroll.done)).toBeVisible();
  await page.getByRole('link', { name: 'Voir les agents' }).click();
  await page.getByRole('link', { name: /Relecteur-2/ }).first().click();
  const foot = page.getByRole('contentinfo', { name: c.cards.decision });
  await expect(foot.locator('[data-line="add"]')).toHaveCount(added);
  return foot;
}

for (const theme of ['dark', 'light'] as const) {
  test.describe(`on a phone, ${theme}`, () => {
    test.use(iPhone13);

    test('reads the two texts, accepts under the device\'s check, and says so', async ({ page }) => {
      const foot = await atFoot(page, theme);
      await expect(foot.locator('[data-line="del"]')).toHaveCount(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await footInView(page);
      await shot(page, `read-${theme}`);
      await foot.getByRole('button', { name: c.cards.role.yes }).click();
      await expect(page.getByText(c.cards.role.changed)).toBeVisible();
      await shot(page, `done-${theme}`);
    });

    test('writes its own version, then refuses', async ({ page }) => {
      const foot = await atFoot(page, theme);
      await foot.getByRole('button', { name: c.cards.role.edit }).click();
      await expect(foot.getByRole('textbox')).toHaveValue(AFTER.join('\n'));
      await footInView(page);
      await shot(page, `edit-${theme}`);
      await foot.getByRole('button', { name: c.cards.role.cancel }).click();
      await foot.getByRole('button', { name: c.cards.role.no }).click();
      await expect(page.getByText(c.cards.role.refused('Relecteur-2'))).toBeVisible();
      await shot(page, `refused-${theme}`);
    });

    test('a very long text scrolls, its buttons stay in view', async ({ page }) => {
      const long = Array.from({ length: 60 }, (_, i) => `Consigne ${i + 1} : ${'mot '.repeat(12)}`).join('\n');
      h.daemon.roles = { t1: { ...PROPOSAL, before: head + long, source: `${head}${long.replaceAll('Consigne', 'Règle')}\n${'x'.repeat(200)}\nFin.`, changes: ['autonomie : demander → auto (plus large)'], moved: true } };
      const foot = await atFoot(page, theme, 62);
      await expect(foot.getByRole('button', { name: c.cards.role.yes })).toBeInViewport({ ratio: 1 });
      await expect(foot.getByRole('button', { name: c.cards.role.no })).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await footInView(page);
      await shot(page, `long-${theme}`);
    });
  });
}
