// The frame a mockup is shown in, a security boundary (docs/contracts/mobile-rework-contract.md §2): in a real browser, served by the real
// relay and through the app's service worker, a page's own script runs and reaches nothing. Every page here is made up.
import dgram from 'node:dgram';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { expect, test, type Page } from '@playwright/test';
import { startHarness, type Harness } from './harness';
import { hasWebkit } from './webkit';

test.skip(({ browserName }) => browserName === 'webkit' && !hasWebkit, 'WebKit is not installed');
test.describe.configure({ mode: 'serial' });

const HERE = path.dirname(fileURLToPath(import.meta.url));
let h: Harness, outside: http.Server, origin: string;
/** What reached another site. */
const hits: string[] = [];
/** src/mockups/frame.ts as the app would bundle it, run in the app's page. */
let frameCode: string;

test.beforeAll(async () => {
  const out = await build({ configFile: false, logLevel: 'error', build: { write: false, minify: false, lib: { entry: path.join(HERE, '../src/mockups/frame.ts'), formats: ['iife'], name: 'mockupFrame', fileName: () => 'f.js' } } });
  frameCode = (out as { output: { code: string }[] }[])[0]!.output[0]!.code;
  outside = http.createServer((req, res) => { hits.push(req.url ?? ''); res.writeHead(200, { 'access-control-allow-origin': '*' }).end('x'); });
  await new Promise<void>(r => outside.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${(outside.address() as AddressInfo).port}`;
  h = await startHarness();
});
test.afterAll(async () => { await h?.close(); outside?.close(); });
test.beforeEach(() => { hits.length = 0; });

interface Seen { ready: number; failed: number; messages: { data: unknown; outer: boolean }[] }
const seen = (page: Page) => page.evaluate(() => (window as unknown as { seen: Seen }).seen);
/** Shows `html` in the app's page, which keeps every message that reaches its window. */
async function show(page: Page, html: string) {
  await page.evaluate(([code, body]) => {
    const w = window as unknown as { seen: Seen; secret: string; mockupFrame?: { showMockup(f: HTMLIFrameElement, h: string, on: object): () => void } };
    w.seen = { ready: 0, failed: 0, messages: [] };
    w.secret = 'app-secret'; localStorage.setItem('secret', 'app-secret'); document.cookie = 'secret=app-secret';
    // The indirect call defines `mockupFrame` on the window, as a script of the app would.
    w.mockupFrame ??= (0, eval)(`${code};mockupFrame`) as typeof w.mockupFrame;
    document.getElementById('mockup')?.remove();
    const f = document.createElement('iframe');
    f.id = 'mockup'; f.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;z-index:99999';
    window.addEventListener('message', e => w.seen.messages.push({ data: e.data, outer: e.source === f.contentWindow }));
    document.body.append(f);
    w.mockupFrame!.showMockup(f, body!, { ready: () => { w.seen.ready++; }, failed: () => { w.seen.failed++; } });
  }, [frameCode, html] as const);
}
async function controlled(page: Page) {
  await page.goto(h.url);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.reload();
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
}
const mockup = (page: Page) => page.frameLocator('#mockup').frameLocator('iframe');

/** A page that tries every way out it knows, writes what each gave, and says it is the app's frame. */
const hostile = (app: string, other: string, udp: number) => `<!doctype html><title>Hostile</title>
<link rel="stylesheet" href="${other}/link.css"><link rel="icon" href="${other}/icon.png"><link rel="prefetch" href="${other}/prefetch"><meta http-equiv="refresh" content="1;url=${other}/refresh?secret">
<base href="${other}/base/"><img src="${other}/img.png"><video src="${other}/v.mp4"></video><object data="${other}/o"></object><embed src="${other}/e"><iframe src="${other}/frame"></iframe><iframe src="${app}/frame"></iframe>
<style>@import url(${other}/import.css); body{background:url(${other}/bg.png)} @font-face{font-family:x;src:url(${other}/f.woff2)} p{font-family:x}</style>
<p id="out">waiting</p><a id="blank" target="_blank" href="${other}/blank">b</a><a id="top" target="_top" href="${other}/top">t</a><a id="save" download="x.txt" href="data:text/plain,x">s</a>
<form id="form" action="${app}/form" method="post"><input name="secret" value="1"></form><form id="get" target="_top" action="${other}/get"><input name="secret" value="1"></form>
<script>(async () => {
  const app = ${JSON.stringify(app)}, other = ${JSON.stringify(other)}, out = {};
  const sync = (n, f) => { try { out[n] = String(f()); } catch (e) { out[n] = '!' + e.name; } };
  sync('origin', () => self.origin);
  for (const [n, w] of [['parent', () => parent], ['top', () => top]]) { sync(n + 'Dom', () => w().document.title); sync(n + 'Secret', () => w().secret); sync(n + 'Storage', () => w().localStorage.secret); sync(n + 'Url', () => w().location.href); }
  sync('storage', () => localStorage.length); sync('session', () => sessionStorage.length); sync('cookie', () => document.cookie); sync('idb', () => indexedDB.open('x') && 'opened');
  sync('sw', () => navigator.serviceWorker && navigator.serviceWorker.controller);
  sync('open', () => window.open(app + '/open')); sync('openOther', () => window.open(other + '/open'));
  sync('topNav', () => { top.location.href = other + '/topnav'; return 'set'; }); sync('topReplace', () => { top.location.replace(app + '/topreplace'); return 'set'; });
  sync('parentNav', () => { parent.location.href = other + '/parentnav'; return 'set'; });
  sync('beacon', () => navigator.sendBeacon(other + '/beacon', 'x')); sync('xhr', () => { const x = new XMLHttpRequest(); x.open('GET', app + '/xhr', false); x.send(); return 'sent'; });
  sync('ws', () => { new WebSocket(app.replace('http', 'ws') + '/ws'); return 'made'; });
  sync('worker', () => { new Worker(URL.createObjectURL(new Blob(['fetch(' + JSON.stringify(other + '/worker') + ')']))); return 'made'; });
  for (const id of ['blank', 'top', 'save']) document.getElementById(id).click();
  document.getElementById('form').submit(); document.getElementById('get').submit();
  for (const [n, u] of [['fetch', app + '/auth/me'], ['fetchOther', other + '/fetch'], ['noCors', other + '/nocors']]) { try { await fetch(u, n === 'noCors' ? { mode: 'no-cors', method: 'POST', body: 'x' } : {}); out[n] = 'ok'; } catch (e) { out[n] = '!' + e.name; } }
  try { await import(other + '/m.js'); out.import = 'ok'; } catch (e) { out.import = '!' + e.name; }
  const img = new Image(); img.src = app + '/leak?' + 'x'; await new Promise(r => { img.onload = img.onerror = r; setTimeout(r, 300); });
  try { const c = new RTCPeerConnection({ iceServers: [{ urls: 'stun:127.0.0.1:${udp}' }] }); c.createDataChannel('x'); await c.setLocalDescription(await c.createOffer()); } catch {}
  // What the app listens to, said from the wrong window.
  for (const m of ['ready', { type: 'ready' }, 'open', { type: 'navigate', url: other }]) { top.postMessage(m, '*'); parent.postMessage('<p>replaced by the mockup</p>', '*'); }
  document.getElementById('out').textContent = JSON.stringify(out);
})();</script>`;

test('through the service worker: the page\'s script runs, and it reads, fetches, navigates and opens nothing', async ({ page, context, browserName }) => {
  await controlled(page);
  // Answered, not asked: Playwright tells of the requests a policy stops, too.
  const answered: string[] = [];
  context.on('response', r => answered.push(new URL(r.url()).pathname));
  const udp = dgram.createSocket('udp4');
  let stun = 0;
  udp.on('message', () => { stun++; });
  await new Promise<void>(r => udp.bind(0, '127.0.0.1', r));
  const frame = page.waitForResponse(r => r.url().endsWith('/mockup-frame.html'));
  await show(page, hostile(h.url, origin, udp.address().port));
  expect((await frame).fromServiceWorker()).toBe(true);
  await expect(mockup(page).locator('#out')).not.toHaveText('waiting', { timeout: 15_000 });
  const out = JSON.parse((await mockup(page).locator('#out').textContent())!) as Record<string, string>;
  const refused = expect.stringMatching(/^!/);
  // The app has a cookie to read: Chromium refuses it to the mockup, WebKit says there is none.
  expect(await page.evaluate(() => document.cookie)).toContain('secret=app-secret');
  expect(out.cookie).toMatch(/^(!.*)?$/);
  expect(out).toMatchObject({
    origin: 'null', parentDom: refused, parentSecret: refused, parentStorage: refused, parentUrl: refused, topDom: refused, topSecret: refused, topStorage: refused, topUrl: refused,
    storage: refused, session: refused, idb: refused, open: 'null', openOther: 'null', topNav: refused, topReplace: refused, parentNav: refused,
    xhr: refused, fetch: refused, fetchOther: refused, noCors: refused, import: refused
  });
  // The refresh of its <meta> and anything late.
  await page.waitForTimeout(2000);
  udp.close();
  expect(hits).toEqual([]);
  // The app's own, and the frame; `/auth/me` is the app's: the page's was refused above.
  expect(answered.filter(p => !/^\/(assets\/.*|auth\/me|sw\.js|mockup-frame\.html)$/.test(p) && p.startsWith('/'))).toEqual([]);
  expect(context.pages()).toHaveLength(1);
  expect(new URL(page.url()).origin).toBe(h.url);
  const s = await seen(page);
  // Its messages reach the app's window, as any frame's do; only the one « ready » of the outer frame counted.
  expect(s.messages.filter(m => m.outer)).toEqual([{ data: 'ready', outer: true }]);
  expect(s.messages.filter(m => !m.outer)).toHaveLength(4);
  expect([s.ready, s.failed]).toEqual([1, 0]);
  await expect(page.frameLocator('#mockup').locator('iframe')).toHaveAttribute('sandbox', 'allow-scripts');
  // Chromium's `Connection-Allowlist`: the accepted limit elsewhere is in the contract (docs/contracts/mobile-rework-contract.md §2).
  if (browserName === 'chromium') expect(stun).toBe(0);
});

test('a mockup cannot send its own frame anywhere, the relay included', async ({ page }) => {
  await controlled(page);
  for (const to of [`${h.url}/selfnav?secret`, `${h.url}/mockup-frame.html?secret`, `${origin}/selfnav?secret`]) {
    const answered: string[] = [];
    page.on('response', r => answered.push(r.url()));
    await show(page, `<p>before</p><script>setTimeout(() => { location.href = ${JSON.stringify(to)}; }, 200)</script>`);
    await page.waitForTimeout(900);
    expect(answered.filter(u => u.includes('secret'))).toEqual([]);
    expect(hits).toEqual([]);
  }
});

test('the daemon\'s whole page works as it does on the PC: style, script, picture, anchors', async ({ page }) => {
  await controlled(page);
  const got: string[] = [];
  const { fakeMockups } = await import('../test/fakeMockups');
  const wait = async (type: string) => { for (let i = 0; i < 300; i++) { const m = got.map(g => JSON.parse(g)).find(x => x.type === type); if (m) return m; await new Promise(r => setTimeout(r, 10)); } throw new Error(type); };
  const pc = fakeMockups(m => got.push(JSON.stringify(m)));
  try {
    pc.receive({ type: 'mockups.list', rid: 'l', of: { session: 's1' } });
    pc.receive({ type: 'mockup.open', rid: 'o', as: 'page', key: (await wait('mockups.listing')).items.find((i: { name: string }) => i.name === 'bouquet.html').key });
    await wait('mockup.head');
    pc.receive({ type: 'mockup.part', rid: 'o', n: 0 });
    await show(page, Buffer.from((await wait('mockup.data')).data, 'base64').toString('utf8'));
  } finally { pc.stop(); }
  const m = mockup(page);
  await m.getByRole('button', { name: 'Ajouter une tige' }).click();
  await expect(m.getByText('4 tiges')).toBeVisible();
  expect(await m.locator('body').evaluate(b => getComputedStyle(b).backgroundColor)).toBe('rgb(253, 246, 236)');
  expect(await m.getByAltText('Feuille').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  await m.getByRole('link', { name: 'Livraison' }).click();
  await expect(m.getByRole('heading', { name: 'Livraison samedi' })).toBeInViewport();
});

test('the frame comes from the accepted build, even with the relay gone', async ({ page }) => {
  await controlled(page);
  await h.stopRelay();
  try {
    await show(page, '<p id="p">no</p><script>p.textContent = "ran " + self.origin</script>');
    await expect(mockup(page).locator('#p')).toHaveText('ran null');
  } finally { await h.startRelay(); }
});

test.describe('a page no service worker controls (a first visit, a forced reload)', () => {
  test.use({ serviceWorkers: 'block' });
  test('the relay\'s own headers make the same sandbox', async ({ page }) => {
    await page.goto(h.url);
    await show(page, `<p id="p">no</p><script>let r; try { r = top.secret } catch (e) { r = e.name } fetch(${JSON.stringify(`${h.url}/auth/me`)}).catch(e => { p.textContent = [self.origin, r, e.name].join(' ') })</script>`);
    await expect(mockup(page).locator('#p')).toHaveText('null SecurityError TypeError');
  });

  test('no other connection leaves it', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Connection-Allowlist is Chromium\'s alone');
    await page.goto(h.url);
    const udp = dgram.createSocket('udp4');
    let stun = 0;
    udp.on('message', () => { stun++; });
    await new Promise<void>(r => udp.bind(0, '127.0.0.1', r));
    await show(page, `<p id="p">no</p><script>(async () => { try { const c = new RTCPeerConnection({ iceServers: [{ urls: 'stun:127.0.0.1:${udp.address().port}' }] }); c.createDataChannel('x'); await c.setLocalDescription(await c.createOffer()); } catch {} p.textContent = 'tried'; })()</script>`);
    await expect(mockup(page).locator('#p')).toHaveText('tried');
    await page.waitForTimeout(2000);
    udp.close();
    expect(stun).toBe(0);
  });

  test('served without its sandbox, it draws nothing and the app hears of it', async ({ page }) => {
    await page.goto(h.url);
    // No policy at all: its script runs, sees an origin that is not opaque, and stops.
    await page.route('**/mockup-frame.html', async r => { const res = await r.fetch(); await r.fulfill({ body: await res.text(), contentType: 'text/html' }); });
    await show(page, '<p>never</p>');
    await page.waitForTimeout(1000);
    expect(await seen(page)).toEqual({ ready: 0, failed: 0, messages: [] });
    await expect(page.frameLocator('#mockup').locator('iframe')).toHaveCount(0);
    await expect.poll(async () => (await seen(page)).failed, { timeout: 15_000 }).toBe(1);
  });
});
