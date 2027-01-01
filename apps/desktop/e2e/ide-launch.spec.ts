import type { Locator, Page } from '@playwright/test';
import type { ClientMessage, HarnessUsage, Projects } from '@ledge/protocol';
import { test, expect } from './fixtures';
import { eight, fakeDaemon, twoProjects } from './daemon';

// The IDE's « Nouvelle session » as a modal (lot 4) at the mockup's size (docs/mockups/ledge-ide-interactive.html, launchPage()):
// a group's +, N, the palette's line open it; Ctrl+Enter launches and the new session's tab is the active one; Escape closes it
// and gives the focus back. The zoomed captures (dark, light) are compared by eye with the mockup's own modal.
test.use({ viewport: { width: 1920, height: 1080 } });
test.setTimeout(90_000);

type Launch = Extract<ClientMessage, { type: 'session.launch' }>;
const launchesOf = (received: ClientMessage[]) => received.filter((m): m is Launch => m.type === 'session.launch');
const box = async (l: Locator) => (await l.boundingBox())!;
const tabs = (page: Page) => page.locator('.ide-dockview .dv-tab');
const at = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
/** Claude's account over the 80 % threshold (amber), Codex under it; Cursor and OMP not read. */
const harnesses: HarnessUsage[] = [
  { harness: 'claude', account: 'a1b2c3d4e5f6', status: 'ok', readAt: at(-1), windows: [{ kind: 'five_hour', pct: 84, resetsAt: at(65) }] },
  { harness: 'codex', account: null, status: 'ok', readAt: at(-2), windows: [{ kind: 'five_hour', pct: 18, resetsAt: at(170) }] }
];

async function boot(page: Page, o: { launches?: 'manual'; lang?: 'fr' | 'en'; theme?: 'dark' | 'light'; projects?: Projects; models?: NonNullable<Parameters<typeof fakeDaemon>[2]>['models'] } = {}) {
  await page.addInitScript(([l, t]) => {
    try { if (l) localStorage.setItem('desktop.lang', l); if (t) localStorage.setItem('desktop.theme', t); } catch { /* ignore */ }
  }, [o.lang ?? '', o.theme ?? '']);
  const daemon = await fakeDaemon(page, eight, { projects: o.projects ?? twoProjects, usage: { harnesses, alerts: [], prefs: { alert: 0.8 } }, ...(o.models ? { models: o.models } : {}), ...(o.launches ? { launches: o.launches } : {}) });
  await page.goto('/');
  await expect(page.locator('.ide')).toBeVisible();
  return daemon;
}

for (const theme of ['dark', 'light'] as const) test(`a group's + opens the compact window: the message, two buttons, « Lancer »; each menu whole; ${theme}`, async ({ page }, info) => {
  const daemon = await boot(page, { launches: 'manual', lang: 'fr', theme, models: { claude: [{ id: 'claude-opus-5-5', label: 'Opus 5.5', description: 'contexte 1 M', efforts: ['low', 'medium', 'high', 'max'], defaultEffort: 'high', isDefault: true }] } });
  await page.locator('.ide-dock').getByRole('button', { name: 'Nouvelle session (N)' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Nouvelle session' });
  const form = dialog.locator('.launch-modal');
  const shot = async (name: string, under = 0) => {
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const b = await box(dialog);
    await page.screenshot({ path: info.outputPath(`${name}-${theme}.png`), clip: { x: b.x - 20, y: b.y - 20, width: b.width + 40, height: b.height + 40 + under }, animations: 'disabled' });
  };
  await expect(form).toBeVisible();
  expect(Math.round((await box(dialog)).width)).toBe(680);
  const message = form.getByRole('textbox', { name: 'Premier message' });
  await expect(message).toBeFocused();
  const project = form.getByRole('button', { name: /^Projet :/ }), agent = form.getByRole('button', { name: /^Agent :/ });
  // One row under the message: the project at the left, the agent at the right, 30 px high.
  const pb = await box(project), ab = await box(agent), mb = await box(message);
  expect(pb.y).toBeGreaterThanOrEqual(mb.y + mb.height);
  expect([Math.round(pb.y), Math.round(pb.height), Math.round(ab.height)]).toEqual([Math.round(ab.y), 30, 30]);
  expect(ab.x).toBeGreaterThan(pb.x + pb.width);
  // Claude's limit is past the threshold (84 % over 80 %): on the button, and when it resets in the footer.
  await expect(agent).toContainText('limite 84 %');
  await expect(form).toContainText(/Limite 5 h de Claude Code presque atteinte · réinit\. /);
  expect(await form.evaluate(e => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  await shot('launch-closed');

  // Every row of a menu is under the pointer: neither the window nor its edge cuts it.
  const whole = (sel: string) => page.evaluate(q => [...document.querySelectorAll(q)].every(i => { const r = i.getBoundingClientRect(); const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!hit && i.contains(hit); }), sel);
  await project.click();
  const rows = page.locator('.launch-modal-rows');
  await expect(rows.getByRole('menuitem')).toHaveCount(3);
  expect(await whole('.launch-modal-rows [role=menuitem]')).toBe(true);
  await shot('launch-project', 220);
  await page.keyboard.press('Escape');
  await expect(rows).toBeHidden();

  await agent.click();
  const menu = page.getByRole('dialog', { name: 'Agent' });
  const agents = menu.locator('.launch-modal-agent');
  await expect(agents).toHaveCount(5);
  expect(await whole('.launch-modal-agent')).toBe(true);
  await expect(agents.nth(0).locator('b.amber')).toHaveText('84 %');
  await expect(agents.nth(1).locator('b')).not.toHaveClass(/amber/);
  await expect(agents.nth(2)).toContainText('non lue');
  await expect(menu.locator('.model-trigger .logo')).toHaveAttribute('title', 'Anthropic');
  await shot('launch-agent', 380);
  await menu.locator('.model-trigger').click();
  await expect(page.locator('.model-menu .model-option .logo')).toHaveCount(1);
  await shot('launch-models', 380);
  // Escape closes one thing at a time: the list, the menu, and the window is still there.
  await page.keyboard.press('Escape');
  await expect(page.locator('.model-menu')).toBeHidden();
  await expect(menu).toBeVisible();
  // Antigravity CLI: Gemini's mark, and the hint that it starts in agy's own mode.
  await agents.nth(3).click();
  await expect(agents.nth(3)).toHaveAttribute('aria-pressed', 'true');
  await expect(agents.nth(3).locator('.logo')).toHaveAttribute('title', 'Google');
  await expect(menu).toContainText('Démarre dans le mode d’agy (Auto)');
  await shot('launch-agy', 380);
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(form).toBeVisible();
  await agent.click();
  await agents.nth(4).click();
  await shot('launch-omp', 380);
  await agents.nth(0).click();
  await page.keyboard.press('Escape');

  await form.getByRole('button', { name: 'Où l’ouvrir' }).click();
  await shot('launch-where');
  await page.getByRole('menuitem', { name: 'Lancer à droite' }).click();
  await expect(form.getByRole('button', { name: /^Lancer à droite/ })).toBeVisible();
  await message.fill(Array.from({ length: 30 }, (_, i) => `ligne ${i}`).join('\n'));
  expect((await box(message)).height).toBeLessThanOrEqual(300);
  await shot('launch-long');
  // A refused launch is said in the footer, and the window stays with its message.
  await message.fill('Relis la PR');
  await page.keyboard.press('Control+Enter');
  await expect.poll(() => launchesOf(daemon.received).length).toBe(1);
  daemon.refuse('codex: command not found');
  await expect(form.getByRole('alert')).toHaveText('Démarrage refusé : codex: command not found');
  await expect(message).toHaveValue('Relis la PR');
  await shot('launch-error');
});

test('the window opens in the middle; « last choice kept » has its own line under the effort', async ({ page }, info) => {
  const models = { claude: [{ id: 'claude-opus-5-5', label: 'Opus 5.5', description: 'contexte 1 M', efforts: ['low', 'medium', 'high', 'max'], defaultEffort: 'high', isDefault: true }] };
  await page.addInitScript(() => { try { localStorage.setItem('desktop.launch.models', JSON.stringify({ 'ledge|claude': { effort: 'medium' } })); } catch { /* ignore */ } });
  await boot(page, { lang: 'fr', models });
  await page.keyboard.press('n');
  const dialog = page.getByRole('dialog', { name: 'Nouvelle session' });
  await expect(dialog.locator('.launch-modal')).toBeVisible();
  // The middle of what the backdrop covers: the window, less its title bar.
  const back = await box(page.locator('.modal-backdrop')), b = await box(dialog);
  expect(Math.abs(b.x + b.width / 2 - (back.x + back.width / 2))).toBeLessThanOrEqual(1);
  expect(Math.abs(b.y + b.height / 2 - (back.y + back.height / 2))).toBeLessThanOrEqual(1);
  await dialog.getByRole('button', { name: /^Agent :/ }).click();
  const menu = page.getByRole('dialog', { name: 'Agent' });
  const note = menu.getByText('Dernier choix pour ce projet retenu');
  await expect(note).toBeVisible();
  const n = await box(note), effort = await box(menu.locator('.effort-stepper')), m = await box(menu);
  expect(n.y).toBeGreaterThanOrEqual(effort.y + effort.height);
  expect(n.y + n.height).toBeLessThanOrEqual(m.y + m.height);
  await page.screenshot({ path: info.outputPath('launch-middle.png'), animations: 'disabled' });
});

test('in a window 600 px high every menu stays inside, and scrolls to its last row', async ({ page }, info) => {
  const many: Projects = { rules: [], projects: Array.from({ length: 14 }, (_, i) => ({ id: `p${i}`, name: `Project ${i + 1}`, color: 'blue' as const, description: '', repos: [{ machine: 'local', path: `/w/p${i}` }] })) } as unknown as Projects;
  await boot(page, { projects: many });
  await page.setViewportSize({ width: 1000, height: 600 });
  await page.keyboard.press('n');
  const dialog = page.getByRole('dialog', { name: 'New session' });
  const inside = async (l: Locator) => { const b = await box(l); expect(b.y).toBeGreaterThanOrEqual(0); expect(b.x).toBeGreaterThanOrEqual(0); expect(b.y + b.height).toBeLessThanOrEqual(600); expect(b.x + b.width).toBeLessThanOrEqual(1000); };
  // With the message empty, then as tall as it gets: the buttons move down.
  for (const lines of [1, 40]) {
    await dialog.getByRole('textbox', { name: 'First message' }).fill(Array.from({ length: lines }, () => 'x').join('\n'));
    await inside(dialog);
    await dialog.getByRole('button', { name: /^Project:/ }).click();
    const rows = page.locator('.launch-modal-rows');
    await expect(rows.getByRole('menuitem')).toHaveCount(15);
    await inside(rows);
    await page.screenshot({ path: info.outputPath(`launch-600-project-${lines}.png`) });
    await rows.getByRole('menuitem', { name: /^Project 14/ }).click();
    await expect(dialog.getByRole('button', { name: /^Project: Project 14/ })).toBeVisible();
    await dialog.getByRole('button', { name: /^Agent:/ }).click();
    await inside(page.getByRole('dialog', { name: 'Agent' }));
    await page.screenshot({ path: info.outputPath(`launch-600-agent-${lines}.png`) });
    await page.keyboard.press('Escape');
  }
});

test('a message, Ctrl+Enter: one launch, the modal closes, the new session\'s tab is the active one', async ({ page }) => {
  const daemon = await boot(page);
  await page.locator('.ide-dock').getByRole('button', { name: 'New session (N)' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'New session' });
  await expect(dialog).toBeVisible();
  const message = dialog.getByLabel('First message');
  await expect(message).toBeFocused();
  await message.fill('Fix the failing tests');
  await message.press('Control+Enter');
  await expect.poll(() => launchesOf(daemon.received).length).toBe(1);
  const sent = launchesOf(daemon.received)[0]!;
  expect(sent).toMatchObject({ cwd: '/w/ledge', prompt: 'Fix the failing tests' });
  await expect(dialog).toBeHidden();
  const tab = tabs(page).filter({ hasText: sent.name! });
  await expect(tab).toHaveCount(1);
  await expect(tab).toHaveClass(/dv-active-tab/);
  expect(launchesOf(daemon.received)).toHaveLength(1);
});

test('N opens the modal; Escape closes it and gives the focus back', async ({ page }) => {
  await boot(page);
  const plus = page.locator('.ide-dock').getByRole('button', { name: 'New session (N)' }).first();
  // N, straight after the IDE shows, is the shortcut (no chat field any more, #40 PR 4).
  await expect(plus).toBeVisible();
  await page.keyboard.press('n');
  const dialog = page.getByRole('dialog', { name: 'New session' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('First message')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  // From the group's +, Escape gives the focus back to it.
  await plus.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(plus).toBeFocused();
});

test('the palette\'s « New session » line opens the modal', async ({ page }) => {
  await boot(page);
  await page.keyboard.press('Control+k');
  // The IDE's palette (lot 10).
  const palette = page.getByRole('dialog', { name: 'Palette' });
  await expect(palette).toBeVisible();
  await page.getByRole('combobox', { name: 'Palette' }).fill('new');
  await palette.getByRole('option', { name: /^New session/ }).click();
  await expect(palette).toBeHidden();
  await expect(page.getByRole('dialog', { name: 'New session' }).locator('.launch-modal')).toBeVisible();
});
