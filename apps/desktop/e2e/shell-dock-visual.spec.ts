import type { Page } from '@playwright/test';
import type { Helper, Session, ThreadItem } from '@ledge/protocol';
import { test, expect, seedAtelier } from './fixtures';
import { fakeDaemon, session, twoProjects } from './daemon';

// Visual review of docs/mockups/ledge-shell-dock.md (approved by the owner 2026-12-31), not an assertion suite: its scenes 1 to 4
// (at work, available, with subagents, folded), dark and light, and scene 1 in English, to set beside the mockup's captures
// (docs/mockups/ledge-shell-dock-*.png). The mockup's invented data.
// LEDGE_VISUAL=1 pnpm exec playwright test e2e/shell-dock-visual.spec.ts   (from apps/desktop)
test.skip(!process.env.LEDGE_VISUAL, 'set LEDGE_VISUAL=1 to capture the « Commandes » tray');
test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
test.setTimeout(120_000);

type Scene = 'work' | 'idle' | 'both' | 'folded';
const at = (s: number) => new Date(Date.now() + s * 1000).toISOString();

function data(scene: Scene, fr: boolean): { otto: Session; items: ThreadItem[] } {
  const watch = { id: 'toolu_watch', label: fr ? 'Surveiller les PR et la branche front, s’arrêter au premier changement' : 'Watch the PRs and the front branch, stop at the first change', since: at(-38 * 60) };
  const e2e = { id: 'toolu_e2e', label: fr ? 'Lancer la suite e2e du lot 13' : 'Run the e2e suite of lot 13', since: at(-6 * 60 - 20) };
  const working = scene === 'work';
  const helpers: Helper[] = scene === 'both' ? [{ id: 'h1', kind: 'Explore', task: fr ? 'Chercher les appels de setTimeout' : 'Find the setTimeout calls', state: 'working' }] : [];
  const describe = fr ? 'Voir ce qui a changé depuis le dernier passage' : 'See what changed since the last check';
  const otto = session('otto', {
    name: 'Otto', cwd: '/w/ledge', project: 'ledge', title: 'otto', topic: fr ? 'Suivre les PR de la release' : 'Follow the release PRs',
    state: working || scene === 'both' ? 'working' : 'idle', helpers, background: scene === 'idle' || scene === 'folded' ? [watch, e2e] : [watch]
  });
  const items = [
    { kind: 'prompt', id: 'p1', at: at(-40 * 60), turn: 1, text: fr ? 'Surveille les PR de la release et préviens-moi au premier changement.' : 'Watch the release PRs and tell me at the first change.' },
    { kind: 'tool', id: 'toolu_watch', at: at(-38 * 60 - 2), turn: 1, tool: 'Bash', label: 'gh pr list --json number,updatedAt', description: watch.label, status: 'success', files: [], durationMs: 400 },
    { kind: 'reply', id: 'r1', at: at(-38 * 60), turn: 1, text: fr ? 'C’est lancé : la surveillance tourne en arrière-plan et me réveille au premier changement.' : 'Started: the watch runs in the background and wakes me at the first change.' },
    { kind: 'prompt', id: 'p2', at: at(-20), turn: 2, text: fr ? 'la surveillance est toujours active ?' : 'is the watch still running?' },
    ...(scene === 'both' ? [{ kind: 'helper', id: 'h1', at: at(-30), turn: 2, task: helpers[0]!.task, agentType: 'Explore', state: 'working' }] : []),
    working
      ? { kind: 'tool', id: 'toolu_fg', at: at(-14), turn: 2, tool: 'Bash', label: 'git log --oneline origin/main..HEAD', description: describe, status: 'running', files: [] }
      : { kind: 'tool', id: 'toolu_fg', at: at(-14), turn: 2, tool: 'Bash', label: 'git log --oneline origin/main..HEAD', description: describe, status: 'success', files: [], durationMs: 3200 },
    ...(working || scene === 'both' ? [] : [{ kind: 'reply', id: 'r2', at: at(-8), turn: 2, text: fr ? 'Oui, elle tourne toujours, et rien n’a changé depuis son lancement.' : 'Yes, it is still running, and nothing has changed since it started.' }])
  ] as ThreadItem[];
  return { otto, items };
}

async function open(page: Page, scene: Scene, theme: 'dark' | 'light', fr: boolean): Promise<void> {
  await seedAtelier(page);
  await page.addInitScript(({ t, l }) => { try { localStorage.setItem('desktop.lang', l); localStorage.setItem('desktop.theme', t); } catch { /* ignore */ } }, { t: theme, l: fr ? 'fr' : 'en' });
  const { otto, items } = data(scene, fr);
  await fakeDaemon(page, [otto], { projects: twoProjects, threads: { otto: items } });
  await page.goto('/');
  await expect(page.locator('.ide')).toBeVisible({ timeout: 45_000 });
  const atelier = page.locator('.ide-dockview .dv-tab').filter({ hasText: /Atelier|Workshop/ });
  await page.getByRole('tree').getByRole('button', { name: /^Otto/ }).first().dblclick();
  await atelier.hover();
  await atelier.locator('.dv-default-tab-action').click();
  await expect(page.locator('.cmd-dock')).toBeVisible({ timeout: 20_000 });
  if (scene === 'folded') await page.locator('.cmd-dock .sa-head').click();
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(5, 5);
  await page.waitForTimeout(400);
}

const shoot = async (page: Page, path: string, zoom: string) => {
  await page.screenshot({ path });
  const r = (await page.locator('.session-reply').first().boundingBox())!;
  await page.screenshot({ path: zoom, clip: { x: r.x - 16, y: r.y - 150, width: r.width + 32, height: r.height + 160 } });
};

for (const theme of ['dark', 'light'] as const) {
  for (const scene of ['work', 'idle', 'both', 'folded'] as const) {
    test(`shell dock, ${scene}, ${theme}`, async ({ page }, info) => {
      await open(page, scene, theme, true);
      await shoot(page, info.outputPath(`shell-dock-${scene}-${theme}.png`), info.outputPath(`shell-dock-${scene}-zoom-${theme}.png`));
      if (scene === 'work') {
        const foot = (await page.locator('.cw-foot').boundingBox())!;
        await page.screenshot({ path: info.outputPath(`shell-dock-foot-zoom-${theme}.png`), clip: { x: foot.x - 16, y: foot.y - 60, width: 760, height: foot.height + 80 } });
      }
    });
  }
}

test('shell dock, work, dark, English', async ({ page }, info) => {
  await open(page, 'work', 'dark', false);
  await shoot(page, info.outputPath('shell-dock-work-dark-en.png'), info.outputPath('shell-dock-work-zoom-dark-en.png'));
});
