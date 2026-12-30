import type { BoardCard, HumanAsk } from '@ledge/protocol';
import { test, expect, seedAtelier } from './fixtures';
import { fakeDaemon, twoProjects } from './daemon';
import { installCursor, Pointer } from './zz-rec';
import { restPoint, shoot } from './zz-frame';

// « What's up ? » 0.93.1, item `issue-watch`: the issue watch of 0.93.0 (docs/superpowers/specs/2026-12-30-issue-watch-design.md, §7).
// The cards are what the daemon's board makes of the watch's rows: the owner's ask has one, an issue given to a seat has none, so the
// story ends on the seat's own report. Master copy: it runs from apps/desktop/e2e/ (docs/whats-up/README.md, « Recording »).
test.use({ timezoneId: 'Europe/Paris', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
test.setTimeout(300_000);

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const WATCH = 'github-issues@external', LEAD = 'pilot-lead@atelier-dev';
const ask = (id: string, o: Pick<HumanAsk, 'from' | 'summary' | 'body' | 'evidenceRef' | 'questions'>): HumanAsk =>
  ({ id, kind: 'decision', alert: false, priority: 'routine', bodyTruncated: false, detail: null, createdAt: ago(0), updatedAt: ago(0), ...o });
const option = (id: string, label: string) => ({ id, label, recommended: false });

/** As `askOf` writes it (packages/ledge/src/daemon/issues/brief.ts). */
const FEATURE = ask('ask-42', {
  from: { seat: WATCH, rig: 'external', role: 'github-issues' }, summary: 'Fonctionnalité demandée, issue #42 : Exporter les rapports en CSV',
  body: ['Issue GitHub #42 : `Exporter les rapports en CSV`', 'Auteur : `@camille`', 'Lien : https://github.com/exemple/atelier/issues/42',
    'Travail existant : aucune PR, branche ni worktree qui nomme cette issue.'].join('\n\n'),
  evidenceRef: 'https://github.com/exemple/atelier/issues/42',
  questions: [{ id: 'issue', question: 'Faire l’issue #42 ?', options: [option('do', 'Faire'), option('later', 'Plus tard')], answer: null }]
});
/** A bug given without asking: the lead's report, with its question. */
const REPORT = ask('ask-43', {
  from: { seat: LEAD, rig: 'atelier-dev', role: 'lead' }, summary: 'Issue #43 reproduite : la date du rapport a un jour de retard',
  body: ['**Reproduite**, avec un test qui échoue.', '**Cause :** la date est lue en UTC, puis affichée en heure locale.', '**Correctif proposé :** garder le fuseau du rapport.'].join('\n\n'),
  evidenceRef: 'https://github.com/exemple/atelier/issues/43',
  questions: [{ id: 'go', question: 'Corriger et ouvrir la PR ?', options: [option('go', 'Oui, corrige'), option('non', 'Non')], answer: null }]
});
const cardOf = (a: HumanAsk): BoardCard => ({ id: a.id, column: 'mine', kind: 'question', since: a.createdAt, title: a.summary, asks: [a.id], updates: 0, row: a.id,
  waitsOn: { kind: 'question', text: a.questions[0]!.question, qitemId: a.id, at: a.createdAt }, holder: { seat: a.from.seat } });
const QUIET: BoardCard[] = [
  { id: 'q-1', column: 'running', kind: 'working', since: ago(12), title: 'Migration des index', asks: [], updates: 0, holder: { seat: 'dev-back@atelier-dev', activity: 'running' } },
  { id: 'q-2', column: 'delivered', kind: 'delivered', since: ago(40), title: 'Correction du nom du dépôt', asks: [], updates: 0, holder: { seat: 'dev-front@atelier-dev' } }
];
const board = (...asks: HumanAsk[]) => ({ openrig: 'ok' as const, gate: { state: 'ready' as const, isDefault: true, appAnswers: true, lastEventAt: ago(0) }, missions: [], cards: [...asks.map(cardOf), ...QUIET] });
const DAEMON = { version: '0.93.1', install: 'npm' as const, systemd: true, openrig: true, openrigAsks: true, openrigBoard: true, openrigTasks: true, openrigRig: true, ping: true };
const STATE = { installed: true, version: '0.8.4', daemon: { state: 'running', pid: 1, port: 7433 }, kernel: { state: 'ready' }, at: new Date().toISOString(), rigs: [] };

test('what\'s up: issue-watch', async ({ page }) => {
  await seedAtelier(page);
  await page.addInitScript(() => { try { localStorage.setItem('desktop.lang', 'fr'); localStorage.setItem('desktop.theme', 'dark'); } catch { /* ignore */ } });
  await installCursor(page, { x: 900, y: 450 });
  const daemon = await fakeDaemon(page, [], {
    projects: twoProjects, openrig: STATE as never, machines: [{ id: 'local', label: 'Laptop' }], daemon: DAEMON,
    asks: { channel: { state: 'ready', person: { address: 'ledge@external', name: 'ledge' }, slack: false }, asks: [] },
    board: { board: board(), details: {} }
  });
  await page.goto('/');
  await expect(page.locator('.ide')).toBeVisible({ timeout: 45_000 });
  await page.getByRole('navigation', { name: 'Barre d’activité' }).getByRole('button', { name: 'Rigs OpenRig' }).click();
  await page.getByRole('navigation', { name: 'Sections d’OpenRig' }).getByRole('button', { name: /^Missions/ }).click();
  const quiet = page.locator('.orb .kc').filter({ hasText: 'Migration des index' });
  await expect(quiet).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const start = { x: 0, y: 100, width: 800, height: 400 };
  const rest = await restPoint(page, start);
  const p = new Pointer(page, rest.x, rest.y);
  await p.park();
  await page.waitForTimeout(300);
  const shot = await shoot(page, 'issue-watch', start, { crf: 22 });
  const pause = (ms: number) => page.waitForTimeout(ms);
  const card = (a: HumanAsk) => page.locator('.orb .kc').filter({ hasText: a.summary });
  const panel = (a: HumanAsk) => page.getByRole('complementary', { name: `Carte : ${a.summary}` });

  // 1. A feature request arrives in « À toi ».
  await shot.caption('Une fonctionnalité est demandée sur GitHub : Ledge te pose la question.');
  await pause(700);
  daemon.rows({ board: board(FEATURE), details: {}, asks: [FEATURE] });
  await expect(card(FEATURE)).toBeVisible();
  // The board draws the card a moment after it is in the page: the poster must show it.
  await pause(600);
  shot.poster();
  await pause(1700);

  // 2. Who asks, and what exists already.
  await p.click(card(FEATURE).locator('.kc-hit'), 800);
  const need = panel(FEATURE).locator('.orb-need');
  await expect(need).toContainText('Faire l’issue #42 ?');
  await shot.look(need, 700);
  await shot.caption('Dans « Détails » : qui la demande, et ce qui existe déjà.');
  await p.click(need.getByRole('button', { name: 'Détails' }), 600);
  await expect(need).toContainText('@camille');
  await shot.look(need, 400);
  await pause(2300);

  // 3. « Faire »: the team gets it, and the ask leaves the board.
  await shot.caption('Choisis « Faire » : ton équipe la reçoit.');
  await p.click(panel(FEATURE).getByRole('button', { name: 'Faire', exact: true }), 800);
  await expect.poll(() => daemon.received.filter(m => m.type === 'openrig.answer').length).toBe(1);
  await pause(1700);
  daemon.rows({ board: board(), details: {}, asks: [] });
  await expect(card(FEATURE)).toHaveCount(0);

  // 4. A bug needs no choice: the team comes back with its cause and its fix.
  // The pointer comes back over the board first, inside the next frame.
  await p.to(rest.x, rest.y, 500);
  await shot.look(start, 700);
  await shot.caption('Un bug part tout seul : ton équipe revient avec la cause et le correctif.');
  await pause(500);
  daemon.rows({ board: board(REPORT), details: {}, asks: [REPORT] });
  await expect(card(REPORT)).toBeVisible();
  await pause(1000);
  await p.click(card(REPORT).locator('.kc-hit'), 700);
  const report = panel(REPORT).locator('.orb-need');
  await shot.look(report, 700);
  await p.click(report.getByRole('button', { name: 'Détails' }), 600);
  await expect(report).toContainText('Correctif proposé');
  await shot.look(report, 400);
  await pause(2800);
  await shot.stop();
});
