import type { PrDetail, PullRequest, Session } from '@ledge/protocol';
import { test, expect, seedAtelier } from './fixtures';
import { fakeDaemon, session, twoProjects } from './daemon';
import { realFonts } from './fonts';
import { installCursor, Pointer } from './zz-rec';
import { restPoint, shoot } from './zz-frame';

// « What's up ? », item `requests` (docs/mockups/mr-pr/index.html; story approved by the owner 2026-12-31, requests.story.md).
// Master copy: it runs from apps/desktop/e2e/ (docs/whats-up/README.md, « Recording »). Invented projects, people and texts only.
test.use({ viewport: { width: 930, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
test.setTimeout(120_000);

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const SESSIONS: Session[] = [session('otto', { name: 'Otto', project: 'shop', cwd: '/w/shop', branch: 'feat/panier', state: 'idle' })];
const pr = (p: Partial<PullRequest> & Pick<PullRequest, 'number' | 'title'>): PullRequest => {
  const repo = p.repo ?? 'shop';
  return { id: `gitlab.example/${repo}#${p.number}`, forge: 'gitlab', host: 'gitlab.example', repo, ref: `!${p.number}`, url: `https://gitlab.example/${repo}/${p.number}`, branch: `feat/${p.number}`, state: 'open', target: 'main',
    headSha: 'a41c9e2', pipeline: 'ok', approvals: { given: 0, required: 1 }, mergeable: false, openThreads: 0, updatedAt: ago(p.number), sessions: [], roles: ['author'], me: 'ana.roy', author: 'ana.roy',
    approvedBy: [], changesBy: [], reviewers: [], conflict: false, comments: 0, stages: ['ok', 'ok', 'ok'], pipelineEndedAt: ago(p.number + 5), createdAt: ago(p.number + 300), ...p };
};
const ASK = 'Le délai de trente minutes vient d’où ? Je préférerais une valeur lue dans la configuration.';
const CART = pr({ number: 12, title: 'Garder le panier quand la session expire', branch: 'feat/panier', sessions: ['otto'], openThreads: 1, comments: 2, reviewers: ['lea.martin'], approvals: { given: 1, required: 2 }, approvedBy: ['marc.petit'],
  lastComment: { author: 'lea.martin', at: ago(20), text: ASK } });
const READY = pr({ number: 41, title: 'Afficher le délai de livraison', repo: 'shop-web', approvals: { given: 1, required: 1 }, approvedBy: ['marc.petit'], mergeable: true });
const HIDE = pr({ number: 55, title: 'Relances de paiement', conflict: true, reviewers: ['lea.martin'] });
const REVIEW = pr({ number: 80, title: 'Limiter les essais de connexion', roles: ['reviewer'], author: 'lea.martin', reviewers: ['ana.roy'] });
const KEEP = `@@ -8,7 +8,9 @@ import { store } from './store';\n export interface Cart { id: string; lines: Line[] }\n \n /** Garde un panier après la session. */\n-export const keep = (cart: Cart) => store.set(cart.id, cart);\n+const TTL_MIN = 30;\n+export const keep = (cart: Cart) =>\n+  store.set(cart.id, cart, { ttl: TTL_MIN * 60 });\n \n export const drop = (id: string) => store.delete(id);\n export const read = (id: string) => store.get(id);`;
const RESTORE = "@@ -0,0 +1,5 @@\n+import { read } from './keep';\n+\n+// Rend le panier à la prochaine connexion.\n+export const restore = async (id: string) =>\n+  (await read(id)) ?? null;";
const base: Omit<PrDetail, 'pr'> = { description: '', author: 'ana.roy', reviewers: [], labels: [], issues: [], jobs: [], threads: [], files: [], commits: [], mergeCommand: '', mergeBlockers: [] };
const DETAILS: Record<string, Omit<PrDetail, 'pr'>> = {
  [CART.id]: { ...base, reviewers: [{ name: 'marc.petit', state: 'approved' }, { name: 'lea.martin', state: 'pending' }], mergeBlockers: ['approvals'], description: 'Le panier reste trente minutes après la fin de la session.',
    files: [{ path: 'src/cart/keep.ts', added: 3, removed: 1, patch: KEEP, print: 'p1' }, { path: 'src/cart/restore.ts', added: 5, removed: 0, change: 'added', patch: RESTORE, print: 'p2' }],
    threads: [{ id: 't1', resolvable: true, resolved: false, file: 'src/cart/keep.ts', line: 11, code: '+const TTL_MIN = 30;', comments: [{ id: 'c1', author: 'lea.martin', at: ago(20), body: ASK }] }] },
  [READY.id]: { ...base, reviewers: [{ name: 'marc.petit', state: 'approved' }], mergeCommand: 'glab mr merge 41 --sha a41c9e2 --yes' }
};

test('what\'s up: requests', async ({ page }) => {
  await seedAtelier(page);
  await realFonts(page);
  await page.addInitScript(() => {
    try {
      localStorage.setItem('desktop.lang', 'fr'); localStorage.setItem('desktop.theme', 'dark');
      localStorage.setItem('ledge.ide.layout', JSON.stringify({ sideOpen: false, sideWidth: 260, sideView: 'projects', bottom: false, bottomHeight: 200, right: false }));
    } catch { /* about:blank */ }
  });
  await installCursor(page, { x: 700, y: 420 });
  const forge = { prs: [CART], mine: [READY, HIDE, REVIEW], details: DETAILS };
  const d = await fakeDaemon(page, SESSIONS, { projects: twoProjects, daemon: { version: '0.98.0', install: 'npm', systemd: true, forge: true, forgeDesk: true } as never, forge });
  await page.goto('/');
  await expect(page.locator('.ide')).toBeVisible({ timeout: 45_000 });
  await page.getByRole('navigation', { name: 'Barre d’activité' }).getByRole('button', { name: 'MR et PR', exact: true }).click();
  const table = page.locator('.prs'), row = (title: string) => table.locator('.prs-tr', { hasText: title });
  await expect(table.locator('.prs-tr')).toHaveCount(4);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);

  const b = (await table.boundingBox())!;
  const frame = { x: b.x + (b.width - 864) / 2, y: 40, width: 864, height: 540 };
  const rest = await restPoint(page, frame);
  const p = new Pointer(page, rest.x, rest.y);
  await p.park();
  const shot = await shoot(page, 'requests', frame, { crf: 22 });
  const pause = (ms: number) => page.waitForTimeout(ms);

  // 1. The table; the pointer goes down « État ».
  await shot.caption('Un tableau dit où en est chaque demande');
  await pause(1300);
  for (const r of [CART, READY, HIDE]) { await p.over(row(r.title).locator('.go > span'), 600); await pause(350); }
  await pause(500);

  // 2. One leaves.
  await shot.caption('Masque ce qui ne t’intéresse plus');
  await pause(700);
  await p.click(row(HIDE.title).getByRole('button', { name: 'Masquer' }));
  await expect(row(HIDE.title)).toHaveCount(0);
  await pause(1500);

  // 3. The page, its thread and the line it speaks of.
  await p.click(row(CART.title).locator('.ttl button'));
  const cart = page.getByRole('tabpanel', { name: /^!12/ });
  await expect(cart.locator('.prp-ln.hit')).toContainText('TTL_MIN');
  await shot.caption('Chaque commentaire vient avec sa ligne de code');
  await pause(500);
  await shot.look({ ...frame, y: 150 });
  await pause(3000);

  // 4. In its file, then side by side.
  await shot.caption('Lis les fichiers, en une ou deux colonnes');
  await p.click(cart.getByRole('button', { name: 'Voir dans le diff' }));
  const keep = cart.getByRole('region', { name: 'src/cart/keep.ts' });
  await expect(keep.locator('.hit')).toBeInViewport();
  // The files are lower on the page: the frame goes down to them.
  const files = (await cart.locator('.prp-bar').boundingBox())!;
  await shot.look({ ...frame, y: files.y - 12 });
  await pause(1900);
  await p.click(cart.getByRole('button', { name: 'Côte à côte' }));
  await pause(2300);

  // 5. Read: it folds, and it counts.
  await shot.caption('Coche ce que tu as lu');
  await p.click(keep.getByRole('checkbox', { name: 'Vu' }));
  await expect(cart.locator('.prp-bar small')).toHaveText('1 sur 2 fichiers vus');
  await pause(2400);

  // 6. Another one, ready: the exact command, then merged.
  await shot.look(frame);
  await p.click(page.getByRole('tab', { name: 'MR et PR' }));
  await shot.caption('Fusionne quand tout est prêt');
  await pause(600);
  await p.click(row(READY.title).getByRole('button', { name: 'Fusionner…' }));
  const ready = page.getByRole('tabpanel', { name: /^!41/ });
  const confirm = ready.getByRole('group', { name: 'Fusionner !41 dans main ?' });
  await expect(confirm).toBeVisible();
  await pause(2000);
  await p.click(confirm.getByRole('button', { name: 'Fusionner', exact: true }));
  await expect.poll(() => d.received.some(m => m.type === 'forge.act')).toBe(true);
  const merged: PullRequest = { ...READY, state: 'merged', updatedAt: new Date().toISOString() };
  forge.mine = [merged, HIDE, REVIEW];
  d.push({ type: 'forge.state', prs: forge.prs, forges: [], mine: forge.mine });
  await expect(ready.locator('.prp-now b')).toHaveText('Fusionnée dans main');
  await pause(2400);
  await shot.stop();
});
