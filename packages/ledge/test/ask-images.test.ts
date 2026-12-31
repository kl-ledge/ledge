import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { crc32, deflateSync } from 'node:zlib';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askImageName, HumanAskSchema, withoutImagePaths, type HumanAsk } from '@ledge/protocol';
import { citedImages, createAskImages } from '../src/daemon/askImages.js';
import { AttachmentStore } from '../src/daemon/attachments.js';
import { reduceCapture } from '../src/daemon/reduce.js';

/** OpenRig is not driven from native Windows (`findRig`), so no question comes there, and the paths a seat writes are POSIX ones. */
const noRig = process.platform === 'win32';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'ask-images-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const png = (shade: number, w = 40, h = 30): Buffer => { const p = new PNG({ width: w, height: h }); p.data.fill(shade); return PNG.sync.write(p); };
const ask = (body: string, more: Partial<HumanAsk> = {}): HumanAsk => ({
  id: 'q1', kind: 'decision', alert: false, priority: 'routine', from: { seat: 'pilot-lead@dev', rig: 'dev', role: 'pilot.lead' }, summary: 'Maquette', body,
  bodyTruncated: false, detail: null, evidenceRef: null, questions: [], createdAt: '2026-12-30T10:00:00.000Z', updatedAt: '2026-12-30T10:00:00.000Z', ...more
});
function setup() {
  const store = new AttachmentStore(join(dir, 'store')), ready = vi.fn(), reduce = vi.fn(async (raw: Buffer) => reduceCapture(raw));
  const images = createAskImages({ dirsOf: () => [join(dir, 'other'), join(dir, 'repo')], reduce, put: (i, p) => store.put(i, p, 2_000_000), has: id => store.ref(id) !== null, ready, home: join(dir, 'home') });
  /** The ask once its images were read. */
  const settled = async (a: HumanAsk) => { images.withImages(a); await vi.waitFor(() => expect(ready).toHaveBeenCalled(), 5000); return images.withImages(a); };
  return { store, ready, reduce, images, settled };
}
const write = (path: string, data: Buffer) => { mkdirSync(join(path, '..'), { recursive: true }); writeFileSync(path, data); return path; };

describe('the image paths of a text', () => {
  it('are read out of prose, lists and backticks, once each', () => {
    expect(citedImages('Voir /a/b.png, `~/c d/e.jpg`, docs/x-dark.PNG.\n- /a/b.png\n(./f.webp)')).toEqual(['~/c d/e.jpg', '/a/b.png', 'd/e.jpg', 'docs/x-dark.PNG', './f.webp']);
  });
  it('are found in no time, whatever the text', () => {
    const start = performance.now();
    for (const c of ['.', ':', '!', '`', '/', ' ', 'a.png ']) citedImages(`${c.repeat(2_000_000)}x`);
    // The pattern that trimmed the end took 94 s for a tenth of the first one.
    expect(performance.now() - start).toBeLessThan(10_000);
  });
  it('are no URL, share, page nor wildcard', () => {
    for (const t of ['https://x.test/a.png', 'file:///a.png', '//srv/a.png', '\\\\srv\\a.png', '/a/page.html', 'rien']) expect([t, citedImages(t)]).toEqual([t, []]);
  });
});

describe.skipIf(noRig)('an ask that cites images', () => {
  it('is given at once, then with its images, reduced and stored', async () => {
    const big = write(join(dir, 'big.png'), png(90, 1800, 900)), t = setup(), a = ask(`Voici :\n${big}`);
    expect(t.images.withImages(a)).toBe(a);
    const got = await t.settled(a);
    expect(got.images).toMatchObject([{ path: big, width: 1600, preview: true }]);
    expect(HumanAskSchema.parse(got).images).toEqual(got.images);
    expect(await t.store.read(got.images![0]!.id, true)).not.toBeNull();
    expect(t.images.ids()).toEqual([got.images![0]!.id]);
    // Read again at each list, but not reduced again while the file stands.
    await new Promise(r => setTimeout(r, 20));
    expect([t.ready.mock.calls.length, t.reduce.mock.calls.length]).toEqual([1, 1]);
  });

  it('finds a relative path from the seat\'s folders, and one under the home', async () => {
    write(join(dir, 'repo/docs/a.png'), png(10)); write(join(dir, 'home/b.png'), png(20));
    const got = await setup().settled(ask('docs/a.png', { detail: 'et ~/b.png' }));
    expect(got.images!.map(i => i.path)).toEqual(['docs/a.png', '~/b.png']);
  });

  it('shows the same picture once, and at most twelve', async () => {
    const paths = Array.from({ length: 15 }, (_, i) => write(join(dir, `n${i}.png`), png(i * 10)));
    const got = await setup().settled(ask([write(join(dir, 'twin.png'), png(0)), ...paths].join('\n')));
    expect([got.images!.length, got.images!.filter(i => i.path.endsWith('n0.png')).length]).toEqual([12, 0]);
  });

  it('reads only pictures: neither a renamed text, a link to one, a folder nor a pipe', async () => {
    write(join(dir, 'secret'), Buffer.from('token')); write(join(dir, 'fake.png'), Buffer.from('token'));
    symlinkSync(join(dir, 'secret'), join(dir, 'link.png')); mkdirSync(join(dir, 'dir.png')); execFileSync('mkfifo', [join(dir, 'pipe.png')]);
    const real = write(join(dir, 'real.png'), png(50)), t = setup();
    const got = await t.settled(ask(['fake', 'link', 'dir', 'pipe', 'none'].map(n => join(dir, `${n}.png`)).concat(real).join('\n')));
    expect(got.images!.map(i => i.path)).toEqual([real]);
    expect(t.reduce).toHaveBeenCalledTimes(1);
  });

  it('follows a file that changes', async () => {
    const p = write(join(dir, 'a.png'), png(1)), t = setup(), a = ask(p), first = await t.settled(a);
    write(p, png(200, 50, 50));
    t.images.withImages(a);
    await vi.waitFor(() => expect(t.ready).toHaveBeenCalledTimes(2), 5000);
    expect(t.images.withImages(a).images![0]!.id).not.toBe(first.images![0]!.id);
  });
});

it.skipIf(noRig)('an image stays while its question is listed, its file gone or not, and goes a day after', async () => {
  const p = write(join(dir, 'a.png'), png(1)), store = new AttachmentStore(join(dir, 'store')), ready = vi.fn();
  let now = 0;
  const images = createAskImages({ dirsOf: () => [], reduce: async raw => reduceCapture(raw), put: (i, v) => store.put(i, v, 2_000_000), has: id => store.ref(id) !== null, ready, home: dir, now: () => now });
  const a = ask(p);
  images.list([a]);
  await vi.waitFor(() => expect(ready).toHaveBeenCalled(), 5000);
  rmSync(p);
  images.list([a]);
  await new Promise(r => setTimeout(r, 30));
  expect(images.list([a])[0]!.images).toMatchObject([{ path: p }]);
  images.list([]);
  expect(images.ids()).toHaveLength(1);
  now = 24 * 3_600_000;
  images.list([]);
  expect(images.ids()).toEqual([]);
});

it.skipIf(noRig)('a picture that cannot be stored is not reduced again at each list', async () => {
  const p = write(join(dir, 'a.png'), png(1)), reduce = vi.fn(async (raw: Buffer) => reduceCapture(raw));
  let now = 0;
  const images = createAskImages({ dirsOf: () => [], reduce, put: async () => { throw new Error('ENOSPC'); }, has: () => false, ready: () => {}, home: dir, now: () => now });
  const again = async () => { images.list([ask(p)]); await new Promise(r => setTimeout(r, 40)); return reduce.mock.calls.length; };
  expect([await again(), await again()]).toEqual([1, 1]);
  now = 60_000;
  expect(await again()).toBe(2);
});

it('an interlaced PNG that holds more than it announces is refused before it fills the memory', () => {
  const chunk = (type: string, data: Buffer) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(type, 4, 'latin1'); data.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)), 8 + data.length); return b; };
  const file = (inflated: Buffer) => {
    const head = Buffer.alloc(13); head.writeUInt32BE(100, 0); head.writeUInt32BE(100, 4); head.set([8, 6, 0, 0, 1], 8);
    return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', deflateSync(inflated)), chunk('IEND', Buffer.alloc(0))]);
  };
  const bomb = file(Buffer.alloc(450_000_000));
  expect(bomb.length).toBeGreaterThan(400_000);
  expect(() => reduceCapture(bomb)).toThrow('not_image');
  // An honest one is still read: its seven passes hold a line's filter byte each.
  const passes = [[13, 13], [12, 13], [25, 12], [25, 25], [50, 25], [50, 50], [100, 50]].map(([w, h]) => h! * (1 + w! * 4)).reduce((x, y) => x + y);
  expect(reduceCapture(file(Buffer.alloc(passes))).preview).toBeDefined();
});

it.skipIf(noRig)('the text loses the lines that only give a path shown as an image, and keeps the others', async () => {
  const p = write(join(dir, 'a.png'), png(1)), body = `Voici l’écran :\n- \`${p}\`\nLe fichier ${p} est prêt.\n/absent.png`;
  const got = await setup().settled(ask(body));
  expect(withoutImagePaths(body, got.images)).toBe(`Voici l’écran :\nLe fichier ${p} est prêt.\n/absent.png`);
  expect([withoutImagePaths(body, undefined), askImageName(got.images![0]!)]).toEqual([body, 'a.png']);
});
