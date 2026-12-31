import type { Page } from '@playwright/test';
import type { DaemonInfo, PackEntry } from '@ledge/protocol';
import { PACK_SLOTS } from '@ledge/protocol';
import { test, expect, seedAtelier } from './fixtures';
import { fakeDaemon, session, twoProjects } from './daemon';
import { ottoThread } from './thread';
import { ideReady } from './ide';
import { appPolicy, OCEAN, OCEAN_ENTRY, OCEAN_MOVES_ENTRY, oceanPacks } from './pack-fixture';
import { agent, calm, census, circle, popup, pressDuring, pushLinks, settled, stage, untouched, watchArrivals } from './atelier-board';

/** The packs on screen (docs/mockups/ledge-packs.html), under the Windows app's own rule for images. */
const DAEMON = { version: '0.89.0', install: 'npm', systemd: true, packs: true } as DaemonInfo;
const ASKS = { pending: { kind: 'permission', text: 'npm test', tool: 'Bash', source: 'hook' }, helpers: [{ id: 'h1', kind: 'Explore', task: 'Read the code', state: 'waiting_permission' }] };
// The first page of a run pays Vite's first compile of the IDE.
test.setTimeout(60_000);
const S = (id: string, name: string, tool: string, state: string) => session(id, { name, tool, state, project: 'ledge', cwd: '/w/ledge', title: name } as never);
const LIST = [S('otto', 'Otto', 'claude', 'waiting_permission'), S('nova', 'Nova', 'codex', 'working'), S('vera', 'Vera', 'claude', 'idle'), S('mila', 'Mila', 'claude', 'working'), S('hugo', 'Hugo', 'cursor', 'idle'), S('lina', 'Lina', 'omp', 'idle')];
test.use({ viewport: { width: 1500, height: 950 }, reducedMotion: 'reduce' });

async function boot(page: Page, { theme = 'dark', worn = true, list = [OCEAN_ENTRY] }: { theme?: 'dark' | 'light'; worn?: boolean; list?: PackEntry[] } = {}) {
  await appPolicy(page);
  await seedAtelier(page);
  await page.addInitScript(([th, pack]) => { try { localStorage.setItem('desktop.theme', th!); if (pack && localStorage.getItem('e2e.seeded') === null) { localStorage.setItem('desktop.pack', pack); localStorage.setItem('e2e.seeded', '1'); } } catch { /* about:blank */ } }, [theme, worn ? 'ocean' : ''] as const);
  const daemon = await fakeDaemon(page, LIST, { projects: twoProjects, threads: { otto: ottoThread }, daemon: DAEMON, packs: oceanPacks(list) });
  await page.goto('/'); await ideReady(page);
  await expect(page.locator('.ide-atelier button[data-agent]').first()).toBeVisible();
  if (worn) await expect(page.locator('html')).toHaveAttribute('data-pack-mascots', '');
  return daemon;
}
const html = (page: Page) => page.locator('html');
const mascots = (page: Page) => page.locator('.board-ring .board-pet');
async function appearance(page: Page) {
  await page.keyboard.press('Control+Comma');
  await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: /^Appearance/ }).click();
  await expect(page.getByRole('radiogroup', { name: 'Pack' })).toBeVisible();
}
/** Every image on screen was decoded: a URL the policy refuses leaves none. */
const decoded = (page: Page, selector: string) => page.locator(selector).evaluateAll(els => Promise.all(els.map(async e => { const i = new Image(); i.src = e.getAttribute('src') ?? e.getAttribute('href')!; await i.decode(); return i.naturalWidth; })));

test('the pack kept dresses the Atelier at the start: its ground, its mascots by agent, its icons', async ({ page }) => {
  await boot(page);
  for (const place of [...Object.keys(PACK_SLOTS.atelier).filter(p => !['props', 'ink', 'walls', 'chairs', 'message'].includes(p)), 'no-walls', 'no-chairs']) await expect(html(page)).toHaveAttribute(`data-pack-${place}`, '');
  await expect(mascots(page)).toHaveCount(LIST.length);
  expect(new Set(await decoded(page, '.board-ring .board-pet'))).toEqual(new Set([64]));
  await expect(page.locator('.st-bot .pack-icon').first()).toBeVisible();
  // Its ground under the whole board, its clouds over it, the zone's own card and plaque, its scenery behind the agents.
  await expect(page.locator('.board-prop').first()).toBeVisible();
  expect(new Set(await decoded(page, '.board-prop'))).toEqual(new Set([64]));
  await expect(page.locator('.board-floor')).toHaveCSS('background-image', /blob:/);
  await expect(page.locator('.board-sky')).toBeVisible();
  await expect(page.locator('.board-ground').first()).toHaveCSS('border-image-source', /blob:/);
  await expect(page.locator('.board-zone h2').first()).toHaveCSS('border-image-source', /blob:/);
  await expect(page.locator('.board-ring svg')).toHaveCount(0);
});

test('a theme the pack has no colours for takes its mascots and icons only', async ({ page }) => {
  await boot(page, { theme: 'light' });
  await expect(mascots(page)).toHaveCount(LIST.length);
  await expect(page.locator('.st-bot .pack-icon').first()).toBeVisible();
  await expect(html(page)).not.toHaveAttribute('data-pack', '');
  await expect(html(page)).not.toHaveAttribute('data-pack-floor', '');
  await expect(page.locator('.board-prop')).toHaveCount(0);
  await expect(page.locator('.board-floor')).toBeHidden();
});

for (const theme of ['dark', 'light'] as const) test(`what waits for the user reads on the pack’s ground, ${theme}`, async ({ page }) => {
  const both: PackEntry = { ok: true, id: 'ocean', manifest: { ...OCEAN, palette: { ...OCEAN.palette, light: { base: '#dfeef2', coral: '#0f6f86' } } } };
  const daemon = await boot(page, { theme, list: [both] });
  daemon.upsert({ ...LIST[1]!, state: 'waiting_input' });
  await expect(html(page)).toHaveAttribute('data-pack-floor', '');
  for (const kind of ['approval', 'question']) {
    const contrast = await page.locator(`.board-badge.is-${kind}`).evaluate(el => {
      const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!, { backgroundColor, color } = getComputedStyle(el);
      // The tag hides its ground whole: its own two colours are all there is to compare.
      const light = (colour: string) => {
        c.clearRect(0, 0, 1, 1); c.fillStyle = colour; c.fillRect(0, 0, 1, 1);
        const [r, g, b, a] = c.getImageData(0, 0, 1, 1).data;
        if (a !== 255) throw new Error(`${colour} lets the ground through`);
        const [x, y, z] = [r!, g!, b!].map(v => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
        return 0.2126 * x! + 0.7152 * y! + 0.0722 * z!;
      };
      const [low, high] = [light(backgroundColor), light(color)].sort((x, y) => x - y);
      return (high! + 0.05) / (low! + 0.05);
    });
    expect.soft(contrast, kind).toBeGreaterThan(4.5);
  }
});

test('chosen in Settings, it is worn at once, colours Ledge and is still there after a restart', async ({ page }) => {
  await boot(page, { worn: false, list: [OCEAN_ENTRY, { ok: false, id: 'tiger', reason: 'image_too_large', where: 'tiger.png' }] });
  await appearance(page);
  await expect(page.locator('.pack-refused')).toContainText('the image tiger.png is too large');
  await page.getByRole('radio', { name: /^Ocean/ }).check({ force: true });
  await expect(html(page)).toHaveAttribute('data-pack', '');
  await expect(page.locator('.accent-row .hex')).toHaveValue('#4fc3d9');
  await page.reload();
  await expect(html(page)).toHaveAttribute('data-pack', '');
  await appearance(page);
  await expect(page.getByRole('radio', { name: /^Ocean/ })).toBeChecked();
  await page.getByRole('radio', { name: /^Ledge/ }).check({ force: true });
  await expect(html(page)).not.toHaveAttribute('data-pack', '');
  await expect(page.locator('.accent-row .hex')).toHaveValue('#e85d4a');
});

test('an approval keeps its red, and a white picture behind a conversation stays dark enough to read on', async ({ page }) => {
  await boot(page);
  await page.locator('.ide-explorer').getByRole('button', { name: /^Otto/ }).first().dblclick();
  await expect(page.locator('.ide-tab .tab-dot.d-approval')).toHaveCSS('background-color', 'rgb(210, 60, 67)');
  const pane = page.locator('.ide-pane .session-page');
  await expect(pane).toHaveCSS('background-image', /blob:/);
  // The picture is white: a corner of the pane as it is really painted says whether it was held back.
  const box = (await pane.boundingBox())!;
  const shot = (await page.screenshot({ clip: { x: box.x + 6, y: box.y + box.height / 2, width: 4, height: 4 } })).toString('base64');
  const [r, g, b] = await page.evaluate(async s => { const i = new Image(); i.src = `data:image/png;base64,${s}`; await i.decode(); const c = document.createElement('canvas').getContext('2d')!; c.drawImage(i, 0, 0); return [...c.getImageData(1, 1, 1, 1).data]; }, shot);
  expect(Math.max(r!, g!, b!)).toBeLessThan(80);
});

test('every mark of an approval has the same red under a pack, never the pack’s accent', async ({ page }) => {
  const sand: PackEntry = { ok: true, id: 'ocean', manifest: { ...OCEAN, name: 'Sand', palette: { dark: { base: '#14222e', coral: '#e0b050' } } } };
  const daemon = await boot(page, { list: [sand] });
  daemon.upsert({ ...LIST[0]!, ...ASKS } as never);
  await page.locator('.ide-explorer').getByRole('button', { name: /^Otto/ }).first().dblclick();
  const red = 'rgb(210, 60, 67)';
  await expect(page.locator('html')).toHaveCSS('--at-coral', '#e0b050');
  await page.locator('.sa-head').click(); // folded while the card asks
  await expect(page.locator('.sa-dot.approval')).toHaveCSS('background-color', red);
  await expect(page.locator('.cw-foot.waiting .cw-foot-mark i')).toHaveCSS('background-color', red);
  await expect(page.locator('.ide-badge.approval').first()).toHaveCSS('background-color', red);
  // The tints are mixes: the same mix of the red, painted beside them, is what they must equal.
  const same = (selector: string, property: 'backgroundColor' | 'borderTopColor', mix: string) => page.locator(selector).evaluate((el, [prop, value]) => {
    const probe = document.createElement('i'); probe.style.cssText = `background: ${value}; transition: none`; el.append(probe);
    const want = getComputedStyle(probe).backgroundColor; probe.remove();
    return [getComputedStyle(el)[prop as 'backgroundColor'], want];
  }, [property, mix] as const).then(([got, want]) => expect(got).toBe(want));
  await same('.pending-card.approval', 'borderTopColor', 'color-mix(in srgb, #d23c43 45%, transparent)');
  await same('.pending-card.approval', 'backgroundColor', 'color-mix(in srgb, #d23c43 10%, var(--at-pane))');
  await same('.sa-row.is-urgent', 'backgroundColor', 'color-mix(in srgb, #d23c43 8%, transparent)');
});

test('the pack’s own image flies with a message, and is gone once it has landed', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const daemon = await boot(page);
  const seen = await watchArrivals(page, ['.board-fly.pack img', '.board-fly:not(.pack)']);
  daemon.upsert({ ...LIST[1]!, lastMessage: { id: 'm1', to: 'Vera', peer: 'vera', summary: 'Ready', at: new Date().toISOString() } });
  await expect.poll(seen).toContain('.board-fly.pack img');
  expect(await seen()).not.toContain('.board-fly:not(.pack)');
  await expect(page.locator('.board-fly')).toHaveCount(0, { timeout: 8000 });
});

for (const own of [true, false]) test(`pack ${own ? 'with' : 'without'} animations: an arrival, an exit and a first message play ${own ? 'its own' : 'Ledge’s'}, and leave nothing behind`, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const daemon = await boot(page, { list: [own ? OCEAN_MOVES_ENTRY : OCEAN_ENTRY] });
  await expect(mascots(page)).toHaveCount(LIST.length);
  // The daemon's day of messages is known, and empty: what comes next is a first message.
  pushLinks(daemon, []);
  await settled(page);
  await untouched(page);
  const before = await census(page), swims = '.board-gone .board-face', turns = '.board-gone .board-halo', sparks = '.board-traveller .board-strip', gilded = '.board-traveller[style*="--tone: #ffe08a"]';
  const watch = () => watchArrivals(page, [swims, turns, sparks, gilded, '.board-fly.pack']);
  let seen = await watch();
  daemon.upsert(S('zed', 'Zed', 'codex', 'working') as never);
  await expect(agent(page, 'zed')).toBeVisible();
  await expect.poll(seen).toContain(own ? '.board-strip' : '.board-halo');
  // The agent answers a press while its mascot is still on its way.
  expect(await pressDuring(page, await circle(page, 'zed')), 'pressed during its arrival').toContain(own ? '.board-face' : '.board-halo');
  await expect(popup(page)).toHaveAttribute('data-popup', 'local:zed');
  await page.keyboard.press('Escape');
  await calm(page);
  expect((await seen()).includes('.board-halo'), 'Ledge’s star only without the pack’s own').toBe(!own);
  expect((await seen()).includes('.board-face')).toBe(own);

  daemon.remove('zed');
  // Under a pack that swims, the mascot leaves with that image; under the other, it turns into Ledge's star.
  await expect.poll(seen).toContain(swims);
  await calm(page);
  expect((await seen()).includes(turns)).toBe(!own);
  await expect(mascots(page)).toHaveCount(LIST.length);
  await untouched(page);
  await expect.poll(() => census(page)).toEqual(before);

  // Another session takes Mila's seat: the same agent, its mascot turned by the pack's own move or by Ledge's, and its tag.
  seen = await watch();
  daemon.upsert({ ...LIST[3]!, state: 'exited' } as never);
  daemon.upsert({ ...S('yuna', 'Yuna', 'claude', 'working'), relieves: { id: 'mila', name: 'Mila', at: new Date().toISOString() } } as never);
  await expect(agent(page, 'yuna')).toBeVisible();
  await expect.poll(seen).toContain('.board-relay');
  expect((await seen()).filter(k => k === '.board-face' || k === '.board-halo' || k === '.board-gone'), 'nobody left; the mascot moves the pack’s way, or Ledge’s circle turns').toEqual([own ? '.board-face' : '.board-halo']);
  await calm(page);
  await expect(agent(page, 'mila')).toHaveCount(0);
  await expect(mascots(page)).toHaveCount(LIST.length);
  await untouched(page);
  await expect.poll(() => census(page)).toEqual(before);

  daemon.upsert({ ...LIST[1]!, lastMessage: { id: 'm2', to: 'Vera', peer: 'vera', summary: 'Hello', at: new Date().toISOString() } });
  pushLinks(daemon, [{ a: 'nova', b: 'vera', n: 1, at: new Date().toISOString() }]);
  // A star draws the line, or the pack's strip, in the pack's colour; then its own image flies.
  await expect.poll(seen).toContain('.board-traveller');
  await expect.poll(seen).toContain('.board-fly.pack');
  expect((await seen()).filter(k => k === sparks || k === gilded).sort()).toEqual(own ? [sparks, gilded].sort() : []);
  await calm(page);
  await expect(stage(page).locator('.board-lines path')).toHaveCount(1);
});
