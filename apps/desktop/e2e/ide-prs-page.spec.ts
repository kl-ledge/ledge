import type { Page } from '@playwright/test';
import type { PrDetail, PullRequest, Session } from '@ledge/protocol';
import { test, expect, seedAtelier } from './fixtures';
import { fakeDaemon, session, twoProjects } from './daemon';

// A request's page (docs/mockups/mr-pr/index.html, « Détail »), its tabs, in both themes. Everything here is made up.
test.setTimeout(90_000);

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const sessions: Session[] = [session('otto', { name: 'Otto', project: 'shop', cwd: '/w/shop', branch: 'feat/panier', state: 'idle' })];
const pr = (p: Partial<PullRequest> & Pick<PullRequest, 'number' | 'title'>): PullRequest => ({
  id: `gitlab.example/shop#${p.number}`, forge: 'gitlab', host: 'gitlab.example', repo: 'shop', ref: `!${p.number}`, url: `https://gitlab.example/shop/${p.number}`, branch: `feat/${p.number}`, state: 'open', target: 'main',
  headSha: 'a41c9e2', pipeline: 'ok', approvals: { given: 0, required: 1 }, mergeable: false, openThreads: 0, updatedAt: ago(p.number), sessions: [], roles: ['author'], me: 'ana.roy', author: 'ana.roy',
  approvedBy: [], changesBy: [], reviewers: [], conflict: false, comments: 0, stages: ['ok', 'ok', 'ok'], pipelineEndedAt: ago(p.number + 5), createdAt: ago(p.number + 300), ...p });
const TALK = pr({ number: 12, title: 'SHOP-142 Garder le panier quand la session expire', branch: 'feat/panier', sessions: ['otto'], openThreads: 1, comments: 6, reviewers: ['lea.martin'], approvals: { given: 1, required: 2 }, approvedBy: ['marc.petit'] });
const FAILED = pr({ number: 14, title: 'Calculer la TVA par ligne', pipeline: 'fail', stages: ['ok', 'fail', 'none'], failed: { job: 'test:integration' }, reviewers: ['marc.petit'] });
const READY = pr({ number: 16, title: 'Mettre à jour les dépendances', approvals: { given: 0, required: 0 }, mergeable: true });
const TWIN = pr({ number: 18, title: 'SHOP-142 Afficher le panier gardé', repo: 'shop-web', pipeline: 'run' });
const PATCH = `@@ -8,7 +8,9 @@ import { store } from './store';\n export interface Cart { id: string; lines: Line[] }\n \n /** Keeps a cart once its session is gone. */\n-export const keep = (cart: Cart) => store.set(cart.id, cart);\n+const TTL_MIN = 30;\n+export const keep = (cart: Cart) =>\n+  store.set(cart.id, cart, { ttl: TTL_MIN * 60 });\n \n export const drop = (id: string) => store.delete(id);\n export const read = (id: string) => store.get(id);`;
const many = (n: number) => `@@ -1,1 +1,${n + 1} @@\n import { it } from 'vitest';\n${Array.from({ length: n }, (_, i) => `+it('case ${i}', () => {});`).join('\n')}`;
/** What the files' tab meets: a big file, a long one left out, a renamed, a new, a deleted, a binary one, tests and translations. */
const FILES: PrDetail['files'] = [
  { path: 'src/cart/keep.ts', added: 3, removed: 1, patch: PATCH, print: 'p1' },
  { path: 'src/cart/restore.ts', added: 5, removed: 0, change: 'added', print: 'p2', patch: "@@ -0,0 +1,5 @@\n+// Gives the cart back at the next sign-in.\n+import { store } from './store';\n+export async function restore(id: string) {\n+  return (await store.get(id)) ?? null; // a very long line that has to scroll in one column and to wrap when it is shown side by side with the other one\n+}" },
  { path: 'src/cart/old.ts', added: 0, removed: 2, change: 'removed', print: 'p3', patch: "@@ -1,2 +0,0 @@\n-export const lost = true;\n-export default lost;" },
  { path: 'src/pay/amount.ts', from: 'src/pay/total.ts', added: 0, removed: 0, change: 'renamed', print: 'p4' },
  { path: 'src/pay/table.ts', added: 300, removed: 0, print: 'p5', patch: many(300) },
  { path: 'src/pay/rates.json', added: 9000, removed: 12, more: true, print: 'p6' },
  { path: 'src/assets/cart.png', added: 0, removed: 0, change: 'added', print: 'p7' },
  { path: 'src/locales/fr.json', added: 1, removed: 1, print: 'p8', patch: '@@ -4,3 +4,3 @@\n {\n-  "cart": "Panier"\n+  "cart": "Votre panier"\n }' },
  { path: 'test/cart/keep.test.ts', added: 24, removed: 0, print: 'p9', patch: many(24) }];
const base: Omit<PrDetail, 'pr'> = { description: '', author: 'ana.roy', reviewers: [], labels: [], issues: [], jobs: [], threads: [], files: [{ path: 'src/cart/keep.ts', added: 3, removed: 1, patch: PATCH }, { path: 'src/cart/keep.test.ts', added: 24, removed: 0 }], commits: [], mergeCommand: 'glab mr merge 16 --sha a41c9e2', mergeBlockers: [] };
const DETAILS: Record<string, Omit<PrDetail, 'pr'>> = {
  [TALK.id]: { ...base, reviewers: [{ name: 'marc.petit', state: 'approved' }, { name: 'lea.martin', state: 'pending' }], mergeBlockers: ['approvals'], files: FILES, sinceMe: { from: '5d10aa2', files: [FILES[1]!] },
    description: 'Le panier reste trente minutes après la fin de la session.\n\n## Ce qui change\n\n- le panier est écrit avec une durée ;\n- il est relu à la prochaine connexion.\n\nVoir la [note de conception](https://example.invalid/note).',
    threads: [
      { id: 't1', resolvable: true, resolved: false, file: 'src/cart/keep.ts', line: 11, code: '+const TTL_MIN = 30;', comments: [{ id: 'c1', author: 'lea.martin', at: ago(60), body: 'Le délai de **trente minutes** vient d’où ? Je préférerais une valeur lue dans la configuration.' }, { id: 'c2', author: 'ana.roy', at: ago(40), body: 'De la durée d’une session. Je la sors en configuration.' }] },
      { id: 't2', resolvable: false, resolved: false, comments: [{ id: 'c3', author: 'review.bot', at: ago(90), body: 'Review verdict: **APPROVE**\n\n| Point | Avis |\n| --- | --- |\n| Tests | présents |\n| Sécurité | rien à dire |' }] },
      { id: 't3', resolvable: true, resolved: true, comments: [{ id: 'c4', author: 'marc.petit', at: ago(120), body: 'Un test manque sur le panier vide.' }] }],
    jobs: [{ id: 'a', name: 'lint', column: 0, columnName: 'Vérifier', status: 'ok', durationS: 41 }, { id: 'b', name: 'unit', column: 1, columnName: 'Tester', status: 'ok', durationS: 187 }],
    commits: [{ sha: '5d10aa27e1', title: 'Garder le panier après la session', author: 'ana.roy', at: ago(300), url: 'https://example.invalid/c/5d10aa27e1' }, { sha: 'a41c9e27c0', title: 'Tester le panier vide', author: 'ana.roy', at: ago(100), url: 'https://example.invalid/c/a41c9e27c0' }] },
  [FAILED.id]: { ...base, reviewers: [{ name: 'marc.petit', state: 'pending' }], mergeBlockers: ['pipeline', 'approvals'], jobs: [
    { id: 'a', name: 'lint', column: 0, columnName: 'Vérifier', status: 'ok', durationS: 41 }, { id: 'b', name: 'types', column: 0, columnName: 'Vérifier', status: 'ok', durationS: 63 }, { id: 'c', name: 'test:unit', column: 1, columnName: 'Tester', status: 'ok', durationS: 187 },
    { id: 'd', name: 'test:integration', column: 1, columnName: 'Tester', status: 'fail', durationS: 251 }, { id: 'e', name: 'deploy:staging', column: 2, columnName: 'Livrer', status: 'skip' }] },
  [READY.id]: base, [TWIN.id]: base
};

async function open(page: Page, theme: 'dark' | 'light', width: number) {
  await page.setViewportSize({ width, height: 1000 });
  await page.addInitScript(t => { try { localStorage.setItem('desktop.lang', 'fr'); localStorage.setItem('desktop.theme', t); } catch { /* ignore */ } }, theme);
  await seedAtelier(page);
  await fakeDaemon(page, sessions, { projects: twoProjects, daemon: { version: '0.98.0', install: 'npm', systemd: true, forge: true, forgeDesk: true } as never,
    forge: { patches: { 'src/pay/rates.json': '@@ -1,1 +1,2 @@\n {\n+  "be": 21' }, prs: [TALK], mine: [FAILED, READY, TWIN], details: DETAILS, logs: { d: '$ pnpm test:integration\n ✓ panier vide\n ✕ TVA par ligne\nError: attendu 20,00, reçu 19,99\n    at tva.test.ts:41' } } });
  await page.goto('/');
  const activity = page.getByRole('navigation', { name: 'Barre d’activité' });
  await activity.getByRole('button', { name: 'MR et PR', exact: true }).click();
  const table = page.locator('.prs');
  await expect(table.locator('.prs-tr')).toHaveCount(4);
  await activity.getByRole('button', { name: 'Projets', exact: true }).click();
  return { page: (ref: string) => page.getByRole('tabpanel', { name: new RegExp(`^${ref}`) }),
    go: async (ref: string) => { await page.getByRole('tab', { name: 'MR et PR' }).click(); await table.locator('.prs-tr', { hasText: ref }).locator('.com').click(); } };
}

for (const [theme, width] of [['dark', 1440], ['light', 1440], ['dark', 1000], ['light', 1000]] as const) {
  test(`the page and its tabs (${theme}, ${width})`, async ({ page }) => {
    const app = await open(page, theme, width);
    const shot = async (name: string) => {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `e2e/.results/prs-page/${name}-${theme}-${width}.png`, animations: 'disabled' });
      expect.soft(await page.locator('.prp-scroll').last().evaluate(el => el.scrollWidth - el.clientWidth), name).toBeLessThanOrEqual(0);
    };
    await app.go('!12');
    const talk = app.page('!12');
    await expect(talk.locator('.prp-ln.hit')).toContainText('TTL_MIN');
    await shot('thread');
    await talk.locator('.prp-scroll').evaluate(el => { el.scrollTop = el.scrollHeight; });
    await shot('thread-end');
    await talk.getByRole('button', { name: 'Voir dans le diff' }).click();
    await expect(talk.locator('.prp-file').first().locator('.hit')).toBeInViewport();
    await shot('changes');
    const file = (path: string) => talk.getByRole('region', { name: path });
    await talk.getByRole('button', { name: 'Côte à côte' }).click();
    await talk.locator('.prp-scroll').evaluate(el => { el.scrollTop = 0; });
    await shot('changes-split');
    await talk.getByRole('button', { name: 'Unifié' }).click();
    await file('src/cart/restore.ts').getByRole('checkbox', { name: 'Vu' }).click();
    await expect(talk.locator('.prp-bar small')).toHaveText('1 sur 9 fichiers vus');
    await expect(file('src/cart/restore.ts').locator('.prp-ln')).toHaveCount(0);
    await file('src/pay/rates.json').getByRole('button', { name: 'Charger' }).click();
    await expect(file('src/pay/rates.json').locator('.add')).toContainText('21');
    await talk.locator('.prp-fl', { hasText: 'amount.ts' }).click();
    await shot('changes-kinds');
    // A file chosen in the list comes under the tools, never behind them.
    const [bar, head] = await Promise.all([talk.locator('.prp-bar').boundingBox(), file('src/pay/amount.ts').locator('header').boundingBox()]);
    expect.soft(head!.y).toBeGreaterThanOrEqual(bar!.y + bar!.height - 2);
    await talk.getByRole('checkbox', { name: /^Cacher tests/ }).click();
    await expect(talk.locator('.prp-file')).toHaveCount(7);
    await talk.getByRole('button', { name: 'Depuis ton passage' }).click();
    await expect(talk.locator('.prp-file')).toHaveCount(1);
    await talk.getByRole('tab', { name: /^Commits/ }).click();
    await expect(talk.locator('.prp-cm')).toHaveCount(2);
    await shot('commits');
    await app.go('!14');
    await expect(app.page('!14').locator('.prp-log .e').first()).toBeVisible();
    await shot('pipeline');
    // The bar's icon comes back to the view already open, beside the requests' own tabs.
    await page.getByRole('navigation', { name: 'Barre d’activité' }).getByRole('button', { name: 'MR et PR', exact: true }).click();
    await expect(page.getByRole('tab', { name: 'MR et PR' })).toHaveCount(1);
    await expect(page.getByRole('tab', { name: 'MR et PR' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tab', { name: /^!1[24]/ })).toHaveCount(2);
    await app.go('!16');
    const ready = app.page('!16');
    await expect(ready.locator('.prp-now b')).toHaveText('Prête à fusionner, mais personne ne l’a relue');
    await ready.getByRole('button', { name: 'Fusionner…' }).click();
    await shot('merge');
  });
}
