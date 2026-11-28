import type { Page } from '@playwright/test';
import type { DaemonInfo, OperatorNotice, Session } from '@ledge/protocol';
import { test, expect, surface, island, card, received, ready } from './fixtures';
import { fakeDaemon, session } from './daemon';
import { installCursor, Pointer, record, VIDEO, EN, L } from './zz-rec';

// TEMPORARY: the island of v0.69 (#40: no chat, no point; nothing at rest, a pill that opens into a card) for the marketing site:
// notch.mp4 and the top bar's three stills (the pill, the approval card, the « a fini » card).
// Master copy in apps/site/capture; run-overlay.sh copies it into apps/overlay/e2e, runs it and removes it.
// ZZ_GPU_OFF=1 launches Chromium with the flags this machine needs when headless screenshots hang.
const GPU_OFF = process.env.ZZ_GPU_OFF ? ['--disable-gpu', '--disable-gpu-compositing', '--disable-software-rasterizer'] : [];
test.use({ launchOptions: { args: GPU_OFF } });
test.setTimeout(180_000);

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const now = () => new Date().toISOString();
const DAEMON: DaemonInfo = { version: '0.69.0', install: 'npm', systemd: false } as DaemonInfo;
const RIG = L('ledge-equipe', 'ledge-team');
const fleet: Session[] = [
  session('otto', { name: 'Otto', project: 'ledge', branch: 'feat/session-list', startedAt: ago(18) }),
  session('bix', { name: 'Bix', project: 'ledge', branch: 'docs/protocol', startedAt: ago(14) })
];
const asking = (): Session => ({ ...fleet[0]!, state: 'waiting_permission', pending: { kind: 'permission', text: 'pnpm --filter desktop test', tool: 'Bash', source: 'hook' } });
const finished = (): Session => ({ ...fleet[1]!, state: 'idle', lastActivityAt: now(), lastReply: { text: L('Le protocole est documenté : 14 messages, 3 exemples.', 'The protocol is documented: 14 messages, 3 examples.'), at: now() } });
const RIG_ASK = (): OperatorNotice => ({ id: 'rig.ask:q9', kind: 'rig.ask', qitem: 'q9', questionId: 'merge', text: L('Fusionner #312 maintenant ?', 'Merge #312 now?'), who: 'pilot-lead', rig: RIG,
  options: [{ id: 'merge', label: L('Fusionner', 'Merge') }, { id: 'wait', label: L('Attendre qa', 'Wait for qa') }], priority: 'urgent', at: now() });

test.describe('video', () => {
  // A CDP screencast ignores deviceScaleFactor, so the page itself is drawn twice as large (the body scaled by 2 and pulled back to
  // the centre in a 2000×1200 viewport, as a 1000×600 screen at 2x): the video is the 1240×460 crop of its top centre, 620×230 CSS px.
  const W = 2000, H = 1200, Z = 2, CW = 620, CH = 230;
  test.use({ viewport: { width: W, height: H }, deviceScaleFactor: 1, lang: EN ? 'en' : 'fr' });

  test('notch', async ({ page }) => {
    await page.addInitScript(() => { try { localStorage.setItem('ledge.theme', 'dark'); } catch { /* ignore */ } });
    const START = { x: W / 2 + 190 * Z, y: 185 * Z, k: Z };
    await installCursor(page, START);
    const d = await fakeDaemon(page, fleet, { daemon: DAEMON });
    await ready(page);
    await page.addStyleTag({ content: `html, body { background: #1b1c17 !important; } body { transform: translate(${-W / 2}px, 0) scale(${Z}); transform-origin: 0 0; margin: 0; }` });
    const pointer = new Pointer(page, START.x, START.y);
    await pointer.park();
    await page.waitForTimeout(1500);
    const stop = await record(page, 'notch', { crop: { x: (W - CW * Z) / 2, y: 0, w: CW * Z, h: CH * Z } });
    const wait = (ms: number) => page.waitForTimeout(ms);
    await wait(1200);
    // A permission comes out at once: its pill opens into the card, Refuser / Autoriser.
    d.upsert(asking());
    const allow = card(page).getByRole('button', { name: L('Autoriser', 'Allow') });
    await expect(allow).toBeVisible();
    await wait(1800);
    await pointer.click(allow, 750);
    await received(d.received, 'session.decide');
    await wait(400);
    d.upsert({ ...fleet[0]!, state: 'working', lastActivityAt: now() });
    await expect(island(page)).toHaveCount(0, { timeout: 10_000 });
    await pointer.to(START.x, START.y, 650);
    await wait(1200);
    // Bix is done: its card, which closes by itself.
    d.upsert(finished());
    await expect(island(page)).toHaveAttribute('data-kind', 'finished');
    await expect(island(page)).toHaveCount(0, { timeout: 12_000 });
    await wait(1000);
    // The rig's urgent question, answered in place.
    d.notices([RIG_ASK()]);
    const merge = card(page).getByRole('button', { name: L('Fusionner', 'Merge') });
    await expect(merge).toBeVisible();
    await wait(1800);
    await pointer.click(merge, 750);
    await received(d.received, 'openrig.answer');
    d.notices([]);
    await expect(island(page)).toHaveCount(0, { timeout: 10_000 });
    await pointer.to(START.x, START.y, 650);
    await wait(1300);
    await stop();
  });
});

test.describe('stills', () => {
  // Sharp stills on a transparent background: the island alone, at deviceScaleFactor 2, in a 1920-wide screen (it hangs from its centre).
  test.use({ viewport: { width: 1920, height: 400 }, deviceScaleFactor: 2, lang: EN ? 'en' : 'fr' });
  async function open(page: Page) {
    await page.addInitScript(() => { try { localStorage.setItem('ledge.theme', 'dark'); } catch { /* ignore */ } });
    const d = await fakeDaemon(page, fleet, { daemon: DAEMON });
    await ready(page);
    await page.addStyleTag({ content: 'html, body { background: transparent !important; }' });
    return d;
  }
  async function shot(page: Page, name: string, settle = 1800) {
    await page.waitForTimeout(settle); // the size transition and the text's fade settle
    const s = (await surface(page).boundingBox())!;
    const pad = 16;
    await page.screenshot({ path: `${VIDEO}${name}.png`, omitBackground: true, clip: { x: Math.max(0, s.x - pad), y: 0, width: s.width + 2 * pad, height: s.height + pad } });
  }
  test('pill', async ({ page }) => {
    // The pill as it comes out of the edge, before it opens: the clock is held at its seed phase.
    await page.clock.install();
    const d = await open(page);
    d.upsert(finished());
    await page.clock.runFor(50);
    await expect(surface(page)).toHaveAttribute('data-phase', 'seed');
    await shot(page, 'notch60-handle', 300);
  });
  test('ask', async ({ page }) => {
    const d = await open(page);
    d.upsert(asking());
    await expect(card(page).getByRole('button', { name: L('Autoriser', 'Allow') })).toBeVisible();
    await shot(page, 'notch60-ask');
  });
  test('done', async ({ page }) => {
    const d = await open(page);
    d.upsert(finished());
    await expect(island(page)).toHaveAttribute('data-kind', 'finished');
    await expect(island(page)).toHaveAttribute('data-phase', 'open');
    await shot(page, 'notch60-done', 900);
  });
});
