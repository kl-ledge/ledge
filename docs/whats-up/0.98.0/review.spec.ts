import type { PrDetail, PrThread, PullRequest, Session } from '@ledge/protocol';
import { test, expect, seedAtelier } from './fixtures';
import { fakeDaemon, session, twoProjects } from './daemon';
import { realFonts } from './fonts';
import { installCursor, Pointer } from './zz-rec';
import { restPoint, shoot } from './zz-frame';

// « What's up ? », item `review` (docs/mockups/mr-pr/index.html; story approved by the owner 2026-12-31, review.story.md).
// Master copy: it runs from apps/desktop/e2e/ (docs/whats-up/README.md, « Recording »). Invented projects, people and texts only.
// The page is tall, so that the review and the file under it are both laid out: the frame goes from one to the other.
test.use({ viewport: { width: 930, height: 1500 }, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
test.setTimeout(120_000);

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const SESSIONS: Session[] = [session('otto', { name: 'Otto', project: 'shop', cwd: '/w/shop', branch: 'main', state: 'idle' })];
const pr = (p: Partial<PullRequest> & Pick<PullRequest, 'number' | 'title'>): PullRequest => ({
  id: `gitlab.example/shop#${p.number}`, forge: 'gitlab', host: 'gitlab.example', repo: 'shop', ref: `!${p.number}`, url: `https://gitlab.example/shop/${p.number}`, branch: `feat/${p.number}`, state: 'open', target: 'main',
  headSha: 'a41c9e2', pipeline: 'ok', approvals: { given: 0, required: 1 }, mergeable: false, openThreads: 0, updatedAt: ago(p.number), sessions: [], roles: ['author'], me: 'ana.roy', author: 'ana.roy',
  approvedBy: [], changesBy: [], reviewers: [], conflict: false, comments: 0, stages: ['ok', 'ok', 'ok'], pipelineEndedAt: ago(p.number + 5), createdAt: ago(p.number + 300), ...p });
const REVIEW = pr({ number: 80, title: 'Limiter les essais de connexion', branch: 'feat/essais', roles: ['reviewer'], author: 'lea.martin', reviewers: ['ana.roy'] });
const LONELY = pr({ number: 61, title: 'Exporter les commandes en CSV' });
const PATCH = "@@ -4,7 +4,10 @@ import { store } from './store';\n const KEY = 'login';\n \n /** Compte les essais ratés d'une adresse. */\n-export const failed = (ip: string) => store.add(KEY + ip);\n+const MAX = 5;\n+export const failed = async (ip: string) => {\n+  if ((await store.add(KEY + ip)) > MAX) throw new Error('refusé');\n+};\n \n export const forget = (ip: string) => store.delete(KEY + ip);\n export const count = (ip: string) => store.get(KEY + ip);";
const FIRST = 'Une valeur lue dans la configuration ?', SECOND = 'Dis plutôt quand réessayer.', NOTE = 'Presque prêt, deux points à voir.';
const base: Omit<PrDetail, 'pr'> = { description: '', author: 'lea.martin', reviewers: [], labels: [], issues: [], jobs: [], threads: [], files: [], commits: [], mergeCommand: '', mergeBlockers: [] };
const DETAILS: Record<string, Omit<PrDetail, 'pr'>> = {
  [REVIEW.id]: { ...base, verdicts: ['comment', 'changes', 'approve'], files: [{ path: 'src/login/attempts.ts', added: 4, removed: 1, patch: PATCH, print: 'p1' }] },
  [LONELY.id]: { ...base, author: 'ana.roy', verdicts: ['comment'] }
};
const thread = (id: string, line: number, code: string, body: string): PrThread => ({ id, resolvable: true, resolved: false, file: 'src/login/attempts.ts', line, code, comments: [{ id: `c${id}`, author: 'ana.roy', at: new Date().toISOString(), body }] });

test('what\'s up: review', async ({ page }) => {
  await seedAtelier(page);
  await realFonts(page);
  await page.addInitScript(() => {
    try {
      localStorage.setItem('desktop.lang', 'fr'); localStorage.setItem('desktop.theme', 'dark');
      localStorage.setItem('ledge.ide.layout', JSON.stringify({ sideOpen: false, sideWidth: 260, sideView: 'projects', bottom: false, bottomHeight: 200, right: false }));
    } catch { /* about:blank */ }
  });
  await installCursor(page, { x: 700, y: 420 });
  const forge = { prs: [], mine: [LONELY, REVIEW], details: DETAILS, texts: {}, people: [{ login: 'marc.petit', name: 'Marc Petit', knows: true }, { login: 'lea.martin', name: 'Lea Martin', knows: true }] };
  const d = await fakeDaemon(page, SESSIONS, { projects: twoProjects, daemon: { version: '0.98.0', install: 'npm', systemd: true, forge: true, forgeDesk: true, forgeReview: true } as never, forge });
  await page.goto('/');
  await expect(page.locator('.ide')).toBeVisible({ timeout: 45_000 });
  await page.getByRole('navigation', { name: 'Barre d’activité' }).getByRole('button', { name: 'MR et PR', exact: true }).click();
  const table = page.locator('.prs'), row = (title: string) => table.locator('.prs-tr', { hasText: title });
  await expect(table.locator('.prs-tr')).toHaveCount(2);
  const b = (await table.boundingBox())!;
  await row(REVIEW.title).locator('.ttl button').click();
  const tab = page.getByRole('tabpanel', { name: /^!80/ }), panel = tab.getByRole('region', { name: 'Ta review' }), file = tab.getByRole('region', { name: 'src/login/attempts.ts' });
  await expect(panel).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);

  const top = { x: b.x + (b.width - 864) / 2, y: 40, width: 864, height: 540 };
  /** The frame that shows an element from a little above it. */
  const on = async (what: typeof file, above = 14) => ({ ...top, y: Math.round((await what.boundingBox())!.y - above) });
  const rest = await restPoint(page, top);
  const p = new Pointer(page, rest.x, rest.y);
  await p.park();
  const shot = await shoot(page, 'review', await on(file, 60), { crf: 22 });
  const pause = (ms: number) => page.waitForTimeout(ms);
  const plus = (n: number) => file.getByRole('button', { name: `Commenter la ligne ${n}`, exact: true });
  const field = file.getByRole('textbox', { name: 'Texte du commentaire' });
  const comment = async (code: string, n: number, body: string) => {
    await p.over(file.locator('.prp-ln', { hasText: code }), 700);
    await pause(250);
    await p.click(plus(n));
    await expect(field).toBeFocused();
    await field.pressSequentially(body, { delay: 26 });
    await pause(450);
  };

  // 1. A line, its « + ».
  await shot.caption('Clique sur + pour commenter une ligne');
  await pause(600);
  await comment('const MAX', 7, FIRST);

  // 2. Kept: it waits in the review.
  await shot.caption('Ton commentaire attend dans ta review');
  await p.click(file.getByRole('button', { name: 'Garder' }));
  await shot.look(await on(panel));
  await expect(panel).toContainText('1 sur 1 gardé');
  await pause(1500);

  // 3. A second one.
  await shot.caption('Rien ne part avant que tu publies');
  await shot.look(await on(file, -70));
  await comment('throw new Error', 9, SECOND);
  await p.click(file.getByRole('button', { name: 'Garder' }));

  // 4. A word on the whole, and what the review says.
  await shot.look(await on(panel));
  await shot.caption('Ajoute un message et ton avis');
  const note = panel.getByRole('textbox', { name: 'Message général' });
  await p.click(note);
  await note.pressSequentially(NOTE, { delay: 26 });
  await p.click(panel.getByRole('radio', { name: 'Demander des changements' }));
  await pause(600);
  shot.poster();
  await pause(300);

  // 5. All at once; the comments are then in the thread.
  await shot.caption('Tout part en une fois');
  DETAILS[REVIEW.id]!.threads = [thread('t1', 7, '+const MAX = 5;', FIRST), thread('t2', 9, "+  if ((await store.add(KEY + ip)) > MAX) throw new Error('refusé');", SECOND)];
  await p.click(panel.getByRole('button', { name: 'Publier avec 2 commentaires' }));
  await expect.poll(() => d.received.some(m => m.type === 'forge.act')).toBe(true);
  // The forge's answer: the request as it is now.
  const now: PullRequest = { ...REVIEW, openThreads: 2, comments: 2, changesBy: ['ana.roy'], lastComment: { author: 'ana.roy', at: new Date().toISOString(), text: SECOND }, updatedAt: new Date().toISOString() };
  forge.mine = [LONELY, now];
  d.push({ type: 'forge.state', prs: [], forges: [], mine: forge.mine });
  await expect(tab.locator('.prp-now b')).toHaveText('Changements demandés par toi');
  await shot.look(top);
  await p.click(tab.getByRole('tab', { name: /^Fil/ }));
  await shot.look({ ...top, y: 230 });
  await pause(1800);

  // 6. A reviewer, from the table.
  await shot.look(top);
  await p.click(page.getByRole('tab', { name: 'MR et PR' }));
  await shot.caption('Demande une review depuis le tableau');
  await pause(600);
  await p.click(row(LONELY.title).getByRole('button', { name: 'Choisir un relecteur' }));
  const box = page.getByRole('dialog', { name: 'Demander une review' });
  await expect(box.getByRole('radio')).toHaveCount(2);
  await shot.look(await on(box, 40));
  await pause(1300);
  await p.click(box.getByRole('button', { name: 'Demander', exact: true }));
  await expect(box).toHaveCount(0);
  forge.mine = [{ ...LONELY, reviewers: ['marc.petit'], updatedAt: new Date().toISOString() }, now];
  d.push({ type: 'forge.state', prs: [], forges: [], mine: forge.mine });
  await shot.look(top);
  await pause(1800);
  await shot.stop();
});
