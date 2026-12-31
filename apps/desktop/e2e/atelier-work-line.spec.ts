import { test, expect } from './fixtures';
import { session } from './daemon';
import { circle, openBoard, popup, settled } from './atelier-board';

// The line that counts what runs under an agent, in the Atelier's small chat (docs/mockups/petit-chat-travail, A).
const since = new Date(Date.now() - 6 * 60_000).toISOString();
const helpers = ['Explore', 'code-reviewer', 'test-engineer', 'Plan', 'debugger', 'writer', 'critic', 'verifier'].map((kind, i) => ({ id: `h${i}`, kind, task: 'Read the plan', state: 'working' as const }));
const otto = session('otto', { name: 'Otto', project: 'ledge', cwd: '/w/ledge', state: 'waiting_permission', helpers,
  background: [{ id: 'c1', label: 'pnpm test:e2e', since }, { id: 'c2', label: 'pnpm dev', since }],
  pending: { kind: 'permission', text: 'git push origin main', tool: 'Bash', source: 'hook' } });

test('a count opens its list inside the chat, over a request card too, and Escape closes the list before the chat', async ({ page }) => {
  await openBoard(page, { sessions: [otto], links: [], storage: { 'desktop.lang': 'en' } });
  const at = await circle(page, 'otto');
  await page.mouse.click(at.x, at.y);
  const chat = popup(page), list = chat.locator('.work-list');
  await settled(page);
  await expect(chat.locator('.sa-dock')).toHaveCount(0);
  for (const work of ['helpers', 'commands']) {
    await chat.locator(`[data-work=${work}]`).click();
    await expect(list).toBeVisible();
    const box = (await list.boundingBox())!, frame = (await chat.boundingBox())!, line = (await chat.locator('.work-line').boundingBox())!;
    expect(box.y).toBeGreaterThan(frame.y);
    expect(box.y + box.height).toBeLessThanOrEqual(line.y);
  }
  await page.keyboard.press('Escape');
  await expect(list).toHaveCount(0);
  await expect(chat).toBeVisible();
  // The last subagent is reached by scrolling the list, and opens in the session's tab, as from its thread.
  await chat.locator('[data-work=helpers]').click();
  await list.getByText('verifier').click();
  await expect(chat).toHaveCount(0);
  await expect(page.getByText('verifier').filter({ visible: true }).first()).toBeVisible();
});
