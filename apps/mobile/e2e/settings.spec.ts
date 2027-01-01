// Réglages (rework of 2027-01-01): its list with each section's value, its pages, and the secondary screens around it, on a phone, a
// tablet upright and on its side, light and dark. SHOTS=<dir> saves a capture of each screen there. Every name here is invented.
import { expect, test, type Page } from '@playwright/test';
import { DEFAULT_DEVICE_PREFS, type PhoneRoutine, type PhoneSession } from '@ledge/protocol';
import { copy } from '../src/copy';
import { startHarness, type Harness } from './harness';
import { hasWebkit } from './webkit';

test.skip(({ browserName }) => browserName === 'webkit' && !hasWebkit, 'WebKit is not installed');

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const at = (id: string, min: number, over: Partial<PhoneSession>): PhoneSession => ({
  id, name: id, tool: 'claude', project: 'boutique', projectId: 'boutique', title: id, state: 'idle', helpers: [], startedAt: ago(300), lastActivityAt: ago(min), unread: false, ...over
});
const target = { tool: 'claude' as const, name: 'Ada', cwd: '~/boutique' };
const weekdays = ['mon', 'tue', 'wed', 'thu', 'fri'] as const;
const routine = (id: string, name: string, over: Partial<PhoneRoutine> = {}): PhoneRoutine => ({
  id, key: `k-${id}`, name, target, schedule: { kind: 'recurring', times: ['08:00'], days: [...weekdays] }, state: 'enabled', createdBy: { kind: 'user' }, catchUp: 'once', createdAt: ago(5000), ...over
});

let h: Harness;
test.beforeEach(async () => {
  h = await startHarness();
  const d = h.daemon;
  d.sessions = [
    at('ada', 2, { name: 'Ada', state: 'working' }), at('bo', 6, { name: 'Bo', tool: 'codex' }), at('fia', 1, { name: 'Fia', project: 'carnet', projectId: 'carnet' })
  ];
  d.projects = [{ id: 'boutique', name: 'boutique', color: 'green' }, { id: 'carnet', name: 'carnet', color: 'violet' }, { id: 'atlas', name: 'atlas', color: 'amber' }];
  d.projectFolders = { recents: ['/home/demo/boutique'], home: '/home/demo', listings: {}, folders: { boutique: [{ machine: 'local', path: '/home/demo/boutique' }] } };
  d.usage = [
    { harness: 'claude', status: 'ok', readAt: ago(1), windows: [{ kind: 'five_hour', pct: 31, resetsAt: ago(-95) }, { kind: 'seven_day', pct: 47, resetsAt: ago(-3 * 1440) }] },
    { harness: 'codex', status: 'ok', readAt: ago(1), windows: [{ kind: 'five_hour', pct: 12, resetsAt: ago(-40) }, { kind: 'seven_day', pct: 84, resetsAt: ago(-2 * 1440) }] }
  ];
  d.routines = { list: [routine('r1a2b3c', 'tri-du-matin'), routine('r4d5e6f', 'bilan', { state: 'paused' })], prompts: { r1a2b3c: 'Trie.', r4d5e6f: 'Résume.' } };
  d.push = 'on';
  d.launch = true;
  d.terminal = true;
  d.settings = { daemon: { settings: true, restart: true }, device: { id: 'd1', kind: 'phone', name: 'iPhone · Safari', recover: true, contextNear: 0.8, prefs: DEFAULT_DEVICE_PREFS } };
});
test.afterEach(async () => { await h?.close(); });

async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
}
const go = (page: Page, hash: string) => page.evaluate(x => { location.hash = x; }, hash);
/** Nothing runs past the screen's width, and every control of the screen is 44 px high at least. */
async function sound(page: Page, where: string) {
  const bad = await page.evaluate(() => {
    const out: string[] = [];
    if (document.documentElement.scrollWidth > innerWidth) out.push('the page is wider than the screen');
    for (const m of document.querySelectorAll('main, .tab-main')) if (m.scrollWidth > m.clientWidth) out.push('a pane is wider than its column');
    for (const el of document.querySelectorAll<HTMLElement>('main button, main a, main select, main input, main label:has(input[type=radio]), main textarea, header button, header a, footer button, .tab-main a, .tab-main button')) {
      const r = el.getBoundingClientRect();
      // xterm's own field is out of sight: the finger never aims at it.
      if (el.classList.contains('sr-only') || el.classList.contains('xterm-helper-textarea') || r.width === 0 || (el instanceof HTMLInputElement && el.type === 'radio')) continue;
      if (r.height < 43.5) out.push(`${el.tagName} « ${el.getAttribute('aria-label') ?? el.textContent} » ${Math.round(r.height)}`);
    }
    return out;
  });
  expect.soft(bad, where).toEqual([]);
}

const SIZES = [['phone', 390, 844], ['upright', 820, 1180], ['side', 1180, 820]] as const;
for (const theme of ['light', 'dark'] as const) {
  for (const [size, width, height] of SIZES) {
    test.describe(`${size}, ${theme}`, () => {
      test.use({ viewport: { width, height }, hasTouch: true });
      test('the pairing, the six sections, and the screens beside them', async ({ page }) => {
        const tag = `${size}-${theme}`;
        const phone = size === 'phone';
        const S = copy.settings;
        await page.addInitScript(t => { try { localStorage.setItem('ledge.theme', t); } catch { /* ignore */ } }, theme);
        await page.goto(h.url);
        await sound(page, 'login'); await shot(page, `login-${tag}`);
        await page.getByRole('link', { name: copy.login.github }).click();
        await page.getByRole('button', { name: copy.recover.code }).waitFor();
        await sound(page, 'choose'); await shot(page, `choose-${tag}`);
        await page.getByRole('button', { name: copy.recover.code }).click();
        await h.pc.code();
        await page.getByRole('button', { name: copy.compare.same }).waitFor();
        await sound(page, 'compare'); await shot(page, `compare-${tag}`);
        await page.getByRole('button', { name: copy.compare.same }).click();
        h.pc.ok();
        await page.getByRole('link', { name: copy.compare.seePending }).waitFor();
        await shot(page, `linked-${tag}`);
        await page.getByRole('link', { name: copy.compare.seePending }).click();

        await page.getByRole('link', { name: copy.nav.settings }).click();
        const list = page.getByRole('navigation', { name: copy.nav.settings });
        await expect(list.getByRole('link')).toHaveText([/Codex, semaine à 84 %/, /Activées/, /clair|sombre/, /2 avec des agents/, /2$/, /Connecté/]);
        await sound(page, 'list'); await shot(page, `reglages-${tag}`);

        for (const [key, title] of Object.entries(S.sections)) {
          await list.getByRole('link', { name: new RegExp(`^${title}`) }).click();
          await expect(page.getByRole('heading', { level: phone ? 1 : 2, name: title })).toBeVisible();
          if (!phone) await expect(list.locator('[aria-current]')).toHaveText(new RegExp(title));
          if (key === 'link') await page.getByRole('button', { name: S.tech }).click();
          await sound(page, key); await shot(page, `reglages-${key}-${tag}`);
          if (key === 'projects') {
            await page.getByRole('button', { name: S.projectOrder }).click();
            await sound(page, 'order'); await shot(page, `reglages-projects-order-${tag}`);
          }
          if (key === 'link') {
            await page.getByRole('button', { name: copy.connection.signOut }).click();
            await expect(page.getByRole('dialog', { name: S.leave.title })).toBeVisible();
            await shot(page, `reglages-leave-${tag}`);
            await page.keyboard.press('Escape');
            await expect(page.getByRole('dialog')).toHaveCount(0);
          }
          if (phone) await page.locator('a[data-back="connection"]').click();
        }

        await go(page, '#/new');
        await expect(page.getByRole('button', { name: copy.launch.close })).toBeVisible();
        await sound(page, 'launch'); await shot(page, `launch-${tag}`);
        await go(page, '#/terminal/ada');
        await expect(page.locator('[data-term]')).toBeVisible();
        await sound(page, 'terminal'); await shot(page, `terminal-${tag}`);

        // The relay out of reach: Réglages stays readable, its PC controls off.
        await go(page, '#/connection/projects');
        await h.stopRelay();
        await expect(page.locator('[data-strip]').first()).toBeVisible({ timeout: 20_000 });
        for (const name of [S.projects.add, S.projectOrder]) await expect(page.getByRole('button', { name })).toBeDisabled();
        await shot(page, `hors-ligne-${tag}`);
      });
    });
  }
}

/** Text at twice its size, as the browser's own setting gives it: nothing cut, covered or squeezed. */
async function large(page: Page, where: string) {
  const bad = await page.evaluate(() => {
    const out = new Set<string>();
    const say = (s: string | null) => `« ${(s ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)} »`;
    const scope = [...document.querySelectorAll('[role=dialog]')].at(-1) ?? document.body;
    if (document.documentElement.scrollWidth > innerWidth) out.add('the page is wider than the screen');
    for (const m of document.querySelectorAll('main, .tab-main')) if (m.scrollWidth > m.clientWidth) out.add('a pane is wider than its column');
    const hidden = (el: Element) => !!el.closest('.sr-only, [hidden]') || getComputedStyle(el).visibility === 'hidden';
    /** What an ancestor cuts off sideways, and past the screen's edges. */
    const cut = (el: Element, r: DOMRect) => {
      if (r.left < -1 || r.right > innerWidth + 1) return true;
      for (let p = el.parentElement; p; p = p.parentElement) {
        const o = getComputedStyle(p).overflowX;
        if (o === 'visible') continue;
        const b = p.getBoundingClientRect();
        if (r.left < b.left - 1 || r.right > b.right + 1) return true;
      }
      return false;
    };
    for (const el of scope.querySelectorAll('button, a, select, input, textarea, label')) {
      const r = el.getBoundingClientRect();
      if (!hidden(el) && r.width > 0 && cut(el, r)) out.add(`cut: ${say(el.getAttribute('aria-label') ?? el.textContent)}`);
    }
    for (const el of scope.querySelectorAll('[role=switch] > span, h1, h2')) if (!hidden(el) && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== 'visible') out.add(`shortened: ${say(el.textContent)}`);
    for (const el of scope.querySelectorAll('button .truncate')) if (el.scrollWidth > el.clientWidth + 1) out.add(`shortened: ${say(el.textContent)}`);
    for (const el of scope.querySelectorAll('[role=switch]')) {
      const [track, thumb] = [...el.children].map(x => x.getBoundingClientRect());
      if (track && thumb && (thumb.left < track.left || thumb.right > track.right || thumb.top < track.top || thumb.bottom > track.bottom || track.width < track.height)) out.add(`a switch out of shape: ${say(el.getAttribute('aria-label'))}`);
    }
    if (scope !== document.body && scope.getBoundingClientRect().top < 0) out.add('a sheet runs off the top of the screen');
    /** What it scrolls with: a text under the head or the foot is only scrolled away. */
    const pane = (el: Element) => { for (let p = el.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p; return null; };
    const texts: { el: Element; r: DOMRect; t: string; pane: Element | null }[] = [];
    const walk = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const el = n.parentElement!;
      if (!n.textContent!.trim() || hidden(el) || el.closest('select, style, script, [data-term]')) continue;
      const css = getComputedStyle(el);
      if (parseFloat(css.lineHeight) < parseFloat(css.fontSize) * 1.1) out.add(`lines on one another: ${say(n.textContent)}`);
      const range = document.createRange(); range.selectNodeContents(n);
      for (const r of range.getClientRects()) if (r.width > 1) { texts.push({ el, r, t: n.textContent!, pane: pane(el) }); if (cut(el, r) && css.textOverflow !== 'ellipsis') out.add(`cut: ${say(n.textContent)}`); }
    }
    const over = (a: DOMRect, b: DOMRect) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 3 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > Math.min(a.height, b.height) * 0.3;
    texts.forEach((a, i) => { for (const b of texts.slice(i + 1)) if (a.el !== b.el && a.pane === b.pane && over(a.r, b.r)) out.add(`${say(a.t)} over ${say(b.t)}`); });
    for (const svg of scope.querySelectorAll('svg')) { const r = svg.getBoundingClientRect(); for (const x of texts) if (r.width > 0 && !hidden(svg) && pane(svg) === x.pane && over(r, x.r)) out.add(`an icon over ${say(x.t)}`); }
    return [...out];
  });
  expect.soft(bad, where).toEqual([]);
}

test.describe('text at 200 % on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test('the pairing, Réglages and the launch stay whole', async ({ page }) => {
    // Two names that only their end tells apart.
    h.daemon.projects = [...h.daemon.projects!, { id: 'fm', name: 'application-de-facturation-mobile', color: 'blue' }, { id: 'fb', name: 'application-de-facturation-bureau', color: 'red' }];
    const S = copy.settings;
    const see = async (name: string) => { await large(page, name); await shot(page, `grand-${name}`); };
    await page.addInitScript(() => { document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '200%'; }); });
    await page.goto(h.url);
    await page.getByRole('link', { name: copy.login.github }).waitFor();
    await see('login');
    await page.getByRole('link', { name: copy.login.github }).click();
    await page.getByRole('button', { name: copy.recover.code }).waitFor();
    await see('choose');
    await page.getByRole('button', { name: copy.recover.code }).click();
    await h.pc.code();
    await page.getByRole('button', { name: copy.compare.same }).waitFor();
    await see('compare');
    await page.getByRole('button', { name: copy.compare.same }).click();
    h.pc.ok();
    await page.getByRole('link', { name: copy.compare.seePending }).waitFor();
    await see('linked');
    await page.getByRole('link', { name: copy.compare.seePending }).click();
    await go(page, '#/connection');
    await page.getByRole('navigation', { name: copy.nav.settings }).waitFor();
    await see('list');
    for (const [key, title] of Object.entries(S.sections)) {
      await go(page, key === 'routines' ? '#/routines' : `#/connection/${key}`);
      await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
      if (key === 'link') await page.getByRole('button', { name: S.tech }).click();
      await see(key);
      if (key === 'projects') {
        await page.getByRole('button', { name: S.projectOrder }).click();
        await see('order');
        await page.getByRole('button', { name: S.projectOrderDone }).click();
        await page.getByRole('button', { name: S.projects.add }).click();
        await see('new-project');
        await page.getByRole('button', { name: S.projects.browseMore }).click();
        await page.getByText(S.projects.loadingFolder).waitFor({ state: 'detached' });
        await see('browse');
        await page.keyboard.press('Escape');
        await page.keyboard.press('Escape');
        await page.getByRole('button', { name: new RegExp(`^${S.projects.editLabel('boutique')}`) }).click();
        await page.getByRole('button', { name: S.projects.folders }).click();
        await page.getByText('/home/demo/boutique').first().waitFor();
        await see('folders');
        await page.keyboard.press('Escape');
      }
      if (key === 'link') {
        await page.getByRole('button', { name: copy.connection.signOut }).click();
        await see('leave');
        await page.keyboard.press('Escape');
      }
    }
    await go(page, '#/new');
    await page.getByRole('button', { name: copy.launch.close }).waitFor();
    await see('launch');
    await page.locator('main button[aria-haspopup=dialog]').first().click();
    await see('launch-projects');
  });
});

test.describe('the keyboard of a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test('covers the page without resizing it: a sheet keeps its field and its buttons above it', async ({ page }) => {
    const S = copy.settings;
    await page.addInitScript(() => {
      const v = Object.assign(new EventTarget(), { width: 390, height: 844, offsetTop: 0, offsetLeft: 0, pageTop: 0, pageLeft: 0, scale: 1 });
      Object.defineProperty(window, 'visualViewport', { value: v, configurable: true });
      (window as unknown as { keyboard(height: number): void }).keyboard = height => { v.height = 844 - height; v.dispatchEvent(new Event('resize')); };
    });
    const keyboard = (height: number) => page.evaluate(x => (window as unknown as { keyboard(h: number): void }).keyboard(x), height);
    await page.goto(h.url);
    await page.getByRole('link', { name: copy.login.github }).click();
    await page.getByRole('button', { name: copy.recover.code }).click();
    await h.pc.code();
    await page.getByRole('button', { name: copy.compare.same }).click();
    h.pc.ok();
    await page.getByRole('link', { name: copy.compare.seePending }).click();
    const inside = async (l: ReturnType<Page['locator']>) => { const b = (await l.boundingBox())!; return b.y >= 0 && b.y + b.height <= 844 - 336; };

    await go(page, '#/connection/link');
    await page.getByRole('button', { name: copy.connection.device.renameLabel('iPhone · Safari') }).click();
    const sheet = page.getByRole('dialog');
    await sheet.getByRole('textbox').focus();
    expect(await inside(sheet.getByRole('button', { name: copy.connection.device.save }))).toBe(false);
    await keyboard(336);
    for (const l of [sheet, sheet.getByRole('textbox'), sheet.getByRole('button', { name: copy.connection.device.save })]) await expect.poll(() => inside(l)).toBe(true);
    await shot(page, 'clavier-renommer');
    await keyboard(0);
    await expect.poll(async () => { const b = (await sheet.boundingBox())!; return Math.round(b.y + b.height); }).toBe(844);
    await page.keyboard.press('Escape');

    // Taller than what is left: the field shows, and the buttons come by scrolling the sheet.
    await go(page, '#/connection/projects');
    await page.getByRole('button', { name: S.projects.add }).click();
    await sheet.getByRole('textbox').focus();
    await keyboard(336);
    for (const l of [sheet, sheet.getByRole('textbox')]) await expect.poll(() => inside(l)).toBe(true);
    await shot(page, 'clavier-nouveau-projet');
    const create = sheet.getByRole('button', { name: S.projects.create });
    await create.scrollIntoViewIfNeeded();
    expect(await inside(create)).toBe(true);
  });
});
