import type { Task } from '@ledge/protocol';
import { formatRole } from '@ledge/protocol';
import { RELECTEUR, ROLE_FILES } from '../test/roles-fixture';
import { eight, fakeDaemon, twoProjects } from './daemon';
import { expect, seedAtelier, test } from './fixtures';

// The roles, from the settings to a launch (docs/mockups/roles/refonte.html; roles spec §5.4 to §5.7).
const at = '2026-12-31T10:00:00.000Z';
const proposal: Task = { id: 't000001', title: 'Changer le rôle Relecteur ?', giver: 'nova', giverName: 'Nova', owner: 'ledge', ownerName: 'Ledge', state: 'open', at, updatedAt: at, log: [],
  role: { target: RELECTEUR.target, why: 'Deux tests échouaient.', base: RELECTEUR.fingerprint, source: formatRole(RELECTEUR.head, 'Relance toi-même les tests.') } };

test('write a role, accept a change, launch a session with it', async ({ page }) => {
  await seedAtelier(page);
  await page.addInitScript(() => { try { localStorage.setItem('desktop.lang', 'fr'); } catch { /* about:blank has none. */ } });
  const { received } = await fakeDaemon(page, eight, { projects: twoProjects, tasks: [proposal], daemon: { version: '0.97.0', install: 'npm', systemd: true, roles: true }, roleFiles: { files: structuredClone(ROLE_FILES), deleted: [], history: [] } });
  await page.goto('/');
  await expect(page.locator('.ide')).toBeVisible({ timeout: 20_000 });

  await page.keyboard.press('Control+,');
  await page.getByRole('navigation', { name: 'Sections des réglages' }).getByRole('button', { name: /^Rôles/ }).click();
  await page.getByRole('button', { name: 'Nouveau rôle' }).click();
  await page.getByRole('textbox', { name: 'Nom' }).fill('Écrivain');
  await page.getByRole('textbox', { name: 'Quand l’utiliser' }).fill('écrire un guide');
  await page.getByRole('textbox', { name: 'Consignes' }).fill('Écris court.');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page.getByText('Enregistré', { exact: true }).first()).toBeVisible();
  await page.locator('.role-back').click();
  await expect(page.getByRole('button', { name: /^Écrivain/ })).toBeVisible();

  await page.getByRole('region', { name: 'À valider' }).getByRole('button').click();
  const card = page.getByRole('region', { name: 'Changement proposé par Nova' });
  await expect(card.locator('ins')).toHaveText('Relance toi-même les tests.');
  await card.getByRole('button', { name: 'Accepter' }).click();
  await expect(card).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Consignes' })).toHaveValue('Relance toi-même les tests.');

  await page.keyboard.press('Control+n');
  await page.getByRole('button', { name: /^Rôle :/ }).click();
  await page.getByRole('menuitem', { name: /^Écrivain/ }).click();
  await page.getByRole('textbox', { name: 'Premier message' }).fill('Le guide des rôles');
  await page.keyboard.press('Control+Enter');
  await expect.poll(() => received.find(m => m.type === 'session.launch')).toMatchObject({ role: 'ecrivain', prompt: 'Le guide des rôles' });
  await expect(page.locator('.ide-bar-chip.rl')).toHaveText('Écrivain');
});
