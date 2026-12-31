import type { Session } from '@ledge/protocol';
import { test, expect } from './fixtures';
import { session } from './daemon';
import { floor, openBoard, stage, wheelTo } from './atelier-board';

test.use({ viewport: { width: 1920, height: 1080 } });
// The runners of CI draw without a GPU: whatever draws beside the board is counted with it. So CI runs what is tagged @alone by itself
// (e2e.yml), and this file has no trace, which films the page. `trace` is a worker's option: it needs a file of its own.
// Measured there, for sixty frames: 1000 ms so, 1050 to 1300 ms with the trace, 1900 to 2600 ms beside another test.
test.use({ trace: 'off' });
test.setTimeout(60_000);

/** Thirty agents in three zones, with forty exchanges. */
const NAMES = 'Ada Ben Cleo Dan Eli Fay Gus Hana Ivo Jude Kai Lou Max Nina Otis Pia Quin Rose Sam Tess Uma Vic Wren Xan Yann Zelie Abel Bea Cyr Dora'.split(' ');
const CROWD: Session[] = NAMES.map((name, i) => session(name.toLowerCase(), { name, topic: ['Search box', 'Release notes', 'Opening hours', 'Faster map'][i % 4]!, tool: (['claude', 'codex', 'cursor', 'omp'] as const)[i % 4]!,
  state: (['working', 'idle', 'working', 'waiting_permission'] as const)[i % 4]!, ...(i % 3 === 0 ? { cwd: '/w/website', project: 'website' } : i % 3 === 1 ? { cwd: '/w/ledge', project: 'ledge' } : { cwd: '/tmp/x', project: 'x' }) }));
const CHATTER = CROWD.flatMap((s, i) => [3, 6].flatMap(k => (i + k < CROWD.length ? [{ a: s.id, b: CROWD[i + k]!.id, n: i % 9 + 1, at: new Date().toISOString() }] : []))).slice(0, 40);

test('30 agents: 60 frames in at most 1200 ms while panning', { tag: '@alone' }, async ({ page }) => {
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
