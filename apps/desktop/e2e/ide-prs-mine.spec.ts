import type { Page } from '@playwright/test';
import type { PullRequest, Session } from '@ledge/protocol';
import { test, expect, seedAtelier } from './fixtures';
import { fakeDaemon, session, twoProjects } from './daemon';

// « MR et PR », the table (docs/mockups/mr-pr/index.html): where each request stands, in a tab. The fake daemon sends the followed ones
// (`prs`), the account's own (`mine`) and the hidden ones (`forge.desk`). Everything here is made up.
test.use({ viewport: { width: 1440, height: 1000 } });
test.setTimeout(90_000);

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const DAY = 24 * 60;
const sessions: Session[] = [session('otto', { name: 'Otto', project: 'shop', cwd: '/w/shop', branch: 'feat/panier', state: 'idle' })];
const pr = (p: Partial<PullRequest> & Pick<PullRequest, 'number' | 'title'>): PullRequest => {
  const forge = p.forge ?? 'gitlab', host = forge === 'github' ? 'github.com' : 'gitlab.example', repo = p.repo ?? 'shop';
  return { id: `${host}/${repo}#${p.number}`, forge, host, repo, ref: forge === 'github' ? `#${p.number}` : `!${p.number}`, url: `https://${host}/${repo}/${p.number}`, branch: `feat/${p.number}`, state: 'open', target: 'main',
    headSha: 'a41c9e2', pipeline: 'ok', approvals: { given: 0, required: 1 }, mergeable: false, openThreads: 0, updatedAt: ago(p.number), sessions: [], roles: ['author'], me: 'ana.roy', author: 'ana.roy',
    approvedBy: [], changesBy: [], reviewers: [], conflict: false, comments: 0, stages: ['ok', 'ok', 'ok'], pipelineEndedAt: ago(p.number + 5), ...p };
};
const FOLLOWED: PullRequest[] = [
  pr({ number: 12, title: 'Garder le panier quand la session expire', branch: 'feat/panier', sessions: ['otto'], openThreads: 1, comments: 6, reviewers: ['lea.martin'], approvals: { given: 1, required: 2 }, approvedBy: ['marc.petit'],
    lastComment: { author: 'lea.martin', at: ago(20), text: 'Le délai de trente minutes vient d’où ? Je préférerais une valeur lue dans la configuration, avec un test sur le cas limite et un mot dans la documentation.' } })
];
const MINE: PullRequest[] = [
  pr({ number: 14, title: 'SHOP-218 : calculer la TVA par ligne', pipeline: 'fail', stages: ['ok', 'fail', 'none'], failed: { job: 'test:integration' }, reviewers: ['marc.petit'] }),
  pr({ number: 30, title: 'Mettre à jour les dépendances de l’API', repo: 'shop-api', pipeline: 'fail', stages: ['fail'], failed: { job: 'install', infra: 'runner' } }),
  pr({ number: 41, title: 'Afficher le délai de livraison', forge: 'github', repo: 'acme/storefront', approvals: { given: 1 }, approvedBy: ['marc.petit'], mergeable: true, comments: 3, lastComment: { author: 'marc.petit', at: ago(45), text: 'Rien à redire, merci pour les captures.' } }),
  pr({ number: 55, title: 'Relances de paiement', conflict: true, reviewers: ['lea.martin', 'marc.petit'] }),
  pr({ number: 61, title: 'Exporter les commandes en CSV' }),
  pr({ number: 70, title: 'Essai de recherche plein texte', state: 'draft', pipeline: 'run', stages: ['ok', 'run', 'none'], pipelineEndedAt: undefined }),
  pr({ number: 80, title: 'Limiter les essais de connexion', roles: ['reviewer'], author: 'lea.martin', reviewers: ['ana.roy'], comments: 1, lastComment: { author: 'lea.martin', at: ago(80), text: 'Prêt pour une première lecture.' } }),
  pr({ number: 95, title: 'Traduire les courriels', roles: ['reviewer'], author: 'sam.dubois', approvedBy: ['ana.roy'], approvals: { given: 1, required: 1 }, mergeable: true }),
  pr({ number: 99, title: 'Nettoyer les vieilles images', roles: ['reviewer'], author: 'sam.dubois', reviewers: ['ana.roy'], updatedAt: ago(12 * DAY) }),
  pr({ number: 7, title: 'Regrouper les adresses', state: 'merged', updatedAt: ago(DAY + 30) }),
  pr({ number: 6, title: 'Trop vieille', state: 'merged', updatedAt: ago(9 * DAY) })
];
const DAEMON = { version: '0.98.0', install: 'npm' as const, systemd: true, forge: true, forgeDesk: true };
const WORDS = { fr: { view: 'MR et PR', nav: 'Barre d’activité', mine: 'Mes MR et PR', review: 'À relire', all: 'Tout afficher', unfold: 'Afficher', projects: 'Projets' },
  en: { view: 'MRs and PRs', nav: 'Activity bar', mine: 'My MRs and PRs', review: 'To review', all: 'Show all', unfold: 'Show', projects: 'Projects' } };

async function boot(page: Page, theme: 'dark' | 'light', lang: 'fr' | 'en') {
  const w = WORDS[lang];
  await page.addInitScript(([t, l]) => { try { localStorage.setItem('desktop.lang', l!); localStorage.setItem('desktop.theme', t!); } catch { /* ignore */ } }, [theme, lang]);
  await seedAtelier(page);
  const daemon = await fakeDaemon(page, sessions, { projects: twoProjects, daemon: DAEMON as never, forge: { prs: FOLLOWED, mine: MINE, details: Object.fromEntries(MINE.map(p => [p.id, {
    description: `Description de ${p.title}.`, author: p.author!, reviewers: [], labels: [], issues: [], jobs: [], threads: [], files: [], commits: [], mergeCommand: `gh pr merge ${p.number} --squash`, mergeBlockers: [] }])) } });
  await page.goto('/');
  await expect(page.locator('.ide')).toBeVisible({ timeout: 30_000 });
  const activity = page.getByRole('navigation', { name: w.nav });
  await activity.getByRole('button', { name: w.view, exact: true }).click();
  const view = page.getByRole('region', { name: w.view, exact: true });
  await expect(view.getByRole('table', { name: w.mine })).toBeVisible();
  return { daemon, view, activity, w };
}
const titles = (page: Page, section: string) => page.getByRole('table', { name: section }).locator('.ttl button').allTextContents();

test('the table in a tab: sections, states, « Masquer », the search kept, the merged ones, a row opens its page', async ({ page }) => {
  const { daemon, view, activity } = await boot(page, 'dark', 'fr');
  await expect(page.getByRole('tab', { name: 'MR et PR' })).toBeVisible();
  await expect.poll(() => titles(page, 'Mes MR et PR')).toHaveLength(7);
  await expect.poll(() => titles(page, 'À relire')).toEqual(['Limiter les essais de connexion', 'Traduire les courriels']);
  await expect(view.locator('.prs-tr .go > span')).toHaveText(['1 fil ouvert', 'test:integration échoue', 'install n’a trouvé aucun runner', 'Prête à fusionner', 'Conflit avec main', '0 approbation sur 1, aucun relecteur', 'Brouillon',
    'Pas encore approuvée par toi', 'Tu as approuvé']);
  // The badge of the activity bar still counts the followed requests' failed pipelines only.
  await expect(activity.getByRole('button', { name: 'MR et PR', exact: true }).locator('.ide-badge')).toHaveCount(0);

  await view.getByRole('row', { name: /Relances de paiement/ }).getByRole('button', { name: 'Masquer' }).click();
  await expect.poll(() => titles(page, 'Mes MR et PR')).not.toContain('Relances de paiement');
  await expect(view.getByText('2 MR masquées, sans mouvement depuis plus de 7 jours ou masquées par toi. Tu es relecteur de 1 d’entre elles, sans avoir approuvé.')).toBeVisible();
  await expect(page.getByRole('tab', { name: /^!55/ })).toHaveCount(0);
  await view.getByRole('button', { name: 'Tout afficher' }).click();
  await expect.poll(() => titles(page, 'Mes MR et PR')).toContain('Relances de paiement');

  await view.getByRole('button', { name: 'Relancer' }).click();
  await expect.poll(() => daemon.received.some(m => m.type === 'forge.act' && (m as { action: { kind: string } }).action.kind === 'rerun')).toBe(true);

  await view.getByRole('searchbox').fill('delai');
  await expect.poll(() => titles(page, 'Mes MR et PR')).toEqual(['Afficher le délai de livraison']);
  await view.getByRole('row', { name: /Afficher le délai/ }).locator('.com').click();
  await expect(page.getByRole('tabpanel', { name: /^#41/ })).toContainText('Description de Afficher le délai de livraison.');
  // Back on the table, the filter is as it was left.
  await activity.getByRole('button', { name: 'MR et PR', exact: true }).click();
  await expect(view.getByRole('searchbox')).toHaveValue('delai');
  await view.getByRole('button', { name: 'Fusionner…' }).click();
  await expect(page.getByRole('tabpanel', { name: /^#41/ }).getByRole('group', { name: 'Fusionner #41 dans main ?' })).toBeVisible();
  expect(daemon.received.filter(m => m.type === 'forge.act')).toHaveLength(1);
});

for (const [theme, lang, width] of [['dark', 'fr', 1440], ['light', 'fr', 1440], ['dark', 'en', 1440], ['light', 'en', 1000], ['dark', 'fr', 1000]] as const) {
  test(`captures (${theme}, ${lang}, ${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    const { view, activity, w } = await boot(page, theme, lang);
    await view.getByRole('button', { name: w.unfold, exact: true }).click();
    const name = `${theme}-${lang}-${width}`;
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: `e2e/.results/prs-table/side-${name}.png`, animations: 'disabled' });
    // The side bar folded, as on the mockup.
    await activity.getByRole('button', { name: w.projects, exact: true }).click();
    await expect(page.locator('.ide-explorer')).toHaveCount(0);
    await page.screenshot({ path: `e2e/.results/prs-table/full-${name}.png`, animations: 'disabled' });
    await page.locator('.prs').evaluate(el => { el.scrollTop = 0; });
    await page.screenshot({ path: `e2e/.results/prs-table/top-${name}.png`, animations: 'disabled' });
    expect(await page.locator('.prs').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  });
}
