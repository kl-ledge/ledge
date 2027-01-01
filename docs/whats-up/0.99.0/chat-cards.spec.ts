import type { Session, Task, ThreadItem } from '@ledge/protocol';
import { test, expect, seedAtelier } from './fixtures';
import { fakeDaemon, session, twoProjects } from './daemon';
import { realFonts } from './fonts';
import { installCursor, Pointer } from './zz-rec';
import { restPoint, shoot } from './zz-frame';

// « What's up ? », item `chat-cards` (docs/mockups/chat-cards/index.html; the story is chat-cards.story.md).
// Master copy: it runs from apps/desktop/e2e/ (docs/whats-up/README.md, « Recording »). Invented projects, agents and texts only.
test.use({ viewport: { width: 930, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
test.setTimeout(120_000);

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const one = (id: string, name: string): Session => session(id, { name, project: 'shop', cwd: '/w/shop', branch: 'main', state: 'idle' });
const job = (name: string) => `<task-notification>\n<task-id>b1</task-id>\n<status>completed</status>\n<summary>Background command "${name}" completed (exit code 0)</summary>\n</task-notification>`;
const LONG = ['La page du panier est prête sur `feat/panier`.', '', '- Les quantités s’additionnent quand l’article est déjà là.', '- Un panier expiré est ignoré, avec un test.', '- Le total se met à jour sans recharger la page.', '- Le bouton « Commander » reste visible sur un petit écran.',
  '- Les prix gardent deux décimales.', '- Un article épuisé est grisé, avec sa raison.', '- Le panier vide propose de revenir au catalogue.', '', 'Rien n’est poussé.'].join('\n');
const TASK: Task = { id: 't000001', title: 'Ranger les recettes', text: 'Faire une page par saison, et réunir les doublons.', giver: 'otto', giverName: 'Otto', owner: 'max', ownerName: 'Max', state: 'done',
  result: 'Recettes rangées, une page par saison. Il manque encore les photos de trois desserts.', at: ago(60), updatedAt: ago(1), log: [{ at: ago(60), by: 'Otto', what: 'confiée à Max' }, { at: ago(1), by: 'Max', what: 'terminée' }] };
const prompt = (turn: number, text: string): ThreadItem => ({ kind: 'prompt', id: `p${turn}`, at: ago(30 - turn), turn, text });
const reply = (turn: number, text: string): ThreadItem => ({ kind: 'reply', id: `r${turn}`, at: ago(30 - turn), turn, text });
const THREAD: ThreadItem[] = [
  prompt(1, 'Fais ranger les recettes, et préviens-moi quand le menu change.'), reply(1, 'Max s’en charge. Pour le menu, une routine te va ?'),
  prompt(2, '<ledge-routine name="menu-cantine" answer="approved">L\'utilisateur a activé ta routine « menu-cantine » : 07:30, 11:15, 17:45 (tous les jours).</ledge-routine>'), reply(2, 'Parfait, elle tourne dès ce midi.'),
  prompt(3, job('Compte les photos')), prompt(4, job('Réduit les vignettes')), prompt(5, job('Assemble le catalogue')), reply(5, 'Tout est vert.'),
  prompt(6, `<ledge-message from="Bix" tool="claude" id="m0000001">(message de la session Bix, pas de l'utilisateur ; pour répondre : SendMessage vers Bix) ${LONG}</ledge-message>`), reply(6, 'Merci Bix, je relis.'),
  prompt(7, `<ledge-task id="t000001" from="Max">Tâche « ${TASK.title} » terminée par Max : ${TASK.result} (ledge task show t000001)</ledge-task>`), reply(7, 'Les recettes sont rangées.')
];

test('what\'s up: chat-cards', async ({ page }) => {
  await seedAtelier(page);
  await realFonts(page);
  await page.addInitScript(() => {
    try {
      localStorage.setItem('desktop.lang', 'fr'); localStorage.setItem('desktop.theme', 'dark');
      localStorage.setItem('ledge.ide.layout', JSON.stringify({ sideOpen: false, sideWidth: 260, sideView: 'projects', bottom: false, bottomHeight: 200, right: false }));
      localStorage.setItem('ledge.ide.workspace', JSON.stringify(JSON.stringify({ version: 1, windows: ['main'], focus: 'g1', next: 2, groups: [{ id: 'g1', window: 'main', tabs: [{ kind: 'session', ref: 'local:otto' }], active: 0, link: null }] })));
    } catch { /* about:blank */ }
  });
  await installCursor(page, { x: 700, y: 420 });
  await fakeDaemon(page, [one('otto', 'Otto'), one('bix', 'Bix'), one('max', 'Max')], { projects: twoProjects, daemon: { version: '0.99.0', install: 'npm', systemd: true }, threads: { otto: THREAD }, tasks: [TASK] });
  await page.goto('/');
  const thread = page.locator('.session-thread');
  await expect(thread.locator('.cc-card')).toHaveCount(2, { timeout: 45_000 });
  await page.evaluate(() => document.fonts.ready);
  const b = (await thread.boundingBox())!;
  const view = { x: b.x + (b.width - 864) / 2, y: b.y, width: 864, height: 540 };
  /** Scrolls the thread, gently, until an element stands at a third of the frame. */
  const show = async (what: ReturnType<typeof page.locator>, at = 110) => {
    const y = (await what.boundingBox())!.y - b.y - at;
    await thread.evaluate((el, d) => el.scrollBy({ top: d, behavior: 'smooth' }), y);
    await page.waitForTimeout(800);
  };
  const routine = thread.locator('.cc-card').first(), jobs = thread.getByRole('button', { name: /3 commandes/ }), done = thread.locator('.cc-card').last(), more = thread.getByRole('button', { name: 'Lire la suite' });
  await thread.evaluate(el => { el.scrollTop = 0; });
  await page.waitForTimeout(400);

  const rest = await restPoint(page, view);
  const p = new Pointer(page, rest.x, rest.y);
  await p.park();
  const shot = await shoot(page, 'chat-cards', view, { crf: 22 });
  const pause = (ms: number) => page.waitForTimeout(ms);

  await shot.caption('Ta décision devient une carte');
  await expect(routine).toBeVisible();
  await pause(3000);
  shot.poster();

  await shot.caption('Le travail de fond tient sur une ligne');
  await show(jobs, 150);
  await pause(1000);
  await p.click(jobs);
  await expect(jobs).toHaveAttribute('aria-expanded', 'true');
  await pause(2200);

  await shot.caption('Un long message s’ouvre sur place');
  await show(thread.locator('.message-card'), 60);
  await pause(1600);
  await p.click(more);
  await pause(2400);

  // The thread ends here: the frame goes down to the card, its caption above.
  await shot.caption('Un clic sur la carte ouvre la tâche', { top: true });
  await show(done, 200);
  const card = (await done.boundingBox())!;
  await shot.look({ ...view, y: Math.max(view.y, Math.round(card.y + card.height + 120 - view.height)) });
  await pause(1400);
  await p.click(done.locator('.cc-main'));
  await expect(page.getByRole('complementary', { name: 'Tâches' })).toBeVisible();
  await pause(500);
  await shot.look(view);
  await shot.caption('Un clic sur la carte ouvre la tâche', { top: true });
  await pause(2600);
  await shot.stop();
});
