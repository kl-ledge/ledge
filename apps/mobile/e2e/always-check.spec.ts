// « Toujours » on a low request: the PC wants the device's check for it, since it gives rights beyond that request. In the full request
// and in the chat, on a phone and a tablet on its side, light and dark; then on a device that protects nothing yet. Chromium's virtual
// authenticator stands for Face ID. SHOTS=<dir> saves a capture of each. Every name here is invented.
import { devices, expect, test, type Page } from '@playwright/test';
import type { PhoneClientMessage, PhoneSession } from '@ledge/protocol';
import { copy } from '../src/copy';
import { createDeviceCheck } from '../test/fakePc';
import { startHarness, type Harness } from './harness';

test.skip(({ browserName }) => browserName !== 'chromium', 'The virtual authenticator is a Chromium DevTools feature');
const T = new Date(Date.now() - 180_000).toISOString();
const base = { tool: 'claude' as const, project: 'boutique', helpers: [], startedAt: T, lastActivityAt: T, unread: false, state: 'waiting_permission' as const };
const all: PhoneSession[] = [
  { ...base, id: 'bo', name: 'Bo', title: 'Bo', pending: { key: 'k-bo', kind: 'permission', tool: 'Bash', text: 'ls src/panier', source: 'hook', risk: 'low', riskReason: 'read_only_command' } },
  { ...base, id: 'ada', name: 'Ada', title: 'Ada', pending: { key: 'k-ada', kind: 'diff', tool: 'Edit', text: 'src/panier.ts', source: 'hook', risk: 'low', riskReason: 'edit_inside_folder' } }
];
let h: Harness;
test.beforeEach(async () => { h = await startHarness(); h.daemon.device = createDeviceCheck(h.url); h.daemon.sessions = all; });
test.afterEach(async () => { await h?.close(); });
const decides = () => h.pc.received.map(t => JSON.parse(t) as PhoneClientMessage).filter((m): m is Extract<PhoneClientMessage, { type: 'session.decide' }> => m.type === 'session.decide');
const go = (page: Page, hash: string) => page.evaluate(x => { location.hash = x; }, hash);
async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${process.env.SHOTS}/toujours-${name}.png` });
}
async function pair(page: Page, theme: string, protect: boolean) {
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
  await expect(page.getByRole('button', { name: copy.enroll.go })).toBeVisible();
  if (protect) { await page.getByRole('button', { name: copy.enroll.go }).click(); await expect(page.getByText(copy.enroll.done)).toBeVisible(); }
  await page.getByRole('link', { name: protect ? copy.compare.seePending : copy.enroll.later }).click();
}

for (const theme of ['light', 'dark'] as const) for (const [size, width, height] of [['phone', 390, 844], ['side', 1180, 820]] as const) {
  test.describe(`${size}, ${theme}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, userAgent: devices['Pixel 7'].userAgent });
    const always = (page: Page) => page.getByRole('button', { name: /^Toujours/ });
    test('the device is asked before « Toujours » goes', async ({ page }) => {
      await pair(page, theme, true);
      await go(page, '#/thread/bo');
      await expect(always(page)).toBeEnabled();
      await expect(page.getByText(copy.confirm.note)).toBeVisible();
      await shot(page, `chat-${size}-${theme}`);
      await always(page).click();
      await expect.poll(() => decides().length).toBe(1);
      await go(page, '#/request/ada/k-ada');
      await expect(always(page)).toBeEnabled();
      await shot(page, `demande-${size}-${theme}`);
      await always(page).click();
      await expect.poll(() => decides().length).toBe(2);
      for (const d of decides()) expect(d).toMatchObject({ decision: 'always', assertion: { id: expect.any(String) } });
    });
    test('a device that protects nothing yet cannot send it', async ({ page }) => {
      await pair(page, theme, false);
      for (const [hash, name] of [['#/thread/bo', 'chat'], ['#/request/ada/k-ada', 'demande']] as const) {
        await go(page, hash);
        await expect(page.getByRole('link', { name: copy.enroll.link })).toBeVisible();
        await expect(always(page)).toBeDisabled();
        await shot(page, `${name}-sans-protection-${size}-${theme}`);
      }
    });
  });
}
