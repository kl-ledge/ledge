// The chat (rework of 2027-01-01): where it opens, what stays still, the three shapes of cards, on a phone, a tablet upright and on
// its side, light and dark. SHOTS=<dir> saves a capture of each state there. Every name and sentence here is invented.
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { PhoneRoutine, PhoneSession, ThreadItem } from '@ledge/protocol';
import { TEXT, wrapped } from '@ledge/ui/test/chatCards';
import { copy } from '../src/copy';
import { startHarness, type Harness } from './harness';
import { hasWebkit } from './webkit';

test.skip(({ browserName }) => browserName === 'webkit' && !hasWebkit, 'WebKit is not installed');

let h: Harness;
test.beforeEach(async () => { h = await startHarness(); });
test.afterEach(async () => { await h?.close(); });

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const at = (id: string, min: number, over: Partial<PhoneSession>): PhoneSession => ({
  id, name: id, tool: 'claude', project: 'boutique', projectId: 'boutique', title: id, state: 'idle', helpers: [], startedAt: ago(300), lastActivityAt: ago(min), unread: false, branch: 'feat/panier', ...over
});
const ask = { key: 'q1', kind: 'question', text: 'Le code promo s’applique avant ou après les frais de port ?', source: 'hook', risk: 'low', riskReason: 'question', at: ago(6), options: ['Avant les frais (Recommended)', 'Après les frais'], optionDetails: ['La remise porte sur le panier seul.', 'La remise porte aussi sur la livraison, et le total affiché change.'] } as PhoneSession['pending'];
const fleet = (): PhoneSession[] => [
  at('ada', 6, { name: 'Ada', state: 'waiting_input', pending: ask }),
  at('bo', 3, { name: 'Bo', tool: 'codex', state: 'waiting_permission', pending: { key: 'p1', kind: 'permission', text: 'pnpm --filter boutique test', tool: 'Bash', source: 'hook', risk: 'low', riskReason: 'unknown', at: ago(6) } as PhoneSession['pending'] }),
  at('cleo', 0, { name: 'Cleo', state: 'working', doing: { tool: 'Edit', label: 'src/pages/catalogue.tsx', since: ago(0) }, context: { used: 62_000, window: 100_000, at: ago(1) }, model: 'claude-opus-5-5' }),
  at('eve', 20, { name: 'Eve' }),
  at('bix', 12, { name: 'Bix', tool: 'codex' })
];
const prompt = (id: string, min: number, text: string, more: object = {}): ThreadItem => ({ kind: 'prompt', id, at: ago(min), turn: 1, text, ...more });
const reply = (id: string, min: number, text: string): ThreadItem => ({ kind: 'reply', id, at: ago(min), turn: 1, text });
const tool = (id: string, name: string, label: string): ThreadItem => ({ kind: 'tool', id, at: ago(5), turn: 1, tool: name, label, status: 'success', files: [] });
const LONG = ['La relecture du panier est finie. Voici ce que j’ai trouvé, du plus gênant au plus léger.', '', ...Array.from({ length: 9 }, (_, i) => `${i + 1}. Le calcul n° ${i + 1} part d’un prix déjà arrondi : le total peut s’écarter d’un centime, et le client le voit sur sa facture.`), '', 'Je n’ai rien poussé.'].join('\n');
const REPORT = ['## Le panier est juste', '', 'La remise se calcule maintenant sur le **prix exact**, puis s’arrondit une seule fois. Le détail est dans [la fiche](https://docs.example.test/panier).', '', '- `prix.ts` ne garde plus que des centimes ;', '- les trois écrans affichent le même total ;', '- un test couvre chaque taux.', '', '```ts', 'const total = Math.round(panier.reduce((n, l) => n + l.prix * l.quantite, 0));', '```', '', ...Array.from({ length: 6 }, (_, i) => `Le point ${i + 1} a été vérifié sur un panier vide, un panier d’un article et un panier de cent lignes, avec et sans code promo.\n`), 'Je publie ?'].join('\n');
const routine: PhoneRoutine = { id: 'r1a2b3c', name: 'menu-cantine', target: { name: 'Ada', cwd: '~/boutique', tool: 'claude' }, schedule: { kind: 'recurring', times: ['07:30', '11:15', '17:45'], days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] }, catchUp: 'once', state: 'enabled', createdBy: { kind: 'user' }, createdAt: ago(900), key: 'k' };
const before = Array.from({ length: 6 }, (_, i) => [prompt(`o${i}`, 90 - i, `Regarde l’écran n° ${i + 1}.`), reply(`a${i}`, 90 - i, `L’écran n° ${i + 1} est bon.`)]).flat();

function threads() {
  h.daemon.routines = { list: [routine], prompts: {} };
  h.daemon.threads = {
    ada: [...before, prompt('p', 9, 'Corrige le calcul de la remise.'), tool('t1', 'Read', 'src/prix.ts'), tool('t2', 'Edit', 'Edit src/prix.ts'), tool('t3', 'Bash', 'pnpm test'), reply('r', 6, 'Le calcul est corrigé. Il me manque un choix avant de finir.')],
    bo: [prompt('p', 5, 'Lance les tests de la boutique.'), reply('r', 3, 'Je les lance dès que tu l’autorises.')],
    cleo: [...before, prompt('p', 9, 'Fais le point sur le panier.'), tool('t1', 'Read', 'src/prix.ts'), reply('r', 4, REPORT)],
    eve: [
      prompt('1', 60, TEXT.relief), prompt('2', 55, TEXT.seat), prompt('3', 50, TEXT.compactionByHand), prompt('4', 48, TEXT.restore), prompt('5', 45, TEXT.taskDropped), prompt('6', 40, TEXT.answered),
      prompt('7', 35, TEXT.jobsPrevious), prompt('8', 30, TEXT.unknown), prompt('9', 29, TEXT.pr),
      prompt('10', 28, wrapped(Array.from({ length: 12 }, (_, i) => `ligne ${i + 1}`).join('\n')), { typed: 'person' }), tool('11', 'Bash', `pnpm --filter boutique exec vitest run ${Array.from({ length: 9 }, (_, i) => `test/panier-${i}.test.ts`).join(' ')}`),
      reply('r', 20, 'Je reprends où Max s’est arrêté.\n\n```sh\npnpm test\n```')
    ],
    bix: [
      prompt('1', 60, TEXT.routineOn), prompt('2', 58, TEXT.routineRun), prompt('3', 55, TEXT.message.replaceAll('Bix', 'Ada')), { kind: 'sent', id: '4', at: ago(54), turn: 1, to: 'Ada', text: 'Je relis `feat/contact` ce soir.', status: 'delivered' },
      prompt('5', 50, TEXT.taskIn), prompt('6', 45, TEXT.taskDone), prompt('7', 44, TEXT.jobDone), prompt('8', 43, TEXT.jobDone), prompt('9', 42, TEXT.jobFailed), prompt('10', 41, '/compact', { typed: 'person' }),
      prompt('11', 40, TEXT.taskRefused), prompt('12', 39, TEXT.undelivered), prompt('13', 20, TEXT.message.replaceAll('Bix', 'Ada').replace(/\) Le formulaire[\s\S]*(?=<\/ledge-message>)/, `) ${LONG}`)), reply('14', 12, 'Bien reçu, je corrige les arrondis.')
    ]
  };
}

async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
}
async function pair(page: Page, theme: 'dark' | 'light') {
  h.daemon.sessions = fleet();
  threads();
  h.daemon.projects = [{ id: 'boutique', name: 'boutique', color: 'green' }];
  await page.addInitScript(t => { try { localStorage.setItem('ledge.theme', t); } catch { /* ignore */ } }, theme);
  await page.goto(h.url);
  await page.getByRole('link', { name: copy.login.github }).click();
  await page.getByRole('button', { name: copy.recover.code }).click();
  await h.pc.code();
  await page.getByRole('button', { name: copy.compare.same }).click();
  h.pc.ok();
  await page.getByRole('link', { name: copy.compare.seePending }).click();
  await expect(page.locator('[data-banner]')).toBeVisible();
}
const open = async (page: Page, id: string) => { await page.evaluate(i => { location.hash = `#/thread/${i}`; }, id); await expect(page.locator('main.talk [data-item]').first()).toBeVisible(); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(150); };
/** How far an item's top is under the top of the thread. */
const top = (page: Page, key: string) => page.evaluate(k => Math.round(document.querySelector(`[data-item="${k}"]`)!.getBoundingClientRect().top - document.querySelector('main.talk')!.getBoundingClientRect().top), key);
/** A finger finds it over 44 px each way, whatever its drawing. */
const reached = async (l: Locator) => {
  await l.evaluate(e => e.scrollIntoView({ block: 'center' }));
  const [wide, high] = await l.evaluate(e => {
    const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    const hit = (dx: number, dy: number) => { const t = document.elementFromPoint(x + dx, y + dy); return !!t && e.contains(t); };
    const reach = (ux: number, uy: number) => { let n = 0; while (n < 60 && hit(ux * (n + 0.5), uy * (n + 0.5))) n += 0.5; return n; };
    return [reach(-1, 0) + reach(1, 0), reach(0, -1) + reach(0, 1)];
  });
  const name = await l.textContent() ?? '';
  expect(wide, `${name}, across`).toBeGreaterThanOrEqual(43);
  expect(high, `${name}, upright`).toBeGreaterThanOrEqual(43);
};
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && (m => m.scrollWidth <= m.clientWidth)(document.querySelector('main.talk')!));

const SIZES = [['phone', 390, 844], ['upright', 820, 1180], ['side', 1180, 820]] as const;
for (const theme of ['light', 'dark'] as const) {
  for (const [size, width, height] of SIZES) {
    test.describe(`${size}, ${theme}`, () => {
      test.use({ viewport: { width, height }, hasTouch: true });
      test('the chat: where it opens, what stays still, its cards', async ({ page }) => {
        await pair(page, theme);
        const main = page.locator('main.talk');

        await open(page, 'ada');
        await expect(page.getByRole('button', { name: /Avant les frais/ })).toBeInViewport({ ratio: 1 });
        await expect(page.getByRole('button', { name: /Après les frais/ })).toBeInViewport({ ratio: 1 });
        expect(await fits(page)).toBe(true);
        await shot(page, `question-${size}-${theme}`);
        await main.evaluate(m => m.scrollTo(0, 0));
        // A tablet held upright shows the whole thread: nothing waits below.
        if (size !== 'upright') await reached(page.getByRole('button', { name: copy.sessions.requestBelow }));
        const other = page.getByRole('button', { name: copy.cards.other });
        await reached(other);
        await other.click();
        // A short window (under 501 px, a tablet would change to a phone's layout): the field stays above it from the moment it is touched.
        await page.setViewportSize({ width, height: size === 'phone' ? 480 : 560 });
        await main.evaluate(m => m.scrollTo(0, 0));
        const field = page.getByPlaceholder(copy.question.placeholder);
        await field.evaluate(e => e.focus({ preventScroll: true }));
        await expect(field).toBeInViewport({ ratio: 1 });
        await page.setViewportSize({ width, height: size === 'phone' ? 420 : 510 });
        await expect(field).toBeInViewport({ ratio: 1 });
        // Under 501 px a tablet goes to one pane: what was typed stays, and so does the focus.
        await field.fill('Avant, sauf soldes');
        await page.setViewportSize({ width, height: 440 });
        await expect(field).toHaveValue('Avant, sauf soldes');
        await expect(field).toBeFocused();
        await expect(field).toBeInViewport({ ratio: 1 });
        await page.setViewportSize({ width, height });
        await expect(page.locator('.split')).toHaveCount(size === 'phone' ? 0 : 1);
        await expect(field).toHaveValue('Avant, sauf soldes');
        await reached(field);
        await open(page, 'bo');
        await shot(page, `permission-${size}-${theme}`);

        // A long report opens on its first line, and stays there while the agent goes on.
        await open(page, 'cleo');
        const start = await top(page, 'r');
        if (size === 'phone') expect(start).toBe(16);
        await shot(page, `report-${size}-${theme}`);
        for (let i = 0; i < 3; i++) await h.pc.send({ type: 'session.thread.item', id: 'cleo', item: i === 1 ? reply(`n${i}`, 0, LONG) : tool(`n${i}`, 'Read', `src/${i}.ts`) });
        await expect(page.locator('[data-item="n1"]')).toBeAttached();
        expect(await top(page, 'r')).toBe(start);
        await main.evaluate(m => m.scrollTo(0, m.scrollHeight));
        await shot(page, `live-${size}-${theme}`);

        // The long message from another agent: 8 lines, the rest in place, and back to its start once folded.
        await open(page, 'bix');
        const long = page.locator('[data-item="13"]');
        const more = long.getByRole('button', { name: copy.chat.more });
        await long.scrollIntoViewIfNeeded();
        const text = long.locator('.long-text');
        expect(await text.evaluate(e => Math.round(e.clientHeight / parseFloat(getComputedStyle(e).lineHeight)))).toBe(8);
        // Cut right after a sentence, it ends on the ellipsis alone: the full stop before it is not drawn.
        const ends = await text.evaluate(e => [...e.querySelectorAll('.long-end[data-last]')].map(m => Math.round(m.getBoundingClientRect().width)));
        expect(ends).toEqual(size === 'phone' ? [0] : ends.map(() => 0));
        await shot(page, `long-folded-${size}-${theme}`);
        const was = await top(page, '13');
        await more.click();
        // A moment later, once every height is known.
        await page.waitForTimeout(200);
        expect(await top(page, '13')).toBe(was);
        await shot(page, `long-open-${size}-${theme}`);
        await long.getByRole('button', { name: copy.chat.less }).scrollIntoViewIfNeeded();
        await long.getByRole('button', { name: copy.chat.less }).click();
        await expect(more).toBeInViewport();
        await expect(text).toBeInViewport();

        await main.evaluate(m => m.scrollTo(0, 0));
        expect(await fits(page)).toBe(true);
        await shot(page, `cards-${size}-${theme}`);
        await main.evaluate(m => m.scrollTo(0, 620));
        await shot(page, `cards-2-${size}-${theme}`);
        await open(page, 'eve');
        await main.evaluate(m => m.scrollTo(0, 0));
        await shot(page, `cards-3-${size}-${theme}`);
        await reached(page.getByRole('button', { name: copy.thread.pasted.showAll }));
        await reached(page.getByRole('button', { name: copy.ui.copyCode }));
        // A long command, once asked for, is read whole.
        await page.getByRole('button', { name: copy.chat.actions(1) }).click();
        const ran = page.locator('.acts-list > li');
        await expect(ran).toContainText('panier-8.test.ts');
        expect(await ran.evaluate(e => e.scrollWidth <= e.clientWidth)).toBe(true);
        await ran.scrollIntoViewIfNeeded();
        await shot(page, `actions-${size}-${theme}`);
        await open(page, 'bix');
        await page.getByRole('button', { name: copy.sessions.moreOf('Bix') }).click();
        await shot(page, `more-${size}-${theme}`);
        await page.keyboard.press('Escape');
        await main.evaluate(m => m.scrollTo(0, 0));
        await page.getByRole('article', { name: /menu-cantine/ }).click();
        await expect(page.locator('[data-route]').first()).toHaveAttribute('data-route', /routine/);
      });
    });
  }
}

for (const [size, width, scale] of [['small', 320, 100], ['phone', 390, 100], ['large-text', 390, 200], ['upright', 820, 100]] as const) {
  test.describe(`the message field, ${size}`, () => {
    test.use({ viewport: { width, height: 844 }, hasTouch: true });
    test('says the model and what is left of the context; the send button stays on the right without them', async ({ page }) => {
      await pair(page, size === 'phone' ? 'light' : 'dark');
      await h.pc.send({ type: 'session.updated', session: at('cleo', 0, { name: 'Cleo', effort: 'high', model: 'claude-opus-5-5', context: { used: 620_000, window: 1_000_000, at: ago(1) } }) });
      await page.evaluate(s => { document.documentElement.style.fontSize = `${s}%`; }, scale);
      await open(page, 'cleo');
      const box = page.locator('.mf-box'), send = box.locator('button').last(), context = box.locator('[data-context]');
      const right = () => box.evaluate(b => Math.round(b.getBoundingClientRect().right - [...b.querySelectorAll('button')].at(-1)!.getBoundingClientRect().right));
      await expect(context).toHaveText('38 %');
      const edge = await right();
      expect(edge).toBeLessThanOrEqual(8);
      expect(await box.evaluate(b => b.scrollWidth <= b.clientWidth)).toBe(true);
      // Neither covers the other, nor the send button.
      const ends = await box.locator('.mf-bar > *').evaluateAll(all => all.map(e => e.getBoundingClientRect()).map(r => [r.left, r.right]));
      expect(ends[0]![1]!).toBeLessThanOrEqual(ends[1]![0]!);
      if (size !== 'large-text') expect(ends[1]![1]!).toBeLessThanOrEqual((await send.boundingBox())!.x);
      expect(await box.locator('.mf-bar, .mf-bar > *').evaluateAll(all => all.every(e => e.scrollWidth <= e.clientWidth))).toBe(true);
      await shot(page, `field-${size}`);
      // The frame alone shows the focus, and an iPhone does not zoom in on a text of 16 px or more.
      const field = box.locator('textarea');
      await field.focus();
      expect(await field.evaluate(e => [getComputedStyle(e).outlineStyle, parseFloat(getComputedStyle(e).fontSize) >= 16])).toEqual(['none', true]);
      // A long name gives way to the context.
      await h.pc.send({ type: 'session.updated', session: at('cleo', 0, { name: 'Cleo', tool: 'omp', effort: 'high', model: 'anthropic/claude-opus-5-5-preview', context: { used: 620_000, window: 1_000_000, at: ago(1) } }) });
      await expect(box.locator('b')).toHaveText(/^anthropic/);
      const long = await box.locator('.mf-bar > *').evaluateAll(all => all.map(e => e.getBoundingClientRect()).map(r => [r.left, r.right, r.top, r.bottom]));
      expect(long[0]![1]! <= long[1]![0]! || long[0]![3]! <= long[1]![2]!).toBe(true);
      expect(await right()).toBe(edge);
      await shot(page, `field-long-${size}`);
      await context.click();
      await expect(page.getByRole('dialog')).toContainText('620k / 1M');
      await shot(page, `field-context-${size}`);
      await page.getByRole('dialog').getByRole('button', { name: copy.chat.bar.close }).click();
      await h.pc.send({ type: 'session.updated', session: at('cleo', 0, { name: 'Cleo', effort: 'high', model: 'claude-opus-5-5', modelNext: { model: 'claude-sonnet-5-6', effort: 'medium' }, context: { used: 880_000, window: 1_000_000, at: ago(1) } }) });
      await expect(page.getByText(copy.chat.bar.near)).toBeVisible();
      await shot(page, `field-near-${size}`);
      await h.pc.send({ type: 'session.updated', session: at('cleo', 0, { name: 'Cleo' }) });
      await expect(context).toHaveCount(0);
      expect(await right()).toBe(edge);
      expect(await fits(page)).toBe(true);
    });
  });
}

test.describe('a phone whose keyboard is open', () => {
  test.use({ viewport: { width: 369, height: 800 }, hasTouch: true });
  test('the head stays, and the whole message field with its send button is above the keyboard', async ({ page }) => {
    await pair(page, 'dark');
    await open(page, 'cleo');
    const field = page.getByPlaceholder(copy.thread.composer.placeholder.idle('Cleo'));
    await field.focus();
    // What `interactive-widget=resizes-content` (index.html) makes of a keyboard on Android: a shorter page.
    await page.setViewportSize({ width: 369, height: 449 });
    await expect(page.locator('header').first()).toBeInViewport({ ratio: 1 });
    await expect(field).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.composer')).toBeInViewport({ ratio: 1 });
    await shot(page, 'keyboard-phone-dark');
  });
});
