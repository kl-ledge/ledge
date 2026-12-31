import type { Projects, Session } from '@ledge/protocol';
import { test, expect, seedAtelier } from './fixtures';
import { fakeDaemon, session } from './daemon';
import { realFonts } from './fonts';
import { installCursor, Pointer } from './zz-rec';
import { restPoint, shoot } from './zz-frame';

// « What's up ? », item `sidebar-projects` (docs/mockups/sidebar-projets/index.html, A; story approved by the owner 2026-12-31).
// Master copy: it runs from apps/desktop/e2e/ (docs/whats-up/README.md, « Recording »). Invented projects, sessions and texts only.
test.use({ viewport: { width: 1280, height: 540 }, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
test.setTimeout(120_000);

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const project = (id: string, name: string, color: Projects['projects'][number]['color']) => ({ id, name, color, description: '', repos: [{ machine: 'local', path: `/w/${id}` }] });
const PROJECTS: Projects = { projects: [project('boutique', 'Boutique', 'blue'), project('vitrine', 'Site vitrine', 'green'), project('mobile', 'Application mobile', 'amber')], rules: [] };
let n = 0;
/** Listed in the order they are written: the oldest first. */
const s = (name: string, p: string, state: Session['state'], branch: string, topic: string, extra: Partial<Session> = {}): Session =>
  session(name.toLowerCase(), { name, project: p, repo: p, cwd: `/w/${p}`, branch, state, topic, title: topic, startedAt: ago(600 - n++), lastActivityAt: ago(6), ...extra });
const SESSIONS: Session[] = [
  s('Nova', 'boutique', 'working', 'feat/panier', 'Garder le panier entre deux visites'),
  s('Ida', 'boutique', 'idle', 'feat/paiement', 'Relire le formulaire de paiement'),
  s('Pim', 'boutique', 'waiting_permission', 'feat/paiement', 'Tester le paiement refusé', { pending: { kind: 'permission', text: 'pnpm test paiement', tool: 'Bash', source: 'hook' } }),
  s('Otto', 'boutique', 'exited', 'main', 'Ranger les images des produits', { exitedAt: ago(40) }),
  s('Echo', 'vitrine', 'working', 'main', 'Alléger la page d’accueil'),
  s('Léa', 'vitrine', 'idle', 'main', 'Corriger les titres'),
  s('Tom', 'mobile', 'waiting_input', 'main', 'Préparer les notifications', { pending: { kind: 'question', text: 'Quel son par défaut ?', source: 'hook' } })
];

test('what\'s up: sidebar-projects', async ({ page }) => {
  await seedAtelier(page);
  await realFonts(page);
  await page.addInitScript(() => {
    try {
      localStorage.setItem('desktop.lang', 'fr'); localStorage.setItem('desktop.theme', 'dark');
      localStorage.setItem('ledge.ide.layout', JSON.stringify({ sideOpen: true, sideWidth: 280, sideView: 'projects', bottom: false, bottomHeight: 200, right: false }));
    } catch { /* about:blank */ }
  });
  await installCursor(page, { x: 700, y: 420 });
  await fakeDaemon(page, SESSIONS, { projects: PROJECTS });
  await page.goto('/');
  await expect(page.locator('.ide')).toBeVisible({ timeout: 45_000 });
  const side = page.locator('aside.sidebar');
  const row = (name: string) => side.locator('.st-agent').filter({ has: page.locator('.st-aname', { hasText: new RegExp(`^${name}$`) }) });
  const pill = side.getByRole('button', { name: /plus bas dans la liste/ });
  await expect(row('Pim')).toBeVisible();
  await expect(pill).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);

  const frame = { x: 0, y: 0, width: 864, height: 540 };
  const rest = await restPoint(page, frame);
  const p = new Pointer(page, rest.x, rest.y);
  await p.park();
  const shot = await shoot(page, 'sidebar-projects', frame, { crf: 23 });
  const pause = (ms: number) => page.waitForTimeout(ms);

  // 1. The list at rest: rings for Nova and Echo, « Accord » on Pim.
  await shot.caption('Chaque session montre son état et son sujet');
  await pause(3400);

  // 2. The hover's actions come under « Accord ».
  await shot.caption('Au survol, les actions ne cachent plus l’état');
  await p.over(row('Pim').locator('.st-aname'), 900);
  await pause(3200);

  // 3. Boutique folds, its counts show; a second click opens it.
  await shot.caption('Un clic replie un projet et affiche ses compteurs');
  const boutique = side.locator('.st-project .st-main').first();
  await p.click(boutique);
  await expect(side.locator('.st-project .st-tally').first()).toBeVisible();
  await pause(2600);
  await p.click(boutique, 200);
  await expect(row('Pim')).toBeVisible();
  await pause(500);

  // 4. Tom's question is below the fold: the pill leads there. The caption at the top, the foot of the list is what it explains.
  await shot.caption('Une demande est hors de vue ? Un clic t’y emmène', { top: true });
  await expect(pill).toBeVisible();
  await pause(1200);
  await p.click(pill);
  await expect(row('Tom')).toBeInViewport({ ratio: 1 });
  await pause(2200);

  // 5. « Affichage »: what is finished shows.
  await shot.caption('Règle la liste dans « Affichage »');
  await p.click(side.getByRole('button', { name: 'Affichage' }));
  await pause(1200);
  await p.click(page.getByRole('menuitemcheckbox', { name: 'Masquer ce qui est fini' }));
  await expect(row('Otto')).toHaveCount(1);
  await side.locator('.st-scroll').evaluate(el => el.scrollTo({ top: 0, behavior: 'smooth' }));
  await pause(2400);

  // 6. The button that starts a session, always there.
  await shot.caption('« Nouvelle session » reste toujours en haut');
  await p.over(side.locator('.st-new'));
  await pause(3000);
  await shot.stop();
});
