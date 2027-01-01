// The Atelier (rework of 2027-01-01): the agents on their map, the links between them, a chat and an exchange opened from it, on a phone, a
// tablet upright and on its side, light and dark, with 1, 7 and 20 agents. SHOTS=<dir> saves a capture of each screen there. Every name
// and sentence here is invented.
import { expect, test, type Page } from '@playwright/test';
import type { PhonePairLink, PhoneProject, PhoneSession } from '@ledge/protocol';
import { copy } from '../src/copy';
import { fakeWork } from '../test/fakeWork';
import { startHarness, type Harness } from './harness';
import { hasWebkit } from './webkit';

test.skip(({ browserName }) => browserName === 'webkit' && !hasWebkit, 'WebKit is not installed');

let h: Harness;
test.beforeEach(async () => { h = await startHarness(); });
test.afterEach(async () => { await h?.close(); });

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const PROJECTS: PhoneProject[] = [{ id: 'boutique', name: 'boutique', color: 'green' }, { id: 'carnet', name: 'carnet', color: 'violet' }, { id: 'meteo', name: 'meteo', color: 'blue' }];
// Agents are named by their role: many start alike, and only the end tells them apart.
const NAMES = ['Ada', 'Bo', 'Cleo', 'Constructeur-Daemon', 'Constructeur-Atelier', 'Constructeur-Socle', 'Relecteur-Daemon', 'Hana', 'Relecteur-Atelier', 'Constructeur-du-panier', 'Kim', 'Coordination-de-la-boutique-Panier', 'Mona', 'Administrationgenerale', 'Relecture-des-textes', 'Pia', 'Quentin', 'Rosa', 'Sam', 'Tess'];
const TOOLS = ['claude', 'codex', 'cursor', 'claude', 'omp'] as const;
const DOING = [{ tool: 'Edit', label: 'src/pages/catalogue-des-produits.tsx' }, { tool: 'Bash', label: 'pnpm test' }, { tool: 'Read', label: 'src/panier.ts' }];
/** `n` agents: seven in the first project at most, unless they are all in it. */
function fleet(n: number, alone = false): PhoneSession[] {
  return NAMES.slice(0, n).map((name, i): PhoneSession => {
    const project = alone || i < 7 ? 'boutique' : i < 14 ? 'carnet' : 'meteo';
    const base: PhoneSession = { id: `s${String(i).padStart(2, '0')}`, name, tool: TOOLS[i % TOOLS.length]!, project, projectId: project, title: name, state: 'idle', helpers: [], startedAt: ago(300 - i), lastActivityAt: ago(i), unread: false };
    switch (i % 5) {
      case 0: return { ...base, state: 'working', doing: { ...DOING[i % 3]!, since: ago(1) }, lastReply: { text: 'Je reprends la page du catalogue, puis je vérifie les prix barrés.', at: ago(2) } };
      case 1: return { ...base, asks: { text: 'Je publie la page telle quelle ?' }, lastReply: { text: 'La page est prête. Je publie la page telle quelle ?', at: ago(4) } };
      case 2: return { ...base, state: 'working', doing: { ...DOING[2]!, since: ago(1) }, helpers: [{ id: `h${i}`, kind: 'Explore', task: 'lit', state: 'working' }] };
      case 3: return { ...base, state: 'waiting_permission', pending: { key: `p${i}`, kind: 'permission', text: 'pnpm test', tool: 'Bash', source: 'hook', risk: 'low', riskReason: 'read_only_command' } };
      default: return base;
    }
  });
}
const link = (a: number, b: number, n: number, open = 0): PhonePairLink => ({ a: `s${String(a).padStart(2, '0')}`, b: `s${String(b).padStart(2, '0')}`, n, at: ago(a + b), open });
/** The first agent of each project talks with most of its own, two of them talk apart, and two pairs cross the projects. */
const LINKS = [link(0, 1, 12, 1), link(0, 2, 3), link(0, 3, 5, 2), link(0, 4, 1), link(0, 5, 7), link(3, 6, 2), link(7, 8, 4), link(7, 9, 21, 1), link(7, 10, 2), link(10, 12, 0, 1), link(14, 15, 6), link(14, 18, 3, 1), link(2, 9, 4), link(0, 14, 1, 1)];

async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
}
async function open(page: Page, theme: 'dark' | 'light', sessions: PhoneSession[], links: PhonePairLink[] = LINKS) {
  const ids = new Set(sessions.map(s => s.id)), work = fakeWork();
  work.pairs.links = links.filter(l => ids.has(l.a) && ids.has(l.b));
  const as = (x: string) => (x === 'w1' ? 's00' : 's01'), named = (x: string) => (x === 'Ana' ? 'Ada' : 'Bo'), d = work.details['w1|w2']!;
  const moved = (iso: string) => new Date(Date.now() - (Date.parse('2026-10-20T08:00:00.000Z') - Date.parse(iso))).toISOString();
  work.details = { 's00|s01': {
    messages: [...d.messages, { id: 'long', from: 'w1', to: 'w2', at: '2026-10-20T07:20:00.000Z', summary: 'Ce qui change dans le panier', text: 'Le panier garde son total en bas de l’écran. Les vignettes passent sur deux colonnes, et le code promo se replie quand il est vide. Reste à vérifier les prix barrés sur les petits écrans, puis la traduction des deux boutons, qui dépasse encore en allemand.' }]
      .map(m => ({ ...m, from: as(m.from), to: as(m.to), at: moved(m.at) })),
    tasks: [...d.tasks, { ...d.tasks[1]!, id: 't-old', title: 'Comparer les deux versions du bouton de paiement', state: 'refused' as const, result: 'Déjà fait la semaine dernière.' }]
      .map(t => ({ ...t, giver: as(t.giver), owner: as(t.owner), giverName: named(t.giverName), ownerName: named(t.ownerName), at: moved(t.at), updatedAt: moved(t.updatedAt), log: t.log.map(e => ({ ...e, at: moved(e.at), by: named(e.by) })) }))
  } };
  Object.assign(h.daemon, { sessions, projects: PROJECTS, work });
  await page.addInitScript(t => { try { localStorage.setItem('ledge.theme', t); } catch { /* ignore */ } }, theme);
  await page.goto(h.url);
  await page.getByRole('link', { name: copy.login.github }).click();
  await page.getByRole('button', { name: copy.recover.code }).click();
  await h.pc.code();
  await page.getByRole('button', { name: copy.compare.same }).click();
  h.pc.ok();
  await page.getByRole('link', { name: copy.compare.seePending }).click();
  await page.getByRole('navigation', { name: copy.nav.label }).getByRole('link', { name: copy.nav.atelier }).click();
  await expect(page.getByRole('heading', { level: 1, name: copy.pairs.title })).toBeVisible();
  await expect(page.locator('.map-node')).toHaveCount(sessions.length);
}

/** What overlaps or is too small on the map, as the browser drew it: nothing, in words otherwise. */
const faults = (page: Page) => page.evaluate(() => {
  const out: string[] = [];
  const rect = (e: Element) => e.getBoundingClientRect();
  const meet = (p: DOMRect, q: DOMRect) => p.left < q.right - 1 && q.left < p.right - 1 && p.top < q.bottom - 1 && q.top < p.bottom - 1;
  const words = (e: Element) => e.textContent ?? '';
  const texts = [...document.querySelectorAll('.map-node .map-name, .map-node .map-state, .map-node .map-badge, .map-node .avatar')];
  const chips = [...document.querySelectorAll('.map-chip')];
  texts.forEach((t, i) => { for (const u of texts.slice(i + 1)) if (t.closest('.map-node') !== u.closest('.map-node') && meet(rect(t), rect(u))) out.push(`${words(t)} sur ${words(u)}`); });
  chips.forEach((c, i) => { for (const u of [...texts, ...chips.slice(i + 1)]) if (meet(rect(c), rect(u))) out.push(`lien ${c.getAttribute('data-pair')} sur ${words(u)}`); });
  const zones = [...document.querySelectorAll('.map-zone')];
  zones.forEach((z, i) => { for (const u of zones.slice(i + 1)) if (meet(rect(z), rect(u))) out.push('deux projets se touchent'); });
  for (const t of [...texts, ...chips]) { const r = rect(t), z = rect(t.closest('.map-zone')!); if (r.left < z.left || r.right > z.right || r.bottom > z.bottom) out.push(`${words(t)} sort de son projet`); }
  for (const b of document.querySelectorAll('.map-page button, .map-page a, [role=dialog] button, [role=dialog] a, [role=dialog] label, .map-page label')) { const r = rect(b); /* A label read, not seen. */ if (r.width <= 1) continue; if (r.width < 44 || r.height < 44) out.push(`${b.getAttribute('aria-label') ?? words(b)} : ${Math.round(r.width)} × ${Math.round(r.height)}`); }
  // Each round has its tool's logo inside it, and a count stands beside its icon, not on it.
  for (const a of document.querySelectorAll('.map-node .avatar')) { const g = a.querySelector('svg, img'), q = g && rect(g), p = rect(a); if (!q || q.width < 16 || q.width > p.width || q.left < p.left || q.right > p.right) out.push(`${words(a.closest('.map-node')!)} : logo`); }
  for (const c of document.querySelectorAll('.map-count')) if (rect(c).width < rect(c.querySelector('svg')!).width + 6) out.push(`${words(c)} sur son icône`);
  // The end of a name is there whole, whatever its start lost.
  for (const n of document.querySelectorAll('.map-name')) { const end = [...n.querySelectorAll('[data-cut]')].at(-1); if (end && rect(end).right > rect(n).right + 1) out.push(`${words(n)} : fin coupée`); }
  // Only a name too long for two lines loses letters, before its end.
  for (const b of document.querySelectorAll('.map-name b')) if (words(b.closest('.map-name')!).length < 26 && !b.querySelector('[data-cut]') && b.scrollWidth > b.clientWidth + 1) out.push(`${words(b)} : coupé`);
  for (const n of document.querySelectorAll('.map-node > a')) if (rect(n.lastElementChild!).bottom > rect(n).bottom + 1) out.push(`${words(n)} dépasse de sa place`);
  const board = document.querySelector('.map-board')!;
  if (board.scrollWidth > board.clientWidth || document.documentElement.scrollWidth > innerWidth) out.push('la carte dépasse en largeur');
  return out;
});
const scrollOf = (page: Page) => page.locator('.map-board').evaluate(b => b.scrollTop);

const SIZES = [['phone', 390, 844], ['upright', 820, 1180], ['side', 1180, 820]] as const;
for (const theme of ['light', 'dark'] as const) for (const [size, width, height] of SIZES) {
  const phone = size === 'phone';
  test.describe(`${size}, ${theme}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true });

    test('twenty agents, a chat and back, an exchange and a task', async ({ page }) => {
      await open(page, theme, fleet(20));
      await expect.poll(() => faults(page)).toEqual([]);
      await shot(page, `map-20-${size}-${theme}`);
      const far = page.locator('[data-agent="s18"]');
      await far.scrollIntoViewIfNeeded();
      const before = await scrollOf(page);
      if (phone) expect(before).toBeGreaterThan(300);
      await shot(page, `map-20-bas-${size}-${theme}`);
      await far.click();
      if (phone) {
        await expect(page.locator('a[data-back="atelier"]')).toBeVisible();
        await shot(page, `chat-${size}-${theme}`);
        await page.locator('a[data-back="atelier"]').click();
      } else {
        const side = page.getByRole('complementary', { name: copy.atelier.session('Sam') });
        await expect(side).toBeVisible();
        await expect.poll(() => faults(page)).toEqual([]);
        await expect(far).toBeInViewport();
        await shot(page, `chat-${size}-${theme}`);
        await side.getByRole('button', { name: copy.atelier.closePanel }).click();
        await expect(side).toHaveCount(0);
      }
      await expect(page.locator('.map-board')).toBeVisible();
      await expect.poll(() => scrollOf(page)).toBe(before);

      await page.locator('[data-pair="s00|s01"]').click();
      await expect(page.getByRole('article')).toHaveCount(4);
      expect((await faults(page)).filter(f => f.includes('×'))).toEqual([]);
      await shot(page, `pair-messages-${size}-${theme}`);
      await page.getByText(/^Tâches 3$/).click();
      await expect(page.getByRole('button', { name: /Relire le panier/ })).toBeVisible();
      await shot(page, `pair-tasks-${size}-${theme}`);
      await page.getByRole('button', { name: /Vérifier les couleurs/ }).click();
      await expect(page.getByRole('dialog', { name: 'Vérifier les couleurs' })).toBeVisible();
      expect((await faults(page)).filter(f => f.includes('×'))).toEqual([]);
      await shot(page, `task-${size}-${theme}`);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('button', { name: /Relire le panier/ })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('radio')).toHaveCount(0);
      // The keyboard is back on the link it opened.
      await expect(page.locator('[data-pair="s00|s01"]')).toBeFocused();
    });

    test('one agent, then seven, then twenty in one project', async ({ page }) => {
      await open(page, theme, fleet(1));
      await expect.poll(() => faults(page)).toEqual([]);
      await shot(page, `map-1-${size}-${theme}`);
      for (const s of fleet(7).slice(1)) await h.pc.send({ type: 'session.updated', session: s });
      await expect(page.locator('.map-node')).toHaveCount(7);
      await h.pc.send({ ...h.daemon.work!.pairs, links: LINKS.filter(l => l.b < 's07') });
      await expect(page.locator('.map-chip')).toHaveCount(6);
      await expect.poll(() => faults(page)).toEqual([]);
      await shot(page, `map-7-${size}-${theme}`);
      for (const s of fleet(20, true).slice(7)) await h.pc.send({ type: 'session.updated', session: s });
      await expect(page.locator('.map-node')).toHaveCount(20);
      await h.pc.send({ ...h.daemon.work!.pairs, links: LINKS });
      await expect(page.locator('.map-chip')).toHaveCount(LINKS.length);
      await expect.poll(() => faults(page)).toEqual([]);
      await shot(page, `map-20-un-projet-${size}-${theme}`);
    });
  });
}

for (const [size, width, height] of SIZES) {
  const phone = size === 'phone';
  test.describe(`names of a role, and large text, ${size}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true });

    test('two agents of one role are told apart everywhere', async ({ page }) => {
      await open(page, 'light', fleet(7));
      h.daemon.work!.details['s03|s06'] = { ...h.daemon.work!.details['s00|s01']!, messages: [] };
      await page.locator('[data-pair="s03|s06"]').click();
      const title = page.getByRole('heading', { name: 'Constructeur-Daemon et Relecteur-Daemon' });
      await expect(title).toBeVisible();
      expect(await title.evaluate(t => t.scrollWidth <= t.clientWidth)).toBe(true);
      await shot(page, `noms-echange-${size}`);
      await page.keyboard.press('Escape');
      await page.locator('[data-agent="s04"]').click();
      await expect(page.getByRole('heading', { level: 1, name: 'Constructeur-Atelier', exact: true })).toBeVisible();
      await shot(page, `noms-chat-${size}`);
      const whole = () => page.evaluate(() => [...document.querySelectorAll('[data-cut]')].filter(e => e.getBoundingClientRect().width > 0 && !e.nextElementSibling && e.getBoundingClientRect().right > e.parentElement!.parentElement!.getBoundingClientRect().right + 1).map(e => e.getAttribute('data-cut')));
      expect(await whole()).toEqual([]);
      await page.evaluate(() => { location.hash = '#/terminal/s04'; });
      await expect(page.getByText('Constructeur-Atelier').first()).toBeAttached();
      await shot(page, `noms-terminal-${size}`);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.evaluate(() => { location.hash = '#/sessions'; });
      await expect(page.locator('.agent-row')).toHaveCount(7);
      expect(await whole()).toEqual([]);
      await shot(page, `noms-accueil-${size}`);
    });

    test('the chat opened from the map says how its agent stands in full, beside its buttons', async ({ page }) => {
      h.daemon.mockups = h.fakeMockups(undefined, ['bouquet.html']);
      const long = fleet(7).map(s => (s.id === 's03' ? { ...s, lastActivityAt: ago(48), pending: { ...s.pending!, at: ago(48) } } : s)) as PhoneSession[];
      await open(page, 'light', long);
      for (const id of ['s00', 's03']) {
        await page.locator(`[data-agent="${id}"]`).click();
        const state = page.locator('.chat-state');
        await expect(state).toBeVisible();
        if (phone) await expect(page.locator('.chat-head [data-spare="1"]')).toBeVisible();
        await expect.poll(() => state.evaluate(s => s.firstElementChild!.getBoundingClientRect().width <= s.clientWidth + 1)).toBe(true);
        await shot(page, `tete-${id}-${size}`);
        if (!phone) {
          await page.getByRole('button', { name: /^Plus d’actions/ }).click();
          await expect(page.getByRole('dialog').getByRole('button', { name: copy.atelier.fullScreen })).toBeVisible();
          await shot(page, `tete-menu-${id}-${size}`);
          await page.keyboard.press('Escape');
          // The head keeps room for the longest state: its buttons are the same beside a short one. On its side, the mockups fit.
          await expect(page.getByRole('link', { name: copy.atelier.fullScreen })).toHaveCount(0);
          await expect(page.locator('.chat-head [data-spare="1"]')).toHaveCount(size === 'side' ? 1 : 0);
        }
        if (phone) await page.locator('a[data-back="atelier"]').click();
      }
    });

    if (size === 'upright') test('a short name keeps its width in a terminal head, and a long branch gives way', async ({ page }) => {
      await page.setViewportSize({ width: 1024, height: 1366 });
      await open(page, 'light', fleet(7).map(s => (s.id === 's04' ? { ...s, name: 'Nova', branch: 'feat/mobile-rework-atelier-avec-un-nom-long' } : s)) as PhoneSession[]);
      for (const width of [1024, 820]) {
        await page.setViewportSize({ width, height: 1366 });
        await page.evaluate(() => { location.hash = '#/terminal/s04'; });
        const name = page.locator('header b', { hasText: 'Nova' });
        await expect(name).toBeVisible();
        expect(await name.evaluate(b => b.scrollWidth - b.clientWidth)).toBeLessThanOrEqual(1);
        expect(await name.evaluate(b => b.getBoundingClientRect().right <= b.nextElementSibling!.getBoundingClientRect().left)).toBe(true);
        await shot(page, `tete-terminal-${width}`);
      }
    });

    test('text at 200 %: the map grows with it, nothing overlaps', async ({ page }) => {
      await open(page, 'light', fleet(20));
      await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
      await expect.poll(() => page.locator('.map-chip').first().evaluate(c => c.getBoundingClientRect().height)).toBeGreaterThan(80);
      await expect.poll(() => faults(page)).toEqual([]);
      await shot(page, `texte-200-${size}`);
    });
  });
}

test.describe('the other cases, on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test('a pair without a message, a PC that knows no links, motion reduced, a narrow phone', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, 'light', fleet(7));
    h.daemon.work!.details['s00|s02'] = { messages: [], tasks: [] };
    expect(await page.evaluate(() => document.getAnimations().filter(a => a.playState === 'running').length)).toBe(0);
    await page.locator('[data-pair="s00|s02"]').click();
    await expect(page.getByText('Aucun message entre Ada et Cleo pour l’instant.')).toBeVisible();
    await shot(page, 'pair-vide');
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 320, height: 640 });
    await expect.poll(() => faults(page)).toEqual([]);
    await shot(page, 'map-7-320');
  });
  test('offline, the last map stays', async ({ page }) => {
    await open(page, 'dark', fleet(7));
    await expect(page.locator('.map-chip')).toHaveCount(6);
    await h.pc.disconnect();
    await expect(page.getByText(copy.offline.retry)).toBeVisible();
    await shot(page, 'map-7-hors-ligne');
  });
  test('sixty agents and sixty links on a slow phone: a count that gains a digit does not hold the screen', async ({ page }) => {
    test.skip(test.info().project.name !== 'chromium', 'only Chromium slows its processor');
    await open(page, 'light', fleet(1));
    const many = Array.from({ length: 60 }, (_, i): PhoneSession => ({ ...fleet(1)[0]!, id: `s${String(i).padStart(2, '0')}`, name: `Agent-${i}`, state: 'idle', doing: undefined }));
    for (const s of many) await h.pc.send({ type: 'session.updated', session: s });
    await expect(page.locator('.map-node')).toHaveCount(60);
    const pairs = [...new Set(many.flatMap((_, i) => [7 * i + 3, i + 1].map(k => [i, k % 60].sort((x, y) => x - y).join(' '))))].map(k => k.split(' ').map(Number)).filter(([a, b]) => a !== b).slice(0, 60).map(([a, b]) => link(a!, b!, 9));
    const slow = await page.context().newCDPSession(page);
    await slow.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await page.evaluate(() => { const w = window as unknown as { held: number[] }; w.held = []; new PerformanceObserver(l => w.held.push(...l.getEntries().map(e => e.duration))).observe({ type: 'longtask' }); });
    const held = () => page.evaluate(() => { const w = window as unknown as { held: number[] }, m = Math.max(0, ...w.held); w.held = []; return Math.round(m); });
    await h.pc.send({ ...h.daemon.work!.pairs, links: pairs });
    await expect(page.locator('.map-chip')).toHaveCount(60);
    await page.waitForTimeout(500);
    const first = await held();
    await h.pc.send({ ...h.daemon.work!.pairs, links: pairs.map((l, i) => (i === 30 ? { ...l, n: 10 } : l)) });
    await expect(page.locator('.map-chip', { hasText: '10' })).toHaveCount(1);
    await page.waitForTimeout(500);
    const one = await held();
    test.info().annotations.push({ type: 'held', description: `first ${first} ms, one count ${one} ms` });
    console.log(`held: first ${first} ms, one count ${one} ms`);
    expect(one).toBeLessThan(200);
  });
});
