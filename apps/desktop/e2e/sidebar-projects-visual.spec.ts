import type { Projects, Session } from '@ledge/protocol';
import { test, expect, seedAtelier } from './fixtures';
import { fakeDaemon, session } from './daemon';
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
const FONT = (pkg: string, file: string) => readFileSync(new URL(`../../mobile/node_modules/@fontsource-variable/${pkg}/files/${file}`, import.meta.url));
const GEIST = FONT('geist', 'geist-latin-wght-normal.woff2');
const GEIST_MONO = FONT('geist-mono', 'geist-mono-latin-wght-normal.woff2');
async function realFonts(page: Page): Promise<void> {
  await page.route(/fonts\.googleapis\.com/, r => r.fulfill({ status: 200, contentType: 'text/css', body:
    "@font-face { font-family: 'Geist'; font-style: normal; font-weight: 100 900; src: url(https://fonts.gstatic.com/geist.woff2) format('woff2'); }\n" +
    "@font-face { font-family: 'Geist Mono'; font-style: normal; font-weight: 100 900; src: url(https://fonts.gstatic.com/geist-mono.woff2) format('woff2'); }" }));
  await page.route(/fonts\.gstatic\.com\/geist\.woff2/, r => r.fulfill({ status: 200, contentType: 'font/woff2', body: GEIST }));
  await page.route(/fonts\.gstatic\.com\/geist-mono\.woff2/, r => r.fulfill({ status: 200, contentType: 'font/woff2', body: GEIST_MONO }));
}

// The Projects view beside its mockup (docs/mockups/sidebar-projets/index.html, A): usual, long and empty lists, the hover, « Affichage »,
// dense, folded, a nickname's field and the narrow rail, in French, light and dark. Captures to read, nothing asserted but the reach:
// LEDGE_VISUAL=1 pnpm --filter desktop exec playwright test e2e/sidebar-projects-visual.spec.ts
test.skip(!process.env.LEDGE_VISUAL, 'set LEDGE_VISUAL=1 to capture the Projects view');
const OUT = process.env.SHOTS_OUT ?? 'e2e/.results/sidebar-projects';
test.use({ viewport: { width: 1280, height: 960 }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
type ProjectColor = Projects['projects'][number]['color'];
const ago = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
const P = (id: string, name: string, color: ProjectColor) => ({ id, name, color, description: '', repos: [{ machine: 'local', path: `/w/${id}` }] });
const PROJECTS = { projects: [P('ledge', 'Ledge', 'blue'), P('berth', 'Berth', 'green'), P('factory', 'Factory', 'amber'), P('site', 'Site', 'pink'), P('tv', 'TV2026', 'slate')], rules: [] };
const s = (id: string, name: string, p: string, state: Session['state'], topic: string, min: number, branch = 'main', extra: Partial<Session> = {}) =>
  session(id, { name, cwd: p ? `/w/${p}` : '/tmp', project: p, repo: p || undefined, branch, state, topic, title: topic, lastActivityAt: ago(min), startedAt: ago(1000), ...(state === 'exited' ? { exitedAt: ago(min) } : {}), ...extra } as Partial<Session>);
const q = { kind: 'question', text: 'Quel port ?', source: 'hook' } as const, perm = { kind: 'permission', text: 'npm test', source: 'hook' } as const;
const kids = [{ id: 'h1', kind: 'Explore', task: 'Lire les widgets', state: 'working' }, { id: 'h2', kind: 'Test', task: 'Lancer les tests', state: 'working' }] as Session['helpers'];
const U = [
  s('otto', 'Otto', 'ledge', 'idle', 'Améliorer la vue MR et PR', 4), s('bix', 'Bix', 'ledge', 'waiting_permission', 'Masquer les tâches terminées', 1, 'feat/tasks-filters', { pending: perm }),
  s('sidebar', 'Sidebar', 'ledge', 'working', 'Refonte de la vue Projets', 0, 'docs/sidebar-projets', { worktree: true }), s('fini', 'Fini', 'ledge', 'exited', 'Vieux', 300),
  s('pim', 'Pim', 'berth', 'working', 'Tailles des widgets, premier lot', 0, 'feat/widget-sizes', { helpers: kids }), s('rel', 'Relecteur', 'berth', 'waiting_input', 'Relire le lot 1', 2, 'feat/widget-sizes', { tool: 'codex', pending: q }),
  s('vues', 'Dev-Vues', 'berth', 'working', 'Cadre des widgets', 0, 'feat/widget-frame', { tool: 'omp', approval: 'yolo' }), s('dora', 'Dora', 'berth', 'idle', 'Notes de la version 0.27', 55, 'main', { context: { used: 176000, window: 200000, at: ago(1) } }),
  s('teams', 'Teams', 'factory', 'error', 'Prévenir l’équipe du déploiement de la semaine', 20, 'main', { tool: 'codex' }), s('build', 'Builder', 'factory', 'working', 'Construire le filtre des suites', 0, 'suite-filtre'),
  s('longn', 'Un-nom-de-session-très-long-vraiment', 'factory', 'idle', 'Sujet', 70, 'feat/une-branche'), s('lu', 'Lu', '', 'idle', 'Trier les captures d’écran', 120, 'main', { tool: 'cursor', label: 'Captures' })
];
const SETS: Record<string, Session[]> = { usual: U, long: [...U.slice(0, 4), ...Array.from({ length: 24 }, (_, i) => s('x' + i, ['Ida', 'Rex', 'Inès', 'Élie'][i % 4]! + i, ['ledge', 'berth', 'factory', 'site'][i % 4]!, i === 22 ? 'waiting_permission' : i === 17 ? 'error' : i % 2 ? 'working' : 'idle', 'Corriger la reprise après veille', i, i % 4 ? 'feat/lot-' + (i % 5 + 1) : 'main', i === 22 ? { pending: perm } : {}))], empty: [] };
for (const theme of ['dark', 'light']) for (const set of Object.keys(SETS)) test(`${set} ${theme}`, async ({ page }) => {
  await seedAtelier(page);
  await page.addInitScript(([t]) => { try { localStorage.setItem('desktop.lang', 'fr'); localStorage.setItem('desktop.theme', t!); localStorage.setItem('desktop.sidebar', JSON.stringify({ hideDone: true, byBranch: true })); } catch { /* about:blank */ } }, [theme]);
  await fakeDaemon(page, SETS[set]!, { projects: set === 'empty' ? { projects: [], rules: [] } : PROJECTS, daemon: { version: '0.97.0', install: 'npm', systemd: true, archive: true, sessionLabel: true } });
  await realFonts(page);
  await page.goto('/'); await page.evaluate(() => document.fonts.ready);
  const side = page.locator('aside.sidebar');
  await expect(side.getByRole('button', { name: /^Nouvelle session/ }).first()).toBeVisible({ timeout: 30_000 });
  const shot = (n: string) => side.screenshot({ path: `${OUT}/${n}-${theme}.png` });
  await page.waitForTimeout(500);
  if (set === 'usual') { await side.getByRole('button', { name: /^Bix/ }).click(); await page.waitForTimeout(300); await page.mouse.move(900, 500); }
  await shot(set);
  if (set === 'long') {
    await side.getByRole('button', { name: /plus bas dans la liste/ }).click(); await page.waitForTimeout(300);
    await shot('long-jump');
  }
  if (set !== 'usual') return;
  await side.locator('.st-agent', { hasText: 'Sidebar' }).hover(); await shot('hover');
  await side.getByRole('button', { name: 'Affichage' }).click(); await page.waitForTimeout(200);
  await page.screenshot({ path: `${OUT}/menu-${theme}.png`, clip: { x: 0, y: 0, width: 640, height: 500 } });
  await page.getByRole('menuitemcheckbox', { name: /Vue dense/ }).click();
  await side.locator('.st-agent', { hasText: 'Bix' }).hover(); await shot('dense');
  await side.locator('.st-agent', { hasText: 'Dora' }).hover(); await shot('dense2');
  await side.getByRole('button', { name: /^Bix/ }).focus(); await page.keyboard.press('d');
  await page.keyboard.press('F2'); await page.keyboard.type('Filtres'); await shot('rename');
  await page.keyboard.press('Escape');
  for (const name of [/^Ledge/, /^Berth/]) await side.getByRole('button', { name }).first().click();
  await page.keyboard.press('ArrowDown'); await page.mouse.move(900, 500); await shot('folded');
  await page.setViewportSize({ width: 820, height: 700 }); await page.waitForTimeout(300); await shot('rail');
});
