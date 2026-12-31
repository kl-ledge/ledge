import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { agent, agents, camera, circle, floor, LINKS, openBoard, percent, PLAYING, popup, say, settled, stage, TEAM, watchArrivals } from './atelier-board';

// The Atelier in a window of its own, then back in its tab: the same gestures, answered where they are asked, and nothing left behind.

test.use({ viewport: { width: 1440, height: 900 } });
test.setTimeout(60_000);

const atelierTab = (page: Page) => page.locator('.dv-tab').filter({ hasText: 'Atelier' });

/** « Open in new window », in its tab's menu: the Atelier's own window, its board drawn whole. An error there fails the test as one of the main page does. */
async function detach(page: Page, errors: string[]): Promise<Page> {
  const opened = page.context().waitForEvent('page');
  await atelierTab(page).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Open in new window' }).click();
  const out = await opened;
  out.on('pageerror', e => errors.push(`detached: ${e.message}`));
  out.on('console', m => { if (m.type() === 'error') errors.push(`detached console: ${m.text()}`); });
  await out.setViewportSize({ width: 1100, height: 760 });
  await expect(stage(page)).toHaveCount(0);
  await expect(agents(out)).toHaveCount(TEAM.length);
  await settled(out);
  return out;
}
const BACK = 'Bring back to the main window';
async function back(out: Page): Promise<void> {
  await atelierTab(out).click({ button: 'right' });
  await out.getByRole('menuitem', { name: BACK }).click();
}

test('detached: pan, zoom, open a chat, type, rename, all in its window', async ({ page, errors }) => {
  const daemon = await openBoard(page);
  const out = await detach(page, errors);

  const from = await floor(out), nova = await circle(out, 'nova');
  await out.mouse.move(from.x, from.y); await out.mouse.down(); await out.mouse.move(from.x + 60, from.y + 40, { steps: 6 });
  await expect(stage(out)).toHaveClass(/panning/);
  await out.mouse.up();
  await expect(stage(out)).not.toHaveClass(/panning/);
  const moved = await circle(out, 'nova');
  expect(moved.x - nova.x).toBeCloseTo(60, 0);
  expect(moved.y - nova.y).toBeCloseTo(40, 0);
  // Let go, the board follows the pointer no more.
  const rest = await camera(out);
  await out.mouse.move(from.x + 200, from.y + 90, { steps: 4 });
  expect(await camera(out)).toBe(rest);
  // The first fit of a new window is made before its font is there: Ledge's words are then a little wider, and the zoom 1 % less.
  await expect.poll(() => out.evaluate(() => [...document.fonts].some(f => f.status === 'loaded') && document.fonts.status)).toBe('loaded');
  await out.keyboard.press('0');
  await settled(out);
  const zoom = await percent(out);
  await out.keyboard.down('Control'); await out.mouse.wheel(0, -120); await out.keyboard.up('Control');
  await expect.poll(() => percent(out)).toBeGreaterThan(zoom);
  await out.keyboard.press('0');
  await expect.poll(() => percent(out)).toBe(zoom);
  await settled(out);

  const milo = await circle(out, 'milo');
  await out.mouse.click(milo.x, milo.y);
  await expect(popup(out)).toHaveAttribute('data-popup', 'local:milo');
  await expect(popup(page), 'not in the main window').toHaveCount(0);
  const field = popup(out).locator('textarea');
  await field.click({ timeout: 20_000 });
  // J, K, E, 0 and + are letters here, not the board's keys.
  await out.keyboard.type('Je kke 0 +');
  await expect(field).toHaveValue('Je kke 0 +');
  await out.keyboard.press('Enter');
  await expect.poll(() => daemon.received.filter(m => m.type === 'session.reply')).toEqual([expect.objectContaining({ id: 'milo', text: 'Je kke 0 +' })]);
  await out.keyboard.press('Escape');
  await expect(popup(out)).toHaveCount(0);
  await expect(agent(out, 'milo')).toBeFocused();

  await out.keyboard.press('F2');
  const name = out.locator('.st-rename');
  await expect(name).toBeFocused();
  await expect(page.locator('.st-rename'), 'the name is asked in this window').toHaveCount(0);
  await out.keyboard.type('Echo e');
  await out.keyboard.press('Enter');
  await expect(name).toHaveCount(0);
  expect(daemon.received.filter(m => m.type === 'session.label')).toEqual([expect.objectContaining({ id: 'milo', label: 'Echo e' })]);
  expect(daemon.received.filter(m => /archive|kill|delete/.test(m.type)), 'its letters were no command').toEqual([]);
  await expect(agent(out, 'milo')).toBeFocused();

  // The bar's counters came with it.
  const waiting = out.getByRole('button', { name: '2 waiting for you', exact: true });
  await out.locator('body').click({ position: { x: 5, y: 5 } });
  await waiting.click();
  await expect(waiting).toHaveAttribute('aria-pressed', 'true');
  await expect(stage(out).locator('.board-zone .board-agent.dim')).toHaveCount(TEAM.length - 2);
  await waiting.click();
  await expect(stage(out).locator('.board-zone .board-agent.dim')).toHaveCount(0);

  await back(out);
  await expect(agents(page)).toHaveCount(TEAM.length);
  await settled(page);
  const again = await floor(page), bix = await circle(page, 'bix');
  await page.mouse.move(again.x, again.y); await page.mouse.down(); await page.mouse.move(again.x + 50, again.y + 20, { steps: 5 }); await page.mouse.up();
  expect((await circle(page, 'bix')).x - bix.x, 'back in its tab, the board still pans').toBeCloseTo(50, 0);
});

test('brought back while a message is flying leaves nothing of it, and the next one flies', async ({ page, errors }) => {
  const daemon = await openBoard(page);
  const out = await detach(page, errors);
  await atelierTab(out).click({ button: 'right' });
  // Pressed by the page itself, in the first frame that shows the envelope: the pointer's way there may last as long as the flight.
  await out.getByRole('menuitem', { name: BACK }).evaluate(el => {
    const own = el.ownerDocument.defaultView!, look = () => {
      const letter = el.ownerDocument.querySelector('.board-fly');
      if (letter && own.getComputedStyle(letter).visibility === 'visible') (el as HTMLElement).click(); else own.requestAnimationFrame(look);
    };
    look();
  });
  say(daemon, 'nova', 'pim', 'On its way');
  await expect(agents(page)).toHaveCount(TEAM.length);
  await page.mouse.move(5, 5);
  await expect(stage(page).locator(PLAYING)).toHaveCount(0, { timeout: 1000 });
  await expect(stage(page).locator('.lit')).toHaveCount(0, { timeout: 1000 });
  // The board back in the window still hears the daemon.
  const at = new Date().toISOString();
  daemon.push({ type: 'task.updated', task: { id: 't1', title: 'Read the logs', giver: 'nova', giverName: 'Nova', owner: 'pim', ownerName: 'Pim', state: 'taken', at, updatedAt: at, log: [] } });
  await expect(stage(page).getByRole('button', { name: /^(Nova and Pim|Pim and Nova): 1 running, 0 waiting$/ })).toHaveText('1');
  const seen = await watchArrivals(page);
  say(daemon, 'milo', 'rio', 'The next one');
  await expect.poll(seen).toContain('.board-fly');
  await expect(stage(page).locator('.board-fly')).toHaveCount(0);
  await expect(stage(page).locator('.lit')).toHaveCount(0);
});
