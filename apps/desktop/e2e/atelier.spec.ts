import type { Page } from '@playwright/test';
import type { Session } from '@ledge/protocol';
import { test, expect } from './fixtures';
import { session, twoProjects } from './daemon';
import { realFonts } from './fonts';
import { ideReady, pane } from './ide';
import { agent, agents, bring, calm, camera, census, circle, fitButton, floor, LINKS, member, openBoard, percent, PLAYING, popup, pressDuring, pushLinks, say, settled, stage, TEAM, untouched, watchArrivals, wheelTo, zone, zoomBar } from './atelier-board';

// The Atelier as a constellation (docs/superpowers/specs/2026-12-30-atelier-constellation-design.md), in the app, with the real mouse and keyboard.

// The IDE's size, as its mockups and the ide-* specs.
test.use({ viewport: { width: 1920, height: 1080 } });
// The first tests of a run pay Vite's first compile of the IDE chunk: on a loaded machine that is past 20 s.
test.setTimeout(60_000);

/** The box around every zone, in the window. */
const group = (page: Page) => page.locator('.board-world').evaluate(world => {
  const rs = [...world.querySelectorAll('.board-ground')].map(el => el.getBoundingClientRect());
  return { left: Math.min(...rs.map(r => r.left)), top: Math.min(...rs.map(r => r.top)), right: Math.max(...rs.map(r => r.right)), bottom: Math.max(...rs.map(r => r.bottom)) };
});
/** The whole board is in its stage, over the zoom bar. */
async function whole(page: Page): Promise<void> {
  const g = await group(page), v = (await stage(page).boundingBox())!, bar = (await zoomBar(page).boundingBox())!;
  expect(g.left).toBeGreaterThanOrEqual(v.x);
  expect(g.top).toBeGreaterThanOrEqual(v.y);
  expect(g.right).toBeLessThanOrEqual(v.x + v.width);
  expect(g.bottom).toBeLessThanOrEqual(bar.y);
}
const apart = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
const drag = async (page: Page, from: { x: number; y: number }, dx: number, dy: number) => {
  await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(from.x + dx, from.y + dy, { steps: 5 }); await page.mouse.up();
};

test('at fit the whole board shows; Ctrl + wheel zooms under the pointer; + - 0', async ({ page }) => {
  await openBoard(page);
  await whole(page);
  const fit = await percent(page);
  const before = await circle(page, 'milo');
  await page.mouse.move(before.x, before.y);
  await page.keyboard.down('Control'); await page.mouse.wheel(0, -300); await page.keyboard.up('Control');
  await expect.poll(() => percent(page)).toBeGreaterThan(fit);
  await settled(page);
  expect(apart(await circle(page, 'milo'), before), 'the agent stays under the pointer').toBeLessThan(2);
  await expect(fitButton(page)).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('0');
  await expect.poll(() => percent(page)).toBe(fit);
  await settled(page);
  await whole(page);
  await page.keyboard.press('+');
  await expect.poll(() => percent(page)).toBe(Math.round(fit * 1.2));
  await settled(page);
  await page.keyboard.press('-');
  await settled(page);
  await page.keyboard.press('-');
  await expect.poll(() => percent(page)).toBeLessThan(fit);
  await page.keyboard.press('0');
  await expect.poll(() => percent(page)).toBe(fit);
});

test('in a narrow window the zoom bar stays on screen, the board zooms and pans', async ({ page }) => {
  await page.setViewportSize({ width: 980, height: 800 });
  await openBoard(page);
  const fit = await percent(page);
  const bar = (await zoomBar(page).boundingBox())!;
  expect(bar.y + bar.height).toBeLessThanOrEqual(800);
  expect(bar.x + bar.width).toBeLessThanOrEqual(980);
  await page.keyboard.press('+');
  await expect.poll(() => percent(page)).toBeGreaterThan(fit);
  await settled(page);
  const before = await circle(page, 'nova');
  await drag(page, await floor(page), 60, -50);
  const after = await circle(page, 'nova');
  expect(after.x - before.x).toBeCloseTo(60, 0);
  expect(after.y - before.y).toBeCloseTo(-50, 0);
});

test('two fingers pinch the board, not the window: the zoom follows them, the page stays at scale 1; one finger pans', async ({ page }) => {
  await openBoard(page);
  const fit = await percent(page), at = await floor(page), before = await camera(page);
  // A real touchscreen pinch, through the DevTools protocol: two fingers 80 px apart, spread to 200.
  const cdp = await page.context().newCDPSession(page);
  const fingers = (gap: number) => [{ x: at.x, y: at.y, id: 1 }, { x: at.x, y: at.y + gap, id: 2 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(80) });
  for (let gap = 100; gap <= 200; gap += 20) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(gap) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(() => camera(page)).not.toBe(before);
  await settled(page);
  expect(await percent(page)).toBeGreaterThan(fit * 2);
  expect(await page.evaluate(() => window.visualViewport?.scale ?? 1), 'the WebView did not zoom the whole page').toBe(1);
  const from = await floor(page), nova = await circle(page, 'nova');
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...from, id: 3 }] });
  for (let i = 1; i <= 5; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x - i * 20, y: from.y - i * 10, id: 3 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(async () => Math.round((await circle(page, 'nova')).x - nova.x)).toBe(-100);
  expect((await circle(page, 'nova')).y - nova.y).toBeCloseTo(-50, 0);
});

test('double-click frames a project, on the floor it fits again; the zoom bar stays put; dragging the floor pans', async ({ page }) => {
  await openBoard(page);
  const bar = await zoomBar(page).boundingBox(), fit = await percent(page);
  const ground = async () => { const w = (await zone(page, 'Website').boundingBox())!; return { ...w, cx: w.x + w.width / 2, cy: w.y + w.height / 2 }; };
  const w = await ground();
  await page.mouse.dblclick(w.x + 14, w.y + w.height - 14);
  await expect(fitButton(page)).toHaveAttribute('aria-pressed', 'false');
  await settled(page);
  expect(await percent(page)).toBeGreaterThan(fit);
  const framed = await ground(), v = (await stage(page).boundingBox())!;
  expect(Math.abs(framed.cx - (v.x + v.width / 2))).toBeLessThan(v.width * 0.1);
  expect(Math.abs(framed.cy - (v.y + v.height / 2))).toBeLessThan(v.height * 0.1);
  expect(await zoomBar(page).boundingBox()).toEqual(bar);
  await drag(page, { x: framed.x + 14, y: framed.y + framed.height - 14 }, 70, -50);
  const moved = await ground();
  expect(moved.x - framed.x).toBeCloseTo(70, 0);
  expect(moved.y - framed.y).toBeCloseTo(-50, 0);
  await wheelTo(page, 40);
  const g = await group(page);
  await page.mouse.dblclick(g.right + 30, g.bottom + 20);
  await expect(fitButton(page)).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => percent(page)).toBe(fit);
});

test('dragging the floor carries the board to any edge, and part of it always stays in sight (#42)', async ({ page }) => {
  await openBoard(page);
  await wheelTo(page, 35);
  const v = (await stage(page).boundingBox())!, c = { x: v.x + v.width / 2, y: v.y + v.height / 2 };
  // From the floor nearest to the middle, three times each way.
  const carry = async (dx: number, dy: number) => {
    for (let i = 0; i < 3; i++) await drag(page, await floor(page, c), dx, dy);
  };
  await carry(v.width * 0.45, v.height * 0.4);
  const right = await group(page);
  expect(right.left).toBeGreaterThan(c.x);
  expect(right.top).toBeGreaterThan(c.y);
  expect(right.left, 'some of it stays in sight on the right').toBeLessThanOrEqual(v.x + v.width - 100);
  expect(right.top, 'and at the bottom').toBeLessThanOrEqual(v.y + v.height - 100);
  await carry(-v.width * 0.45, -v.height * 0.4);
  const left = await group(page);
  expect(left.right).toBeLessThan(c.x);
  expect(left.bottom).toBeLessThan(c.y);
  expect(left.right, 'some of it stays in sight on the left').toBeGreaterThanOrEqual(v.x + 100);
  expect(left.bottom).toBeGreaterThanOrEqual(v.y + 100);
  await expect(popup(page), 'no drag was a click').toHaveCount(0);
  await page.keyboard.press('0');
  await expect(fitButton(page)).toHaveAttribute('aria-pressed', 'true');
  await settled(page);
  await whole(page);
});

test('Space held, a zone\'s title is floor: the board moves, not the zone', async ({ page }) => {
  await openBoard(page);
  const at = (await zone(page, 'Website').locator('h2 b').boundingBox())!, milo = await circle(page, 'milo'), nova = await circle(page, 'nova');
  await page.keyboard.down(' ');
  await drag(page, { x: at.x + at.width / 2, y: at.y + at.height / 2 }, 60, 40);
  await page.keyboard.up(' ');
  for (const [id, was] of [['milo', milo], ['nova', nova]] as const) {
    const now = await circle(page, id);
    expect(now.x - was.x, id).toBeCloseTo(60, 0);
    expect(now.y - was.y, id).toBeCloseTo(40, 0);
  }
});

test('a resize fits the board again', async ({ page }) => {
  await openBoard(page);
  const wide = await percent(page);
  await page.setViewportSize({ width: 1500, height: 860 });
  await expect.poll(() => percent(page)).toBeLessThan(wide);
  await settled(page);
  await whole(page);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await expect.poll(() => percent(page)).toBe(wide);
  await settled(page);
  await whole(page);
});

test('drag Kit from « No project » onto a project: the daemon places Kit alone (#127), Kit joins its zone', async ({ page }) => {
  const daemon = await openBoard(page);
  await expect(zone(page, 'No project').locator('[data-agent="local:kit"]')).toBeVisible();
  const kit = await circle(page, 'kit'), to = (await zone(page, 'Ledge').boundingBox())!;
  await page.mouse.move(kit.x, kit.y); await page.mouse.down();
  await page.mouse.move(to.x + 40, to.y + to.height - 20, { steps: 10 });
  await expect(zone(page, 'Ledge').getByText('Drop to move Kit')).toBeVisible();
  await page.mouse.up();
  await expect(zone(page, 'Ledge').locator('[data-agent="local:kit"]')).toBeVisible();
  await expect(zone(page, 'No project')).toHaveCount(0);
  // The session alone: no folder rule, the project's folders unchanged.
  expect(daemon.received).toContainEqual(expect.objectContaining({ type: 'projects.set', projects: expect.objectContaining({ rules: [], sessions: [expect.objectContaining({ machine: 'local', project: 'ledge' })] }) }));
  await expect(page.locator('.toast')).toHaveText('Kit joins the Ledge project.');
  await expect(popup(page), 'a drag is no click').toHaveCount(0);
});

test('a long project name is cut with an ellipsis, short of the next zone', async ({ page }) => {
  const name = 'Payment Service Platform Migration Europe, second phase of the ledger rewrite';
  await openBoard(page, { projects: { projects: [{ ...twoProjects.projects[0]!, name }, twoProjects.projects[1]!], rules: [] }, sessions: TEAM.filter(s => ['nova', 'pim', 'milo'].includes(s.id)), links: [] });
  const title = zone(page, name).locator('.board-title b');
  await expect(title).toHaveAttribute('title', name);
  expect(await title.evaluate(el => el.scrollWidth > el.clientWidth && getComputedStyle(el).textOverflow === 'ellipsis')).toBe(true);
  const heading = (await zone(page, name).locator('h2').boundingBox())!, next = (await zone(page, 'Website').locator('h2').boundingBox())!;
  expect(heading.x + heading.width).toBeLessThanOrEqual(next.x);
});

test('fitted, no title nor agent stands under Ledge\'s corner, at every width', async ({ page }) => {
  await openBoard(page);
  for (const [width, height] of [[1920, 1080], [1600, 1000], [1180, 820], [900, 1100]] as const) {
    await page.setViewportSize({ width, height });
    await settled(page);
    expect(await stage(page).evaluate(el => {
      const c = el.querySelector('.ledge-corner')!.getBoundingClientRect();
      return [...el.querySelectorAll('.board-title, .board-ring, .board-label')].filter(e => { const r = e.getBoundingClientRect(); return r.left < c.right && r.right > c.left && r.top < c.bottom && r.bottom > c.top; }).map(e => e.textContent);
    }), `${width} × ${height}`).toEqual([]);
  }
});

test.describe('a press', () => {
  for (const zoom of [30, 100, 250]) test(`opens the chat of each of ten agents at ${zoom} %`, async ({ page }) => {
    await openBoard(page);
    await wheelTo(page, zoom);
    for (const { id, name } of TEAM) {
      const at = await bring(page, id);
      await page.mouse.click(at.x, at.y);
      // The first press is enough, and there is one chat.
      await expect(page.getByRole('dialog', { name: `${name}'s chat` })).toBeVisible();
      await expect(popup(page)).toHaveCount(1);
      await expect(popup(page)).toHaveAttribute('data-popup', `local:${id}`);
      await expect(popup(page).locator('.session-page')).toBeVisible({ timeout: 20_000 });
      await settled(page);
      expect(Math.abs(await percent(page) - zoom), 'a chat never zooms the board').toBeLessThanOrEqual(1);
    }
    await expect(page.locator('.ide-dockview .dv-tab'), 'no tab opened').toHaveCount(1);
  });

  test('opens it with a message arriving between press and release', async ({ page }) => {
    const daemon = await openBoard(page);
    // The one who writes, the one who is written to, and one that has nothing to do with it.
    for (const [id, from, to] of [['nova', 'nova', 'pim'], ['pim', 'nova', 'pim'], ['milo', 'otto', 'nova'], ['otto', 'echo', 'bix']] as const) {
      const at = await circle(page, id), before = await camera(page), text = `Words during the press on ${id}`;
      await page.mouse.move(at.x, at.y);
      await page.mouse.down();
      say(daemon, from, to, text);
      pushLinks(daemon, [...LINKS(), ...(from === 'echo' ? [{ a: 'bix', b: 'echo', n: 1, at: new Date().toISOString() }] : [])]);
      await expect(stage(page).locator('.board-say', { hasText: text })).toBeVisible();
      // A hand trembles: 5 px.
      await page.mouse.move(at.x + 3, at.y + 4, { steps: 3 });
      expect(await camera(page), 'the press held nothing').toBe(before);
      await page.mouse.up();
      await expect(popup(page)).toHaveAttribute('data-popup', `local:${id}`);
      await page.keyboard.press('Escape');
      await expect(popup(page)).toHaveCount(0);
      // The next press comes while the bubble is still there, wherever it stands now that the chat is closed.
      await page.keyboard.press('0');
      await settled(page);
    }
  });

  test('on the same agent, on the floor or on the cross closes the chat; on a count, the exchange opens in its place', async ({ page }) => {
    await openBoard(page);
    const click = async (id: string) => { const at = await circle(page, id); await page.mouse.click(at.x, at.y); await settled(page); };
    await click('pim'); await expect(popup(page)).toHaveCount(1);
    await click('pim'); await expect(popup(page)).toHaveCount(0);
    await click('pim'); await expect(popup(page)).toHaveCount(1);
    const at = await floor(page);
    await page.mouse.click(at.x, at.y);
    await expect(popup(page)).toHaveCount(0);
    await click('pim');
    await popup(page).getByRole('button', { name: 'Close the chat' }).click();
    await expect(popup(page)).toHaveCount(0);
    // A chat leaves the counts of its own agent within reach.
    await click('milo');
    await stage(page).getByRole('button', { name: /^Read the exchange between (Milo and Rio|Rio and Milo)$/ }).click();
    await expect(popup(page)).toHaveCount(1);
    await expect(page.getByRole('dialog', { name: /^Exchange between (Milo and Rio|Rio and Milo)$/ })).toContainText('Messages');
    await popup(page).getByRole('button', { name: 'Open Rio\'s chat' }).click();
    await expect(popup(page)).toHaveAttribute('data-popup', 'local:rio');
  });
});

for (const lang of ['fr', 'en'] as const) test(`a chat's header tells the state whole beside a long nickname, which is cut (${lang})`, async ({ page }) => {
  await realFonts(page);
  const at = new Date().toISOString();
  const tasks = Array.from({ length: 12 }, (_, i) => ({ id: `t${i}`, title: 'Read', giver: 'nova', giverName: 'Nova', owner: 'otto', ownerName: 'Otto', state: 'taken' as const, at, updatedAt: at, log: [] }));
  await openBoard(page, { sessions: TEAM.map(s => (s.id === 'otto' ? { ...s, label: 'Release and publishing of Desktop' } : s)), tasks, storage: { 'desktop.lang': lang } });
  await page.evaluate(() => document.fonts.ready);
  const otto = await circle(page, 'otto');
  await page.mouse.click(otto.x, otto.y);
  // The widest: many tasks, and the thread's badge.
  await popup(page).getByRole('tab', { name: /12$/ }).click();
  await expect(popup(page).locator('.view-badge')).toBeVisible();
  const state = popup(page).locator('.board-popup-state'), name = popup(page).locator('.board-popup-head > b');
  await expect(state).toHaveText(lang === 'fr' ? 'Votre accord' : 'Your approval');
  const cut = (el: Element) => el.scrollWidth > el.clientWidth;
  expect(await state.evaluate(cut), 'the state is cut').toBe(false);
  expect(await name.evaluate(cut), 'the nickname is cut').toBe(true);
  expect((await name.boundingBox())!.width, 'enough of it is left to tell').toBeGreaterThan(40);
  await expect(name).toHaveAttribute('title', 'Release and publishing of Desktop (Otto)');
});

test('popup inside the window at 1024 × 700, on both views, beside each agent', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 700 });
  await openBoard(page);
  const inside = async (what: string) => {
    await settled(page);
    await expect.poll(async () => {
      const b = (await popup(page).boundingBox())!, v = (await stage(page).boundingBox())!, bar = (await zoomBar(page).boundingBox())!;
      return b.x >= v.x && b.y >= v.y && b.x + b.width <= Math.min(1024, v.x + v.width) && b.y + b.height <= Math.min(700, bar.y);
    }, `${what}: whole, over the zoom bar`).toBe(true);
  };
  for (const { id, name } of TEAM) {
    const at = await bring(page, id);
    await page.mouse.click(at.x, at.y);
    await expect(popup(page)).toHaveAttribute('data-popup', `local:${id}`);
    await inside(`${name}, Thread`);
    // Beside its agent, not over it.
    const c = await circle(page, id), b = (await popup(page).boundingBox())!;
    expect(c.x + c.r <= b.x || c.x - c.r >= b.x + b.width, `${name} stays in sight`).toBe(true);
    await popup(page).getByRole('tab', { name: 'Terminal' }).click();
    await inside(`${name}, Terminal`);
    await popup(page).getByRole('tab', { name: 'Thread' }).click();
    await inside(`${name}, Thread again`);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && document.documentElement.scrollHeight <= window.innerHeight)).toBe(true);
});

test('keyboard alone: walk, open, reply, close', async ({ page }) => {
  const daemon = await openBoard(page);
  const on = () => page.evaluate(() => document.activeElement?.getAttribute('data-agent'));
  await page.keyboard.press('j');
  const first = await on();
  expect(first).toMatch(/^local:/);
  // J goes round the ten agents and comes back; K goes the other way.
  const seen = [first];
  for (let i = 1; i < TEAM.length; i++) { await page.keyboard.press('j'); seen.push(await on()); }
  expect(new Set(seen).size).toBe(TEAM.length);
  await page.keyboard.press('j');
  expect(await on()).toBe(first);
  await page.keyboard.press('k');
  expect(await on()).toBe(seen.at(-1));
  for (let i = 0; i < TEAM.length && await on() !== 'local:nova'; i++) await page.keyboard.press('k');
  await expect(agent(page, 'nova')).toBeFocused();
  // The agent reached lights its lines and leaves the strangers pale.
  await expect(stage(page).locator('.board-lines path.lit')).toHaveCount(3);
  await expect(stage(page).locator('.board-agent.dim [data-agent="local:milo"]')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(popup(page)).toHaveAttribute('data-popup', 'local:nova');
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('.board-popup')), 'the focus enters the popup').toBe(true);
  const field = popup(page).locator('textarea');
  await expect(field).toBeVisible({ timeout: 20_000 });
  for (let i = 0; i < 30 && !await field.evaluate(el => el === document.activeElement); i++) await page.keyboard.press('Tab');
  await expect(field).toBeFocused();
  await page.keyboard.type('Je je 0 + ?');
  await expect(field, 'the board takes none of its letters').toHaveValue('Je je 0 + ?');
  await page.keyboard.press('Enter');
  await expect.poll(() => daemon.received.filter(m => m.type === 'session.reply')).toEqual([expect.objectContaining({ id: 'nova', text: 'Je je 0 + ?' })]);
  await page.keyboard.press('Escape');
  await expect(popup(page)).toHaveCount(0);
  await expect(agent(page, 'nova'), 'the focus comes back to the agent').toBeFocused();
});

test('first message of two agents draws its line, then the envelope', async ({ page }) => {
  const daemon = await openBoard(page);
  const lines = stage(page).locator('.board-lines path');
  await expect(lines).toHaveCount(4);
  // What each frame shows: the star that draws the line, and an envelope on its way.
  await stage(page).evaluate(el => {
    const own = window as unknown as { frames: { star: boolean; letter: boolean; line: boolean }[] };
    own.frames = [];
    const look = () => {
      const letter = el.querySelector('.board-fly'), line = [...el.querySelectorAll<SVGPathElement>('.board-lines path')].find(p => /pim/.test(p.dataset.line!) && /echo/.test(p.dataset.line!));
      own.frames.push({ star: el.querySelector('.board-traveller') !== null, letter: !!letter && getComputedStyle(letter).visibility === 'visible', line: !!line && getComputedStyle(line).opacity !== '0' });
      requestAnimationFrame(look);
    };
    look();
  });
  say(daemon, 'pim', 'echo', 'Can you test this?');
  pushLinks(daemon, [...LINKS(), { a: 'echo', b: 'pim', n: 1, at: new Date().toISOString() }]);
  await expect(stage(page).getByRole('button', { name: /^Pim to Echo: Can you test this\?/ })).toBeVisible();
  await expect.poll(() => page.evaluate(() => { const { frames } = window as unknown as { frames: { letter: boolean }[] }; return frames.some(f => f.letter) && !frames.at(-1)!.letter; }), { timeout: 10_000 }).toBe(true);
  const { firstStar, lastStar, firstLetter, lineSeen } = await page.evaluate(() => {
    const { frames } = window as unknown as { frames: { star: boolean; letter: boolean; line: boolean }[] };
    return { firstStar: frames.findIndex(f => f.star), lastStar: frames.map(f => f.star).lastIndexOf(true), firstLetter: frames.findIndex(f => f.letter), lineSeen: frames.findIndex((f, i) => f.line && i > frames.findIndex(x => x.star)) };
  });
  expect(firstStar, 'a star draws the line').toBeGreaterThan(0);
  expect(lineSeen, 'the line stays once the star has landed').toBeGreaterThan(lastStar - 2);
  expect(firstLetter, 'the envelope leaves after it').toBeGreaterThan(lastStar);
  await expect(lines).toHaveCount(5);
  await expect(stage(page).getByRole('button', { name: /^Read the exchange between (Echo and Pim|Pim and Echo)$/ })).toHaveCount(1);
  await expect(stage(page).locator(PLAYING)).toHaveCount(0);
});

test('a message between agents: the bubble over Otto, an upright envelope to Nova, whose circle rings; reduced motion, the bubble alone (#27)', async ({ page }) => {
  const daemon = await openBoard(page);
  await stage(page).evaluate(el => {
    // Where the envelope is at each frame, and Nova's circle.
    const own = window as unknown as { way: { x: number; y: number }[]; turns: string[]; rung: boolean };
    own.way = []; own.turns = []; own.rung = false;
    const middle = (e: Element) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
    const look = () => {
      const letter = el.querySelector('.board-fly'), ring = el.querySelector('[data-agent="local:nova"] .board-ring')!;
      if (letter && getComputedStyle(letter).visibility === 'visible') { own.way.push(middle(letter)); own.turns.push(getComputedStyle(letter).offsetRotate); }
      if (ring.getAnimations().some(a => !(a instanceof CSSAnimation) && !(a instanceof CSSTransition))) own.rung = true;
      requestAnimationFrame(look);
    };
    look();
  });
  const from = await circle(page, 'otto'), to = await circle(page, 'nova');
  say(daemon, 'otto', 'nova', 'The tests pass');
  const bubble = stage(page).getByRole('button', { name: 'Otto to Nova: The tests pass, read the exchange' });
  await expect(bubble).toBeVisible();
  await expect(stage(page).locator('.board-flights')).toHaveAttribute('aria-hidden', 'true');
  await expect.poll(() => page.evaluate(() => (window as unknown as { rung: boolean }).rung), 'the circle rings').toBe(true);
  await expect(stage(page).locator('.board-fly')).toHaveCount(0);
  const { way, turns } = await page.evaluate(() => { const o = window as unknown as { way: { x: number; y: number }[]; turns: string[] }; return { way: o.way, turns: [...new Set(o.turns)] }; });
  expect(turns, 'upright all the way').toEqual(['0deg']);
  // From one circle to the other: it leaves nearer Otto, ends at Nova's.
  expect(apart(way[0]!, from)).toBeLessThan(apart(way[0]!, to));
  expect(apart(way.at(-1)!, to), 'it lands at the circle').toBeLessThan(to.r + 25);
  // The bubble lasts five seconds.
  await expect(bubble).toHaveCount(0, { timeout: 8000 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(stage(page)).toHaveClass(/still/);
  const seen = await watchArrivals(page);
  say(daemon, 'otto', 'nova', 'Merged');
  await expect(stage(page).getByRole('button', { name: /^Otto to Nova: Merged/ })).toBeVisible();
  await expect(stage(page).getByRole('button', { name: /^Otto to Nova: Merged/ })).toHaveCount(0, { timeout: 8000 });
  expect(await seen(), 'nothing flew').toEqual([]);
});

test('an envelope shows once its agent is pointed at, and the mouse reaches it', async ({ page }) => {
  const daemon = await openBoard(page);
  await page.keyboard.press('+');
  await settled(page);
  // An arrival has the others stand elsewhere: Otto is then right over Nova, and his name and his tag fill what is between them.
  daemon.upsert(session('zed', { name: 'Zed', cwd: '/w/ledge', project: 'ledge', topic: 'Read the logs', startedAt: new Date().toISOString() }));
  pushLinks(daemon, [...LINKS(), { a: 'nova', b: 'zed', n: 1, at: new Date().toISOString() }]);
  await expect(agent(page, 'zed')).toBeVisible();
  await calm(page);
  daemon.remove('zed');
  await expect(agents(page)).toHaveCount(TEAM.length);
  await calm(page);
  await untouched(page);
  const count = stage(page).getByRole('button', { name: 'Read the exchange between Nova and Otto' });
  await expect(count).toHaveClass(/unseen/);
  const nova = await circle(page, 'nova');
  await page.mouse.move(nova.x, nova.y);
  await expect(count).not.toHaveClass(/unseen/);
  const box = (await count.boundingBox())!, to = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await expect.poll(() => page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('.board-chip')?.getAttribute('aria-label') ?? null, to)).toMatch(/between Nova and Otto$/);
  await page.mouse.down();
  await page.mouse.up();
  await expect(popup(page)).toHaveClass(/is-pair/);
});

test('arrival and exit leave no extra element', async ({ page }) => {
  const daemon = await openBoard(page);
  // The first chat takes the board's hint away for good: it is no part of what is compared.
  await page.keyboard.press('+');
  await settled(page);
  await untouched(page);
  const before = await census(page), seen = await watchArrivals(page);
  const zed = session('zed', { name: 'Zed', cwd: '/w/ledge', project: 'ledge', topic: 'Read the logs', startedAt: new Date().toISOString() });
  daemon.upsert(zed);
  pushLinks(daemon, [...LINKS(), { a: 'nova', b: 'zed', n: 1, at: new Date().toISOString() }]);
  await expect(agent(page, 'zed')).toBeVisible();
  // It can be pressed at once, while its star still shines.
  expect(await pressDuring(page, await circle(page, 'zed')), 'pressed during its arrival').toContain('.board-halo');
  await expect(popup(page)).toHaveAttribute('data-popup', 'local:zed');
  await page.keyboard.press('Escape');
  await expect(popup(page)).toHaveCount(0);
  await calm(page);
  await expect.poll(seen, 'the star came').toContain('.board-halo');
  await expect(agents(page)).toHaveCount(TEAM.length + 1);
  daemon.remove('zed');
  await expect(agents(page)).toHaveCount(TEAM.length);
  await expect.poll(seen, 'its copy left').toContain('.board-gone');
  await calm(page);
  await untouched(page);
  await expect.poll(() => census(page)).toEqual(before);
});

test('terminal in the popup gives the pane its size back once closed', async ({ page }) => {
  const daemon = await openBoard(page, { storage: { 'desktop.sessionDefaultView': 'terminal' } });
  /** The size the daemon was last told for Nova's pane. */
  const size = () => { const last = daemon.received.filter(m => (m.type === 'term.watch' || m.type === 'term.resize') && m.id === 'nova').at(-1) as { cols: number; rows: number } | undefined; return last && `${last.cols}×${last.rows}`; };
  /** The same number for as long as a screen takes to fit itself. */
  const rested = async () => { let last = size(); await expect.poll(() => { const now = size(), same = now === last; last = now; return same && now; }, { intervals: [400] }).toBeTruthy(); return size()!; };
  await agent(page, 'nova').click({ modifiers: ['Control'] });
  const tab = pane(page, 'Nova');
  await expect(tab.locator('.xterm-screen')).toBeVisible({ timeout: 20_000 });
  await settled(page);
  const own = await rested(), box = await tab.locator('.xterm-screen').boundingBox();
  const at = await circle(page, 'nova');
  await page.mouse.click(at.x, at.y);
  // One display at a time: the popup says where the screen is, and brings it here.
  await expect(popup(page).getByText('Terminal shown in the other group')).toBeVisible();
  await popup(page).getByRole('button', { name: 'Show here' }).click();
  await expect(popup(page).locator('.xterm-screen')).toBeVisible();
  await expect(tab.locator('.xterm-screen')).toHaveCount(0);
  await expect.poll(size).not.toBe(own);
  // Escape is the agent's there: the cross closes.
  await popup(page).locator('.xterm').click();
  await page.keyboard.press('Escape');
  await expect.poll(() => daemon.received.filter(m => m.type === 'term.input').at(-1)).toMatchObject({ id: 'nova', data: '\u001b' });
  await expect(popup(page)).toHaveCount(1);
  await popup(page).getByRole('button', { name: 'Close the chat' }).click();
  await expect(popup(page)).toHaveCount(0);
  await expect(tab.locator('.xterm-screen')).toBeVisible();
  await expect.poll(size).toBe(own);
  expect(await rested()).toBe(own);
  expect(await tab.locator('.xterm-screen').boundingBox()).toEqual(box);
});

test('the keyboard in the terminal is shown on all four sides of its screen, in the popup too', async ({ page }) => {
  await openBoard(page, { storage: { 'desktop.sessionDefaultView': 'terminal' } });
  const at = await circle(page, 'nova');
  await page.mouse.click(at.x, at.y);
  const screen = popup(page).locator('.terminal-screen');
  await expect(screen.locator('.xterm-screen')).toBeVisible({ timeout: 20_000 });
  await popup(page).locator('.xterm').click();
  await settled(page);
  /** The colour in the middle of each side, as painted. */
  const sides = async () => {
    const box = (await screen.boundingBox())!;
    const shot = (await page.screenshot({ clip: { x: Math.ceil(box.x), y: Math.ceil(box.y), width: Math.floor(box.width) - 1, height: Math.floor(box.height) - 1 } })).toString('base64');
    return page.evaluate(async data => {
      const image = new Image(); image.src = `data:image/png;base64,${data}`; await image.decode();
      const { width: w, height: h } = image, canvas = Object.assign(document.createElement('canvas'), { width: w, height: h }), pen = canvas.getContext('2d')!;
      pen.drawImage(image, 0, 0);
      return [[0, h / 2], [w - 1, h / 2], [w / 2, 0], [w / 2, h - 1]].map(([x, y]) => [...pen.getImageData(Math.floor(x!), Math.floor(y!), 1, 1).data].slice(0, 3).join(' '));
    }, shot);
  };
  const [left, ...others] = await sides();
  expect(others).toEqual([left, left, left]);
  const [r, , b] = left!.split(' ').map(Number);
  expect(b! - r!, 'blue, not the screen’s own colour').toBeGreaterThan(40);
});

test('the bar counts who works, waits and is free; one pressed leaves its agents alone lit, and lets go at 0', async ({ page }) => {
  const daemon = await openBoard(page);
  const bar = page.getByRole('toolbar', { name: 'Atelier', exact: true }), counter = (word: string) => bar.getByRole('button', { name: new RegExp(`^\\d+ ${word}$`) });
  const number = async (word: string) => Number.parseInt((await counter(word).textContent())!, 10);
  const lit = () => stage(page).locator('.board-zone [data-agent]').evaluateAll(all => all.filter(e => !(e.closest('.board-agent') ?? e).classList.contains('dim')).map(e => e.getAttribute('data-agent')!.replace('local:', '')).sort());
  // As the zones say it.
  const zones = await stage(page).locator('.board-zone h2').allTextContents();
  expect(await number('working')).toBe(zones.reduce((sum, z) => sum + Number(/(\d+) working/.exec(z)?.[1] ?? 0), 0));
  expect(await number('waiting for you')).toBe(2);
  await counter('waiting for you').click();
  await page.mouse.move(5, 5);
  await expect.poll(lit).toEqual(['luna', 'otto']);
  // An agent under the pointer has the last word, and an open chat too.
  await agent(page, 'pim').hover();
  await expect.poll(lit).toEqual(['nova', 'pim']);
  const at = await circle(page, 'pim');
  await page.mouse.click(at.x, at.y);
  await expect(popup(page)).toHaveCount(1);
  await page.mouse.move(5, 5);
  await expect.poll(lit).toEqual(['nova', 'pim']);
  await page.keyboard.press('Escape');
  await expect(popup(page)).toHaveCount(0);
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await expect.poll(lit).toEqual(['luna', 'otto']);
  // Both answered: the count falls to 0, and everybody is back.
  daemon.upsert({ ...member('otto'), state: 'working', pending: undefined } as Session);
  daemon.upsert({ ...member('luna'), state: 'working', pending: undefined } as Session);
  await expect(counter('waiting for you')).toHaveText(/^0/);
  await expect(counter('waiting for you')).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(async () => (await lit()).length).toBe(TEAM.length);
  // The narrower the bar, the shorter they are; the buttons on the right stay whole in it.
  for (const width of [1440, 1000, 860, 760]) {
    await page.setViewportSize({ width, height: 800 });
    await settled(page);
    const frame = (await bar.boundingBox())!, last = (await bar.getByRole('button', { name: 'Detach', exact: true }).boundingBox())!;
    expect(last.x + last.width, `${width} wide`).toBeLessThanOrEqual(frame.x + frame.width);
    const cut = await bar.locator('.board-count').evaluateAll(all => all.filter(e => { const b = e.getBoundingClientRect(), room = e.closest('.ide-abar-sp')!.getBoundingClientRect(); return b.width > 0 && b.right > room.right + 1; }).length);
    expect(cut, `${width} wide: no counter is cut`).toBe(0);
  }
});

/** Thirty agents in three zones, with forty exchanges. */
const NAMES = 'Ada Ben Cleo Dan Eli Fay Gus Hana Ivo Jude Kai Lou Max Nina Otis Pia Quin Rose Sam Tess Uma Vic Wren Xan Yann Zelie Abel Bea Cyr Dora'.split(' ');
const CROWD: Session[] = NAMES.map((name, i) => session(name.toLowerCase(), { name, topic: ['Search box', 'Release notes', 'Opening hours', 'Faster map'][i % 4]!, tool: (['claude', 'codex', 'cursor', 'omp'] as const)[i % 4]!,
  state: (['working', 'idle', 'working', 'waiting_permission'] as const)[i % 4]!, ...(i % 3 === 0 ? { cwd: '/w/website', project: 'website' } : i % 3 === 1 ? { cwd: '/w/ledge', project: 'ledge' } : { cwd: '/tmp/x', project: 'x' }) }));
const CHATTER = CROWD.flatMap((s, i) => [3, 6].flatMap(k => (i + k < CROWD.length ? [{ a: s.id, b: CROWD[i + k]!.id, n: i % 9 + 1, at: new Date().toISOString() }] : []))).slice(0, 40);

test('30 agents: 60 frames in at most 1200 ms while panning', async ({ page }) => {
  await openBoard(page, { sessions: CROWD, links: CHATTER });
  await wheelTo(page, 100);
  const at = await floor(page);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  // Past the click, the board is in hand; then one move per frame, as a mouse gives.
  await page.mouse.move(at.x + 20, at.y, { steps: 3 });
  await expect(stage(page)).toHaveClass(/panning/);
  const pan = () => stage(page).evaluate((el, { x, y }) => new Promise<{ ms: number; redrawn: number; places: number }>(done => {
    let redrawn = 0, n = 0, start = 0;
    const world = el.querySelector<HTMLElement>('.board-world')!, places = new Set<string>();
    const drawn = new MutationObserver(list => { redrawn += list.length; });
    for (const z of el.querySelectorAll('.board-zone, .board-lines')) drawn.observe(z, { childList: true, subtree: true, attributes: true, characterData: true });
    const frame = (now: number) => {
      if (n === 0) start = now; else places.add(world.style.transform);
      if (n === 60) { drawn.disconnect(); done({ ms: now - start, redrawn, places: places.size }); return; }
      n++;
      window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', isPrimary: true, buttons: 1, clientX: x + 20 + 80 * Math.sin(n / 10), clientY: y + 60 * Math.sin(n / 7) }));
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }), at);
  /** Sixty frames of this same window without the board: what the machine gives just now. The board is out of the page meanwhile, or
   *  one slow by itself, at rest, would pass for a slow machine. */
  const rest = () => page.evaluate(() => new Promise<number>(done => {
    const world = document.querySelector<HTMLElement>('.board-world')!;
    let n = 0, start = 0;
    const frame = (now: number) => { if (n === 0) start = now; if (n++ === 60) { world.style.display = ''; done(now - start); } else requestAnimationFrame(frame); };
    world.style.display = 'none';
    // Its own removal is not counted.
    requestAnimationFrame(() => requestAnimationFrame(frame));
  }));
  // A busy machine drops frames whatever the board does. A pass that is too slow counts only when the window without its board, measured
  // right after it, has its sixty frames in time. Of six passes that count, four must be good.
  const good: number[] = [], slow: number[] = [];
  let unsure = 0;
  while (good.length < 4 && slow.length < 3 && unsure < 6) {
    const { ms, redrawn, places } = await pan();
    expect(redrawn, 'a pan draws no agent nor line again, whatever the machine').toBe(0);
    expect(places, 'the board follows the pointer at each frame').toBeGreaterThanOrEqual(55);
    if (ms <= 1200) good.push(Math.round(ms));
    else if (await rest() <= 1100) slow.push(Math.round(ms));
    else unsure++;
  }
  await page.mouse.up();
  const passes = `good ${good.join(' ') || 'none'}, too slow ${slow.join(' ') || 'none'}, machine too busy ${unsure}`;
  test.info().annotations.push({ type: 'pan', description: passes });
  console.log(`pan of 30 agents, ms for 60 frames: ${passes}`);
  test.skip(good.length < 4 && slow.length < 3, `this machine is too busy to say: ${passes}`);
  expect(good.length, `sixty frames of a pan in 1200 ms, four times of six (${passes})`).toBeGreaterThanOrEqual(4);
});

test('a board left at its place comes back there: a zone moved by its title stays where it was put after a restart', async ({ page }) => {
  const daemon = await openBoard(page);
  const title = (await zone(page, 'Website').locator('h2 b').boundingBox())!, before = await camera(page);
  const gap = async () => { const a = await circle(page, 'nova'), b = await circle(page, 'milo'), k = await percent(page) / 100; return { x: Math.round((b.x - a.x) / k / 5), y: Math.round((b.y - a.y) / k / 5) }; };
  const was = await gap();
  await drag(page, { x: title.x + title.width / 2, y: title.y + title.height / 2 }, 60, 90);
  expect(await camera(page), 'the zone moved, not the board').toBe(before);
  const put = await gap();
  expect(put.y).toBeGreaterThan(was.y);
  await fitButton(page).click();
  await settled(page);
  const kept = async (what: string) => { const g = await gap(); expect(Math.hypot(g.x - put.x, g.y - put.y), what).toBeLessThan(2); };
  await kept('« Fit » keeps it');
  await page.reload();
  await ideReady(page);
  await expect(agents(page)).toHaveCount(TEAM.length);
  // Who talks to whom arranges the agents in their zone: the same day of messages, as the daemon says it again.
  pushLinks(daemon, LINKS());
  await expect(stage(page).locator('.board-lines path')).toHaveCount(4);
  await settled(page);
  await kept('and so does a restart');
});
