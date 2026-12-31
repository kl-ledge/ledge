// GitHub issues on the Missions board, and the images a question cites (docs/mockups/ledge-issue-cards.html, 2 to 5), against the
// fake daemon. `SHOTS=<dir>` writes zoomed captures there, light and dark.
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import type { BoardCard, HumanAsk, OpenRigState } from '@ledge/protocol';
import { expect, seedAtelier, test } from './fixtures';
import { fakeDaemon, session, twoProjects } from './daemon';
import { BOARD } from './openrig-fixtures';

test.use({ viewport: { width: 1720, height: 960 }, reducedMotion: 'reduce', deviceScaleFactor: 2 });

const LEAD = 'pilot-lead@atelier-dev', at = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const issue = (number: number, author: string, more: Partial<NonNullable<BoardCard['issue']>> = {}): BoardCard['issue'] =>
  ({ number, url: `https://github.com/exemple/atelier/issues/${number}`, author, ...more });
const card = (id: string, o: Partial<BoardCard>): BoardCard => ({ id, column: 'running', kind: 'working', since: at(4), title: id, asks: [], updates: 0, lead: LEAD, holder: { seat: LEAD, activity: 'running' }, ...o });
const CARDS: BoardCard[] = [
  card('q42', { column: 'mine', kind: 'question', title: 'Exporter les relevés en CSV', asks: ['ask1'], issue: issue(42, 'alex'), waitsOn: { kind: 'question', text: 'Je peux le coder ?', qitemId: 'ask1' } }),
  card('issue:github.com/exemple/atelier#45', { column: 'waiting', kind: 'held', title: 'Plantage à l’ouverture d’un gros fichier', holder: { seat: LEAD }, issue: issue(45, 'sacha', { held: { wokenAt: at(2) } }) }),
  card('q43', { title: 'La date de l’export a un jour de retard', issue: issue(43, 'camille'), holder: { seat: 'dev-back@atelier-dev', activity: 'running' } }),
  card('q41', { column: 'delivered', kind: 'delivered', title: 'Bouton Exporter invisible en sombre', issue: issue(41, 'camille'), fact: 'PR #47 fusionnée' })
];
const PATHS = ['export-dark.png', 'export-light.png', 'a.png', 'b.png', 'c.png', 'd.png', 'e.png'].map(n => `/home/moi/atelier/docs/${n}`);
/** Two real captures of the repository, dark and light. */
const data = ['dark', 'light'].map(t => readFileSync(new URL(`../../../docs/mockups/ledge-claude-auto-mode-carte-${t}.png`, import.meta.url)).toString('base64'));
const ID = (i: number) => String(i + 1).repeat(64);

async function boot(page: Page, theme: 'light' | 'dark', images = 7) {
  await seedAtelier(page);
  await page.addInitScript(t => { try { localStorage.setItem('desktop.lang', 'fr'); localStorage.setItem('desktop.theme', t); } catch { /* about:blank has none */ } }, theme);
  const ask: HumanAsk = {
    id: 'ask1', kind: 'decision', alert: false, priority: 'routine', from: { seat: LEAD, rig: 'atelier-dev', role: 'pilot.lead' }, summary: 'Maquette de l’export CSV',
    body: `Voici l’écran de l’export, sombre et clair.\n\n${PATHS.slice(0, images).map(p => `- ${p}`).join('\n')}`, bodyTruncated: false, detail: null, evidenceRef: null, createdAt: at(3), updatedAt: at(3),
    questions: [{ id: 'q', question: 'Je peux le coder ?', options: [{ id: 'y', label: 'Oui', recommended: true }, { id: 'n', label: 'Non', recommended: false }], answer: null }],
    images: PATHS.slice(0, images).map((path, i) => ({ id: ID(i), mime: 'image/png' as const, width: 1520, height: 350, bytes: 9000, preview: false, path }))
  };
  await fakeDaemon(page, [session('otto')], {
    projects: twoProjects, openrig: { installed: true, version: '0.8.1', daemon: { state: 'running', pid: 1, port: 7433 }, kernel: { state: 'ready' }, at: new Date().toISOString(), rigs: [] } as unknown as OpenRigState,
    machines: [{ id: 'local', label: 'Laptop' }], daemon: { version: '0.94.0', install: 'npm', systemd: true, openrig: true, openrigAsks: true, openrigBoard: true, openrigTasks: true, openrigRig: true, ping: true },
    asks: { channel: { state: 'ready', person: { address: 'ledge@external', name: 'ledge' }, slack: false }, asks: [ask] },
    board: { board: { ...BOARD(), missions: [], cards: CARDS }, details: { q43: { thread: [], proofs: [], history: [], tasks: [], request: { id: 'q43', at: at(9), title: 'La date', text: 'La date affichée a un jour de retard.' } } as never } },
    images: Object.fromEntries(PATHS.map((_, i) => [ID(i), { mime: 'image/png' as const, data: data[i % 2]! }]))
  } as never);
  await page.goto('/');
  await page.getByRole('navigation', { name: 'Barre d’activité' }).getByRole('button', { name: 'Rigs OpenRig' }).click();
  await page.getByRole('navigation', { name: 'Sections d’OpenRig' }).getByRole('button', { name: /^Missions/ }).click();
  await expect(page.locator('.orb')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}
const cardOf = (page: Page, title: string) => page.locator('.orb .kc').filter({ has: page.locator('.kc-t', { hasText: title }) });
const drawer = (page: Page) => page.locator('.orb-drawer');
const shot = async (page: Page, sel: string, name: string) => {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(250);
  await page.locator(sel).first().screenshot({ path: `${process.env.SHOTS}/${name}.png`, animations: 'disabled' });
};

for (const theme of ['dark', 'light'] as const) {
  test(`issues have their card and their panel (${theme})`, async ({ page }) => {
    await boot(page, theme);
    for (const [title, n] of [['Exporter les relevés', 42], ['Plantage', 45], ['La date', 43], ['Bouton Exporter', 41]] as const) await expect(cardOf(page, title)).toContainText(`GitHub #${n}`);
    await expect(cardOf(page, 'Plantage')).toContainText('En attente');
    await expect(cardOf(page, 'Plantage')).toContainText('L’équipe est arrêtée : relance demandée au coordinateur');
    await shot(page, '.orb', `board-${theme}`);

    await cardOf(page, 'Plantage').locator('.kc-hit').click();
    await expect(drawer(page)).toContainText('Issue GitHub #45');
    await expect(drawer(page)).toContainText('ouverte par @sacha');
    await expect(drawer(page)).toContainText(/L’équipe est arrêtée\. Ledge a demandé au coordinateur de la relancer à .+, et donnera l’issue dès que pilot-lead sera là\./);
    await expect(drawer(page)).toContainText('Issue prête à être donnée');
    // Nothing of it is in OpenRig: there is nobody to write to.
    await expect(drawer(page).locator('.orb-write')).toHaveCount(0);
    await shot(page, '.orb-drawer', `held-${theme}`);
  });

  test(`a question shows the images it cites (${theme})`, async ({ page }) => {
    await boot(page, theme);
    await cardOf(page, 'Exporter les relevés').locator('.kc-hit').click();
    const shots = drawer(page).locator('.orb-shots');
    await expect(shots.locator('img')).toHaveCount(4);
    await expect(shots).toContainText('export-dark.png');
    await expect(shots.getByRole('button', { name: '+ 3' })).toBeVisible();
    await shot(page, '.orb-drawer', `images-${theme}`);
    await shots.locator('img').first().click();
    await expect(page.getByRole('dialog').locator('img')).toBeVisible();
    if (process.env.SHOTS) { await page.waitForTimeout(250); await page.screenshot({ path: `${process.env.SHOTS}/lightbox-${theme}.png` }); }
  });
}
