// The mockups in the app, on a phone and a tablet, light and dark, in both languages: the button and the cards of a chat, the list, the
// reader with a live page, an answer that leads back to the chat. SHOTS=<dir> saves a capture of each screen there. All of it is invented.
import { deflateSync } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';
import type { PhoneSession } from '@ledge/protocol';
import { copyFor } from '../src/copy';
import { fakeWork } from '../test/fakeWork';
import { startHarness, type Harness } from './harness';
import { BOUQUET, BOUQUET_EVIDENCE, evidenceKey } from '../test/fakeMockups';
import { hasWebkit } from './webkit';

test.skip(({ browserName }) => browserName === 'webkit' && !hasWebkit, 'WebKit is not installed');

let h: Harness;
test.beforeEach(async () => { h = await startHarness(); });
test.afterEach(async () => { await h?.close(); });

/** A picture of `w` by `h`, in two colours: a head over a page. */
function png(w: number, hgt: number, head: readonly number[], body: readonly number[]): Buffer {
  const crc = (b: Buffer) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); } return ~c >>> 0; };
  const chunk = (type: string, data: Buffer) => { const t = Buffer.concat([Buffer.from(type), data]), n = Buffer.alloc(4), e = Buffer.alloc(4); n.writeUInt32BE(data.length); e.writeUInt32BE(crc(t)); return Buffer.concat([n, t, e]); };
  const size = Buffer.alloc(13); size.writeUInt32BE(w, 0); size.writeUInt32BE(hgt, 4); size.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.concat(Array.from({ length: hgt }, (_, y) => Buffer.from([0, ...Array.from({ length: w }, () => (y < hgt / 6 ? head : body)).flat()])));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', size), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}
const FILES = {
  ...BOUQUET, 'bouquet.png': png(300, 420, [58, 110, 70], [253, 246, 236]),
  'vitrine.html': '<!doctype html><html lang="fr"><head><title>Vitrine de printemps</title><meta name="viewport" content="width=device-width"></head><body style="font-family:sans-serif"><h1>Vitrine</h1></body></html>',
  'palette.png': png(360, 240, [200, 90, 70], [240, 220, 190])
};
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const ada = (over: Partial<PhoneSession> = {}): PhoneSession => ({
  id: 'ada', name: 'Ada', tool: 'claude', project: 'fleurs', title: 'Ada', state: 'idle', helpers: [], startedAt: ago(90), lastActivityAt: ago(2), unread: false,
  asks: { text: 'Laquelle gardes-tu ?' }, lastReply: { text: 'Trois pistes sont prêtes. Laquelle gardes-tu ?', at: ago(2) }, ...over
});

async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
}
const mine = ['bouquet.html', 'vitrine.html', 'palette.png'];
async function open(page: Page, o: { theme?: 'dark' | 'light'; lang?: 'fr' | 'en'; session?: PhoneSession; mockups?: false; more?: Record<string, string | Buffer>; before?: number; givers?: string[] } = {}) {
  const C = copyFor(o.lang ?? 'fr');
  h.daemon.sessions = [o.session ?? ada()];
  h.daemon.threads = { ada: [
    ...Array.from({ length: o.before ?? 0 }, (_, i) => ({ kind: 'reply' as const, id: `b${i}`, at: ago(60 - i), turn: 0, text: `Étape ${i + 1} terminée.` })),
    { kind: 'prompt', id: 'p', at: ago(20), turn: 1, text: 'Propose-moi trois pistes pour la page du bouquet.' },
    { kind: 'reply', id: 'r', at: ago(2), turn: 1, text: 'Trois pistes sont prêtes, à comparer sur ton téléphone.\n\nLaquelle gardes-tu ?' }
  ] };
  if (o.mockups !== false) h.daemon.mockups = h.fakeMockups({ ...FILES, ...o.more }, mine, o.givers);
  await page.addInitScript(([t, l]) => { try { localStorage.setItem('ledge.theme', t!); localStorage.setItem('mobile.lang', l!); } catch { /* ignore */ } }, [o.theme ?? 'light', o.lang ?? 'fr']);
  await page.goto(h.url);
  await page.getByRole('link', { name: C.login.github }).click();
  await page.getByRole('button', { name: C.recover.code }).click();
  await h.pc.code();
  await page.getByRole('button', { name: C.compare.same }).click();
  h.pc.ok();
  await page.getByRole('link', { name: C.compare.seePending }).click();
  await page.getByRole('link', { name: /Ada/ }).click();
  return C.mockups;
}
/** The mockup's own document: the frame the app made, then the one it made inside. */
const inside = (page: Page) => page.frameLocator('.mk-live iframe').frameLocator('iframe');
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.mk-over, .mk-scroll')].every(e => e.scrollWidth <= e.clientWidth));
/** Every control of the layer on top is at least 44 px high, but for the segments, drawn as the app's own. */
const small = (page: Page) => page.evaluate(() => [...document.querySelectorAll('.mk-over:not([inert]) button, .mk-over:not([inert]) textarea, .mk-button')].filter(e => e.getBoundingClientRect().height < 44).map(e => e.outerHTML.slice(0, 80)));

/** The tiles of one row start at the same height, however long their titles. */
const level = (page: Page, where: string) => page.evaluate(w => {
  const [a, b] = [...document.querySelectorAll(`${w} .mk-thumb`)].map(e => Math.round(e.getBoundingClientRect().top));
  return a === b;
}, where);

/** What holds the row of cards never slides sideways: the row alone does. */
const still = (page: Page, where: string) => page.locator(where).evaluate(e => e.scrollWidth <= e.clientWidth && document.documentElement.scrollWidth <= innerWidth);

const SIZES = [['phone', 390, 844], ['upright', 820, 1180], ['side', 1180, 820]] as const;
for (const theme of ['light', 'dark'] as const) for (const [size, width, height] of SIZES) test.describe(`${size}, ${theme}`, () => {
  test.use({ viewport: { width, height }, hasTouch: true });
  test('from the chat to the list, a live page, and back with an answer', async ({ page }) => {
    const lang = theme === 'light' ? 'fr' : 'en', name = (s: string) => `${s}-${size}-${theme}-${lang}`;
    const C = await open(page, { theme, lang });
    const cards = page.getByRole('group', { name: C.title });
    await expect(cards.getByRole('button')).toHaveCount(3);
    await expect(cards.locator('img')).toHaveCount(2);
    expect(await level(page, '.mk-strip')).toBe(true);
    expect(await still(page, 'main.talk')).toBe(true);
    await shot(page, name('chat'));
    await page.getByRole('button', { name: `${C.title}, 3` }).click();
    const list = page.getByRole('dialog', { name: C.of('Ada') });
    await expect(list.locator('.mk-tile')).toHaveCount(3);
    await expect(list.locator('img')).toHaveCount(2);
    expect(await fits(page)).toBe(true);
    expect(await small(page)).toEqual([]);
    expect(await level(page, '.mk-over')).toBe(true);
    await shot(page, name('list'));

    await list.getByRole('button', { name: /Atelier de fleurs/ }).click();
    const reader = page.getByRole('dialog', { name: /Atelier de fleurs/ });
    await expect(inside(page).getByRole('heading', { name: 'Composer un bouquet' })).toBeVisible();
    await inside(page).getByRole('button').click();
    await expect(inside(page).locator('p').first()).toHaveText('4 tiges');
    const widths = () => page.locator('.mk-live iframe').evaluate(e => [Math.round(e.getBoundingClientRect().width), (e as HTMLElement).offsetWidth]);
    expect(await widths()).toEqual(size === 'phone' ? [390, 390] : [430, 430]);
    expect(await fits(page)).toBe(true);
    expect(await small(page)).toEqual([]);
    await shot(page, name('page'));
    await reader.getByText(C.computer).click();
    expect(await widths()).toEqual([Math.min(width, 1180), 1180]);
    // The same page, still with what was done in it.
    await expect(inside(page).locator('p').first()).toHaveText('4 tiges');
    await shot(page, name('computer'));

    await page.goBack();
    await expect(reader).toBeHidden();
    await list.getByRole('button', { name: /palette/ }).click();
    await expect(page.getByRole('img', { name: 'palette' })).toBeVisible();
    await shot(page, name('picture'));
    await page.getByLabel(C.reply('Ada')).fill('La première');
    await page.getByRole('dialog', { name: 'palette' }).getByRole('button', { name: C.send }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('main').getByText('La première')).toBeInViewport();
    await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/thread/ada');
  });
});

test.describe('a long chat', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test('the cards that come once it is open are in sight, under the last words', async ({ page }) => {
    const C = await open(page, { before: 30 });
    const cards = page.getByRole('group', { name: C.title });
    await expect(cards.locator('img')).toHaveCount(2);
    await expect(cards.locator('.mk-thumb').first()).toBeInViewport({ ratio: 1 });
    await expect(page.getByText('Trois pistes sont prêtes, à comparer')).toBeInViewport();
    // Read further up, then answered from a mockup: back in the chat, the answer is in sight.
    await page.getByRole('main').evaluate(e => { e.scrollTop = 0; });
    await expect(cards).not.toBeInViewport();
    await page.getByRole('button', { name: `${C.title}, 3` }).click();
    await page.getByRole('dialog').getByRole('button', { name: /palette/ }).click();
    await page.getByLabel(C.reply('Ada')).fill('La palette');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('main').getByText('La palette')).toBeInViewport();
  });
});

for (const [size, width, height] of SIZES) test.describe(`a mission, ${size}`, () => {
  test.use({ viewport: { width, height }, hasTouch: true });
  test('its question shows the mockup it is about, and its results show it once', async ({ page }) => {
    const seat = 'dev-front@boutique', key = evidenceKey(BOUQUET_EVIDENCE), dark = size === 'upright';
    const work = fakeWork();
    h.daemon.work = work;
    (work.board.cards as { id: string; mockups?: number }[]).find(c => c.id === 'card-pay')!.mockups = 1;
    work.missions['card-pay']!.proofs = [{ kind: 'evidence', label: 'Bouquet', ref: 'bouquet.html', evidenceKey: key }, { kind: 'evidence', label: 'Notes de lecture', ref: 'docs/notes.md' }];
    h.daemon.asks = [{
      id: 'ask-pay', kind: 'decision', alert: false, priority: 'routine', from: { seat, rig: 'boutique', role: null }, summary: 'Quelle page garder ?', body: '', bodyTruncated: false, detail: null, evidenceRef: 'bouquet.html', evidenceKey: key,
      createdAt: ago(9), updatedAt: ago(9), questions: [{ id: 'q1', question: 'On garde cette page de commande ?', options: [{ id: 'yes', label: 'Oui, telle quelle', recommended: true }, { id: 'no', label: 'Non, à reprendre', recommended: false }], answer: null }]
    }];
    const C = await open(page, { theme: dark ? 'dark' : 'light', lang: dark ? 'en' : 'fr', givers: ['relecture@boutique', seat] });
    await page.evaluate(() => { location.hash = '#/mission/card-pay'; });
    const need = page.locator('.or-need'), mine = need.getByRole('group', { name: C.title });
    await expect(mine.getByRole('button')).toHaveCount(1);
    await expect(mine.locator('img')).toHaveCount(1);
    expect(await fits(page)).toBe(true);
    expect(await still(page, '.or-need')).toBe(true);
    await shot(page, `mission-question-${size}`);
    await mine.getByRole('button').click();
    await expect(inside(page).getByRole('heading', { name: 'Composer un bouquet' })).toBeVisible();
    await shot(page, `mission-page-${size}`);
    await page.getByRole('button', { name: C.toMission }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(need).toBeVisible();
    await page.evaluate(() => { location.hash = '#/ask/ask-pay'; });
    await expect(page.getByRole('article').getByRole('group', { name: C.title }).locator('img')).toHaveCount(1);
    expect(await still(page, 'article[data-card]')).toBe(true);
    await shot(page, `question-alone-${size}`);
    await page.evaluate(() => { location.hash = '#/mission/card-pay'; });
    await page.locator('[data-tab="deliverables"]').click();
    await expect(page.locator('[data-tab="deliverables"]')).toContainText('2');
    const panel = page.locator('#mission-panel');
    await expect(panel.locator('.mk-tile')).toHaveCount(1);
    await expect(panel).toContainText('Notes de lecture');
    await expect(panel.locator('li')).toHaveCount(2);
    expect(await fits(page)).toBe(true);
    await shot(page, `mission-results-${size}`);
  });
});

test.describe('the way back', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const at = (page: Page) => page.evaluate(() => location.hash);
  const chat = (page: Page) => page.getByRole('main').getByText('Trois pistes sont prêtes', { exact: false });
  /** The list, then its first page over it. */
  const reading = async (page: Page, C: Awaited<ReturnType<typeof open>>, title = /Atelier de fleurs/) => {
    await page.getByRole('button', { name: `${C.title}, 3` }).click();
    await page.getByRole('dialog').getByRole('button', { name: title }).click();
    await expect(inside(page).getByRole('heading').first()).toBeVisible();
  };
  const close = async (page: Page, C: Awaited<ReturnType<typeof open>>) => {
    const t = Date.now();
    await page.locator('.mk-over:not([inert])').getByRole('button', { name: C.close }).click();
    return () => Date.now() - t;
  };

  test('the anchors followed in a page leave nothing between the reader and the chat', async ({ page }) => {
    const C = await open(page), home = '#/sessions';
    await reading(page, C);
    const steps = await page.evaluate(() => history.length);
    for (let i = 0; i < 3; i++) await inside(page).getByRole('link', { name: 'Livraison' }).evaluate(e => (e as HTMLElement).click());
    await expect(inside(page).getByRole('heading', { name: 'Livraison samedi' })).toBeInViewport();
    expect(await page.evaluate(() => history.length)).toBe(steps);
    await page.goBack();
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await page.goBack();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(chat(page)).toBeVisible();
    await page.goBack();
    await expect.poll(() => at(page)).toBe(home);
  });

  test('a page reloaded under the reader goes back from the chat at once, by the phone or by the app', async ({ page }) => {
    const C = await open(page);
    for (const by of ['phone', 'app'] as const) {
      await reading(page, C);
      await page.reload();
      await expect(chat(page)).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      if (by === 'phone') await page.goBack(); else await page.getByRole('link', { name: copyFor('fr').thread.back }).click();
      await expect.poll(() => at(page)).toBe('#/sessions');
      await page.getByRole('link', { name: /Ada/ }).click();
    }
  });

  for (const [how, n] of [['a few', 3], ['more steps than a browser keeps', 60]] as const) test(`a page that adds steps of its own, ${how}: × and « Retour » work at the first tap`, async ({ page }) => {
    const C = await open(page, { more: { 'vitrine.html': `<title>Vitrine de printemps</title><h1>Vitrine</h1><script>for (let i = 0; i < ${n}; i++) setTimeout(() => { location.hash = 's' + i; document.title = i; }, i * 20)</script>` } });
    const before = await page.evaluate(() => history.length);
    await reading(page, C, /Vitrine/);
    await expect.poll(() => page.evaluate(() => history.length)).toBeGreaterThan(Math.min(48, before + 2 + n - 1));
    await page.waitForTimeout(n * 25);
    const reader = await close(page, C);
    await expect(page.getByRole('dialog')).toHaveCount(1);
    expect(reader()).toBeLessThan(500);
    await close(page, C);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    // Opened and closed once more from there, then out.
    await page.waitForTimeout(700);
    await page.getByRole('button', { name: `${C.title}, 3` }).click();
    await close(page, C);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('link', { name: copyFor('fr').thread.back }).click();
    await expect.poll(() => at(page)).toBe('#/sessions');
    await expect(page.getByRole('link', { name: /Ada/ })).toBeVisible();
  });
});

test.describe('beside the map', () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true });
  test('a chat holds its row of cards, and an answer from a mockup leaves the map where it is', async ({ page }) => {
    const C = await open(page);
    await page.evaluate(() => { location.hash = '#/atelier/ada'; });
    const side = page.locator('.map-side');
    await expect(side.getByRole('group', { name: C.title }).locator('img')).toHaveCount(2);
    expect(await still(page, '.map-side main.talk')).toBe(true);
    await shot(page, 'beside-the-map');
    await side.getByRole('button', { name: /palette/ }).click();
    await page.getByLabel(C.reply('Ada')).fill('La palette');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(side.getByRole('main').getByText('La palette')).toBeInViewport();
    expect(await page.evaluate(() => location.hash)).toBe('#/atelier/ada');
  });
});

test.describe('large text', () => {
  for (const [turned, width, height, lines] of [['upright', 390, 844, 2], ['on its side', 844, 390, 1]] as const) test(`the reader's title takes ${lines} line(s) at 200 %, ${turned}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const C = await open(page);
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
    await page.getByRole('button', { name: `${C.title}, 3` }).click();
    await page.getByRole('dialog').getByRole('button', { name: /Atelier de fleurs/ }).click();
    const title = page.locator('.mk-over:not([inert]) .mk-head b'), rows = () => title.evaluate(e => Math.round(e.clientHeight / parseFloat(getComputedStyle(e).lineHeight)));
    expect(await rows()).toBe(lines);
    // Whole on a phone held upright, where it has the width to itself.
    if (lines === 2) expect(await title.evaluate(e => e.scrollHeight <= e.clientHeight)).toBe(true);
    expect(await fits(page)).toBe(true);
    await shot(page, `large-text-${width}`);
  });
});

test.describe('what stops a mockup', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test('too heavy, gone, cut by the link and back', async ({ page }) => {
    const C = await open(page, { more: { 'vitrine.html': `<title>Vitrine de printemps</title>${'x'.repeat(9 * 1024 * 1024)}` } });
    const cards = page.getByRole('group', { name: C.title });
    await cards.getByRole('button', { name: /Vitrine/ }).click();
    await expect(page.getByRole('alert')).toContainText(C.failed.tooLarge.title);
    await shot(page, 'too-large');
    await page.getByRole('button', { name: C.close }).click();
    h.daemon.mockups!.remove('palette.png');
    await cards.getByRole('button', { name: /palette/ }).click();
    await expect(page.getByRole('alert')).toContainText(C.failed.gone.title);
    await shot(page, 'gone');
    await page.getByRole('button', { name: C.close }).click();
    h.daemon.mockups!.pause = true;
    await cards.getByRole('button', { name: /Atelier/ }).click();
    await expect(page.getByRole('progressbar')).toBeVisible();
    await shot(page, 'coming');
    await h.pc.disconnect();
    h.daemon.mockups!.gone();
    await expect(page.getByRole('alert')).toContainText(C.failed.offline.title);
    await shot(page, 'offline');
    h.daemon.mockups!.pause = false;
    await h.pc.reconnect();
    await expect(inside(page).getByRole('heading', { name: 'Composer un bouquet' })).toBeVisible({ timeout: 20_000 });
  });

  test('an older PC offers no mockup', async ({ page }) => {
    const C = await open(page, { mockups: false });
    await expect(page.getByText('Trois pistes sont prêtes', { exact: false }).last()).toBeVisible();
    await expect(page.getByRole('button', { name: new RegExp(C.title) })).toHaveCount(0);
    expect(h.daemon.sessions).toHaveLength(1);
  });
});
