import type { Mandate, PrDetail, PrText, PrThread, PullRequest, Session } from '@ledge/protocol';
import { test, expect, seedAtelier } from './fixtures';
import { fakeDaemon, session, twoProjects } from './daemon';
import { realFonts } from './fonts';
import { installCursor, Pointer } from './zz-rec';
import { restPoint, shoot } from './zz-frame';

// « What's up ? », item `hand-over` (docs/mockups/mr-pr/index.html; the story is hand-over.story.md).
// Master copy: it runs from apps/desktop/e2e/ (docs/whats-up/README.md, « Recording »). Invented projects, people and texts only.
// The page is tall, so that both threads are laid out: the frame goes from one to the other.
test.use({ viewport: { width: 930, height: 1500 }, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
test.setTimeout(120_000);

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const OTTO = session('otto', { name: 'Otto', project: 'shop', cwd: '/w/shop', branch: 'feat/panier', state: 'idle' });
const SESSIONS: Session[] = [OTTO];
const pr = (p: Partial<PullRequest> & Pick<PullRequest, 'number' | 'title'>): PullRequest => ({
  id: `gitlab.example/shop#${p.number}`, forge: 'gitlab', host: 'gitlab.example', repo: 'shop', ref: `!${p.number}`, url: `https://gitlab.example/shop/${p.number}`, branch: `feat/${p.number}`, state: 'open', target: 'main',
  headSha: 'a41c9e2', pipeline: 'ok', approvals: { given: 0, required: 1 }, mergeable: false, openThreads: 0, updatedAt: ago(p.number), sessions: [], roles: ['author'], me: 'ana.roy', author: 'ana.roy',
  approvedBy: [], changesBy: [], reviewers: [], conflict: false, comments: 0, stages: ['ok', 'ok', 'ok'], pipelineEndedAt: ago(p.number + 5), createdAt: ago(p.number + 300), ...p });
const MINE = pr({ number: 218, title: 'Garder le panier quand la session expire', branch: 'feat/panier', reviewers: ['lea.martin'], openThreads: 2, comments: 2, sessions: ['otto'], updatedAt: ago(20), createdAt: ago(300), pipelineEndedAt: ago(25) });
const PATCH = "@@ -10,5 +10,6 @@ export function merge(a: Cart, b: Cart) {\n   for (const line of b.lines) {\n-    a.lines.push(line);\n+    const same = a.lines.find(x => x.id === line.id);\n+    if (!same) a.lines.push(line);\n   }\n   return a;\n }";
const thread = (id: string, line: number, code: string, body: string, answer?: string): PrThread => ({ id, resolvable: true, resolved: false, file: 'src/cart/merge.ts', line, code,
  comments: [{ id: `c-${id}`, author: 'lea.martin', at: ago(60), body }, ...(answer === undefined ? [] : [{ id: `a-${id}`, author: 'ana.roy', at: new Date().toISOString(), body: answer }])] });
const threads = (first?: string, second?: string) => [thread('t1', 11, '+    const same = a.lines.find(x => x.id === line.id);', 'Un panier expiré est-il ignoré ?', first),
  thread('t2', 12, '+    if (!same) a.lines.push(line);', 'Et les quantités, si l’article est déjà là ?', second)];
const DETAILS: Record<string, Omit<PrDetail, 'pr'>> = { [MINE.id]: { description: '', author: 'ana.roy', reviewers: [{ name: 'lea.martin', state: 'pending' }], labels: [], issues: [], jobs: [], threads: threads(),
  files: [{ path: 'src/cart/merge.ts', added: 2, removed: 1, patch: PATCH, print: 'p1' }], commits: [], mergeCommand: '', mergeBlockers: ['approvals'], verdicts: ['comment'], here: true } };
const FIRST = 'Bien vu : un panier expiré est ignoré.', ADDED = ' Merci !', SECOND = 'Oui, corrigé : les quantités s’additionnent.';
const offer = (id: string, threadId: string, body: string, why: string): PrText => ({ id, at: { kind: 'reply', threadId }, body, why, headSha: 'a41c9e2', by: 'otto', state: 'proposed' });
const OFFERS = [offer('r1', 't1', FIRST, 'Un panier expiré est ignoré, avec un test.'), offer('r2', 't2', SECOND, 'Les quantités s’additionnent, avec un test.')];

test('what\'s up: hand-over', async ({ page }) => {
  await seedAtelier(page);
  await realFonts(page);
  await page.addInitScript(() => {
    try {
      localStorage.setItem('desktop.lang', 'fr'); localStorage.setItem('desktop.theme', 'dark');
      localStorage.setItem('ledge.ide.layout', JSON.stringify({ sideOpen: false, sideWidth: 260, sideView: 'projects', bottom: false, bottomHeight: 200, right: false }));
    } catch { /* about:blank */ }
  });
  await installCursor(page, { x: 700, y: 420 });
  const forge = { prs: [MINE], mine: [], details: DETAILS, texts: {} as Record<string, PrText[]>, mandates: [] as Mandate[] };
  const d = await fakeDaemon(page, SESSIONS, { projects: twoProjects, daemon: { version: '0.98.0', install: 'npm', systemd: true, forge: true, forgeDesk: true, forgeReview: true, forgeMandates: true }, forge });
  const say = (mandate: Partial<Mandate>, texts: PrText[] = []) => {
    forge.mandates = [{ key: MINE.url, kind: 'fix', state: 'working', startedAt: new Date().toISOString(), session: 'otto', tool: 'claude', name: 'Otto', threads: ['t1', 't2'], followUp: false, ...mandate }];
    forge.texts = { [MINE.url]: texts };
    d.push({ type: 'forge.desk', hidden: {}, seen: {}, texts: forge.texts, mandates: forge.mandates });
  };
  await page.goto('/');
  await expect(page.locator('.ide')).toBeVisible({ timeout: 45_000 });
  await page.getByRole('navigation', { name: 'Barre d’activité' }).getByRole('button', { name: 'MR et PR', exact: true }).click();
  const table = page.locator('.prs');
  await expect(table.locator('.prs-tr')).toHaveCount(1);
  const b = (await table.boundingBox())!;
  await table.locator('.prs-tr .ttl button').click();
  const tab = page.getByRole('tabpanel', { name: /^!218/ }), now = tab.locator('.prp-now'), offers = tab.locator('.prp-ag');
  await expect(now.getByRole('button', { name: 'Confier à un agent' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);

  const top = { x: b.x + (b.width - 864) / 2, y: 104, width: 864, height: 540 };
  /** The frame that ends a little under an element. */
  const to = async (what: typeof now, under = 90) => { const box = (await what.boundingBox())!; return { ...top, y: Math.max(top.y, Math.round(box.y + box.height + under - top.height)) }; };
  const rest = await restPoint(page, top);
  const p = new Pointer(page, rest.x, rest.y);
  await p.park();
  const shot = await shoot(page, 'hand-over', top, { crf: 22 });
  const pause = (ms: number) => page.waitForTimeout(ms);

  // 1. Two open threads.
  await shot.caption('Des remarques à traiter ? Confie-les');
  await pause(2400);
  await p.click(now.getByRole('button', { name: 'Confier à un agent' }));

  // 2. Who, and what is asked.
  const box = page.getByRole('dialog', { name: 'Confier à un agent' });
  await expect(box.getByRole('radio', { name: /Déjà sur cette branche/ })).toBeChecked();
  // Its height is the frame's: its top first, under the caption, then its buttons.
  const d0 = (await box.boundingBox())!;
  await shot.caption('L’agent et la consigne sont déjà proposés', { top: true });
  await shot.look({ ...top, y: Math.round(d0.y - 58) });
  await pause(2600);
  await shot.look({ ...top, y: Math.round(d0.y + d0.height + 12 - top.height) });
  await pause(300);
  await p.click(box.getByRole('button', { name: 'Confier', exact: true }));
  await expect.poll(() => d.received.some(m => m.type === 'forge.delegate')).toBe(true);

  // 3. At work.
  say({});
  await expect(now).toContainText('Otto corrige');
  await shot.look(top);
  await shot.caption('Tu peux faire autre chose, Ledge te prévient');
  await pause(3000);

  // 4. Its answers, one under each thread.
  say({ state: 'done' }, OFFERS);
  await expect(offers).toHaveCount(2);
  await shot.caption('Relis, modifie, garde ou jette');
  await pause(1200);
  await shot.look(await to(offers.first()));
  const field = offers.first().getByRole('textbox');
  await p.click(field);
  await page.keyboard.press('Control+End');
  await field.pressSequentially(ADDED, { delay: 60 });
  await pause(700);
  shot.poster();
  await p.click(offers.first().getByRole('button', { name: 'Garder' }));
  await expect(offers.first()).toContainText('Gardé');
  await pause(900);

  // 5. The second one, then both are sent.
  await shot.look(await to(offers.last()));
  await pause(500);
  await p.click(offers.last().getByRole('button', { name: 'Garder' }));
  await pause(500);
  await shot.look(top);
  await shot.caption('Aucune réponse ne part sans ton accord');
  await pause(900);
  // The threads as the forge gives them once both are sent.
  DETAILS[MINE.id]!.threads = threads(FIRST + ADDED, SECOND);
  await p.click(now.getByRole('button', { name: 'Envoyer 2 textes' }));
  await expect.poll(() => d.received.some(m => m.type === 'forge.act')).toBe(true);
  forge.prs = [{ ...MINE, comments: 4, lastComment: { author: 'ana.roy', at: new Date().toISOString(), text: SECOND }, updatedAt: new Date().toISOString() }];
  d.push({ type: 'forge.state', prs: forge.prs, forges: [], mine: [] });
  await expect(offers).toHaveCount(0);
  await expect(tab.getByText(SECOND)).toBeVisible();
  await shot.look(await to(tab.getByText(SECOND), 130));
  await pause(2600);
  await shot.stop();
});
