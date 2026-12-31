import type { Page } from '@playwright/test';
import type { Mandate, PrDetail, PrText, PrThread, PullRequest, Session } from '@ledge/protocol';
import { test, expect, seedAtelier } from './fixtures';
import { fakeDaemon, session, twoProjects } from './daemon';

// A request handed to an agent, its texts sorted and sent, and the merge that waits (docs/mockups/mr-pr/index.html), in both themes.
// Everything here is made up, and nothing is written on a real forge.
test.setTimeout(30_000);

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const sessions: Session[] = [session('otto', { name: 'Otto', project: 'shop', cwd: '/w/shop', branch: 'feat/218', state: 'idle' }), session('lou', { name: 'Lou', project: 'shop', cwd: '/w/copy', branch: 'feat/218', state: 'working' })];
const pr = (p: Partial<PullRequest> & Pick<PullRequest, 'number' | 'title'>): PullRequest => ({
  id: `gitlab.example/shop#${p.number}`, forge: 'gitlab', host: 'gitlab.example', repo: 'boutique/api', ref: `!${p.number}`, url: `https://gitlab.example/shop/${p.number}`, branch: `feat/${p.number}`, state: 'open', target: 'main',
  headSha: 'a41c9e2', pipeline: 'ok', approvals: { given: 0, required: 1 }, mergeable: false, openThreads: 0, updatedAt: ago(5), sessions: [], roles: ['author'], me: 'ana.roy', author: 'ana.roy',
  approvedBy: [], changesBy: [], reviewers: ['lea.martin'], conflict: false, comments: 0, stages: ['ok', 'ok', 'ok'], pipelineEndedAt: ago(12), createdAt: ago(300), ...p });
const MINE = pr({ number: 218, title: 'Garder le panier entre deux visites', openThreads: 2, comments: 2, sessions: ['otto'] });
const THEIRS = pr({ number: 80, title: 'Calculer la TVA par pays', roles: ['reviewer'], author: 'lea.martin', reviewers: ['ana.roy'] });
const PLANNED = pr({ number: 61, title: 'Exporter les commandes en CSV', pipeline: 'run', stages: ['ok', 'run', 'wait'] });
const CART = "@@ -10,5 +10,6 @@ export function merge(a: Cart, b: Cart) {\n   for (const line of b.lines) {\n-    a.lines.push(line);\n+    const same = a.lines.find(x => x.id === line.id);\n+    if (!same) a.lines.push(line);\n   }\n   return a;\n }";
const VAT = "@@ -1,3 +1,6 @@\n const RATES = { BE: 21, FR: 20, DE: 19, LU: 17 };\n \n-export const vat = (net: number) => net * 0.21;\n+export const vat = (net: number, country: string) => {\n+  const rate = RATES[country] ?? 0;\n+  return (net * rate) / 100;\n+};";
const thread = (id: string, line: number, code: string, body: string): PrThread => ({ id, resolvable: true, resolved: false, file: 'src/cart/merge.ts', line, code, comments: [{ id: `c-${id}`, author: 'lea.martin', at: ago(60), body }] });
const base: Omit<PrDetail, 'pr'> = { description: 'Le panier d’un visiteur est gardé, puis réuni avec celui de son compte.', author: 'ana.roy', reviewers: [{ name: 'lea.martin', state: 'pending' }], labels: [], issues: [], jobs: [], threads: [], files: [], commits: [], mergeCommand: '', mergeBlockers: ['approvals'], verdicts: ['comment'], here: true };
const DETAILS: Record<string, Omit<PrDetail, 'pr'>> = {
  [MINE.id]: { ...base, mergeBlockers: ['approvals'], files: [{ path: 'src/cart/merge.ts', added: 2, removed: 1, patch: CART, print: 'p1' }], threads: [
    thread('t1', 12, '+    if (!same) a.lines.push(line);', 'Et les quantités, quand l’article est déjà dans le panier du compte ?'), thread('t2', 11, '+    const same = a.lines.find(x => x.id === line.id);', 'Un panier expiré est-il ignoré ?')] },
  [THEIRS.id]: { ...base, author: 'lea.martin', reviewers: [], verdicts: ['comment', 'changes', 'approve'], here: false, files: [{ path: 'src/invoice/vat.ts', added: 4, removed: 1, patch: VAT, print: 'p2' }] },
  [PLANNED.id]: base
};
const mandate = (p: PullRequest, extra: Partial<Mandate> = {}): Mandate => ({ key: p.url, kind: 'fix', state: 'done', startedAt: ago(9), session: 'lou', tool: 'claude', name: 'Lou', threads: [], followUp: false, ...extra });
const offer = (id: string, at: PrText['at'], body: string, extra: Partial<PrText> = {}): PrText => ({ id, at, body, headSha: 'a41c9e2', by: 'lou', state: 'proposed', ...extra });
const REPLIES = [offer('r1', { kind: 'reply', threadId: 't1' }, 'Oui, corrigé : les quantités s’additionnent quand l’article est déjà dans le panier du compte.', { why: 'Les quantités s’additionnent, avec un test.' }),
  offer('r2', { kind: 'reply', threadId: 't2' }, 'Bien vu : un panier expiré est maintenant ignoré, et un test le couvre.', { why: 'Un panier expiré est ignoré, avec un test.' })];
const SUITE = offer('n', { kind: 'request', branch: 'fix/suite-218', target: 'main', title: 'Additionner les quantités du panier visiteur' }, 'Suite de !218 : traite les remarques de Léa sur les quantités et les paniers expirés.');
const REMARK = offer('l1', { kind: 'line', path: 'src/invoice/vat.ts', line: 4, side: 'new', code: '+  const rate = RATES[country] ?? 0;' }, 'An unknown country returns 0, so the order goes out without VAT. Should it be refused instead?',
  { level: 'important', why: 'RATES ne contient que 4 pays ; un pays absent donne une TVA de 0.' });

async function boot(page: Page, theme: 'dark' | 'light' = 'dark', width = 1440, lang: 'fr' | 'en' = 'fr') {
  await page.setViewportSize({ width, height: 1000 });
  await page.addInitScript(([t, l]) => { try { localStorage.setItem('desktop.lang', l!); localStorage.setItem('desktop.theme', t!); } catch { /* ignore */ } }, [theme, lang]);
  await seedAtelier(page);
  const forge = { prs: [MINE], mine: [THEIRS, PLANNED], details: DETAILS, texts: {} as Record<string, PrText[]>, mandates: [] as Mandate[], actFails: {} as Record<string, { message: string; code?: string; session?: string }>, textDelayMs: 0, detailDelayMs: 0 };
  const daemon = await fakeDaemon(page, sessions, { projects: twoProjects, daemon: { version: '0.98.0', install: 'npm', systemd: true, forge: true, forgeDesk: true, forgeReview: true, forgeMandates: true }, forge });
  await page.goto('/');
  const activity = page.getByRole('navigation', { name: lang === 'fr' ? 'Barre d’activité' : 'Activity bar' });
  await activity.getByRole('button', { name: lang === 'fr' ? 'MR et PR' : 'MRs and PRs', exact: true }).click();
  await expect(page.locator('.prs-tr')).toHaveCount(3);
  await activity.getByRole('button', { name: lang === 'fr' ? 'Projets' : 'Projects', exact: true }).click();
  const put = (mandates: Mandate[], texts: Record<string, PrText[]> = {}) => { forge.mandates = mandates; forge.texts = texts; daemon.push({ type: 'forge.desk', hidden: {}, seen: {}, texts, mandates }); };
  return { daemon, forge, put, row: (title: string) => page.locator('.prs-tr', { hasText: title }), tab: (ref: string) => page.getByRole('tabpanel', { name: new RegExp(`^${ref}`) }) };
}

test('from « Confier » to the texts sent', async ({ page }) => {
  const app = await boot(page);
  await app.row(MINE.title).getByRole('button', { name: 'Confier', exact: true }).click();
  const box = page.getByRole('dialog', { name: 'Confier à un agent' });
  await expect(box.getByRole('radio', { name: /Déjà sur cette branche/ })).toBeChecked();
  await expect(box.getByRole('textbox', { name: 'Consigne' })).toHaveValue('Traite les 2 remarques ouvertes. Ajoute un test pour chacune.');
  await box.getByRole('button', { name: 'Confier', exact: true }).click();
  const view = app.tab('!218');
  await expect(view.locator('.prp-now')).toContainText('Lou corrige');
  await expect(box).toHaveCount(0);
  expect(app.daemon.received.filter(m => m.type === 'forge.delegate')).toMatchObject([{ prId: MINE.id, session: 'otto', kind: 'fix', threads: ['t1', 't2'], followUp: false, mergeAfter: false }]);
  app.put([mandate(MINE)], { [MINE.url]: REPLIES });
  await expect(view.locator('.prp-now')).toContainText('2 textes à relire');
  const first = view.locator('.prp-ag').first();
  await first.getByRole('textbox').fill('Oui, corrigé.');
  await first.getByRole('button', { name: 'Garder' }).click();
  await view.locator('.prp-ag').nth(1).getByRole('button', { name: 'Jeter' }).click();
  await view.getByRole('button', { name: 'Envoyer 1 texte' }).click();
  await expect(view.locator('.prp-ag')).toHaveCount(0);
  expect(app.daemon.received.filter(m => m.type === 'forge.act')).toMatchObject([{ action: { kind: 'publish', verdict: 'comment', texts: ['r1'], headSha: 'a41c9e2' } }]);
  expect(app.forge.texts[MINE.url]).toMatchObject([{ id: 'r1', body: 'Oui, corrigé.', state: 'sent', by: 'lou' }, { id: 'r2', state: 'dropped' }]);
});

test('a slow daemon: « Modifier » opens at once, and no key reaches the shortcuts from there nor from « Confier »', async ({ page }) => {
  // The window reads the models it offers: that is no command.
  const app = await boot(page), commands = (from: number) => [...new Set(app.daemon.received.slice(from).map(m => m.type))].filter(x => !x.startsWith('forge.') && x !== 'models.list');
  const launch = page.getByRole('dialog', { name: /Nouvelle session/ }), box = page.getByRole('dialog', { name: 'Confier à un agent' });
  let from = app.daemon.received.length;
  // While the request is being read, then with the window open and no field focused. « n » is « Nouvelle session ».
  app.forge.detailDelayMs = 1000;
  await app.row(MINE.title).getByRole('button', { name: 'Confier', exact: true }).click();
  await page.keyboard.type('non?');
  await expect(box).toHaveCount(0); await expect(launch).toHaveCount(0);
  await expect(box).toBeVisible();
  await page.keyboard.type('non?');
  await expect(page.getByRole('dialog')).toHaveCount(1);
  expect(commands(from)).toEqual([]);
  // Ctrl+K keeps its part over any window.
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('dialog')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await box.getByRole('textbox', { name: 'Consigne' }).focus();
  await page.keyboard.press('Escape');
  await expect(box).toHaveCount(0);
  // Given up before it was read: it does not open afterwards.
  await app.row(MINE.title).getByRole('button', { name: 'Confier', exact: true }).click();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(1300);
  await expect(box).toHaveCount(0);
  app.forge.detailDelayMs = 0;
  app.put([mandate(MINE)], { [MINE.url]: REPLIES });
  await app.row(MINE.title).locator('.com').click();
  const offer = app.tab('!218').locator('.prp-ag').first();
  await offer.getByRole('button', { name: 'Garder' }).click();
  await offer.getByRole('button', { name: 'Modifier' }).focus();
  const said = app.forge.texts[MINE.url]![0]!.body;
  app.forge.textDelayMs = 1200; from = app.daemon.received.length;
  await page.keyboard.press('Enter');
  await page.keyboard.type(' non');
  expect(app.forge.texts[MINE.url]![0]!.body, 'typed before the daemon answered').toBe(said);
  await expect(offer.getByRole('textbox')).toHaveValue(`${said} non`);
  await page.keyboard.press('Control+Enter');
  await expect.poll(() => app.forge.texts[MINE.url]![0]).toMatchObject({ body: `${said} non`, state: 'kept' });
  // Done with it, the keyboard stays on that text.
  await expect(offer.getByRole('button', { name: 'Modifier' })).toBeFocused();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(commands(from)).toEqual([]);
});

test('refused, the window stays with the reason; a planned merge is given up', async ({ page }) => {
  const app = await boot(page);
  app.forge.actFails.delegate = { message: 'accès refusé' };
  await app.row(MINE.title).getByRole('button', { name: 'Confier', exact: true }).click();
  const box = page.getByRole('dialog', { name: 'Confier à un agent' });
  await box.getByRole('button', { name: 'Confier', exact: true }).click();
  await expect(box.getByRole('alert')).toHaveText('MR non confiée : accès refusé');
  await expect(box.getByRole('button', { name: 'Confier', exact: true })).toBeFocused();
  // An agent still in the copy is the one offered.
  app.forge.actFails.delegate = { code: 'busy', message: 'an agent still works in the copy', session: 'lou' };
  await box.getByRole('radio', { name: /^Nouvel agent/ }).check();
  await box.getByRole('button', { name: 'Confier', exact: true }).click();
  await expect(box.getByRole('alert')).toHaveText('Lou travaille encore dans la copie : confie-lui la MR, ou termine sa session.');
  await expect(box.getByRole('radio', { name: /^Lou/ })).toBeChecked();
  await page.screenshot({ path: 'e2e/.results/prs-agents/window-busy-dark-1440.png', animations: 'disabled' });
  await page.keyboard.press('Escape');
  app.put([mandate(PLANNED, { mergeAfter: { state: 'waiting', until: ago(-9000) } })]);
  await expect(app.row(PLANNED.title)).toContainText('Fusion prévue, pipeline en cours');
  await app.row(PLANNED.title).locator('.com').click();
  await app.tab('!61').getByRole('button', { name: 'Annuler la fusion' }).click();
  await expect(app.tab('!61').locator('.prp-now')).not.toContainText('Fusion prévue');
  expect(app.daemon.received.filter(m => m.type === 'forge.mandate.set')).toMatchObject([{ key: PLANNED.url, mergeAfter: null }]);
});

for (const [theme, width, lang] of [['dark', 1440, 'fr'], ['light', 1440, 'fr'], ['dark', 1000, 'fr'], ['light', 1000, 'en']] as const) {
  test(`captures (${theme}, ${width}, ${lang})`, async ({ page }) => {
    const app = await boot(page, theme, width, lang), en = lang === 'en';
    const shot = async (name: string) => {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `e2e/.results/prs-agents/${name}-${theme}-${width}.png`, animations: 'disabled' });
    };
    const flat = async (view: ReturnType<typeof app.tab>) => expect.soft(await view.locator('.prp-scroll').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    const hand = (row: string) => app.row(row).getByRole('button', { name: en ? /^Hand/ : /^Confier/ }).click();
    app.put([mandate(PLANNED, { mergeAfter: { state: 'waiting', until: ago(-9000) } })]);
    await shot('table');
    await hand(THEIRS.title);
    await expect(page.getByRole('dialog')).toBeVisible();
    await shot('window-review');
    await page.keyboard.press('Escape');
    await hand(MINE.title);
    await expect(page.getByRole('dialog')).toBeVisible();
    await shot('window-fix');
    await page.keyboard.press('Escape');
    await app.row(MINE.title).locator('.com').click();
    const mine = app.tab('!218'), now = mine.locator('.prp-now');
    await expect(now.locator('.pri')).toBeVisible();
    await shot('own');
    app.put([mandate(MINE, { state: 'working' })]);
    await expect(now.locator('.prp-spin')).toBeVisible();
    await shot('working');
    app.daemon.upsert({ ...sessions[1]!, state: 'waiting_permission' });
    await expect(now).toContainText(en ? 'Lou is waiting for your answer' : 'Lou attend ta réponse');
    await expect(now.getByRole('button', { name: en ? 'Open' : 'Ouvrir' })).toBeVisible();
    await shot('agent-waits');
    app.daemon.upsert(sessions[1]!);
    const later: Mandate['mergeAfter'] = { state: 'waiting', until: ago(-9000), reason: 'agent' }, giveUp = mine.locator('.prp-rail').getByRole('button', { name: en ? 'Cancel the merge' : 'Annuler la fusion' });
    app.put([mandate(MINE, { state: 'working', mergeAfter: later })]);
    await expect(giveUp).toBeVisible();
    await shot('working-merge');
    app.put([mandate(MINE, { state: 'stopped', mergeAfter: later })]);
    await expect(now).toContainText(en ? 'the merge is waiting' : 'la fusion attend');
    await expect(giveUp).toBeVisible();
    // Its box ends where the one of « Ouvrir » above it does.
    const end = async (name: string) => { const r = (await mine.locator('.prp-rail').getByRole('button', { name, exact: true }).boundingBox())!; return r.x + r.width; };
    expect(Math.abs(await end(en ? 'Cancel the merge' : 'Annuler la fusion') - await end(en ? 'Open' : 'Ouvrir'))).toBeLessThanOrEqual(1);
    await shot('stopped-merge');
    app.put([mandate(MINE, { state: 'cloning', session: undefined, name: undefined })]);
    await shot('cloning');
    app.put([mandate(MINE, { state: 'failed', session: undefined, name: undefined, error: en ? 'access denied' : 'accès refusé' })]);
    await shot('failed');
    app.put([mandate(MINE)], { [MINE.url]: [{ ...REPLIES[0]!, state: 'kept' }, REPLIES[1]!, SUITE] });
    await expect(mine.locator('.prp-ag')).toHaveCount(3);
    await flat(mine);
    await shot('texts');
    await mine.locator('.prp-ag').last().scrollIntoViewIfNeeded();
    await shot('texts-suite');
    // What asks for a look: a text to sort again, one whose thread is gone, a merge given up or not confirmed, a copy kept.
    app.put([mandate(MINE)], { [MINE.url]: [{ ...REPLIES[0]!, note: 'answered' }, { ...REPLIES[1]!, at: { kind: 'reply', threadId: 'gone' } }] });
    await expect(mine.locator('.prp-ag .bad')).toHaveCount(2);
    await mine.locator('.prp-ag').first().scrollIntoViewIfNeeded();
    await shot('texts-again');
    await mine.locator('.prp-ag').last().scrollIntoViewIfNeeded();
    await expect(mine.locator('.prp-ag').last().getByRole('textbox')).toHaveCount(0);
    await shot('texts-gone');
    for (const [name, extra] of [['merge-cancelled', { mergeAfter: { state: 'cancelled', until: ago(0), reason: 'pipeline' } }], ['merge-unsure', { mergeAfter: { state: 'cancelled', until: ago(0), reason: 'forge' } }],
      ['copy-kept', { kept: { path: '/w/copies/shop-218', why: 'unpushed' } }]] as const) {
      app.put([mandate(MINE, extra)]);
      await expect(mine.locator('.prp-in .fin')).toBeVisible();
      await shot(name);
    }
    await page.getByRole('tab', { name: en ? 'MRs and PRs' : 'MR et PR' }).click();
    await app.row(PLANNED.title).locator('.com').click();
    app.put([mandate(PLANNED, { mergeAfter: { state: 'waiting', until: ago(-9000) } })]);
    await expect(app.tab('!61').locator('.prp-now').getByRole('button')).toHaveCount(1);
    await shot('planned');
    await page.getByRole('tab', { name: en ? 'MRs and PRs' : 'MR et PR' }).click();
    await app.row(THEIRS.title).locator('.com').click();
    app.put([mandate(THEIRS, { kind: 'review', summary: 'Chaque pays a maintenant son taux de TVA. Un pays inconnu donne 0.', startWith: 'src/invoice/vat.ts' })], { [THEIRS.url]: [REMARK] });
    const theirs = app.tab('!80');
    await expect(theirs.locator('.prp-mine.ag')).toBeVisible();
    await flat(theirs);
    await shot('review');
    app.put([mandate(THEIRS, { kind: 'review' })], { [THEIRS.url]: [{ ...REMARK, note: 'moved' }] });
    await expect(theirs.locator('.prp-mine .bad')).toBeVisible();
    await shot('review-moved');
  });
}
