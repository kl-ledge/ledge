import { readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { DaemonInfo, PackManifest, Projects, Session, SessionLink, ThreadItem } from '@ledge/protocol';
import { test, expect, seedAtelier } from './fixtures';
import { fakeDaemon, session } from './daemon';
import { realFonts } from './fonts';
import { agent, agents, calm, popup, pushLinks, settled, zone } from './atelier-board';
import { installCursor, LEDGE_VERSION, Pointer } from './zz-rec';
import { shoot, FRAME } from './zz-frame';

// « What's up ? » 0.94.0, item `atelier-constellation` (docs/superpowers/specs/2026-12-30-atelier-constellation-design.md): the board and
// its counts, a chat beside its agent and an approval answered there, an arrival and a first exchange, then the board under a pack.
// Master copy: it runs from apps/desktop/e2e/ (docs/whats-up/README.md, « Recording »). Invented team and requests only. The pack is the
// owner's « Pandas roux », read at recording time from PACK (default ~/.ledge/packs/panda-roux); none of its images is kept in the repository.
// The window is 1240×700, so that a chat, as tall as the board allows, holds in the frame above the caption.
test.use({ viewport: { width: 1240, height: 700 }, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
test.setTimeout(180_000);

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const PROJECTS: Projects = { rules: [], projects: [
  { id: 'shop', name: 'Boutique', color: 'violet', description: '', repos: [{ machine: 'local', path: '/w/shop' }] },
  { id: 'site', name: 'Site web', color: 'green', description: '', repos: [{ machine: 'local', path: '/w/site' }] }
] };
const one = (name: string, tool: Session['tool'], project: string, topic: string, doing: string | null, extra: Partial<Session> = {}): Session => session(name.toLowerCase(), {
  name, tool, project, cwd: `/w/${project}`, title: '', state: doing === null ? 'idle' : 'working', ...(topic && { topic }), lastActivityAt: ago(doing === null ? 20 : 1),
  ...(doing !== null && { running: [{ tool: 'Bash', label: doing, since: ago(1) }] }), ...extra
});
const COMMAND = 'pnpm test --filter panier';
const OTTO = one('Otto', 'claude', 'shop', 'Panier sans compte', 'Lance les tests');
const NOVA = one('Nova', 'claude', 'shop', 'Paiement', 'Lit le modèle');
const MILO = one('Milo', 'codex', 'site', 'Version mobile', 'Lit la maquette');
const ZOE = one('Zoé', 'claude', 'shop', 'Codes promo', 'Lit le cahier des charges', { id: 'zoe' });
const LUNA = one('Luna', 'claude', 'site', 'Page d’accueil', 'Modifie accueil.tsx');
const TEAM: Session[] = [
  NOVA, { ...OTTO, state: 'waiting_permission', running: [], lastActivityAt: ago(2), pending: { kind: 'permission', text: COMMAND, tool: 'Bash', source: 'hook' } },
  one('Bix', 'claude', 'shop', '', null), one('Pim', 'codex', 'shop', 'Export des factures', 'Relit le PDF'),
  LUNA, one('Rio', 'cursor', 'site', 'Accessibilité', 'Modifie nav.tsx')
];
const LINKS: SessionLink[] = [{ a: 'nova', b: 'otto', n: 14, at: ago(2) }, { a: 'nova', b: 'pim', n: 5, at: ago(4) }, { a: 'luna', b: 'rio', n: 7, at: ago(1) }];
const THREAD: ThreadItem[] = [
  { kind: 'prompt', id: 'p1', at: ago(14), turn: 1, text: 'Permets de commander sans créer de compte.' },
  { kind: 'sent', id: 's1', at: ago(9), turn: 1, to: 'Nova', peer: 'nova', text: 'Le paiement marche aussi sans compte ?', status: 'read' },
  { kind: 'received', id: 'r1', at: ago(8), turn: 1, from: 'Nova', peer: 'nova', text: 'Oui, il ne lui faut que l’e-mail.' },
  { kind: 'reply', id: 'a1', at: ago(3), turn: 1, text: 'Le panier est prêt. Il me reste à lancer les tests.' },
  { kind: 'permission', id: 'q1', at: ago(2), turn: 1, tool: 'Bash', text: COMMAND }
];

const DIR = process.env.PACK ?? join(homedir(), '.ledge', 'packs', 'panda-roux');
const MIME = { png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg' } as const;
const manifest = JSON.parse(readFileSync(join(DIR, 'pack.json'), 'utf8')) as PackManifest;
const images = Object.fromEntries(readdirSync(DIR).filter(f => /\.(png|webp|jpe?g)$/i.test(f))
  .map(f => [`panda-roux/${f}`, { mime: MIME[f.split('.').pop()!.toLowerCase() as keyof typeof MIME], data: readFileSync(join(DIR, f)).toString('base64') }]));

test('what\'s up: atelier-constellation', async ({ page }) => {
  await realFonts(page);
  // Vite's own socket stays silent: a file saved elsewhere in the tree would reload the page in the middle of the film.
  await page.routeWebSocket(url => url.searchParams.has('token') && url.port === new URL(test.info().project.use.baseURL!).port, () => {});
  await seedAtelier(page);
  await page.addInitScript(() => {
    try {
      localStorage.setItem('desktop.lang', 'fr'); localStorage.setItem('desktop.theme', 'dark');
      localStorage.setItem('ledge.ide.layout', JSON.stringify({ sideOpen: false, sideWidth: 248, sideView: 'projects', bottom: false, bottomHeight: 240, right: false }));
    } catch { /* about:blank */ }
  });
  await installCursor(page, { x: 850, y: 560 });
  const daemon = await fakeDaemon(page, TEAM, {
    projects: PROJECTS, threads: { otto: THREAD },
    daemon: { version: LEDGE_VERSION, install: 'npm', systemd: true, archive: true, sessionLabel: true, terminalStream: true, packs: true, packsFile: true, packsGallery: true, packsShare: true } as DaemonInfo,
    packs: { dir: '/home/moi/.ledge/packs', list: [{ ok: true, id: 'panda-roux', manifest }], images, gallery: { index: [] } }
  });
  await page.goto('/');
  await expect(page.locator('.ide')).toBeVisible({ timeout: 45_000 });
  await expect(agents(page)).toHaveCount(TEAM.length, { timeout: 45_000 });
  pushLinks(daemon, LINKS);
  await expect(page.locator('.board-lines path')).toHaveCount(LINKS.length);
  await page.evaluate(() => document.fonts.ready);

  // Before the film: the settings wait in their tab, on Apparence, and the board is back at its fit.
  const tab = (name: string) => page.locator('.ide-dockview .dv-tab').filter({ has: page.locator('.tab-name', { hasText: new RegExp(`^${name}`) }) });
  await page.keyboard.press('Control+Comma');
  await page.getByRole('navigation', { name: 'Sections des réglages' }).getByRole('button', { name: /^Apparence/ }).click();
  const pandas = page.locator('.pack-pick').filter({ hasText: 'Pandas roux' });
  await pandas.scrollIntoViewIfNeeded();
  await page.waitForTimeout(1500);
  await tab('Atelier').click();
  await settled(page);
  await calm(page);

  const pause = (ms: number) => page.waitForTimeout(ms);
  const box = async (l: ReturnType<typeof agent>) => (await l.boundingBox())!;
  const ring = (id: string) => agent(page, id).locator('.board-ring').first();
  const frame = (x: number, y: number) => ({ x: x + 20, y: y + 20, width: FRAME.w - 40, height: FRAME.h - 40 });
  const shop = await box(zone(page, 'Boutique')), site = await box(zone(page, 'Site web'));
  const waiting = page.locator('.board-count').nth(1), w = await box(waiting);
  const p = new Pointer(page, shop.x + shop.width - 50, shop.y + 60);
  await p.park();
  await pause(900);

  // 1. The board, its counts, and who waits.
  const shot = await shoot(page, 'atelier-constellation', frame(70, 74));
  await shot.caption('L’Atelier : tous tes agents, projet par projet');
  await pause(2900);
  await shot.caption('Un trait relie ceux qui se sont écrit aujourd’hui');
  const count = await box(page.locator('.board-chip', { hasText: '14' }));
  await p.to(count.x + count.width / 2, count.y + count.height / 2, 900);
  await pause(1900);
  await shot.caption('« Vous attend » montre qui a besoin de toi');
  await p.click(waiting, 900);
  await pause(1700);

  // 2. Its chat beside it: the approval answered there.
  await p.click(ring('otto'), 900);
  await expect(popup(page)).toBeVisible();
  await settled(page);
  await pause(300);
  const chat = await box(popup(page));
  await shot.caption('Clique sur un agent : son chat s’ouvre à côté');
  await shot.look(frame(chat.x + chat.width - FRAME.w + 60, chat.y + chat.height + 60 - FRAME.h), 800);
  await pause(1900);
  await shot.caption('Donne ton accord sans quitter le tableau');
  await p.click(popup(page).getByRole('button', { name: /^Autoriser/ }).first(), 900);
  daemon.item('otto', { ...THREAD.at(-1)!, decision: 'accept' } as ThreadItem);
  daemon.upsert({ ...OTTO, lastActivityAt: new Date().toISOString() });
  await pause(900);
  daemon.item('otto', { kind: 'reply', id: 'a2', at: new Date().toISOString(), turn: 1, text: 'Les 42 tests passent. Le panier est prêt à relire.' });
  await pause(1900);
  // Nobody waits any more: everyone is lit again.
  await p.click(popup(page).getByRole('button', { name: /^Fermer le chat/ }), 800);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await settled(page);

  // 3. An arrival, then a first exchange.
  await shot.caption('Un agent arrive…');
  await shot.look(frame(site.x + site.width - FRAME.w + 24, site.y - 60), 900);
  await p.to(site.x + 40, site.y + 330, 600);
  daemon.upsert(MILO);
  await expect(agent(page, 'milo')).toBeVisible();
  await pause(2100);
  await shot.caption('Premier message : un trait naît entre eux');
  daemon.upsert({ ...LUNA, lastMessage: { id: 'm1', to: 'Milo', peer: 'milo', summary: 'La maquette mobile est prête, à toi de jouer.', at: new Date().toISOString() } });
  pushLinks(daemon, [...LINKS, { a: 'luna', b: 'milo', n: 1, at: new Date().toISOString() }]);
  await pause(4600);

  // 4. The board under a pack, and one of its animations.
  await shot.caption('');
  const settings = await box(tab('Réglages'));
  await Promise.all([shot.look(frame(70, 40), 900), p.to(settings.x + 40, settings.y + settings.height / 2, 900)]);
  await shot.caption('Un pack change aussi le décor et les animations');
  await p.click(tab('Réglages'), 150);
  await expect(pandas).toBeVisible();
  // The packs' cards stand above the caption.
  const card = await box(pandas);
  await Promise.all([shot.look(frame(70, card.y + card.height + 70 - FRAME.h), 900), p.over(pandas, 900)]);
  await p.click(pandas, 150);
  await pause(900);
  await Promise.all([shot.look(frame(70, 40), 800), p.over(tab('Atelier'), 800)]);
  await p.click(tab('Atelier'), 150);
  await expect(page.locator('.board-pet').first()).toBeVisible();
  await settled(page);
  const den = await box(zone(page, 'Boutique'));
  await Promise.all([shot.look(frame(70, 74), 900), p.to(den.x - 30, den.y + den.height - 60, 900)]);
  await pause(1100);
  await shot.caption('Ici, les pandas roux tombent des arbres');
  daemon.upsert(ZOE);
  await expect(agent(page, 'zoe')).toBeVisible();
  await pause(2600);
  shot.poster();
  await pause(900);
  await shot.stop();
});
