// Mockups on the phone (docs/contracts/mobile-rework-contract.md §2), a security boundary: what is refused comes first. Every name and page is made up.
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PHONE_MOCKUP_PAGE_MAX, PHONE_MOCKUP_PART_BYTES, PHONE_MOCKUP_THUMB_MAX, PLAIN_MAX, PhoneServerMessageSchema, type Mockup, type PhoneMockup, type PhoneServerMessage } from '@ledge/protocol';
import { createMockupDates, createMockupKeys, sessionMockups } from '../src/daemon/mockups.js';
import { MockupTooLarge, wholePage } from '../src/mobile/mockupPage.js';
import { createPhoneMockups, evidenceKey, type PhoneMockupLists } from '../src/mobile/mockups.js';
import { flush, setup, stopAll } from './helpers/gateway.js';

let dir: string, repo: string, mockups: string, outside: string;
const logs: string[] = [];
const dates = createMockupDates({ git: async () => null });
const keys = createMockupKeys({ port: () => 1, allowOrigin: () => false });
const write = (name: string, body: string | Buffer) => { const p = join(mockups, name); mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, body); return p; };

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ledge-phone-mockups-'));
  repo = join(dir, 'repo'); mockups = join(repo, 'docs', 'mockups'); outside = join(dir, 'private');
  mkdirSync(mockups, { recursive: true }); mkdirSync(outside);
  writeFileSync(join(outside, 'secret.html'), 'SECRET'); writeFileSync(join(outside, 'secret.png'), 'SECRET');
  logs.length = 0;
});
afterEach(() => { stopAll(); vi.useRealTimers(); rmSync(dir, { recursive: true, force: true }); });

const lists = (items?: () => Mockup[]): PhoneMockupLists => ({
  session: async (id, all) => (id === 'a' ? items ? { items: items(), more: 0 } : sessionMockups({ cwd: repo }, [], { keys, dates, local: false }, all ? { all: true } : {}) : null),
  card: async id => { if (id === 'broken') throw new Error(`cannot read ${repo}`); return id === 'card1' ? { items: items?.() ?? [], more: 0 } : null; }
});
// Pages of hundreds of files are read from the disk: a loaded machine takes its time.
vi.setConfig({ testTimeout: 15_000 });
function phone(o: { items?: () => Mockup[]; idleMs?: number } = {}) {
  const got: [string, PhoneServerMessage][] = [];
  const m = createPhoneMockups({ lists: lists(o.items), send: (d, x) => { got.push([d, PhoneServerMessageSchema.parse(x)]); }, log: l => logs.push(l), ...(o.idleMs ? { idleMs: o.idleMs } : {}) });
  let n = 0;
  /** Sends and waits for the answer of the same `rid`. */
  const ask = async (msg: Record<string, unknown>, device = 'dev1') => {
    const rid = (msg.rid as string | undefined) ?? `r${++n}`, before = got.length;
    m.receive(device, { ...msg, rid } as never);
    await vi.waitFor(() => { if (!got.slice(before).some(([d, x]) => d === device && 'rid' in x && x.rid === rid)) throw new Error('no answer'); }, { timeout: 12_000, interval: 2 });
    return got.slice(before).find(([d, x]) => d === device && 'rid' in x && x.rid === rid)![1];
  };
  const list = async (of: object = { session: 'a' }, device = 'dev1'): Promise<PhoneMockup[]> => { const r = await ask({ type: 'mockups.list', of, all: true }, device); if (r.type !== 'mockups.listing') throw new Error(r.type); return r.items; };
  const open = (key: string, as = 'page', device = 'dev1', rid?: string) => ask({ type: 'mockup.open', key, as, ...(rid ? { rid } : {}) }, device);
  /** The whole file, as the phone puts it together. */
  const fetch = async (key: string, as = 'page') => {
    const h = await open(key, as);
    if (h.type !== 'mockup.head') throw new Error(JSON.stringify(h));
    const parts: Buffer[] = [];
    for (let i = 0; i < h.parts; i++) { const p = await ask({ type: 'mockup.part', rid: h.rid, n: i }); if (p.type !== 'mockup.data') throw new Error(p.type); parts.push(Buffer.from(p.data, 'base64')); }
    m.receive('dev1', { type: 'mockup.close', rid: h.rid });
    const body = Buffer.concat(parts);
    expect(body.length).toBe(h.size);
    expect(createHash('sha256').update(body).digest('hex')).toBe(h.sha256);
    return { mime: h.mime, text: body.toString('utf8'), parts: h.parts };
  };
  return { m, got, ask, list, open, fetch };
}
const keyOf = (items: PhoneMockup[], name: string) => { const i = items.find(x => x.name === name); if (!i) throw new Error(`no ${name}`); return i.key; };
const failed = (error: string) => expect.objectContaining({ type: 'mockup.failed', error });

describe('what is refused', () => {
  it('a guessed key, another device\'s key, and every key once the channel is gone', async () => {
    write('a.html', '<p>a</p>');
    const p = phone();
    const key = keyOf(await p.list(), 'a.html');
    expect(key).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(await p.open('A'.repeat(22))).toEqual(failed('expired'));
    expect(await p.open(key, 'page', 'dev2')).toEqual(failed('expired'));
    expect(keyOf(await p.list({ session: 'a' }, 'dev2'), 'a.html')).not.toBe(key);
    expect((await p.open(key)).type).toBe('mockup.head');
    p.m.deviceGone('dev1');
    expect(await p.open(key)).toEqual(failed('expired'));
  });

  it('a piece of a file another device opened, one not opened, one past the end', async () => {
    write('a.html', '<p>a</p>');
    const p = phone(), key = keyOf(await p.list(), 'a.html');
    await p.open(key, 'page', 'dev1', 'mine');
    expect(await p.ask({ type: 'mockup.part', rid: 'mine', n: 0 }, 'dev2')).toEqual(failed('expired'));
    expect(await p.ask({ type: 'mockup.part', rid: 'other', n: 0 })).toEqual(failed('expired'));
    expect(await p.ask({ type: 'mockup.part', rid: 'mine', n: 1 })).toEqual(failed('read_failed'));
  });

  it('a symlink out of the folder, a linked folder, a file replaced by a link after it was listed', async () => {
    symlinkSync(join(outside, 'secret.html'), join(mockups, 'escape.html'));
    const swapped = write('swapped.html', 'fine');
    const moved = write('lot/page.html', 'fine');
    const item = (path: string): Mockup => ({ path, name: basename(path), kind: 'html', source: 'session' });
    const p = phone({ items: () => [item(join(mockups, 'escape.html')), item(swapped), item(moved)] });
    const items = await p.list();
    expect(items.find(i => i.name === 'escape.html')).toMatchObject({ missing: true });
    expect(await p.open(keyOf(items, 'escape.html'))).toEqual(failed('gone'));
    rmSync(swapped); symlinkSync(join(outside, 'secret.html'), swapped);
    expect(await p.open(keyOf(items, 'swapped.html'))).toEqual(failed('gone'));
    renameSync(join(mockups, 'lot'), join(mockups, 'lot-old')); symlinkSync(outside, join(mockups, 'lot'));
    writeFileSync(join(outside, 'page.html'), 'SECRET');
    expect(await p.open(keyOf(items, 'page.html'))).toEqual(failed('gone'));
    expect(JSON.stringify(p.got)).not.toContain('SECRET');
  });

  it('a link to a type that is no mockup, even one the local server serves', async () => {
    writeFileSync(join(mockups, 'data.json'), '{"SECRET":1}');
    symlinkSync('data.json', join(mockups, 'link.html'));
    const p = phone({ items: () => [{ path: join(mockups, 'link.html'), name: 'link.html', kind: 'html', source: 'session' }] });
    expect(await p.open((await p.list())[0]!.key)).toEqual(failed('gone'));
  });

  it('a page or a thumb past its limit, and a page whose own files take it past', async () => {
    const big = write('big.html', 'x'); truncateSync(big, PHONE_MOCKUP_PAGE_MAX + 1);
    write('heavy.html', '<img src="heavy-photo.jpg"><img src="heavy-photo.jpg">'); truncateSync(write('heavy-photo.jpg', 'x'), 4 * 1024 * 1024);
    truncateSync(write('huge.png', 'x'), PHONE_MOCKUP_THUMB_MAX + 1);
    const p = phone(), items = await p.list();
    expect(await p.open(keyOf(items, 'big.html'))).toEqual(failed('too_large'));
    expect(await p.open(keyOf(items, 'heavy.html'))).toEqual(failed('too_large'));
    expect(await p.open(keyOf(items, 'huge.png'), 'thumb')).toEqual(failed('too_large'));
    expect((await p.open(keyOf(items, 'huge.png'))).type).toBe('mockup.head');
  });

  it('a third file at once, until one is closed; one nobody reads is freed', async () => {
    write('a.html', '<p>a</p>');
    const p = phone({ idleMs: 40 }), key = keyOf(await p.list(), 'a.html');
    await p.open(key, 'page', 'dev1', 'one'); await p.open(key, 'page', 'dev1', 'two');
    expect(await p.open(key, 'page', 'dev1', 'three')).toEqual(failed('busy'));
    p.m.receive('dev1', { type: 'mockup.close', rid: 'one' });
    expect((await p.open(key, 'page', 'dev1', 'three')).type).toBe('mockup.head');
    await new Promise(r => setTimeout(r, 90));
    expect(await p.ask({ type: 'mockup.part', rid: 'two', n: 0 })).toEqual(failed('expired'));
    expect((await p.open(key)).type).toBe('mockup.head');
  });

  it('nothing is answered for a file closed, or a device gone, while it was read', async () => {
    write('a.html', '<p>a</p>');
    const p = phone(), key = keyOf(await p.list(), 'a.html'), before = p.got.length;
    p.m.receive('dev1', { type: 'mockup.open', rid: 'x', key, as: 'page' }); p.m.receive('dev1', { type: 'mockup.close', rid: 'x' });
    p.m.receive('dev1', { type: 'mockup.open', rid: 'y', key, as: 'page' }); p.m.deviceGone('dev1');
    await new Promise(r => setTimeout(r, 50));
    expect(p.got.length).toBe(before);
  });

  it('a session or a card not known here, one that cannot be read: never its words, nor a path in a log', async () => {
    const p = phone();
    expect(await p.ask({ type: 'mockups.list', of: { session: 'nope' } })).toMatchObject({ items: [], error: 'unknown' });
    expect(await p.ask({ type: 'mockups.list', of: { card: 'nope' } })).toMatchObject({ items: [], error: 'unknown' });
    expect(await p.ask({ type: 'mockups.list', of: { card: 'broken' } })).toMatchObject({ items: [], error: 'read_failed' });
    expect(logs.join()).not.toContain(dir);
  });
});

describe('the page\'s own files go inside it, and no other', () => {
  const page = async (html: string, name = 'lot/page.html') => { write(name, html); const p = phone(); return (await p.fetch(keyOf(await p.list(), name.split('/').at(-1)!))).text; };
  const b64 = (s: string) => Buffer.from(s).toString('base64');

  it('leaves alone an address out of the folder, absolute, on the network, linked out, or of a type not served', async () => {
    writeFileSync(join(repo, 'logo.png'), 'SECRET'); write('.env', 'SECRET');
    symlinkSync(join(outside, 'secret.png'), join(mockups, 'out.png')); symlinkSync(outside, join(mockups, 'linked'));
    const html = ['../../../logo.png', '..%2f..%2f..%2flogo.png', '%2e%2e/%2e%2e/%2e%2e/logo.png', '../out.png', '../linked/secret.png', '../.env', `${outside}/secret.png`, `file://${outside}/secret.png`, '//cdn.example/x.png', 'https://cdn.example/x.png', '..\\out.png', 'none.png', '%00.png', '%zz.png']
      .map(u => `<img src="${u}">`).join('');
    expect(await page(html)).toBe(html);
    expect(await page(`<style>a{background:url(../out.png)}b{background:url("${outside}/secret.png")}</style>`)).not.toContain(b64('SECRET'));
  });

  it('puts images, styles with their own files, scripts, posters and inline styles inside', async () => {
    write('img/a.png', 'AAA'); write('img/b é.svg', '<svg/>'); write('css/site.css', '@import "more.css";\n.x{background:url(../img/a.png)}'); write('css/more.css', '.y{}'); write('lot/app.js', 'let a = "</script>"');
    const out = await page(`<!doctype html><!-- <img src="../img/a.png"> --><link rel=stylesheet href=../css/site.css><script src="app.js?v=1" defer></script>
<img src='../img/a.png' alt="1 > 0"><img srcset="../img/a.png 1x, ../img/b%20%C3%A9.svg 2x"><video poster="../img/a.png"></video><p style="background:url('../img/a.png')">x</p>
<style>.z{background:url(../img/a.png)}</style><script>const s = '<img src="../img/a.png">'</script>`);
    const a = `data:image/png;base64,${b64('AAA')}`;
    const css = `@import url("data:text/css;charset=utf-8;base64,${b64('.y{}')}");\n.x{background:url("${a}")}`;
    expect(out).toContain('<!-- <img src="../img/a.png"> -->');
    expect(out).toContain(`<link rel=stylesheet href="data:text/css;charset=utf-8;base64,${b64(css)}">`);
    expect(out).toContain(`<script src="data:text/javascript;charset=utf-8;base64,${b64('let a = "</script>"')}" defer></script>`);
    expect(out).toContain(`<img src="${a}" alt="1 > 0">`);
    expect(out).toContain(`srcset="${a} 1x, data:image/svg+xml;base64,${b64('<svg/>')} 2x"`);
    expect(out).toContain(`poster="${a}"`);
    expect(out).toContain(`style="background:url(&quot;${a}&quot;)"`);
    expect(out).toContain(`<style>.z{background:url("${a}")}</style>`);
    expect(out).toContain(`const s = '<img src="../img/a.png">'`);
  });

  it('drops the addresses a browser would connect to ahead of any request, and ends on styles that import each other', async () => {
    write('css/a.css', '@import url(b.css); .a{}'); write('css/b.css', '@import url(a.css); .b{}');
    const out = await page('<link rel="preconnect" href="https://fonts.example"><link rel="dns-prefetch" href="//x.example"><link rel="stylesheet" href="../css/a.css">');
    expect(out).toContain('<link rel="preconnect" href=""><link rel="dns-prefetch" href="">');
    expect(out).not.toContain('example');
  });

  it('a page outside any mockups folder goes alone', async () => {
    writeFileSync(join(outside, 'beside.png'), 'SECRET'); writeFileSync(join(outside, 'maquette.html'), '<img src="beside.png">');
    const p = phone({ items: () => [{ path: join(outside, 'maquette.html'), name: 'maquette.html', kind: 'html', source: 'evidence' }] });
    expect((await p.fetch((await p.list())[0]!.key)).text).toBe('<img src="beside.png">');
  });

  it('takes a file only where its type belongs, and none with a hidden name or in a hidden folder', async () => {
    write('a.png', 'AAA'); write('a.css', '.a{}'); write('a.js', 'a()'); write('a.woff2', 'FFF'); write('data.json', '{}'); write('.hidden.png', 'SECRET'); write('.git/x.png', 'SECRET'); write('.git/x.css', 'SECRET');
    symlinkSync('.hidden.png', join(mockups, 'plain.png')); symlinkSync('.git', join(mockups, 'plain')); symlinkSync('a.png', join(mockups, '.link.png'));
    const kept = '<img src="../a.js"><img src="../a.css"><img src="../data.json"><img src="../a.woff2"><script src="../a.png"></script><script src="../data.json"></script><link rel="stylesheet" href="../a.js"><link rel="icon" href="../a.css">'
      + '<img src="../.link.png"><img src="../.hidden.png"><img src="../.git/x.png"><img src="../%2egit/x.png"><img src="../plain.png"><img src="../plain/x.png"><link rel="stylesheet" href="../.git/x.css">'
      + '<style>@import "../a.png"; @import url(../a.js); a{background:url(../a.css)} b{background:url(../a.js)} c{background:url(../.hidden.png)}</style>';
    expect(await page(kept)).toBe(kept);
    const out = await page('<style>@import "../a.css"; @import url("../a.css"); @font-face{src:url(../a.woff2)}</style>');
    expect(out.match(/@import url\("data:text\/css/g)).toHaveLength(2);
    expect(out).toContain('url("data:font/woff2;base64,');
  });

  it('reads the first attribute of a name, as a browser does', async () => {
    write('a.png', 'AAA'); write('b.png', 'BBB');
    expect(await page('<img src="../a.png" SRC="../b.png">')).toBe(`<img src="data:image/png;base64,${b64('AAA')}" SRC="../b.png">`);
    expect(await page('<link rel="preconnect" rel="stylesheet" href="https://x.example">')).toBe('<link rel="preconnect" rel="stylesheet" href="">');
    expect(await page('<img alt= src="../a.png"><img alt=><img src="../a.png">')).toContain(`<img alt=><img src="data:image/png;base64,${b64('AAA')}">`);
  });

  it('a style\'s own files count once, and a page that names too many is refused', async () => {
    truncateSync(write('photo.png', 'x'), 3 * 1024 * 1024); write('site.css', 'a{background:url(photo.png)}'); write('dot.png', 'x');
    expect((await page('<link rel="stylesheet" href="../site.css">')).length).toBeGreaterThan(5 * 1024 * 1024);
    write('many.html', '<img src="dot.png">'.repeat(2001));
    const p = phone();
    expect(await p.open(keyOf(await p.list(), 'many.html'))).toEqual(failed('too_large'));
  });
});

/** Pages built on purpose, of `size` bytes or so: each repeats what the reader has to look at. */
const BUILT = (size: number): Record<string, string> => {
  const fill = (s: string, n = size) => s.repeat(Math.floor(n / s.length)), half = size / 2;
  return {
    link: `<link rel="${fill('a ', half)}" ${fill('href=x ', half)}>`, linkShort: `<link rel="a" ${fill('href=x ')}>`, links: fill('<link rel=a href=/x>'), img: `<img ${fill('src=/x ')}>`, bare: `<img ${fill('a ')}>`, style: `<p ${fill('style="a" ')}>`,
    css: `<style>${fill('url(')}</style>`, imports: `<style>${fill('@import "')}</style>`, attr: `<p style="${fill('url(', 1_000_000)}">`, set: `<img srcset="${fill('/a, ', 1_000_000)}">`, set2: `<img srcset="${fill(', ', 1_000_000)}">`,
    open: fill('<'), tags: fill('<a '), quotes: fill('<a b="'), raws: fill('<title></title>'), comments: fill('<!---->'), spaces: `<p ${fill(' ')}`, slashes: `<p ${fill('/')}`, value: `<p a=${fill('b')}>`, name: `<p ${fill('b')}>`, entities: `<p style="${fill('&#1;', 1_000_000)}">`
  };
};
describe('a page built on purpose', () => {
  it.each(Object.keys(BUILT(1)))('costs a bounded time, and leaves the daemon its turn: %s', async name => {
    const file = write('built.html', BUILT(2 * 1024 * 1024)[name]!);
    let worst = 0, last = performance.now();
    const beat = setInterval(() => { const t = performance.now(); worst = Math.max(worst, t - last); last = t; }, 1);
    const from = performance.now();
    try { await wholePage({ root: mockups, file: false }, file, file, PHONE_MOCKUP_PAGE_MAX).catch((e: unknown) => { if (!(e instanceof MockupTooLarge)) throw e; }); await new Promise(r => setTimeout(r, 5)); } finally { clearInterval(beat); }
    expect(performance.now() - from).toBeLessThan(3000);
    expect(worst).toBeLessThan(500);
  });

  it('lets the daemon work all along', async () => {
    const file = write('long.html', BUILT(6 * 1024 * 1024).links!);
    let turns = 0;
    const beat = setInterval(() => { turns++; }, 1);
    try { await wholePage({ root: mockups, file: false }, file, file, PHONE_MOCKUP_PAGE_MAX); } finally { clearInterval(beat); }
    expect(turns).toBeGreaterThan(10);
  });

  it('has its files read one at a time, and its size counted before any room is made', async () => {
    for (let i = 0; i < 40; i++) truncateSync(write(`big${i}.jpg`, 'x'), 7 * 1024 * 1024);
    const file = write('set.html', `<img srcset="${Array.from({ length: 40 }, (_, i) => `big${i}.jpg ${i + 1}x`).join(', ')}">`);
    const alloc = vi.spyOn(Buffer, 'alloc');
    let asked = 0;
    try { await expect(wholePage({ root: mockups, file: false }, file, file, PHONE_MOCKUP_PAGE_MAX)).rejects.toThrow(MockupTooLarge); asked = alloc.mock.calls.reduce((n, c) => n + c[0], 0); } finally { alloc.mockRestore(); }
    expect(asked).toBeLessThan(PHONE_MOCKUP_PAGE_MAX);
  });
});

describe('the list', () => {
  it('names a page by its title, groups its screenshots, shows a canvas through its export or its screenshots, and gives no path', async () => {
    write('shop.html', '<html><head><title>Panier &amp; paiement</title>'); write('shop.png', 'over'); write('shop-dark.png', 'dark'); write('alone.png', 'x');
    write('flow.dc.html', 'c'); write('flow.html', '<title>Parcours</title>'); write('flow-1.png', 'f1'); write('board.dc.html', 'c'); write('board-1.png', 'b1'); write('lost.dc.html', 'c');
    const p = phone(), items = await p.list();
    expect(items.map(i => [i.name, i.title, i.kind, i.shots?.map(s => s.name)]).sort()).toEqual([
      ['alone.png', 'alone', 'png', undefined], ['board-1.png', 'board-1', 'png', ['board-1.png']], ['flow.html', 'Parcours', 'html', ['flow-1.png']],
      ['shop.html', 'Panier & paiement', 'html', ['shop.png', 'shop-dark.png']]
    ]);
    expect(JSON.stringify(p.got)).not.toContain(dir);
    expect(JSON.stringify(p.got)).not.toContain('docs/');
    expect(await p.fetch(keyOf(items, 'shop.html'), 'thumb')).toMatchObject({ mime: 'image/png', text: 'over' });
    expect(await p.fetch(items.find(i => i.name === 'shop.html')!.shots![1]!.key)).toMatchObject({ mime: 'image/png', text: 'dark' });
    write('plain.html', 'x');
    expect(await p.open(keyOf(await p.list(), 'plain.html'), 'thumb')).toEqual(failed('gone'));
  });

  it('a card\'s evidence carries the digest its question carries, and a missing one opens nothing', async () => {
    const ref = 'docs/mockups/gone.html';
    const p = phone({ items: () => [{ path: ref, name: 'gone.html', kind: 'html', source: 'evidence', seat: 'design@shop', ref, missing: true }] });
    const [item] = await p.list({ card: 'card1' });
    expect(item).toMatchObject({ source: 'evidence', by: 'design@shop', ref: evidenceKey(ref), missing: true });
    expect(JSON.stringify(item)).not.toContain('docs/');
    expect(await p.open(item!.key)).toEqual(failed('gone'));
  });

  it('one file several seats give carries each seat with the digest of its own evidence', async () => {
    const ref = 'docs/mockups/shop.html', path = write('shop.html', '<title>Shop</title>');
    const [item] = await phone({ items: () => [{ path, name: 'shop.html', kind: 'html', source: 'evidence', seat: 'design@shop', ref, givers: [{ seat: 'design@shop', ref }, { seat: 'lead@shop', ref: path }] }] }).list({ card: 'card1' });
    expect(item!.givers).toEqual([{ by: 'design@shop', ref: evidenceKey(ref) }, { by: 'lead@shop', ref: evidenceKey(path) }]);
    expect(JSON.stringify(item)).not.toContain(dir);
  });

  it('a canvas and its export given by two seats carry both', async () => {
    const canvas = write('flow.dc.html', 'c'), page = write('flow.html', '<title>Parcours</title>');
    const [item, ...rest] = await phone({ items: () => [
      { path: canvas, name: 'flow.dc.html', kind: 'canvas', source: 'evidence', seat: 'design@shop', ref: 'a', export: { path: page, name: 'flow.html' } },
      { path: page, name: 'flow.html', kind: 'html', source: 'evidence', seat: 'lead@shop', ref: 'b' }
    ] }).list({ card: 'card1' });
    expect(rest).toEqual([]);
    expect(item!.givers).toEqual([{ by: 'design@shop', ref: evidenceKey('a') }, { by: 'lead@shop', ref: evidenceKey('b') }]);
  });

  it('two seats that name the same relative path are two mockups of one digest, told apart by their seat', async () => {
    const ref = 'docs/mockups/shop.html', one = write('shop.html', '<title>One</title>'), other = join(dir, 'other', 'docs', 'mockups', 'shop.html');
    mkdirSync(join(other, '..'), { recursive: true }); writeFileSync(other, '<title>Two</title>');
    const from = (path: string, seat: string): Mockup => ({ path, name: 'shop.html', kind: 'html', source: 'evidence', seat, ref });
    const items = await phone({ items: () => [from(one, 'design@shop'), from(other, 'front@shop')] }).list({ card: 'card1' });
    expect(items.map(i => [i.title, i.by, i.ref])).toEqual([['One', 'design@shop', evidenceKey(ref)], ['Two', 'front@shop', evidenceKey(ref)]]);
  });

  it('a digest is no plain hash of the path: it cannot be guessed from outside', () => {
    expect(evidenceKey('docs/mockups/a.html')).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(evidenceKey('docs/mockups/a.html')).not.toBe(createHash('sha256').update('docs/mockups/a.html').digest('base64url').slice(0, 22));
  });

  it('a list too long for one message says how many it leaves out', async () => {
    const path = write('a.png', 'x'), name = 'n'.repeat(500);
    const p = phone({ items: () => Array.from({ length: 900 }, (_, i) => ({ path: `${path}${i}`, name: `${i}${name}`, kind: 'png' as const, source: 'project' as const, missing: true as const })) });
    const r = await p.ask({ type: 'mockups.list', of: { session: 'a' } });
    if (r.type !== 'mockups.listing') throw new Error();
    expect(r.more).toBeGreaterThan(0);
    expect(r.items.length + r.more).toBe(900);
    expect(Buffer.byteLength(JSON.stringify(r))).toBeLessThan(PLAIN_MAX);
  });
});

describe('through the gateway', () => {
  it('announces itself, sends a large page in pieces that fit a frame, and forgets the keys with the channel', async () => {
    write('a.html', `<title>A</title>${'é'.repeat(PHONE_MOCKUP_PART_BYTES)}`);
    const g = setup({ deps: { mockups: lists() } });
    const last = async (type: string) => { for (let i = 0; i < 400; i++) { await flush(); const m = g.got('dev1').filter(x => x.type === type).at(-1); if (m) return m as never; } throw new Error(`no ${type}`); };
    g.send('dev1', { type: 'snapshot.request' });
    expect((await last('snapshot') as { daemon: { mockups?: true } }).daemon.mockups).toBe(true);
    g.send('dev1', { type: 'mockups.list', rid: '1', of: { session: 'a' } });
    const { items } = await last('mockups.listing') as { items: PhoneMockup[] };
    g.send('dev1', { type: 'mockup.open', rid: '\u0001'.repeat(64), key: items[0]!.key, as: 'page' });
    expect((await last('mockup.head') as { parts: number }).parts).toBe(3);
    g.send('dev1', { type: 'mockup.part', rid: '\u0001'.repeat(64), n: 0 });
    expect((await last('mockup.data') as { data: string }).data).toHaveLength(PHONE_MOCKUP_PART_BYTES / 3 * 4);
    expect(g.got('dev1').filter(m => m.type === 'error')).toEqual([]);
    g.fm.setOnline('dev1', false); g.fm.setOnline('dev1', true);
    g.send('dev1', { type: 'mockup.open', rid: '2', key: items[0]!.key, as: 'page' });
    expect(await last('mockup.failed')).toMatchObject({ rid: '2', error: 'expired' });
    expect(g.logs.join()).not.toMatch(/a\.html|docs/);
  });

  it('refuses a path where a key goes, and every read on a PC without mockups', async () => {
    const g = setup({ deps: { mockups: lists() } });
    for (const m of [{ type: 'mockup.open', rid: '1', key: '../../etc/passwd.html', as: 'page' }, { type: 'mockup.open', rid: '1', path: '/x.html', key: 'A'.repeat(22), as: 'page' }, { type: 'mockups.list', rid: '1', of: { session: 'a', card: 'b' } }, { type: 'mockup.part', rid: '1', n: -1 }]) g.send('dev1', m);
    await flush();
    expect(g.got('dev1').filter(m => m.type === 'error')).toHaveLength(4);
    const old = setup();
    old.send('dev1', { type: 'mockups.list', rid: '1', of: { session: 'a' } });
    await flush();
    expect(old.got('dev1')).toEqual([{ type: 'error', code: 'invalid', request: 'mockups.list' }]);
  });

  it('a question carries the digest of its evidence', async () => {
    const ask = { id: 'q1', kind: 'decision' as const, alert: false, priority: 'routine' as const, from: { seat: 's', rig: null, role: null }, summary: 's', body: 'b', bodyTruncated: false, detail: null, evidenceRef: 'docs/mockups/a.html', questions: [], createdAt: 'x', updatedAt: 'x' };
    const g = setup({ deps: { openrig: { list: async () => ({ channel: { state: 'ready', person: null, slack: false }, asks: [ask, { ...ask, id: 'q2', evidenceRef: null }] }), answer: async () => { throw new Error(); }, follow() {} } } });
    g.send('dev1', { type: 'openrig.asks' });
    await flush();
    const m = g.got('dev1').find(x => x.type === 'openrig.asks');
    expect(m?.type === 'openrig.asks' && m.asks.map(a => a.evidenceKey)).toEqual([evidenceKey('docs/mockups/a.html'), undefined]);
  });
});
