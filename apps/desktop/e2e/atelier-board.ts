import type { Locator, Page } from '@playwright/test';
import type { DaemonInfo, Session, SessionLink, ThreadItem } from '@ledge/protocol';
import { eight, fakeDaemon, session, twoProjects } from './daemon';
import { expect, seedAtelier } from './fixtures';

// What the specs of the Atelier's constellation share: a team, its exchanges, and the real mouse on the board.

export type Daemon = Awaited<ReturnType<typeof fakeDaemon>>;

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const TOPICS: Record<string, string> = {
  otto: 'Release 0.5.0, final checks before the tag', nova: 'SSH reconnect', pim: 'Bot motion on the board', bix: 'Document the protocol',
  luna: 'Home page hero', milo: 'Mobile layout', echo: 'Notifications', rio: 'Accessibility'
};
/** Ten agents: five at Ledge around Nova, four at Website, Kit without a project. Otto and Luna wait for the user, Nova has a helper. */
export const TEAM: Session[] = [
  ...eight.map(s => ({ ...s, topic: TOPICS[s.id]!, lastActivityAt: ago(12),
    ...(s.id === 'otto' && { pending: { kind: 'permission' as const, text: 'npm publish', tool: 'Bash', source: 'hook' as const } }),
    ...(s.id === 'nova' && { helpers: [{ id: 'h1', kind: 'Explore', task: 'Read the client', state: 'working' as const }] }) })),
  session('tess', { name: 'Tess', tool: 'codex', cwd: '/w/website', project: 'website', topic: 'Contrast audit' }),
  session('kit', { name: 'Kit', cwd: '/tmp/scratch', project: 'scratch', state: 'idle', topic: 'Try an idea', lastActivityAt: ago(90) })
];
export const member = (id: string): Session => TEAM.find(s => s.id === id)!;

/** The day's exchanges: three of the last minutes, one older. */
export const LINKS = (): SessionLink[] => [
  { a: 'nova', b: 'pim', n: 4, at: ago(3) }, { a: 'bix', b: 'nova', n: 2, at: ago(50) }, { a: 'nova', b: 'otto', n: 5, at: ago(2) }, { a: 'milo', b: 'rio', n: 7, at: ago(1) }
];
/** The daemon's day of exchanges, as it pushes it. */
export const pushLinks = (daemon: Daemon, links: SessionLink[]) => daemon.push({ type: 'links', day: new Date().toLocaleDateString('sv'), links });
/** `from` writes to `to`: what the daemon pushes for a message, its text as the bubble shows it. */
export const say = (daemon: Daemon, from: string, to: string, text: string) =>
  daemon.upsert({ ...member(from), lastMessage: { id: `m-${from}-${to}-${text}`, to: member(to).name, peer: to, summary: text, at: new Date().toISOString() } });

const thread: ThreadItem[] = [
  { kind: 'prompt', id: 'p1', at: ago(9), turn: 1, text: 'Reconnect after the machine sleeps' },
  { kind: 'reply', id: 'r1', at: ago(7), turn: 1, text: 'The client now retries every two seconds, then every ten.' }
];
const DAEMON = { version: '0.95.0', install: 'npm', systemd: true, archive: true, sessionLabel: true, terminalStream: true } as DaemonInfo;

/** The app on its Atelier, the board drawn whole and at rest; `drawn`, its lines when a task adds some to the exchanges. */
export async function openBoard(page: Page, { sessions = TEAM, links = LINKS(), drawn = links.length, storage = {}, ...extras }: { sessions?: Session[]; links?: SessionLink[]; drawn?: number; storage?: Record<string, string> } & Parameters<typeof fakeDaemon>[2] = {}): Promise<Daemon> {
  await seedAtelier(page);
  await page.addInitScript(all => { try { for (const [k, v] of Object.entries(all)) if (localStorage.getItem(k) === null || k.startsWith('desktop.lang')) localStorage.setItem(k, v); } catch { /* about:blank */ } }, storage);
  const daemon = await fakeDaemon(page, sessions, { projects: twoProjects, daemon: DAEMON, threads: Object.fromEntries(sessions.map(s => [s.id, thread])), ...extras });
  await page.goto('/');
  // The first page of a run pays Vite's first compile of the IDE.
  await expect(page.locator('.ide')).toBeVisible({ timeout: 45_000 });
  await expect(agents(page)).toHaveCount(sessions.length, { timeout: 45_000 });
  if (links.length > 0) {
    pushLinks(daemon, links);
    await expect(page.locator('.board-lines path')).toHaveCount(drawn);
  }
  await settled(page);
  return daemon;
}

export const stage = (page: Page): Locator => page.locator('.board-stage');
export const agents = (page: Page): Locator => stage(page).locator('.board-zone [data-agent]');
export const agent = (page: Page, id: string): Locator => stage(page).locator(`.board-zone [data-agent="local:${id}"]`);
export const zone = (page: Page, name: string): Locator => stage(page).getByRole('region', { name, exact: true });
export const popup = (page: Page): Locator => page.locator('.board-popup');
export const zoomBar = (page: Page): Locator => page.getByRole('toolbar', { name: 'Atelier zoom' });
export const fitButton = (page: Page): Locator => zoomBar(page).getByRole('button', { name: /Fit/ });
export const percent = async (page: Page): Promise<number> => Number.parseInt((await zoomBar(page).locator('.zoom-level').textContent())!, 10);
/** Where the camera stands, as the world's own transform. */
export const camera = (page: Page): Promise<string> => page.locator('.board-world').evaluate(el => (el as HTMLElement).style.transform);

/** The camera rests: the same transform for ten frames, a glide changing it at each. */
export async function settled(page: Page): Promise<void> {
  await page.locator('.board-world').evaluate(el => new Promise<void>(done => {
    const own = el.ownerDocument.defaultView!;
    let last = '', same = 0;
    const look = () => { const now = (el as HTMLElement).style.transform; same = now === last ? same + 1 : 0; last = now; if (same >= 10) done(); else own.requestAnimationFrame(look); };
    look();
  }));
}

export interface Spot { x: number; y: number }
/** The middle of an agent's circle, and its radius, in the window. */
export async function circle(page: Page, id: string): Promise<Spot & { r: number }> {
  const b = (await agent(page, id).locator('.board-ring').first().boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, r: b.width / 2 };
}
/** A point where only the floor is, 12 px away from anything else on each side: the first one, or the nearest to `near`. */
export function floor(page: Page, near: Spot | null = null): Promise<Spot> {
  return stage(page).evaluate((el, want) => {
    const gap = 12, found: { x: number; y: number }[] = [];
    const r = el.getBoundingClientRect(), page = el.ownerDocument;
    const free = (x: number, y: number) => {
      const hit = page.elementFromPoint(x, y);
      return !!hit && el.contains(hit) && !hit.closest('[data-agent],.board-chip,.board-popup,.zoom-controls,.ledge-desk,.board-say,[data-grip],button');
    };
    for (let y = r.top + 120; y < r.bottom - 80; y += 9) for (let x = r.left + 20; x < r.right - 20; x += 9)
      if ([[0, 0], [gap, 0], [-gap, 0], [0, gap], [0, -gap]].every(([dx, dy]) => free(x + dx!, y + dy!))) {
        if (!want) return { x, y };
        found.push({ x, y });
      }
    const away = (p: { x: number; y: number }) => Math.hypot(p.x - want!.x, p.y - want!.y);
    if (found.length === 0) throw new Error('no free floor on the board');
    return found.reduce((a, b) => (away(b) < away(a) ? b : a));
  }, near);
}

/** Ctrl + wheel over the middle of the board, until its zoom is `to` %. */
export async function wheelTo(page: Page, to: number): Promise<void> {
  const b = (await stage(page).boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, Math.log(await percent(page) / to) / 0.0022);
  await page.keyboard.up('Control');
  await expect.poll(async () => Math.abs(await percent(page) - to)).toBeLessThanOrEqual(1);
  await settled(page);
}

/** Whether a press in the middle of the agent's circle would reach it. */
const reachable = (page: Page, id: string): Promise<boolean> => agent(page, id).evaluate(el => {
  const r = el.querySelector('.board-ring')!.getBoundingClientRect(), hit = el.ownerDocument.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
  return !!hit && el.contains(hit);
});
/** Brings an agent under the hand as a user does: the chat over it closed, then the board slid with the wheel. */
export async function bring(page: Page, id: string): Promise<Spot & { r: number }> {
  if (!await reachable(page, id) && await popup(page).count() > 0) {
    await popup(page).getByRole('button', { name: 'Close the chat' }).click();
    await expect(popup(page)).toHaveCount(0);
    await settled(page);
  }
  if (!await reachable(page, id)) {
    const b = (await stage(page).boundingBox())!, at = await circle(page, id), before = await camera(page);
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.wheel(at.x - (b.x + b.width / 2), at.y - (b.y + b.height / 2));
    await expect.poll(() => camera(page)).not.toBe(before);
    await settled(page);
  }
  expect(await reachable(page, id), `${id} is under the pointer`).toBe(true);
  return circle(page, id);
}

/** Nobody is pointed at: the pointer off the board, and the focus on nothing. */
export async function untouched(page: Page): Promise<void> {
  await page.mouse.move(5, 5);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await expect(stage(page).locator('.dim, .lit, .hushed'), 'no agent nor line stays pale or lit').toHaveCount(0);
}
/** Every kind of element of the board with how many there are, what it wears included: what an animation leaves shows, and an agent left
 *  pale or a line left lit too. For a board nobody points at (`untouched`). A count is `unseen` where the agents leave it no place, and
 *  they do not all go back where they were after an arrival. */
export const census = (page: Page): Promise<Record<string, number>> => stage(page).evaluate(el => {
  const out: Record<string, number> = {};
  for (const e of [el, ...el.querySelectorAll('*')]) { const k = `${e.tagName.toLowerCase()}.${[...e.classList].filter(c => c !== 'unseen').sort().join('.')}`; out[k] = (out[k] ?? 0) + 1; }
  return out;
});
/** What the animations draw, each only while it plays. */
export const PLAYING = '.board-halo, .board-wires, .board-traveller, .board-gone, .board-relay, .board-pulse, .board-face, .board-strip, .board-fly';
/** Nothing plays on the board any more: neither what an animation draws, nor a move of what stays. An agent that leaves before is not played. */
export async function calm(page: Page): Promise<void> {
  await expect.poll(() => stage(page).evaluate((el, kinds) => {
    const own = el.ownerDocument.defaultView! as Window & typeof globalThis;
    return el.querySelectorAll(kinds).length + el.getAnimations({ subtree: true }).filter(a => !(a instanceof own.CSSAnimation) && !(a instanceof own.CSSTransition)).length;
  }, PLAYING), { timeout: 15_000 }).toBe(0);
}
/** Presses there, and gives which animations were playing at that very moment, as the page saw it. */
export async function pressDuring(page: Page, at: Spot): Promise<string[]> {
  await page.mouse.move(at.x, at.y);
  await stage(page).evaluate((el, kinds) => {
    const own = window as unknown as { playedAtPress: string[] };
    el.addEventListener('pointerdown', () => { own.playedAtPress = kinds.filter(k => el.querySelector(k)); }, { capture: true, once: true });
  }, PLAYING.split(', '));
  await page.mouse.click(at.x, at.y);
  return page.evaluate(() => (window as unknown as { playedAtPress: string[] }).playedAtPress);
}
/** Records from now on which of these kinds of elements come into the board, in their order, however short their life: a busy machine
 *  may look too late for one that lasts half a second. */
export async function watchArrivals(page: Page, more: readonly string[] = []): Promise<() => Promise<string[]>> {
  await stage(page).evaluate((el, kinds) => {
    const own = el.ownerDocument.defaultView! as unknown as Window & { seenOnBoard: string[]; MutationObserver: typeof MutationObserver };
    const seen: string[] = own.seenOnBoard = [];
    const note = (e: Element) => { for (const k of kinds) if (e.matches(k) && !seen.includes(k)) seen.push(k); };
    new own.MutationObserver(list => { for (const m of list) for (const n of m.addedNodes) if (n.nodeType === 1) for (const e of [n as Element, ...(n as Element).querySelectorAll('*')]) note(e); }).observe(el, { childList: true, subtree: true });
  }, [...PLAYING.split(', '), ...more]);
  return () => page.evaluate(() => (window as unknown as { seenOnBoard: string[] }).seenOnBoard);
}
