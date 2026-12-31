import type { Page } from '@playwright/test';
import { test, expect, seedAtelier } from './fixtures';
import { fileURLToPath } from 'node:url';
import { fakeDaemon, twoProjects } from './daemon';
import { ideReady } from './ide';
import { LINKS, pushLinks, settled } from './atelier-board';
import { fleet, ottoThread } from './thread';

// The IDE opens on the Atelier tab, as a first launch does.
test.beforeEach(async ({ page }) => { await seedAtelier(page); });

// Captures Ledge Desktop's IDE for docs/screens (README, tour), in French, against the simulated daemon.
// Skipped unless asked: LEDGE_SCREENSHOTS=1 pnpm --filter desktop exec playwright test e2e/screenshots.spec.ts
// LEDGE_SCREENSHOTS_OUT=/some/folder/ writes there instead, to look at them first.
const SCREENS = process.env.LEDGE_SCREENSHOTS_OUT ?? fileURLToPath(new URL('../../../docs/screens/', import.meta.url));
test.skip(!process.env.LEDGE_SCREENSHOTS, 'set LEDGE_SCREENSHOTS=1 to refresh docs/screens');
// LEDGE_CHROMIUM=/path/to/chrome when the Playwright build pinned by the project is not installed.
test.use({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, reducedMotion: 'reduce', ...(process.env.LEDGE_CHROMIUM ? { launchOptions: { executablePath: process.env.LEDGE_CHROMIUM } } : {}) });

/** The session fixtures with a topic each, Nova with two helpers: a busy afternoon on two projects. */
const topics: Record<string, string> = {
  otto: 'Câbler la liste des sessions', nova: 'Reconnexion ssh du fleet', pim: 'Mouvement des mascottes', bix: 'Documenter le protocole',
  echo: 'Tests des notifications', luna: 'Nouvelle page d\'accueil', milo: 'Mise en page mobile', rio: 'Accessibilité du site'
};
/** Not all on Claude Code: the board shows each tool's logo. */
const tools: Record<string, (typeof fleet)[number]['tool']> = { pim: 'codex', echo: 'omp', milo: 'codex', rio: 'cursor' };
const busy = fleet.map(s => ({
  ...s, tool: tools[s.id] ?? s.tool, topic: topics[s.id] ?? s.project, title: `${s.name} · ${topics[s.id] ?? s.project}`,
  ...(s.id === 'nova' ? { helpers: [{ id: 'n1', kind: 'Explore', task: 'Relire le protocole', state: 'working' as const }, { id: 'n2', kind: 'general-purpose', task: 'Lancer les tests ssh', state: 'working' as const }] } : {})
}));

async function boot(page: Page, theme: 'dark' | 'light') {
  await page.addInitScript(t => { try { localStorage.setItem('desktop.lang', 'fr'); localStorage.setItem('desktop.theme', t); } catch { /* ignore */ } }, theme);
  const daemon = await fakeDaemon(page, busy, { projects: twoProjects, threads: { otto: ottoThread } });
  await page.goto('/'); await ideReady(page);
  await expect(page.locator('.board-zone [data-agent]').first()).toBeVisible();
  pushLinks(daemon, LINKS());
  await expect(page.locator('.board-lines path')).toHaveCount(LINKS().length);
  await settled(page);
  await page.evaluate(() => document.fonts.ready);
  return daemon;
}

for (const theme of ['dark', 'light'] as const) {
  test(`atelier, ${theme}`, async ({ page }) => {
    const daemon = await boot(page, theme);
    const otto = busy.find(s => s.id === 'otto')!;
    daemon.upsert({ ...otto, lastMessage: { id: 'sent-1', to: 'Nova', peer: 'nova', summary: 'Les tests de l\'overlay passent', at: new Date().toISOString() } });
    await expect(page.locator('.board-say')).toHaveCount(1);
    await page.screenshot({ path: `${SCREENS}desktop-atelier-${theme}.png` });
  });

  test(`session, ${theme}`, async ({ page }) => {
    await boot(page, theme);
    await page.locator('.ide-explorer').getByRole('button', { name: /^Otto/ }).first().click();
    await expect(page.locator('.session-thread .turn').first()).toBeVisible({ timeout: 20_000 });
    await page.screenshot({ path: `${SCREENS}desktop-session-${theme}.png` });
  });
}

test('launch, dark', async ({ page }) => {
  await boot(page, 'dark');
  await page.keyboard.press('n');
  const form = page.getByRole('dialog');
  await expect(form).toBeVisible();
  await form.getByRole('textbox').first().fill('Ajoute un test pour la reconnexion ssh du fleet');
  await page.screenshot({ path: `${SCREENS}desktop-launch-dark.png` });
});
