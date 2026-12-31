import type { Browser } from '@playwright/test';
import type { BoardCard, HumanAsk } from '@ledge/protocol';
import { test, expect, seedAtelier } from './fixtures';
import { fakeDaemon, twoProjects } from './daemon';
import { installCursor, Pointer } from './zz-rec';
import { restPoint, shoot } from './zz-frame';

// « What's up ? » 0.95.0, item `issue-cards` (docs/superpowers/specs/2026-12-30-issue-cards-design.md): an issue given to a team has its
// card, a question brings that card to « À toi », and the images the question cites show. Story approved by the owner on 2026-12-30.
// Master copy: it runs from apps/desktop/e2e/ (docs/whats-up/README.md, « Recording »).
test.use({ timezoneId: 'Europe/Paris', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
test.setTimeout(300_000);

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const LEAD = 'pilot-lead@atelier-dev', TITLE = 'Le bouton Exporter est invisible en sombre';
const URL_43 = 'https://github.com/exemple/atelier/issues/43';
const PATHS = ['export-sombre.png', 'export-clair.png'].map(n => `/home/moi/atelier/docs/${n}`);
/** The captures the question cites: the report's page of a made-up app, its « Exporter » button readable in both themes. */
const report = (dark: boolean) => `<body style="margin:0;font:16px system-ui;background:${dark ? '#1b1f27' : '#fff'};color:${dark ? '#e8eaf0' : '#1b1f27'}">
  <div style="padding:28px 32px"><div style="display:flex;align-items:center;justify-content:space-between"><b style="font-size:24px">Rapport de décembre</b>
  <span style="background:#3b82f6;color:#fff;padding:10px 20px;border-radius:8px;font-weight:600">Exporter</span></div>
  ${[['Commandes', '1 284'], ['Livrées', '1 197'], ['En retard', '87']].map(([k, v]) => `<div style="display:flex;justify-content:space-between;padding:16px 4px;margin-top:10px;border-bottom:1px solid ${dark ? '#343b48' : '#dfe3ea'}"><span>${k}</span><b>${v}</b></div>`).join('')}</div></body>`;
async function captures(browser: Browser): Promise<string[]> {
  const page = await browser.newPage({ viewport: { width: 640, height: 320 }, deviceScaleFactor: 1 }), out: string[] = [];
  for (const dark of [true, false]) { await page.setContent(report(dark)); out.push((await page.screenshot()).toString('base64')); }
  await page.close();
  return out;
}
const ID = (i: number) => String(i + 1).repeat(64);

const ASK: HumanAsk = {
  id: 'ask-43', kind: 'decision', alert: false, priority: 'routine', from: { seat: LEAD, rig: 'atelier-dev', role: 'pilot.lead' }, summary: 'Correctif de l’issue #43',
  body: `Le bouton est corrigé, en sombre et en clair.\n\n${PATHS.map(p => `- ${p}`).join('\n')}`, bodyTruncated: false, detail: null, evidenceRef: null, createdAt: ago(0), updatedAt: ago(0),
  questions: [{ id: 'q', question: 'Le rendu te convient ?', options: [{ id: 'y', label: 'Oui', recommended: true }, { id: 'n', label: 'Non', recommended: false }], answer: null }],
  images: PATHS.map((path, i) => ({ id: ID(i), mime: 'image/png' as const, width: 640, height: 320, bytes: 9000, preview: false, path }))
};
const ISSUE: BoardCard = {
  id: 'q43', column: 'running', kind: 'working', since: ago(6), title: TITLE, asks: [], updates: 0, lead: LEAD, holder: { seat: 'dev-front@atelier-dev', activity: 'running' },
  issue: { number: 43, url: URL_43, author: 'camille' }
};
const ASKING: BoardCard = { ...ISSUE, column: 'mine', kind: 'question', since: ago(0), asks: [ASK.id], holder: { seat: LEAD }, waitsOn: { kind: 'question', text: 'Le rendu te convient ?', qitemId: ASK.id, at: ago(0) } };
const QUIET: BoardCard[] = [
  { id: 'q41', column: 'delivered', kind: 'delivered', since: ago(40), title: 'La date du rapport a un jour de retard', asks: [], updates: 0, lead: LEAD, holder: { seat: LEAD }, fact: 'PR #47 fusionnée', issue: { number: 41, url: 'https://github.com/exemple/atelier/issues/41', author: 'sacha' } }
];
const board = (issue: BoardCard) => ({ openrig: 'ok' as const, gate: { state: 'ready' as const, isDefault: true, appAnswers: true, lastEventAt: ago(0) }, missions: [], cards: [issue, ...QUIET] });
const DETAILS = { q43: { id: 'q43', thread: [], proofs: [], history: [], tasks: [], request: { at: ago(9), text: 'En thème sombre, le bouton Exporter a la couleur du fond : on ne le voit pas.', followups: [], answers: [] } } };
const DAEMON = { version: '0.95.0', install: 'npm' as const, systemd: true, openrig: true, openrigAsks: true, openrigBoard: true, openrigTasks: true, openrigRig: true, ping: true };
const STATE = { installed: true, version: '0.8.4', daemon: { state: 'running', pid: 1, port: 7433 }, kernel: { state: 'ready' }, at: new Date().toISOString(), rigs: [] };

test('what\'s up: issue-cards', async ({ page, browser }) => {
  const data = await captures(browser);
  await seedAtelier(page);
  await page.addInitScript(() => { try { localStorage.setItem('desktop.lang', 'fr'); localStorage.setItem('desktop.theme', 'dark'); } catch { /* ignore */ } });
  await installCursor(page, { x: 900, y: 450 });
  const daemon = await fakeDaemon(page, [], {
    projects: twoProjects, openrig: STATE as never, machines: [{ id: 'local', label: 'Laptop' }], daemon: DAEMON,
    asks: { channel: { state: 'ready', person: { address: 'ledge@external', name: 'ledge' }, slack: false }, asks: [] },
    board: { board: board(ISSUE), details: DETAILS },
    images: Object.fromEntries(PATHS.map((_, i) => [ID(i), { mime: 'image/png' as const, data: data[i]! }]))
  } as never);
  await page.goto('/');
  await expect(page.locator('.ide')).toBeVisible({ timeout: 45_000 });
  await page.getByRole('navigation', { name: 'Barre d’activité' }).getByRole('button', { name: 'Rigs OpenRig' }).click();
  await page.getByRole('navigation', { name: 'Sections d’OpenRig' }).getByRole('button', { name: /^Missions/ }).click();
  const card = page.locator('.orb .kc').filter({ hasText: TITLE });
  await expect(card).toContainText('GitHub #43');
  await page.evaluate(() => document.fonts.ready);
  const start = { x: 576, y: 100, width: 832, height: 400 };
  const rest = await restPoint(page, start);
  const p = new Pointer(page, rest.x, rest.y);
  await p.park();
  await page.waitForTimeout(300);
  const shot = await shoot(page, 'issue-cards', start, { crf: 22 });
  const pause = (ms: number) => page.waitForTimeout(ms);
  const panel = page.locator('.orb-drawer');

  // 1. The issue the team works on has its card.
  await shot.caption('Chaque issue confiée à ton équipe a sa carte.');
  await pause(600);
  shot.poster();
  await pause(2000);

  // 2. Its link, its author and its text.
  await p.click(card.locator('.kc-hit'), 800);
  await expect(panel).toContainText('Issue GitHub #43');
  await shot.caption('Le lien, l’auteur et le texte de l’issue sont là.');
  await pause(900);
  await p.click(panel.getByRole('tab', { name: 'Demande' }), 600);
  await expect(panel).toContainText('on ne le voit pas');
  await pause(2300);
  await p.click(panel.locator('.orb-x'), 600);
  await expect(panel).toHaveCount(0);

  // 3. The team asks: the same card goes to « À toi ».
  await shot.caption('');
  const left = { x: 0, y: 100, width: 800, height: 400 };
  await p.to(700, 520, 400);
  await shot.look(left, 700);
  await shot.caption('L’équipe a une question : la carte vient à toi.');
  await pause(500);
  daemon.rows({ board: board(ASKING), details: DETAILS, asks: [ASK] });
  await expect(card).toContainText('Le rendu te convient ?');
  await pause(2200);

  // 4. The images it cites, one enlarged.
  await p.click(card.locator('.kc-hit'), 700);
  const need = panel.locator('.orb-need');
  await expect(need.locator('.orb-shots img')).toHaveCount(2);
  await shot.look(need, 700);
  await shot.caption('Les captures s’affichent, un clic les agrandit.');
  await pause(1300);
  await p.click(need.locator('.orb-shots img').first(), 700);
  const big = page.getByRole('dialog').locator('img');
  await expect(big).toBeVisible();
  await shot.look(big, 500);
  await pause(2400);
  await shot.stop();
});
