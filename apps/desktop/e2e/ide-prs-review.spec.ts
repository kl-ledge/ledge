import type { Page } from '@playwright/test';
import type { PrDetail, PrText, PullRequest, Session } from '@ledge/protocol';
import { test, expect, seedAtelier } from './fixtures';
import { fakeDaemon, session, twoProjects } from './daemon';

// The user's review of a request, and « Choisir un relecteur » (docs/mockups/mr-pr/index.html), in both themes. Everything here is made up,
// and nothing is written on a real forge.
test.setTimeout(60_000);

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const sessions: Session[] = [session('otto', { name: 'Otto', project: 'shop', cwd: '/w/shop', branch: 'main', state: 'idle' })];
const pr = (p: Partial<PullRequest> & Pick<PullRequest, 'number' | 'title'>): PullRequest => ({
  id: `gitlab.example/shop#${p.number}`, forge: 'gitlab', host: 'gitlab.example', repo: 'shop', ref: `!${p.number}`, url: `https://gitlab.example/shop/${p.number}`, branch: `feat/${p.number}`, state: 'open', target: 'main',
  headSha: 'a41c9e2', pipeline: 'ok', approvals: { given: 0, required: 1 }, mergeable: false, openThreads: 0, updatedAt: ago(p.number), sessions: [], roles: ['author'], me: 'ana.roy', author: 'ana.roy',
  approvedBy: [], changesBy: [], reviewers: [], conflict: false, comments: 0, stages: ['ok', 'ok', 'ok'], pipelineEndedAt: ago(p.number + 5), createdAt: ago(p.number + 300), ...p });
const REVIEW = pr({ number: 80, title: 'Limiter les essais de connexion', roles: ['reviewer'], author: 'lea.martin', reviewers: ['ana.roy'] });
const LONELY = pr({ number: 61, title: 'Exporter les commandes en CSV' });
const READY = pr({ number: 41, title: 'Afficher le délai de livraison', approvals: { given: 1, required: 1 }, approvedBy: ['marc.petit'], mergeable: true });
const PATCH = "@@ -4,7 +4,10 @@ import { store } from './store';\n const KEY = 'login';\n \n /** Counts the failed sign-ins of an address. */\n-export const failed = (ip: string) => store.add(KEY + ip);\n+const MAX = 5;\n+export const failed = async (ip: string) => {\n+  if ((await store.add(KEY + ip)) > MAX) throw new Error('too many attempts, try again later');\n+};\n \n export const forget = (ip: string) => store.delete(KEY + ip);\n export const count = (ip: string) => store.get(KEY + ip);";
const TEST = "@@ -0,0 +1,4 @@\n+import { it } from 'vitest';\n+import { failed } from './attempts';\n+\n+it('refuses the sixth one', () => failed('10.0.0.1'));";
const base: Omit<PrDetail, 'pr'> = { description: '', author: 'lea.martin', reviewers: [], labels: [], issues: [], jobs: [], threads: [], files: [], commits: [], mergeCommand: '', mergeBlockers: [] };
const DETAILS: Record<string, Omit<PrDetail, 'pr'>> = {
  [REVIEW.id]: { ...base, verdicts: ['comment', 'changes', 'approve'], files: [{ path: 'src/login/attempts.ts', added: 4, removed: 1, patch: PATCH, print: 'p1' }, { path: 'src/login/attempts.test.ts', added: 4, removed: 0, change: 'added', patch: TEST, print: 'p2' }] },
  [LONELY.id]: { ...base, author: 'ana.roy', verdicts: ['comment'] }, [READY.id]: { ...base, author: 'ana.roy', verdicts: ['comment'], reviewers: [{ name: 'marc.petit', state: 'approved' }] }
};
const PEOPLE = [{ login: 'lea.martin', name: 'Lea Martin', knows: true }, { login: 'marc.petit', name: 'Marc Petit', knows: true }, { login: 'sam.dubois', name: 'Sam Dubois', knows: false }];

async function boot(page: Page, theme: 'dark' | 'light' = 'dark', width = 1440, lang: 'fr' | 'en' = 'fr') {
  await page.setViewportSize({ width, height: 1000 });
  await page.addInitScript(([t, l]) => { try { localStorage.setItem('desktop.lang', l!); localStorage.setItem('desktop.theme', t!); } catch { /* ignore */ } }, [theme, lang]);
  await seedAtelier(page);
  const forge = { prs: [], mine: [REVIEW, LONELY, READY], details: DETAILS, people: PEOPLE, texts: {} as Record<string, PrText[]>, actFails: {} as Record<string, { message: string; code?: string }>, textDelayMs: 0 };
  const daemon = await fakeDaemon(page, sessions, { projects: twoProjects, daemon: { version: '0.98.0', install: 'npm', systemd: true, forge: true, forgeDesk: true, forgeReview: true }, forge });
  await page.goto('/');
  const activity = page.getByRole('navigation', { name: lang === 'fr' ? 'Barre d’activité' : 'Activity bar' });
  await activity.getByRole('button', { name: lang === 'fr' ? 'MR et PR' : 'MRs and PRs', exact: true }).click();
  await expect(page.locator('.prs-tr')).toHaveCount(3);
  await activity.getByRole('button', { name: lang === 'fr' ? 'Projets' : 'Projects', exact: true }).click();
  return { daemon, forge, row: (title: string) => page.locator('.prs-tr', { hasText: title }), tab: (ref: string) => page.getByRole('tabpanel', { name: new RegExp(`^${ref}`) }) };
}

test('a review from its first comment to its publication, kept over a reload', async ({ page }) => {
  const app = await boot(page);
  await app.row(REVIEW.title).locator('.com').click();
  const review = app.tab('!80');
  await review.locator('.prp-ln', { hasText: 'const MAX' }).hover();
  await review.getByRole('button', { name: 'Commenter la ligne 7', exact: true }).first().click();
  const field = review.getByRole('textbox', { name: 'Texte du commentaire' });
  await expect(field).toBeFocused();
  await field.pressSequentially('Pourquoi 5 ?');
  await expect.poll(() => JSON.stringify(app.forge.texts)).toContain('Pourquoi 5 ?');
  await page.reload();
  await page.getByRole('navigation', { name: 'Barre d’activité' }).getByRole('button', { name: 'MR et PR', exact: true }).click();
  await app.row(REVIEW.title).locator('.com').click();
  await expect(field).toHaveValue('Pourquoi 5 ?');
  await review.getByRole('button', { name: 'Garder' }).click();
  // By the keyboard, from the « + » reached: down to the next line, then written there.
  await review.getByRole('button', { name: 'Commenter la ligne 7', exact: true }).first().focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Et sans await ?');
  await page.keyboard.press('Control+Enter');
  const panel = review.getByRole('region', { name: 'Ta review' });
  await expect(panel).toContainText('2 sur 2 gardés');
  await panel.getByRole('textbox', { name: 'Message général' }).fill('Presque prêt.');
  await panel.getByRole('radio', { name: 'Demander des changements' }).click();
  await panel.getByRole('button', { name: 'Publier avec 2 commentaires' }).click();
  await expect(panel).toContainText('Survole une ligne et clique sur + pour commenter.');
  await expect(panel.getByRole('textbox', { name: 'Message général' })).toHaveValue('');
  const sent = app.daemon.received.filter(m => m.type === 'forge.act') as unknown as { action: { kind: string; verdict: string; texts: string[]; headSha: string } }[];
  expect(sent).toHaveLength(1);
  expect(sent[0]!.action).toMatchObject({ kind: 'publish', verdict: 'changes', headSha: 'a41c9e2' });
  expect(sent[0]!.action.texts).toHaveLength(3);
});

test('a slow daemon: what is typed right after « + » and « Modifier » is in the field, and no command leaves', async ({ page }) => {
  const app = await boot(page);
  await app.row(REVIEW.title).locator('.com').click();
  const review = app.tab('!80'), plus = review.getByRole('button', { name: 'Commenter la ligne 7', exact: true }).first();
  const field = review.getByRole('textbox', { name: 'Texte du commentaire' }), texts = () => Object.values(app.forge.texts).flat().map(x => [x.body, x.state]);
  await plus.focus();
  app.forge.textDelayMs = 1200;
  const before = app.daemon.received.length;
  // « n », then Ctrl+Enter: in the app's shortcuts, a new session, and its launch.
  await page.keyboard.press('Enter');
  await page.keyboard.type('non, pourquoi 5 ?');
  expect(texts().filter(([body]) => body), 'typed before the daemon answered').toEqual([]);
  await expect(field).toHaveValue('non, pourquoi 5 ?');
  await page.keyboard.press('Control+Enter');
  await expect.poll(texts).toEqual([['non, pourquoi 5 ?', 'kept']]);
  await expect(plus).toBeFocused();
  await review.getByRole('button', { name: 'Modifier' }).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' non');
  await expect(field).toHaveValue('non, pourquoi 5 ? non');
  await page.keyboard.press('Control+Enter');
  await expect.poll(texts).toEqual([['non, pourquoi 5 ? non', 'kept']]);
  await expect(plus).toBeFocused();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect([...new Set(app.daemon.received.slice(before).map(m => m.type))].filter(x => !x.startsWith('forge.'))).toEqual([]);
});

test('a reviewer asked from the table', async ({ page }) => {
  const app = await boot(page);
  await app.row(LONELY.title).getByRole('button', { name: 'Choisir un relecteur' }).click();
  const box = page.getByRole('dialog', { name: 'Demander une review' });
  // The keyboard is on the dialog, in no field: the app's shortcuts stay out.
  for (const key of ['n', 'Control+n']) await page.keyboard.press(key);
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await box.getByRole('searchbox').fill('sam');
  await expect(box.getByRole('radio')).toHaveCount(1);
  await box.getByRole('textbox', { name: 'Message, facultatif' }).fill('Quand tu peux.');
  await box.getByRole('button', { name: 'Demander', exact: true }).click();
  await expect(box).toHaveCount(0);
  expect(app.daemon.received.filter(m => m.type === 'forge.act')).toMatchObject([{ action: { kind: 'askReviewers', add: ['sam.dubois'], message: 'Quand tu peux.' } }]);
});

for (const [theme, width, lang] of [['dark', 1440, 'fr'], ['light', 1440, 'fr'], ['dark', 1000, 'fr'], ['light', 1000, 'en']] as const) {
  test(`captures (${theme}, ${width}, ${lang})`, async ({ page }) => {
    const app = await boot(page, theme, width, lang), en = lang === 'en';
    const shot = async (name: string) => {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `e2e/.results/prs-review/${name}-${theme}-${width}.png`, animations: 'disabled' });
    };
    const text = (id: string, line: number, code: string, body: string, more: object = {}) => ({ id, at: { kind: 'line', path: 'src/login/attempts.ts', line, side: 'new', code }, body, headSha: 'a41c9e2', by: 'owner', state: 'kept', ...more });
    const key = REVIEW.url, put = async (texts: object[]) => { app.forge.texts = { [key]: texts as PrText[] }; app.daemon.push({ type: 'forge.desk', hidden: {}, seen: {}, texts: app.forge.texts }); };
    await app.row(LONELY.title).getByRole('button', { name: en ? 'Choose a reviewer' : 'Choisir un relecteur' }).click();
    await expect(page.getByRole('dialog').getByRole('radio')).toHaveCount(3);
    await shot('ask');
    await page.keyboard.press('Escape');
    await app.row(REVIEW.title).locator('.com').click();
    const review = app.tab('!80'), panel = review.getByRole('region', { name: en ? 'Your review' : 'Ta review' });
    await expect(panel).toBeVisible();
    await review.locator('.prp-ln', { hasText: 'const MAX' }).hover();
    await shot('empty');
    await put([text('a', 7, '+const MAX = 5;', 'Cinq essais, c’est peu quand toute une équipe partage la même adresse. Une valeur lue dans la configuration ?'), text('b', 10, '+};', 'Et le', { state: 'proposed' })]);
    await expect(panel.locator('.prp-pd')).toHaveCount(2);
    await panel.getByRole('radio').nth(1).click();
    await shot('writing');
    expect.soft(await review.locator('.prp-scroll').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    await review.getByRole('button', { name: en ? 'Side by side' : 'Côte à côte' }).click();
    await shot('writing-split');
    await review.getByRole('button', { name: en ? 'Unified' : 'Unifié' }).click();
    await put([{ ...text('z', 3, '+const old = 1;', 'Ce cas est-il encore utile ?'), at: { kind: 'line', path: 'src/login/legacy.ts', line: 3, side: 'new', code: '+const old = 1;' } }, text('y', 10, '+};', 'Une accolade de trop ?', { state: 'proposed', headSha: '0ld' })]);
    await expect(review.getByRole('region', { name: 'src/login/legacy.ts' })).toBeVisible();
    await shot('lost');
    app.forge.actFails.publish = { message: '502 Bad Gateway' };
    await put([text('a', 7, '+const MAX = 5;', 'Cinq essais, c’est peu.', { state: 'failed', error: '502 Bad Gateway' }), text('b', 9, '+  if ((await store.add(KEY + ip)) > MAX) return;', 'Une erreur plus précise ?'), text('c', 13, ' export const count = (ip: string) => store.get(KEY + ip);', 'Utile ?', { state: 'unsure' })]);
    await panel.getByRole('button', { name: en ? 'Retry' : 'Réessayer' }).click();
    await expect(panel).toContainText('502 Bad Gateway.');
    await shot('failed');
    app.forge.actFails.publish = { message: 'moved', code: 'stale' };
    await panel.getByRole('button', { name: en ? 'Retry' : 'Réessayer' }).click();
    await expect(panel.locator('.prp-moved')).toBeVisible();
    await shot('moved');
    await page.getByRole('tab', { name: en ? 'MRs and PRs' : 'MR et PR' }).click();
    await app.row(READY.title).locator('.com').click();
    await expect(app.tab('!41').locator('.prp-now')).toContainText(en ? 'Request a review' : 'Demander une review');
    await shot('own');
  });
}
