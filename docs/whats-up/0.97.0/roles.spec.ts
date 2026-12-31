import type { Projects, RoleHead, Session, Task } from '@ledge/protocol';
import { formatRole } from '@ledge/protocol';
import { test, expect, seedAtelier } from './fixtures';
import { fakeDaemon, session } from './daemon';
import { realFonts } from './fonts';
import { roleFile } from '../test/roles-fixture';
import { installCursor, Pointer } from './zz-rec';
import { restPoint, shoot } from './zz-frame';

// « What's up ? », item `roles` (docs/mockups/roles/refonte.html, tabs 1 to 3; story approved by the owner 2026-12-31, roles.story.md).
// Master copy: it runs from apps/desktop/e2e/ (docs/whats-up/README.md, « Recording »). Invented projects, sessions and texts only.
test.use({ viewport: { width: 1040, height: 640 }, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
test.setTimeout(120_000);

const MISSION = 'Relis la branche feat/panier';
const at = new Date(Date.now() - 5 * 60_000).toISOString();
const PROJECTS: Projects = { projects: [
  { id: 'boutique', name: 'Boutique', color: 'blue', description: '', repos: [{ machine: 'local', path: '/w/boutique' }] },
  { id: 'vitrine', name: 'Site vitrine', color: 'green', description: '', repos: [{ machine: 'local', path: '/w/vitrine' }] }
], rules: [] };
const s = (name: string, p: string, state: Session['state'], branch: string, topic: string): Session =>
  session(name.toLowerCase(), { name, project: p, repo: p, cwd: `/w/${p}`, branch, state, topic, title: topic, startedAt: at, lastActivityAt: at });
const SESSIONS = [s('Nova', 'boutique', 'working', 'feat/panier', 'Garder le panier entre deux visites'), s('Echo', 'vitrine', 'idle', 'main', 'Alléger la page d’accueil')];

const head: RoleHead = { label: 'Relecteur', quand: 'relire un travail avant de le livrer', autonomie: 'demander' };
const RULE = 'Relis le travail sans modifier le code.\n', BEFORE = 'Lis le compte rendu des tests.', AFTER = 'Relance toi-même les tests.';
const RELECTEUR = roleFile({ kind: 'role', role: 'relecteur' }, head, RULE + BEFORE);
const FILES = [RELECTEUR,
  roleFile({ kind: 'role', role: 'testeur' }, { label: 'Testeur', quand: 'essayer une version comme un client', autonomie: 'auto' }, 'Essaie chaque écran et note ce qui gêne.'),
  roleFile({ kind: 'rules', project: 'boutique' }, {}, 'Les prix s’écrivent toujours avec la TVA.'),
  roleFile({ kind: 'rules', project: 'vitrine' }, {}, 'Des phrases courtes, sans jargon.')];
const PROPOSAL: Task = { id: 't000001', title: 'Changer le rôle Relecteur ?', giver: 'nova', giverName: 'Nova', owner: 'ledge', ownerName: 'Ledge', state: 'open', at, updatedAt: at, log: [],
  role: { target: RELECTEUR.target, why: 'Le compte rendu disait « tests verts », et deux tests échouaient.', base: RELECTEUR.fingerprint, source: formatRole(head, RULE + AFTER) } };

test('what\'s up: roles', async ({ page }) => {
  await seedAtelier(page);
  await realFonts(page);
  await page.addInitScript(() => {
    try {
      localStorage.setItem('desktop.lang', 'fr'); localStorage.setItem('desktop.theme', 'dark');
      localStorage.setItem('ledge.ide.layout', JSON.stringify({ sideOpen: false, sideWidth: 260, sideView: 'projects', bottom: false, bottomHeight: 200, right: false }));
    } catch { /* about:blank */ }
  });
  await installCursor(page, { x: 700, y: 420 });
  const d = await fakeDaemon(page, SESSIONS, { launches: 'manual', projects: PROJECTS, tasks: [PROPOSAL], roleFiles: { files: FILES }, daemon: { version: '0.97.0', install: 'npm', systemd: true, roles: true } });
  await page.goto('/');
  await expect(page.locator('.ide')).toBeVisible({ timeout: 45_000 });
  await page.keyboard.press('Control+,');
  const nav = page.getByRole('navigation', { name: 'Sections des réglages' });
  await expect(nav).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);

  const b = (await nav.boundingBox())!;
  const frame = { x: b.x, y: 60, width: 864, height: 540 };
  const rest = await restPoint(page, frame);
  const p = new Pointer(page, rest.x, rest.y);
  await p.park();
  const shot = await shoot(page, 'roles', frame, { crf: 23 });
  const pause = (ms: number) => page.waitForTimeout(ms);

  // 1. The settings, in families; the pointer goes down to « Rôles ».
  await shot.caption('Les réglages sont rangés par familles');
  await pause(1500);
  const roles = nav.getByRole('button', { name: /^Rôles/ });
  await p.over(roles, 1100);
  await pause(900);

  // 2. The list: to review, everywhere, then one block for each project.
  await p.click(roles, 100);
  await shot.caption('Un rôle garde les consignes d’un agent');
  const review = page.getByRole('region', { name: 'À valider' });
  await expect(review).toBeVisible();
  await shot.look({ ...(await review.boundingBox())!, y: 60, height: 540 });
  await pause(2600);

  // 3. What Nova proposes, and why.
  await p.click(review.getByRole('button'));
  await shot.caption('Un agent propose un changement, avec sa raison');
  const card = page.getByRole('region', { name: 'Changement proposé par Nova' });
  await expect(card).toBeVisible();
  await shot.look({ ...(await card.boundingBox())!, y: 80, height: 500 });
  await pause(4200);

  // 4. Accepted: the card leaves, the line is in the text.
  await p.click(card.getByRole('button', { name: 'Accepter' }));
  await expect(card).toHaveCount(0);
  await shot.caption('Accepte-le, et le rôle est à jour');
  await expect(page.getByRole('textbox', { name: 'Consignes' })).toHaveValue(RULE + AFTER);
  await pause(3000);

  // 5. Ctrl+N, then the role.
  await shot.caption('Ctrl+N, puis choisis le rôle');
  await page.keyboard.press('Control+n');
  const modal = page.getByRole('dialog', { name: /^Nouvelle session/ });
  await expect(modal).toBeVisible();
  await shot.look(modal);
  await pause(700);
  await p.click(page.getByRole('button', { name: /^Rôle :/ }));
  await pause(1100);
  await p.click(page.getByRole('menuitem', { name: /^Relecteur/ }));

  // 6. Only the mission is left to say.
  const message = page.getByRole('textbox', { name: 'Premier message' });
  await expect(message).toHaveAttribute('placeholder', 'Quelle mission pour Relecteur ?');
  await shot.caption('Dis-lui seulement sa mission');
  await pause(1300);
  await message.pressSequentially(MISSION, { delay: 55 });
  await pause(900);

  // 7. The session opens with its role.
  await p.click(page.getByRole('button', { name: /^Lancer/ }).first());
  await expect.poll(() => d.received.some(m => m.type === 'session.launch' && m.role === 'relecteur')).toBe(true);
  const now = new Date().toISOString();
  d.item('otto', { kind: 'prompt', id: 'u1', at: now, turn: 1, text: MISSION });
  d.launched({ ...s('Otto', 'boutique', 'working', 'feat/panier', MISSION), startedAt: now, lastActivityAt: now, role: 'relecteur', roleLabel: 'Relecteur' });
  const chip = page.locator('.ide-bar-chip.rl');
  await expect(chip).toHaveText('Relecteur');
  await shot.caption('La session connaît déjà ses consignes', { top: true });
  await shot.look(page.locator('.ide-bar'));
  await p.over(chip, 700);
  await pause(2600);
  await shot.stop();
});
