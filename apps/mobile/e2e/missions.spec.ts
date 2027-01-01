// « OpenRig » (rework of 2027-01-01): the missions' board, a mission, its questions signed with the passkey, its agents, the teams; on a
// phone, a tablet upright and on its side, light and dark. SHOTS=<dir> saves a capture of each screen. Everything here is invented.
import { expect, test, type Page } from '@playwright/test';
import type { HumanAsk, PhoneSession } from '@ledge/protocol';
import { copy } from '../src/copy';
import { createDeviceCheck } from '../test/fakePc';
import { fakeWork, WORK_SESSIONS } from '../test/fakeWork';
import { ledgeGraph, openrig } from '../test/model/openrig-fixtures';
import { startHarness, type Harness } from './harness';

test.skip(({ browserName }) => browserName !== 'chromium', 'The virtual authenticator is a Chromium DevTools feature');

let h: Harness;
test.beforeEach(async () => { h = await startHarness(); });
test.afterEach(async () => { await h?.close(); });

const M = copy.missions;
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const PAY: HumanAsk = {
  id: 'ask-pay', kind: 'decision', alert: false, priority: 'routine', from: { seat: 'dev-front@boutique', rig: 'boutique', role: null }, summary: 'Deux choix pour le paiement', body: '', bodyTruncated: false,
  detail: null, evidenceRef: null, createdAt: ago(12), updatedAt: ago(12),
  questions: [
    { id: 'q1', question: 'Faut-il montrer les frais avant le choix de la carte ?', options: [{ id: 'before', label: 'Avant la carte, avec le total', recommended: true }, { id: 'after', label: 'Après la carte', recommended: false }, { id: 'both', label: 'Les deux', recommended: false }], answer: null },
    { id: 'q2', question: 'Trois ou quatre fois ?', options: [{ id: 'three', label: 'Trois fois', recommended: true }, { id: 'four', label: 'Quatre fois', recommended: false }], answer: null }
  ]
};
function furnish() {
  const d = h.daemon;
  d.work = fakeWork();
  d.work.board.cards = (d.work.board.cards as { since: string }[]).map((c, i) => ({ ...c, since: ago(12 + i * 25) }));
  d.asks = [PAY];
  d.openrig = { state: openrig(), graphs: { 'ledge-dev': ledgeGraph() }, queues: {}, permissions: {}, snapshots: {}, routing: [], goals: [] };
  d.sessions = WORK_SESSIONS.map((s, i): PhoneSession => ({ ...s, startedAt: ago(200), lastActivityAt: ago(3 + i), ...(i < 2 ? { rig: { name: 'boutique', role: i ? 'dev.review' : 'dev.front' } } : {}) }));
  d.device = createDeviceCheck(h.url);
}
async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
}
async function pair(page: Page, theme: 'dark' | 'light') {
  furnish();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true } });
  await page.addInitScript(t => { try { localStorage.setItem('ledge.theme', t); } catch { /* ignore */ } }, theme);
  await page.goto(h.url);
  await page.getByRole('link', { name: copy.login.github }).click();
  await page.getByRole('button', { name: copy.recover.code }).click();
  await h.pc.code();
  await page.getByRole('button', { name: copy.compare.same }).click();
  h.pc.ok();
  await page.getByRole('button', { name: copy.enroll.go }).click();
  await expect(page.getByText(copy.enroll.done)).toBeVisible();
  await page.getByRole('link', { name: copy.compare.seePending }).click();
}
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('main, .or-side')].every(m => m.scrollWidth <= m.clientWidth + 1));
/** The controls smaller than a finger: none, but links inside a sentence. */
const small = (page: Page) => page.evaluate(() => [...document.querySelectorAll('.or-head :is(button,label), .or-cols button, .or-card, .or-need :is(button,a), .or-tabs button, .or-body :is(button,a), .or-write :is(button,select,textarea), .or-upkeep :is(button,a)')]
  .filter(e => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && (r.height < 43.5 || r.width < 43.5); }).map(e => `${e.textContent?.slice(0, 30)} ${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`));

const SIZES = [['phone', 390, 844], ['upright', 820, 1180], ['side', 1180, 820]] as const;
for (const theme of ['light', 'dark'] as const) {
  for (const [size, width, height] of SIZES) {
    test.describe(`${size}, ${theme}`, () => {
      test.use({ viewport: { width, height }, hasTouch: true });
      test('the board, a mission answered, its agents and the teams', async ({ page }) => {
        const phone = size === 'phone';
        const snap = (name: string) => shot(page, `${name}-${size}-${theme}`);
        const sound = async () => { expect.soft(await fits(page)).toBe(true); expect.soft(await small(page)).toEqual([]); };
        await pair(page, theme);
        // The seats have left the home; the one whose reply asks something stays.
        await expect(page.getByRole('link', { name: /Ana/ })).toBeVisible();
        await expect(page.getByRole('link', { name: /Basile/ })).toHaveCount(0);

        await page.getByRole('navigation', { name: copy.nav.label }).getByRole('link', { name: /^OpenRig/ }).click();
        await expect(page.locator('[data-card="card-pay"]')).toBeVisible();
        await sound(); await snap('rigs-toi');
        if (phone) {
          for (const c of ['waiting', 'running', 'delivered'] as const) { await page.locator(`.or-cols [data-column="${c}"]`).click(); await snap(`rigs-${c}`); }
          await page.locator('.or-cols [data-column="mine"]').click();
        }

        // Two questions, each signed by the device.
        await page.locator('[data-card="card-pay"]').click();
        const need = page.locator('.or-need');
        await expect(need).toContainText('Question 1 sur 2');
        await sound(); await snap('mission-question');
        await need.getByRole('button', { name: /Avant la carte/ }).click();
        await expect(need).toContainText('Trois ou quatre fois ?');
        await need.getByRole('button', { name: /Trois fois/ }).click();
        await expect(need).toContainText(M.sent.answered);
        await snap('mission-answered');
        expect(h.daemon.asks).toEqual([]);
        await page.locator(phone ? 'a[data-back]' : `button[aria-label="${M.detail.close}"]`).click();

        if (phone) await page.locator('.or-cols [data-column="running"]').click();
        await page.locator('[data-card="card-cart"]').click();
        await expect(page.getByText(M.detail.now)).toBeVisible();
        await page.getByRole('button', { name: M.detail.report('Première version prête') }).click();
        await sound(); await snap('mission-activite');
        for (const [tab, name] of [['tasks', 'taches'], ['deliverables', 'livrables'], ['agents', 'agents']] as const) {
          await page.locator(`[data-tab="${tab}"]`).click();
          await expect(page.locator(`[data-tab="${tab}"]`)).toHaveAttribute('aria-selected', 'true');
          await sound(); await snap(`mission-${name}`);
        }

        // An agent, its session, and back to the Agents tab.
        await page.locator('#mission-panel').getByRole('link', { name: /Ana/ }).click();
        await expect(page.locator('[data-route]')).toHaveAttribute('data-route', phone ? 'thread' : 'mission');
        await snap('mission-session');
        await page.getByRole('link', { name: 'Retour à la mission', exact: true }).click();
        await expect(page.locator('[data-tab="agents"]')).toHaveAttribute('aria-selected', 'true');

        // Words that may have gone say so.
        h.daemon.work!.refuse = 'uncertain';
        await page.locator('.or-write textarea').fill('Garde le total en bas');
        await page.getByRole('button', { name: M.write.send, exact: true }).click();
        await expect(page.getByText(M.write.uncertain)).toBeVisible();
        await sound(); await snap('mission-incertain');

        await page.goto(`${page.url().split('#')[0]}#/teams`);
        await expect(page.getByRole('region', { name: 'boutique' })).toContainText('Ana');
        await page.getByRole('button', { name: /Entretien du rig ledge-dev/ }).click();
        if (phone) expect.soft(await page.getByRole('region', { name: 'ledge-dev' }).evaluate(e => e.clientWidth)).toBeGreaterThan(300);
        await sound(); await snap('equipes');

        // A rig's own page: its name whole, nothing past its edges; upright, the list gives it the whole width.
        await page.evaluate(() => { location.hash = '#/rigs/ledge-dev'; });
        const name = page.locator('h1', { hasText: 'ledge-dev' });
        await expect(name).toBeVisible();
        expect.soft(await name.evaluate(e => e.clientWidth >= e.scrollWidth && e.clientHeight >= e.scrollHeight && e.clientWidth > 40)).toBe(true);
        expect.soft(await fits(page)).toBe(true);
        expect.soft(await page.locator('main[data-tab-scroll]').last().evaluate(m => [...m.querySelectorAll('button')].filter(b => b.getBoundingClientRect().right > m.getBoundingClientRect().right + 1 || [...m.querySelectorAll('.overflow-hidden')].some(f => f.contains(b) && b.getBoundingClientRect().right > f.getBoundingClientRect().right + 1)).map(b => b.ariaLabel ?? b.textContent))).toEqual([]);
        // One line is enough for this name, and « + » stays beside the title.
        expect.soft(await name.evaluate(e => e.clientHeight)).toBeLessThan(30);
        if (size === 'side') expect.soft(await page.locator('.split-list .or-head').evaluate(e => e.clientHeight)).toBeLessThan(90);
        expect(await page.locator('.split-list').isVisible()).toBe(size === 'side');
        await snap('equipe');
        if (size !== 'side') {
          await page.locator('[data-back]').first().click();
          await expect(page.getByRole('region', { name: 'boutique' })).toBeVisible();
        } else await page.evaluate(() => { location.hash = '#/teams'; });

        await page.getByRole('button', { name: M.request.open }).click();
        await expect(page.getByRole('dialog')).toBeVisible();
        await snap('rigs-nouvelle');
        await page.getByRole('button', { name: M.request.close, exact: true }).click();

        // OpenRig stopped: what was known stays.
        await page.getByText(M.view.missions, { exact: true }).click();
        if (phone) await page.locator('.or-cols [data-column="running"]').click();
        h.daemon.work!.board = { ...h.daemon.work!.board, openrig: 'stopped', cards: [] };
        await page.reload();
        await expect(page.getByRole('button', { name: copy.rigs.stopped.start })).toBeVisible();
        await expect(page.locator('.or-card').first()).toBeVisible();
        await snap('rigs-arrete');
      });
    });
  }
}

test.describe('text at 200 %', () => {
  for (const [name, width, height] of [['petit', 320, 640], ['phone', 390, 844]] as const) {
    test.describe(name, () => {
      test.use({ viewport: { width, height }, hasTouch: true });
      test('no count loses a letter, and a question stays readable', async ({ page }) => {
        await page.addInitScript(() => { document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '200%'; }); });
        await pair(page, 'light');
        await page.goto(`${page.url().split('#')[0]}#/rigs`);
        await expect(page.locator('[data-card="card-pay"]')).toBeVisible();
        expect(await page.locator('.or-cols').evaluate(e => getComputedStyle(e).gridTemplateColumns.split(' ').length)).toBe(2);
        expect.soft(await page.locator('.or-cols button').evaluateAll(all => all.filter(b => { b.style.overflowWrap = 'normal'; const cut = b.scrollWidth > b.clientWidth; b.style.overflowWrap = ''; return cut; }).map(b => b.textContent))).toEqual([]);
        expect.soft(await fits(page)).toBe(true);
        await shot(page, `grand-rigs-${name}`);
        await page.locator('[data-card="card-pay"]').click();
        const to = page.getByLabel(M.write.recipient);
        await expect(to).toBeAttached();
        // A question waits: who the words go to is chosen once one writes.
        await page.locator('.or-write textarea').focus();
        // The list has a line to itself under « Destinataire ».
        expect(await to.evaluate(e => e.clientWidth / e.closest('form')!.clientWidth)).toBeGreaterThan(0.9);
        await shot(page, `grand-mission-${name}`);
        if (name === 'petit') expect(await page.locator('.or-mission > div').evaluate(e => getComputedStyle(e).overflowY === 'auto' && e.clientHeight > 300)).toBe(true);
        await to.scrollIntoViewIfNeeded();
        await expect(to).toBeInViewport();
        expect.soft(await fits(page)).toBe(true);
        await shot(page, `grand-ecrire-${name}`);
      });
    });
  }
});
