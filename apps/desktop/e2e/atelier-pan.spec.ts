import type { Session } from '@ledge/protocol';
import type { CDPSession, Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { session } from './daemon';
import { floor, openBoard, stage, wheelTo } from './atelier-board';

test.use({ viewport: { width: 1920, height: 1080 } });
// What a pan costs is counted, not timed. The runners of CI draw without a GPU: the same commit took 1000 ms there for sixty frames on
// one machine and 1280 on another, while a fast machine gave 1000 ms to a board made heavy on purpose. The time is only written down.
// A trace films the page, which draws beside the board. `trace` is a worker's option: it needs a file of its own.
test.use({ trace: 'off' });
test.setTimeout(60_000);

/** Thirty agents in three zones, with forty exchanges. */
const NAMES = 'Ada Ben Cleo Dan Eli Fay Gus Hana Ivo Jude Kai Lou Max Nina Otis Pia Quin Rose Sam Tess Uma Vic Wren Xan Yann Zelie Abel Bea Cyr Dora'.split(' ');
const CROWD: Session[] = NAMES.map((name, i) => session(name.toLowerCase(), { name, topic: ['Search box', 'Release notes', 'Opening hours', 'Faster map'][i % 4]!, tool: (['claude', 'codex', 'cursor', 'omp'] as const)[i % 4]!,
  state: (['working', 'idle', 'working', 'waiting_permission'] as const)[i % 4]!, ...(i % 3 === 0 ? { cwd: '/w/website', project: 'website' } : i % 3 === 1 ? { cwd: '/w/ledge', project: 'ledge' } : { cwd: '/tmp/x', project: 'x' }) }));
const CHATTER = CROWD.flatMap((s, i) => [3, 6].flatMap(k => (i + k < CROWD.length ? [{ a: s.id, b: CROWD[i + k]!.id, n: i % 9 + 1, at: new Date().toISOString() }] : []))).slice(0, 40);

/** What sixty frames of a pan cost, in what does not depend on the machine but for `script`, the processor's own time. */
interface Work {
  ms: number;
  /** Changes of the zones and the lines in the page. */
  redrawn: number;
  /** Places the board was seen at. */
  places: number;
  /** Layouts of the page. */
  layouts: number;
  /** Orders to draw what is on the page, all its layers together. */
  orders: number;
  /** The orders given again at each frame, for the layers the pan repaints. */
  repainted: number;
  /** Surface of the layers, in windows. */
  surface: number;
  /** Elements of the board, and what the styles add before and after them, under a filter: blurred or blurring what is behind them. */
  filtered: number;
  /** Milliseconds of processor spent in the page's scripts, whatever else the machine does meanwhile. */
  script: number;
}

/** The most a pan of these thirty agents may cost: they gave 0 layout, 2419 orders, 519 of them again at each frame, 3.6 windows and 8
 *  filters, the same whether the sixty frames took 1000 ms or 2600; and 40 to 60 ms of script. A board that needs more is heavier for everyone: find why before raising one. */
const MOST = { layouts: 5, orders: 2650, repainted: 570, surface: 4, filtered: 8, script: 300 } satisfies Partial<Work>;
const over = (w: Work) => (Object.keys(MOST) as (keyof typeof MOST)[]).filter(k => w[k] > MOST[k]);

interface Layer { layerId: string; width: number; height: number; drawsContent: boolean; paintCount: number }

interface TraceEvent { name: string; pid: number; tid: number; ts: number; dur?: number; tdur?: number }

/** What runs the page's scripts. What waits behind a promise is in no FunctionCall, but in the frame, the event or the timer that made it. */
const SCRIPT = new Set(['FireAnimationFrame', 'EventDispatch', 'TimerFire', 'FunctionCall', 'RunMicrotasks', 'EvaluateScript']);

/** Milliseconds of processor in the scripts. One can run inside another: only the outer one counts, or its time would count twice. */
function scriptOf(events: TraceEvent[]): number {
  const until = new Map<string, number>();
  let sum = 0;
  for (const e of events.filter(e => SCRIPT.has(e.name) && e.dur !== undefined).sort((a, b) => a.ts - b.ts || b.dur! - a.dur!)) {
    const thread = `${e.pid}:${e.tid}`;
    if (e.ts < (until.get(thread) ?? 0)) continue;
    until.set(thread, e.ts + e.dur!);
    sum += (e.tdur ?? e.dur!) / 1000;
  }
  return sum;
}

/** Opens the board and takes it in hand. */
async function hold(page: Page): Promise<{ x: number; y: number }> {
  await openBoard(page, { sessions: CROWD, links: CHATTER });
  await wheelTo(page, 100);
  const at = await floor(page);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  // Past the click, the board is in hand; then one move per frame, as a mouse gives.
  await page.mouse.move(at.x + 20, at.y, { steps: 3 });
  await expect(stage(page)).toHaveClass(/panning/);
  return at;
}

/** Pans for sixty frames, and counts. */
async function pan(page: Page, cdp: CDPSession, at: { x: number; y: number }): Promise<Work> {
  let layers: Layer[] = [];
  const events: TraceEvent[] = [];
  const onLayers = (e: { layers?: Layer[] }) => { if (e.layers) layers = e.layers; };
  const onEvents = (e: { value: object[] }) => { events.push(...(e.value as TraceEvent[])); };
  cdp.on('LayerTree.layerTreeDidChange', onLayers);
  cdp.on('Tracing.dataCollected', onEvents);
  await cdp.send('LayerTree.enable');
  await cdp.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['devtools.timeline'] } });
  const seen = await stage(page).evaluate((el, { x, y }) => new Promise<{ ms: number; redrawn: number; places: number }>(done => {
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
  const ended = new Promise<void>(done => { cdp.once('Tracing.tracingComplete', () => done()); });
  await cdp.send('Tracing.end');
  await ended;
  let orders = 0, repainted = 0, surface = 0;
  for (const l of layers.filter(l => l.drawsContent && l.width > 0 && l.height > 0)) {
    // A layer the page dropped meanwhile has no picture left to read.
    const picture = await cdp.send('LayerTree.makeSnapshot', { layerId: l.layerId }).catch(() => undefined);
    if (!picture) continue;
    const { commandLog } = await cdp.send('LayerTree.snapshotCommandLog', { snapshotId: picture.snapshotId });
    await cdp.send('LayerTree.releaseSnapshot', { snapshotId: picture.snapshotId });
    orders += commandLog.length;
    if (l.paintCount >= 30) repainted += commandLog.length;
    surface += l.width * l.height / (1920 * 1080);
  }
  await cdp.send('LayerTree.disable');
  cdp.off('LayerTree.layerTreeDidChange', onLayers);
  cdp.off('Tracing.dataCollected', onEvents);
  const filtered = await stage(page).evaluate(el => [...el.querySelectorAll('.board-world *')].flatMap(x => [undefined, '::before', '::after'].map(part => getComputedStyle(x, part))).filter(s => s.content !== 'none' && (s.filter !== 'none' || s.backdropFilter !== 'none')).length);
  const work: Work = { ...seen, ms: Math.round(seen.ms), layouts: events.filter(e => e.name === 'Layout').length, orders, repainted, surface: Math.round(surface * 100) / 100, filtered,
    script: Math.round(scriptOf(events)) };
  console.log(`pan of 30 agents, sixty frames: ${JSON.stringify(work)}`);
  return work;
}

test('30 agents: a pan draws nothing again and stays light', { tag: '@alone' }, async ({ page }) => {
  const at = await hold(page);
  const work = await pan(page, await page.context().newCDPSession(page), at);
  await page.mouse.up();
  test.info().annotations.push({ type: 'pan', description: JSON.stringify(work) });
  expect(work.redrawn, 'a pan draws no agent nor line again').toBe(0);
  expect(work.places, 'the board follows the pointer at each frame').toBeGreaterThanOrEqual(55);
  // A count that read nothing would pass for a light board.
  expect(work.orders, 'the layers were read').toBeGreaterThan(500);
  expect(work.script, 'the scripts were read').toBeGreaterThan(0);
  expect(over(work), `more than a pan may cost: ${JSON.stringify(work)}`).toEqual([]);
});

/** What would make a pan heavy, and what must see it. */
const HEAVY: { name: string; css?: string; each?: 'layout' | 'script' | 'promise'; seen: keyof typeof MOST }[] = [
  { name: 'agents under a blur', css: '.board-agent { filter: blur(.4px) }', seen: 'filtered' },
  { name: 'names that blur what is behind them', css: '.board-label { backdrop-filter: blur(8px) }', seen: 'filtered' },
  { name: 'glass laid over the agents by the styles', css: '.board-agent::before { content: ""; position: absolute; inset: 0; backdrop-filter: blur(8px) }', seen: 'filtered' },
  { name: 'wide shadows', css: '.board-agent { box-shadow: 0 0 60px 20px rgb(0 0 0 / .4) }', seen: 'surface' },
  { name: 'a layout at each frame', each: 'layout', seen: 'layouts' },
  { name: 'twenty milliseconds of script at each frame', each: 'script', seen: 'script' },
  { name: 'twenty milliseconds behind a promise at each frame', each: 'promise', seen: 'script' },
];

test('a pan made heavy on purpose is seen', { tag: '@alone' }, async ({ page }) => {
  const at = await hold(page);
  const cdp = await page.context().newCDPSession(page);
  for (const h of HEAVY) {
    const css = await page.addStyleTag({ content: h.css ?? '/**/' });
    await page.evaluate(each => {
      const w = window as typeof window & { heavy?: number }, world = document.querySelector<HTMLElement>('.board-world')!;
      let n = 0;
      const burn = () => { for (const end = performance.now() + 20; performance.now() < end;); };
      const frame = () => {
        if (each === 'layout') { world.style.paddingLeft = `${n++ % 2}px`; void world.offsetWidth; }
        if (each === 'script') burn();
        if (each === 'promise') void Promise.resolve().then(burn);
        w.heavy = requestAnimationFrame(frame);
      };
      if (each) frame();
    }, h.each);
    expect(over(await pan(page, cdp, at)), h.name).toContain(h.seen);
    await page.evaluate(() => { const w = window as typeof window & { heavy?: number }; if (w.heavy) cancelAnimationFrame(w.heavy); w.heavy = undefined; });
    await css.evaluate(el => { (el as HTMLElement).remove(); });
  }
  await page.mouse.up();
});
