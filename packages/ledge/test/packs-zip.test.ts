import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateRawSync } from 'node:zlib';
import { randomBytes } from 'node:crypto';
import { PACK_IMAGE_MAX, PACK_TOTAL_MAX, PACK_ZIP_MAX, PACK_ZIP_PART } from '@ledge/protocol';
import { readZipEntries, readZipEntry, writeZip, ZipError } from '../src/daemon/zip.js';
import { listPacks, packIdFrom, unpackZip } from '../src/daemon/packs.js';
import { createPackUploads } from '../src/daemon/packUploads.js';
import { downloadsDir, rememberedDownloads, type DownloadsDeps } from '../src/daemon/downloads.js';
import { connect } from '../src/client.js';
import { startServer } from '../src/daemon/server.js';
import { Store } from '../src/daemon/store.js';
import type { Tmux } from '../src/tmux.js';

const u32 = (n: number) => Buffer.from([n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255]);
const png = (w = 10, h = 10, pad = 0) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), u32(13), Buffer.from('IHDR'), u32(w), u32(h), Buffer.from([8, 6, 0, 0, 0]), Buffer.alloc(pad, 7)]);
const MANIFEST = { ledgePack: 1, name: 'Port', mascots: { claude: { rest: 'boat.png' } } };
const LIMITS = { entries: 200, comment: 1024 };

/** One entry of a hand-made .zip, and every way it can lie. */
interface Raw {
  name: string; data?: Buffer; method?: number; flags?: number; madeBy?: number; mode?: number;
  /** What the central directory announces, in place of the truth. */ crc?: number; size?: number; compressed?: number;
  /** What the local header says, in place of the central directory's. */ localName?: string; localSize?: number; localMethod?: number;
  extra?: Buffer; descriptor?: boolean;
}
/** A .zip made by hand, byte by byte, so that each refusal is tested on exactly the lie it refuses. */
function rawZip(entries: Raw[], o: { comment?: Buffer; locator?: boolean; total?: number } = {}): Buffer {
  const locals: Buffer[] = [], centrals: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const data = e.data ?? Buffer.alloc(0);
    const method = e.method ?? 0;
    const body = method === 8 ? deflateRawSync(data) : data;
    const crc = e.crc ?? crc32(data), size = e.size ?? data.length, compressed = e.compressed ?? body.length;
    const name = Buffer.from(e.name, 'utf8'), localName = Buffer.from(e.localName ?? e.name, 'utf8');
    const extra = e.extra ?? Buffer.alloc(0);
    const flags = (e.flags ?? 0) | (e.descriptor ? 8 : 0);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(flags, 6); local.writeUInt16LE(e.localMethod ?? method, 8);
    if (!e.descriptor) { local.writeUInt32LE(crc, 14); local.writeUInt32LE(compressed, 18); local.writeUInt32LE(e.localSize ?? size, 22); }
    local.writeUInt16LE(localName.length, 26); local.writeUInt16LE(extra.length, 28);
    const descriptor = e.descriptor ? Buffer.concat([u32le(0x08074b50), u32le(crc), u32le(compressed), u32le(size)]) : Buffer.alloc(0);
    const start = offset;
    locals.push(local, localName, extra, body, descriptor);
    offset += local.length + localName.length + extra.length + body.length + descriptor.length;
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(e.madeBy ?? (3 << 8) | 20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(method, 10); central.writeUInt32LE(crc, 16); central.writeUInt32LE(compressed, 20); central.writeUInt32LE(size, 24);
    central.writeUInt16LE(name.length, 28); central.writeUInt16LE(extra.length, 30);
    central.writeUInt32LE(((e.mode ?? (e.name.endsWith('/') ? 0o040755 : 0o100644)) << 16) >>> 0, 38); central.writeUInt32LE(start, 42);
    centrals.push(central, name, extra);
  }
  const cd = Buffer.concat(centrals);
  const comment = o.comment ?? Buffer.alloc(0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(o.total ?? entries.length, 8); end.writeUInt16LE(o.total ?? entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16); end.writeUInt16LE(comment.length, 20);
  const locator = o.locator ? Buffer.concat([u32le(0x07064b50), Buffer.alloc(16)]) : Buffer.alloc(0);
  return Buffer.concat([...locals, cd, locator, end, comment]);
}
/** Two entries, the second one's local record sitting inside the first one's data: how a small .zip unfolds into a huge one. */
function overlapping(): Buffer {
  const inner = rawZip([{ name: 'b.png', data: png() }]);
  const record = inner.subarray(0, 30 + 'b.png'.length + png().length);
  const outer = rawZip([{ name: 'a.png', data: record }]);
  const aRecord = outer.subarray(0, 30 + 'a.png'.length + record.length);
  const central = (name: string, data: Buffer, at: number) => {
    const c = Buffer.alloc(46); const n = Buffer.from(name);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt32LE(crc32(data), 16);
    c.writeUInt32LE(data.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    return Buffer.concat([c, n]);
  };
  const cd = Buffer.concat([central('a.png', record, 0), central('b.png', png(), 30 + 'a.png'.length)]);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(2, 8); end.writeUInt16LE(2, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(aRecord.length, 16);
  return Buffer.concat([aRecord, cd, end]);
}
function u32le(n: number): Buffer { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; }
const refused = (zip: Buffer) => expect(() => readZipEntries(zip, LIMITS)).toThrow(ZipError);
const good = (more: Raw[] = []): Raw[] => [{ name: 'port/pack.json', data: Buffer.from(JSON.stringify(MANIFEST)), method: 8 }, { name: 'port/boat.png', data: png() }, ...more];

let home: string;
beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'ledge-packzip-')); });

describe('zip, the narrow format', () => {
  it('reads back what it writes, stored or deflated', () => {
    const files = [{ name: 'port/pack.json', data: Buffer.from(JSON.stringify(MANIFEST)) }, { name: 'port/boat.png', data: png(10, 10, 5000) }, { name: 'port/sea.png', data: Buffer.concat([png(), randomBytes(200)]) }];
    const zip = writeZip(files);
    const entries = readZipEntries(zip, LIMITS);
    expect(entries.map(e => [e.name, e.method])).toEqual([['port/pack.json', 8], ['port/boat.png', 8], ['port/sea.png', 0]]);
    expect(entries.map(e => readZipEntry(zip, e))).toEqual(files.map(f => f.data));
  });
  it('reads a hand-made .zip with a folder entry and sizes after the data', () => {
    const entries = readZipEntries(rawZip([{ name: 'port/' }, ...good().map(e => ({ ...e, descriptor: true }))]), LIMITS);
    expect(entries.map(e => [e.name, e.dir])).toEqual([['port/', true], ['port/pack.json', false], ['port/boat.png', false]]);
  });
  it('refuses a name that leaves its folder (zip-slip), on Linux or on Windows', () => {
    for (const name of ['../boat.png', 'port/../../boat.png', '/etc/boat.png', 'port\\..\\boat.png', 'C:boat.png', 'port//boat.png', './boat.png', 'a\0.png'])
      expect(() => readZipEntries(rawZip(good([{ name, data: png() }])), LIMITS), name).toThrow(ZipError);
  });
  it('refuses a symbolic link, a device or a pipe', () => {
    for (const mode of [0o120777, 0o020644, 0o010644]) refused(rawZip(good([{ name: 'port/sea.png', data: Buffer.from('/etc/passwd'), mode }])));
  });
  it('refuses ZIP64 in each place it can hide', () => {
    refused(rawZip(good([{ name: 'port/sea.png', data: png(), size: 0xffffffff, compressed: 0xffffffff }])));
    refused(rawZip(good([{ name: 'port/sea.png', data: png(), extra: Buffer.from([1, 0, 0, 0]) }])));
    refused(rawZip(good(), { locator: true }));
    refused(rawZip(good(), { total: 0xffff }));
  });
  it('refuses an encrypted entry and an unknown method', () => {
    refused(rawZip(good([{ name: 'port/sea.png', data: png(), flags: 1 }])));
    refused(rawZip(good([{ name: 'port/sea.png', data: png(), flags: 1 << 6 }])));
    refused(rawZip(good([{ name: 'port/sea.png', data: png(), method: 12 }])));
  });
  it('refuses a local header that lies about its name, size or method', () => {
    refused(rawZip(good([{ name: 'port/sea.png', data: png(), localName: 'port/see.png' }])));
    refused(rawZip(good([{ name: 'port/sea.png', data: png(), localSize: 1 }])));
    refused(rawZip(good([{ name: 'port/sea.png', data: png(), localMethod: 8 }])));
  });
  it('refuses the same name twice, overlapping entries, and a central directory that miscounts', () => {
    refused(rawZip(good([{ name: 'port/boat.png', data: png() }])));
    refused(overlapping());
    refused(rawZip(good(), { total: 3 }));
  });
  it('refuses too many entries and too long a comment', () => {
    expect(() => readZipEntries(rawZip(good()), { entries: 1, comment: 1024 })).toThrow(ZipError);
    refused(rawZip(good(), { comment: Buffer.alloc(2000, 32) }));
    expect(readZipEntries(rawZip(good(), { comment: Buffer.from('ok') }), LIMITS)).toHaveLength(2);
  });
  it('inflates no further than the announced size (a bomb), and checks the CRC', () => {
    const zeros = Buffer.alloc(5_000_000);
    const bomb = rawZip([{ name: 'bomb.png', data: zeros, method: 8, size: 100 }]);
    const [entry] = readZipEntries(bomb, LIMITS);
    expect(() => readZipEntry(bomb, entry!)).toThrow(ZipError);
    const lying = rawZip([{ name: 'boat.png', data: png(), crc: 1234 }]);
    expect(() => readZipEntry(lying, readZipEntries(lying, LIMITS)[0]!)).toThrow(ZipError);
  });
  it('refuses what is not a .zip at all', () => {
    for (const bytes of [Buffer.alloc(0), Buffer.from('MZ\x90\x00 not a zip'), png()]) refused(bytes);
  });
});

describe('unpackZip', () => {
  const into = () => mkdtempSync(join(home, 'into-'));
  it('unpacks a pack in its folder and checks it as a folder', async () => {
    const dir = into();
    const got = await unpackZip(rawZip(good()), dir, 'whatever.zip');
    expect(got).toMatchObject({ id: 'port', problems: [], manifest: MANIFEST, images: 1, bytes: png().length });
    expect(readdirSync(join(dir, 'port')).sort()).toEqual(['boat.png', 'pack.json']);
  });
  it('takes its folder from the .zip\'s name when its files stand at its root', async () => {
    const got = await unpackZip(rawZip([{ name: 'pack.json', data: Buffer.from(JSON.stringify(MANIFEST)) }, { name: 'boat.png', data: png() }]), into(), 'Lapins & Cochons d’Inde.zip');
    expect(got).toMatchObject({ id: 'lapins-cochons-d-inde', problems: [] });
    expect(packIdFrom('Évasion.zip')).toBe('evasion');
    expect(packIdFrom('***.zip')).toBeUndefined();
  });
  it('tells every refusal at once: a file in excess, a folder inside, a text named as an image, an image missing', async () => {
    const manifest = { ...MANIFEST, mascots: { claude: { rest: 'boat.png' }, codex: { rest: 'gone.png' } } };
    const got = await unpackZip(rawZip([
      { name: 'port/pack.json', data: Buffer.from(JSON.stringify(manifest)) }, { name: 'port/boat.png', data: Buffer.from('<svg onload="x"/>') },
      { name: 'port/lisez-moi.exe', data: Buffer.from('MZ') }, { name: 'port/sub/', }, { name: 'port/sub/a.png', data: png() }
    ]), into(), 'p.zip');
    expect(got.problems).toEqual(expect.arrayContaining([
      { reason: 'extra_file', where: 'lisez-moi.exe' }, { reason: 'extra_file', where: 'port/sub/' }, { reason: 'extra_file', where: 'sub/a.png' },
      { reason: 'not_image', where: 'boat.png' }, { reason: 'missing_image', where: 'gone.png' }
    ]));
  });
  it('refuses a bomb by its announced sizes, without inflating or writing anything', async () => {
    const dir = into();
    const image = await unpackZip(rawZip(good([{ name: 'port/sea.png', data: png(), method: 8, size: PACK_IMAGE_MAX + 1 }])), dir, 'p.zip');
    expect(image.problems).toContainEqual({ reason: 'image_too_large', where: 'sea.png' });
    const many = Array.from({ length: 8 }, (_, i) => ({ name: `port/${i}.png`, data: png(), method: 8, size: PACK_IMAGE_MAX - 1 }));
    const total = await unpackZip(rawZip(good(many)), dir, 'p.zip');
    expect(total.problems).toContainEqual({ reason: 'pack_too_large' });
    expect(8 * (PACK_IMAGE_MAX - 1)).toBeGreaterThan(PACK_TOTAL_MAX);
    expect(readdirSync(dir)).toEqual(['port']);
    expect(readdirSync(join(dir, 'port')).sort()).toEqual(['boat.png', 'pack.json']);
  });
  it('says not_zip for a .zip outside the format, and for an entry that does not inflate to its size', async () => {
    expect((await unpackZip(rawZip(good([{ name: '../evil.png', data: png() }])), into(), 'p.zip')).problems).toEqual([{ reason: 'not_zip' }]);
    expect((await unpackZip(rawZip(good([{ name: 'port/sea.png', data: Buffer.alloc(50_000), method: 8, size: 100 }])), into(), 'p.zip')).problems).toEqual([{ reason: 'not_zip' }]);
    expect((await unpackZip(Buffer.from('hello'), into(), 'p.zip')).problems).toEqual([{ reason: 'not_zip' }]);
  });
  it('wants a pack.json', async () => {
    expect((await unpackZip(rawZip([{ name: 'port/boat.png', data: png() }]), into(), 'p.zip')).problems).toContainEqual({ reason: 'no_manifest' });
  });
});

describe('createPackUploads', () => {
  const b64 = (b: Buffer) => b.toString('base64');
  it('drops an upload whose part comes out of order, or that grows past the limit', async () => {
    const uploads = createPackUploads({ root: join(home, 'incoming'), packs: () => join(home, 'packs') });
    const owner = {};
    expect(await uploads.part(owner, { rid: 'a', upload: 'u', part: 1, data: 'AA==' })).toMatchObject({ reason: 'not_zip' });
    expect(await uploads.part(owner, { rid: 'b', upload: 'u', part: 0, data: 'AA==' })).not.toHaveProperty('reason');
    expect(await uploads.part(owner, { rid: 'c', upload: 'u', part: 2, data: 'AA==' })).toMatchObject({ reason: 'not_zip' });
    const big = b64(Buffer.alloc(PACK_ZIP_PART));
    const parts = Math.floor(PACK_ZIP_MAX / PACK_ZIP_PART) + 1;
    const answers = [];
    for (let part = 0; part < parts; part++) answers.push(await uploads.part(owner, { rid: 'd', upload: 'v', part, data: big }));
    expect(answers.at(-1)).toMatchObject({ reason: 'not_zip' });
    expect(answers.slice(0, -1).every(a => !a.reason)).toBe(true);
  });
  it('removes a forgotten upload\'s files after its idle time', async () => {
    const root = join(home, 'incoming');
    const uploads = createPackUploads({ root, packs: () => join(home, 'packs'), idleMs: 50 });
    const owner = {};
    await uploads.part(owner, { rid: 'a', upload: 'u', part: 0, data: b64(rawZip(good())) });
    expect(await uploads.inspect(owner, { rid: 'b', upload: 'u' })).toMatchObject({ problems: [], id: 'port', same: 'none' });
    expect(readdirSync(root)).toHaveLength(1);
    await new Promise(r => setTimeout(r, 200));
    expect(readdirSync(root)).toHaveLength(0);
    expect(await uploads.install(owner, { rid: 'c', upload: 'u' })).toMatchObject({ reason: 'not_zip' });
  });
});

describe('downloadsDir', () => {
  const deps = (o: Partial<DownloadsDeps> & { answers?: Record<string, string | Error> }): DownloadsDeps & { calls: string[] } => {
    const calls: string[] = [];
    return {
      platform: 'linux', env: {}, home: '/home/vous', readFile: async () => { throw new Error('none'); }, ...o, calls,
      run: async (file, args) => {
        calls.push([file, ...args].join(' '));
        const key = Object.keys(o.answers ?? {}).find(k => file.endsWith(k));
        const a = key === undefined ? new Error(`no ${file}`) : o.answers![key]!;
        if (a instanceof Error) throw a;
        return a;
      }
    };
  };
  it('in WSL, takes the Windows Downloads known folder and translates it', async () => {
    const d = deps({ env: { WSL_DISTRO_NAME: 'Ubuntu' }, answers: { 'powershell.exe': '\uFEFFD:\\Données\\Téléchargements\r\n', wslpath: '/mnt/d/Données/Téléchargements\n' } });
    expect(await downloadsDir(d)).toBe('/mnt/d/Données/Téléchargements');
    expect(d.calls.at(-1)).toBe('wslpath -u D:\\Données\\Téléchargements');
  });
  it('in WSL started by systemd (no WSL variables), knows it from the kernel, and falls back on the profile folder', async () => {
    const d = deps({ readFile: async p => (p === '/proc/sys/kernel/osrelease' ? '6.6.87.2-microsoft-standard-WSL2\n' : Promise.reject(new Error('none'))), answers: { 'powershell.exe': new Error('COM failed'), 'cmd.exe': 'C:\\Users\\vous\r\n', wslpath: '/mnt/c/Users/vous/Downloads\n' } });
    expect(await downloadsDir(d)).toBe('/mnt/c/Users/vous/Downloads');
    expect(d.calls.at(-1)).toBe('wslpath -u C:\\Users\\vous\\Downloads');
  });
  it('on Windows, takes the known folder as it is, or the home\'s Downloads', async () => {
    expect(await downloadsDir(deps({ platform: 'win32', env: { SystemRoot: 'C:\\Windows' }, home: 'C:\\Users\\vous', answers: { 'powershell.exe': 'E:\\DL\r\n' } }))).toBe('E:\\DL');
    expect(await downloadsDir(deps({ platform: 'win32', env: {}, home: 'C:\\Users\\vous', answers: {} }))).toBe('C:\\Users\\vous\\Downloads');
  });
  it('stays within the 10 s a front waits, even when every Windows step times out', async () => {
    const timeouts: number[] = [];
    const d = deps({ env: { WSL_DISTRO_NAME: 'Ubuntu' }, answers: { 'powershell.exe': new Error('timeout'), 'cmd.exe': 'C:\\Users\\vous\r\n', wslpath: '/mnt/c/Users/vous/Downloads\n' } });
    const run = d.run;
    d.run = (file, args, o) => { timeouts.push(o.timeout); return run(file, args, o); };
    await downloadsDir(d);
    expect(timeouts).toHaveLength(3);
    expect(timeouts.reduce((a, b) => a + b, 0)).toBeLessThan(10_000);
  });
  it('is asked once, not at every export; a failure is asked again', async () => {
    let calls = 0;
    const fail = rememberedDownloads(async () => { calls++; throw new Error('no Windows'); });
    await expect(fail()).rejects.toThrow(); await expect(fail()).rejects.toThrow();
    expect(calls).toBe(2);
    const ok = rememberedDownloads(async () => { calls++; return '/dl'; });
    expect([await ok(), await ok(), await ok()]).toEqual(['/dl', '/dl', '/dl']);
    expect(calls).toBe(3);
  });
  it('on Linux, follows XDG_DOWNLOAD_DIR, then user-dirs.dirs, then ~/Downloads', async () => {
    expect(await downloadsDir(deps({ env: { XDG_DOWNLOAD_DIR: '/data/dl' } }))).toBe('/data/dl');
    expect(await downloadsDir(deps({ readFile: async p => (p.endsWith('user-dirs.dirs') ? 'XDG_DESKTOP_DIR="$HOME/Bureau"\nXDG_DOWNLOAD_DIR="$HOME/Téléchargements"\n' : Promise.reject(new Error('none'))) }))).toBe('/home/vous/Téléchargements');
    expect(await downloadsDir(deps({}))).toBe('/home/vous/Downloads');
    expect(await downloadsDir(deps({ platform: 'darwin' }))).toBe('/home/vous/Downloads');
  });
});

describe('through the daemon', () => {
  const tmux = { async hasSession() { return false; }, async listSessions() { return []; }, async capture() { return ''; }, async setOption() {}, attachArgs: (n: string) => ['attach', n] } as unknown as Tmux;
  let srv: Awaited<ReturnType<typeof startServer>>;
  let downloads: string;
  const packs = () => join(home, 'packs');
  const incoming = () => join(home, 'packs-incoming');
  beforeEach(async () => {
    process.env.LEDGE_HOME = home;
    downloads = join(home, 'Downloads');
    srv = await startServer({ store: new Store(), tmux, port: 0, agentEnv: async () => ({ ...process.env }), downloads: async () => downloads, daemon: { version: '9.9.9', install: 'npm', systemd: false } });
  });
  afterEach(async () => { await srv.close(); });
  type Client = Awaited<ReturnType<typeof connect>>;
  /** Sends `zip` in parts of `part` bytes, then asks for its inspection. */
  async function send(c: Client, zip: Buffer, upload = 'u1', file = 'port.zip', part = PACK_ZIP_PART) {
    for (let i = 0; i * part < zip.length; i++) {
      c.send({ type: 'packs.upload', rid: `p${i}`, upload, part: i, data: zip.subarray(i * part, (i + 1) * part).toString('base64') });
      expect(await c.next('packs.uploaded')).toEqual({ type: 'packs.uploaded', rid: `p${i}`, upload, part: i });
    }
    c.send({ type: 'packs.inspect', rid: 'i', upload, file });
    return c.next('packs.inspected');
  }
  const installed = (id: string) => (existsSync(join(packs(), id)) ? readdirSync(join(packs(), id)).sort() : null);

  it('offers it in the snapshot, and receives a .zip in parts: inspected, its image read, installed, marked as received', async () => {
    const c = await connect({ port: srv.port });
    expect((await c.next('snapshot')).daemon).toMatchObject({ packs: true, packsFile: true });
    const zip = rawZip(good([{ name: 'port/sea.png', data: png(10, 10, 3000) }]));
    expect(await send(c, zip, 'u1', 'port.zip', 1000)).toMatchObject({ upload: 'u1', problems: [], id: 'port', manifest: MANIFEST, images: 2, same: 'none' });
    c.send({ type: 'packs.image', rid: 'g', pack: 'port', file: 'boat.png', upload: 'u1' });
    expect(await c.next('packs.image.result')).toEqual({ type: 'packs.image.result', rid: 'g', mime: 'image/png', data: png().toString('base64') });
    expect(installed('port')).toBeNull();
    c.send({ type: 'packs.install', rid: 'n', upload: 'u1' });
    expect(await c.next('packs.installed')).toEqual({ type: 'packs.installed', rid: 'n', id: 'port' });
    expect(installed('port')).toEqual(['.ledge-pack.json', 'boat.png', 'pack.json', 'sea.png']);
    c.send({ type: 'packs.list', rid: 'l' });
    expect((await c.next('packs.listed')).packs).toEqual([{ ok: true, id: 'port', manifest: MANIFEST, from: 'zip' }]);
    expect(readdirSync(incoming())).toEqual([]);
    await c.close();
  });
  it('the same name: identical says so, different offers the next free id, then keeps both or replaces', async () => {
    const c = await connect({ port: srv.port }); await c.next('snapshot');
    await send(c, rawZip(good()));
    c.send({ type: 'packs.install', rid: 'n', upload: 'u1' }); await c.next('packs.installed');
    expect(await send(c, rawZip(good()), 'u2')).toMatchObject({ problems: [], same: 'identical', keep: 'port-2' });
    const other = good([{ name: 'port/sea.png', data: png() }]);
    expect(await send(c, rawZip(other), 'u3')).toMatchObject({ same: 'different', keep: 'port-2' });
    c.send({ type: 'packs.install', rid: 'x', upload: 'u3' });
    expect(await c.next('packs.installed')).toMatchObject({ reason: 'bad_folder', where: 'port' });
    await send(c, rawZip(other), 'u4');
    c.send({ type: 'packs.install', rid: 'k', upload: 'u4', as: 'keep' });
    expect(await c.next('packs.installed')).toEqual({ type: 'packs.installed', rid: 'k', id: 'port-2' });
    await send(c, rawZip(other), 'u5');
    c.send({ type: 'packs.install', rid: 'r', upload: 'u5', as: 'replace' });
    expect(await c.next('packs.installed')).toEqual({ type: 'packs.installed', rid: 'r', id: 'port' });
    expect(installed('port')).toEqual(['.ledge-pack.json', 'boat.png', 'pack.json', 'sea.png']);
    expect(readdirSync(packs()).sort()).toEqual(['port', 'port-2']);
    await c.close();
  });
  it('a hostile .zip is refused with a reason, leaves nothing behind, and the daemon goes on answering', async () => {
    const c = await connect({ port: srv.port }); await c.next('snapshot');
    for (const [zip, reason] of [
      [rawZip(good([{ name: '../../evil.png', data: png() }])), 'not_zip'],
      [rawZip(good([{ name: 'port/sea.png', data: Buffer.from('/etc/passwd'), mode: 0o120777 }])), 'not_zip'],
      [rawZip(good([{ name: 'port/sea.png', data: Buffer.alloc(3_000_000), method: 8, size: 1000 }])), 'not_zip'],
      [rawZip(good([{ name: 'port/sea.png', data: png(), method: 8, size: PACK_IMAGE_MAX + 1 }])), 'image_too_large'],
      [rawZip(good([{ name: 'port/run.sh', data: Buffer.from('rm -rf ~') }])), 'extra_file']
    ] as const) {
      const got = await send(c, zip);
      expect(got.problems.map(p => p.reason), reason).toContain(reason);
      expect(readdirSync(incoming()), reason).toEqual([]);
      c.send({ type: 'packs.install', rid: 'n', upload: 'u1' });
      expect(await c.next('packs.installed'), reason).toMatchObject({ reason: 'not_zip' });
    }
    expect(existsSync(join(home, 'evil.png'))).toBe(false);
    c.send({ type: 'packs.list', rid: 'l' });
    expect((await c.next('packs.listed')).packs).toEqual([]);
    await c.close();
  });
  it('drops a front\'s upload when it goes away, and a new upload replaces the one before', async () => {
    const c = await connect({ port: srv.port }); await c.next('snapshot');
    await send(c, rawZip(good()), 'u1');
    expect(readdirSync(incoming())).toHaveLength(1);
    c.send({ type: 'packs.upload', rid: 'p', upload: 'u2', part: 0, data: 'AA==' }); await c.next('packs.uploaded');
    expect(readdirSync(incoming())).toHaveLength(0);
    c.send({ type: 'packs.image', rid: 'g', pack: 'port', file: 'boat.png', upload: 'u1' });
    expect(await c.next('packs.image.result')).toMatchObject({ reason: 'missing_image' });
    await send(c, rawZip(good()), 'u3');
    expect(readdirSync(incoming())).toHaveLength(1);
    await c.close();
    for (let i = 0; i < 50 && readdirSync(incoming()).length; i++) await new Promise(r => setTimeout(r, 20));
    expect(readdirSync(incoming())).toHaveLength(0);
  });
  it('exports a pack as <id>.zip in Downloads, then <id>-2.zip, which installs back; a broken pack says why', async () => {
    mkdirSync(join(packs(), 'port'), { recursive: true });
    writeFileSync(join(packs(), 'port', 'pack.json'), JSON.stringify(MANIFEST)); writeFileSync(join(packs(), 'port', 'boat.png'), png());
    writeFileSync(join(packs(), 'port', 'notes.txt'), 'mine'); writeFileSync(join(packs(), 'port', '.ledge-pack.json'), '{"from":"zip"}');
    mkdirSync(join(packs(), 'broken')); writeFileSync(join(packs(), 'broken', 'pack.json'), '{');
    const c = await connect({ port: srv.port }); await c.next('snapshot');
    c.send({ type: 'packs.export', rid: 'e', pack: 'port' });
    expect(await c.next('packs.exported')).toEqual({ type: 'packs.exported', rid: 'e', file: 'port.zip', path: join(downloads, 'port.zip') });
    c.send({ type: 'packs.export', rid: 'f', pack: 'port' });
    expect(await c.next('packs.exported')).toMatchObject({ file: 'port-2.zip' });
    const zip = readFileSync(join(downloads, 'port.zip'));
    expect(readZipEntries(zip, LIMITS).map(e => e.name)).toEqual(['port/pack.json', 'port/boat.png']);
    expect(await send(c, zip)).toMatchObject({ problems: [], id: 'port', same: 'different' });
    c.send({ type: 'packs.export', rid: 'b', pack: 'broken' });
    expect(await c.next('packs.exported')).toEqual({ type: 'packs.exported', rid: 'b', reason: 'bad_manifest' });
    await c.close();
  });
  it('removes a pack\'s folder, only the link of a linked pack, and says so for one that is not there', async () => {
    mkdirSync(join(packs(), 'port'), { recursive: true }); writeFileSync(join(packs(), 'port', 'pack.json'), JSON.stringify(MANIFEST));
    const elsewhere = join(home, 'elsewhere'); mkdirSync(elsewhere); writeFileSync(join(elsewhere, 'pack.json'), JSON.stringify(MANIFEST));
    symlinkSync(elsewhere, join(packs(), 'linked'));
    const c = await connect({ port: srv.port }); await c.next('snapshot');
    c.send({ type: 'packs.remove', rid: 'a', pack: 'port' });
    expect(await c.next('packs.removed')).toEqual({ type: 'packs.removed', rid: 'a', pack: 'port' });
    c.send({ type: 'packs.remove', rid: 'b', pack: 'linked' });
    expect(await c.next('packs.removed')).toEqual({ type: 'packs.removed', rid: 'b', pack: 'linked' });
    c.send({ type: 'packs.remove', rid: 'c', pack: 'gone' });
    expect(await c.next('packs.removed')).toEqual({ type: 'packs.removed', rid: 'c', pack: 'gone', reason: 'bad_folder' });
    expect(readdirSync(packs())).toEqual([]);
    expect(readdirSync(elsewhere)).toEqual(['pack.json']);
    expect(await listPacks(packs())).toEqual([]);
    await c.close();
  });
});
