import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GALLERY_FILES, GALLERY_INDEX_MAX, GALLERY_PREVIEW_MAX, PACK_ZIP_MAX, type GalleryPack } from '@ledge/protocol';
import { writeZip } from '../src/daemon/zip.js';
import { createGallery } from '../src/daemon/gallery.js';
import { listPacks } from '../src/daemon/packs.js';
import type { HttpsGetBytes } from '../src/daemon/usage/net.js';
import { connect } from '../src/client.js';
import { startServer } from '../src/daemon/server.js';
import { Store } from '../src/daemon/store.js';
import type { Tmux } from '../src/tmux.js';

const u32 = (n: number) => Buffer.from([n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255]);
const png = (w = 10, h = 10, pad = 0) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), u32(13), Buffer.from('IHDR'), u32(w), u32(h), Buffer.from([8, 6, 0, 0, 0]), Buffer.alloc(pad, 7)]);
const MANIFEST = { ledgePack: 1, name: 'Port', mascots: { claude: { rest: 'boat.png' } }, license: 'CC-BY-4.0', author: '@mila-r' };
const FILES = 'https://files.test/';
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
/** The robot's .zip of a pack: its files in a folder of its id. */
const packZip = (id = 'port', manifest: object = MANIFEST, more: { name: string; data: Buffer }[] = []) =>
  writeZip([{ name: `${id}/pack.json`, data: Buffer.from(JSON.stringify(manifest)) }, { name: `${id}/boat.png`, data: png() }, ...more]);
const entry = (zip: Buffer, o: Partial<GalleryPack> = {}): GalleryPack => ({
  id: 'port', name: 'Port', author: '@mila-r', themes: ['dark'], images: 1, bytes: zip.length, version: 1, ledgePack: 1,
  zip: 'packs/port/port-1.zip', sha256: sha(zip), previews: { dark: 'packs/port/preview-dark.png' }, license: 'CC-BY-4.0', ...o
});

/** A GitHub that serves `files` by path, and records each read with its limit; a function answers what it returns. */
function fakeGitHub(files: Record<string, Buffer | (() => Awaited<ReturnType<HttpsGetBytes>>)>) {
  const reads: { url: string; limit: number; proxy?: string }[] = [];
  const get: HttpsGetBytes = async (url, env, _ms, limit) => {
    reads.push({ url, limit, ...(env.https_proxy ? { proxy: env.https_proxy } : {}) });
    const f = url.startsWith(FILES) ? files[url.slice(FILES.length)] : undefined;
    if (typeof f === 'function') return f();
    if (!f) return { status: 404, bytes: Buffer.alloc(0) };
    return f.length > limit ? { status: 0, bytes: Buffer.alloc(0), error: 'too large' } : { status: 200, bytes: f };
  };
  return { get, reads };
}
const index = (...packs: unknown[]) => Buffer.from(JSON.stringify({ gallery: 1, packs }));

let home: string;
beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'ledge-gallery-')); });
const packs = () => join(home, 'packs');
const incoming = () => join(home, 'packs-incoming');
const gallery = (gh: ReturnType<typeof fakeGitHub>, env: NodeJS.ProcessEnv = {}) =>
  createGallery({ get: gh.get, env: async () => env, packs, root: incoming(), files: FILES });

describe('createGallery', () => {
  it('reads the index from the gallery, through the user\'s proxy, bounded', async () => {
    const zip = packZip();
    const gh = fakeGitHub({ 'index.json': index(entry(zip)) });
    expect(await gallery(gh, { https_proxy: 'http://proxy:8080' }).index('r')).toEqual({ type: 'packs.gallery.result', rid: 'r', packs: [entry(zip)] });
    expect(gh.reads).toEqual([{ url: `${FILES}index.json`, limit: GALLERY_INDEX_MAX, proxy: 'http://proxy:8080' }]);
  });
  it('reads GitHub itself unless told otherwise', () => {
    expect(GALLERY_FILES).toMatch(/^https:\/\/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/main\/$/);
  });
  it('an empty gallery is an empty list; no answer is unreachable; an answer that is no index is unreadable', async () => {
    expect(await gallery(fakeGitHub({ 'index.json': index() })).index('r')).toMatchObject({ packs: [] });
    expect(await gallery(fakeGitHub({ 'index.json': () => ({ status: 0, bytes: Buffer.alloc(0), error: 'proxy answered 403' }) })).index('r')).toMatchObject({ error: 'unreachable' });
    expect(await gallery(fakeGitHub({ 'index.json': () => ({ status: 502, bytes: Buffer.alloc(0) }) })).index('r')).toMatchObject({ error: 'unreachable' });
    expect(await gallery(fakeGitHub({})).index('r')).toMatchObject({ error: 'unreadable' });
    expect(await gallery(fakeGitHub({ 'index.json': Buffer.from('<html>') })).index('r')).toMatchObject({ error: 'unreadable' });
    expect(await gallery(fakeGitHub({ 'index.json': Buffer.from('{"packs":[]}') })).index('r')).toMatchObject({ error: 'unreadable' });
    expect(await gallery(fakeGitHub({ 'index.json': Buffer.alloc(GALLERY_INDEX_MAX + 1, 32) })).index('r')).toMatchObject({ error: 'unreadable' });
  });
  it('gives a preview, checked to be an image and kept for the next time; a missing one says so', async () => {
    const zip = packZip(), gh = fakeGitHub({ 'index.json': index(entry(zip)), 'packs/port/preview-dark.png': png(400, 250) });
    const g = gallery(gh);
    expect(await g.preview('port', 'dark')).toEqual({ mime: 'image/png', data: png(400, 250).toString('base64') });
    expect(await g.preview('port', 'dark')).toMatchObject({ mime: 'image/png' });
    expect(gh.reads.map(r => r.url)).toEqual([`${FILES}index.json`, `${FILES}packs/port/preview-dark.png`]);
    expect(gh.reads[1]?.limit).toBe(GALLERY_PREVIEW_MAX);
    expect(await g.preview('port', 'light')).toEqual({ reason: 'missing_image' });
    expect(await g.preview('nope', 'dark')).toEqual({ reason: 'missing_image' });
  });
  it('refuses a preview that is not an image, or that does not come', async () => {
    const zip = packZip();
    const gh = fakeGitHub({ 'index.json': index(entry(zip, { previews: { dark: 'packs/port/a.png', light: 'packs/port/b.png' } })), 'packs/port/a.png': Buffer.from('<svg/>') });
    expect(await gallery(gh).preview('port', 'dark')).toEqual({ reason: 'not_image' });
    expect(await gallery(gh).preview('port', 'light')).toEqual({ reason: 'download_failed' });
  });
  it('installs a gallery pack: downloaded within the pack limit, checked, marked as the gallery\'s at its version', async () => {
    const zip = packZip(), gh = fakeGitHub({ 'index.json': index(entry(zip, { version: 3 })), 'packs/port/port-1.zip': zip });
    expect(await gallery(gh).download('d', 'port')).toEqual({ type: 'packs.installed', rid: 'd', id: 'port' });
    expect(gh.reads.find(r => r.url.endsWith('.zip'))?.limit).toBe(PACK_ZIP_MAX);
    expect(await listPacks(packs())).toEqual([{ ok: true, id: 'port', manifest: MANIFEST, from: 'gallery', gallery: 'port', version: 3 }]);
    expect(readdirSync(incoming())).toEqual([]);
  });
  it('refuses a .zip that is not the index\'s, or that did not come down whole, and installs nothing', async () => {
    const zip = packZip(), other = packZip('port', { ...MANIFEST, name: 'Other' });
    for (const served of [other, zip.subarray(0, zip.length - 10)]) {
      const gh = fakeGitHub({ 'index.json': index(entry(zip)), 'packs/port/port-1.zip': served });
      expect(await gallery(gh).download('d', 'port')).toEqual({ type: 'packs.installed', rid: 'd', reason: 'download_failed' });
    }
    expect(await gallery(fakeGitHub({ 'index.json': index(entry(zip)), 'packs/port/port-1.zip': () => ({ status: 0, bytes: Buffer.alloc(0), error: 'timeout' }) })).download('d', 'port')).toMatchObject({ reason: 'download_failed' });
    expect(await gallery(fakeGitHub({ 'index.json': index(entry(zip)) })).download('d', 'gone')).toMatchObject({ reason: 'download_failed' });
    expect(existsSync(packs())).toBe(false);
  });
  it('checks the downloaded pack again as any .zip: one the index vouches for is still refused with its reason', async () => {
    const bad = packZip('port', MANIFEST, [{ name: 'port/lisez-moi.exe', data: Buffer.from('MZ') }]);
    const gh = fakeGitHub({ 'index.json': index(entry(bad)), 'packs/port/port-1.zip': bad });
    expect(await gallery(gh).download('d', 'port')).toEqual({ type: 'packs.installed', rid: 'd', reason: 'extra_file', where: 'lisez-moi.exe' });
    const elsewhere = packZip('quai');
    const gh2 = fakeGitHub({ 'index.json': index(entry(elsewhere)), 'packs/port/port-1.zip': elsewhere });
    expect(await gallery(gh2).download('d', 'port')).toMatchObject({ reason: 'bad_folder', where: 'quai' });
    expect(existsSync(packs())).toBe(false);
    expect(readdirSync(incoming())).toEqual([]);
  });
  it('a newer version replaces the gallery\'s pack; a pack of that name from elsewhere is kept, the gallery\'s goes beside it', async () => {
    const v1 = packZip(), v2 = packZip('port', MANIFEST, [{ name: 'port/sea.png', data: png() }]);
    const g1 = gallery(fakeGitHub({ 'index.json': index(entry(v1)), 'packs/port/port-1.zip': v1 }));
    await g1.download('a', 'port');
    const g2 = gallery(fakeGitHub({ 'index.json': index(entry(v2, { version: 2, zip: 'packs/port/port-2.zip' })), 'packs/port/port-2.zip': v2 }));
    expect(await g2.download('b', 'port')).toEqual({ type: 'packs.installed', rid: 'b', id: 'port' });
    expect(readdirSync(join(packs(), 'port')).sort()).toEqual(['.ledge-pack.json', 'boat.png', 'pack.json', 'sea.png']);
    expect(JSON.parse(readFileSync(join(packs(), 'port', '.ledge-pack.json'), 'utf8'))).toEqual({ from: 'gallery', gallery: 'port', version: 2 });
    // A pack made here, of the same name.
    mkdirSync(join(packs(), 'quai'), { recursive: true });
    writeFileSync(join(packs(), 'quai', 'pack.json'), JSON.stringify({ ledgePack: 1, name: 'Mine' }));
    const quai = packZip('quai');
    const g3 = gallery(fakeGitHub({ 'index.json': index(entry(quai, { id: 'quai', zip: 'packs/quai/quai-1.zip' })), 'packs/quai/quai-1.zip': quai }));
    expect(await g3.download('c', 'quai')).toEqual({ type: 'packs.installed', rid: 'c', id: 'quai-2' });
    expect(JSON.parse(readFileSync(join(packs(), 'quai', 'pack.json'), 'utf8'))).toEqual({ ledgePack: 1, name: 'Mine' });
    expect((await listPacks(packs())).map(p => [p.id, p.ok && p.from, p.ok && p.gallery])).toEqual([['port', 'gallery', 'port'], ['quai', undefined, undefined], ['quai-2', 'gallery', 'quai']]);
    // Its next version replaces the folder that holds it, never the pack made here, never a third folder.
    const quai2 = packZip('quai', MANIFEST, [{ name: 'quai/sea.png', data: png() }]);
    const g4 = gallery(fakeGitHub({ 'index.json': index(entry(quai2, { id: 'quai', version: 2, zip: 'packs/quai/quai-2.zip' })), 'packs/quai/quai-2.zip': quai2 }));
    expect(await g4.download('e', 'quai')).toEqual({ type: 'packs.installed', rid: 'e', id: 'quai-2' });
    expect(readdirSync(packs()).sort()).toEqual(['port', 'quai', 'quai-2']);
    expect(readdirSync(join(packs(), 'quai-2')).sort()).toEqual(['.ledge-pack.json', 'boat.png', 'pack.json', 'sea.png']);
    expect(await listPacks(packs())).toContainEqual({ ok: true, id: 'quai-2', manifest: MANIFEST, from: 'gallery', gallery: 'quai', version: 2 });
    expect(JSON.parse(readFileSync(join(packs(), 'quai', 'pack.json'), 'utf8'))).toEqual({ ledgePack: 1, name: 'Mine' });
  });
  it('shows a new version\'s preview, not the last version\'s kept under the same name', async () => {
    const zip = packZip();
    let index1 = index(entry(zip)), picture = png(400, 250);
    const g = gallery(fakeGitHub({ 'index.json': () => ({ status: 200, bytes: index1 }), 'packs/port/preview-dark.png': () => ({ status: 200, bytes: picture }) }));
    await g.index('r');
    expect(await g.preview('port', 'dark')).toMatchObject({ data: png(400, 250).toString('base64') });
    index1 = index(entry(zip, { version: 2 })); picture = png(500, 300);
    await g.index('r');
    expect(await g.preview('port', 'dark')).toMatchObject({ data: png(500, 300).toString('base64') });
  });
  it('two clicks on the same pack install it once after the other, never racing for its folder', async () => {
    const zip = packZip(), g = gallery(fakeGitHub({ 'index.json': index(entry(zip)), 'packs/port/port-1.zip': zip }));
    const [a, b] = await Promise.all([g.download('a', 'port'), g.download('b', 'port')]);
    expect([a.id, b.id]).toEqual(['port', 'port']);
    expect(readdirSync(packs())).toEqual(['port']);
  });
});

describe('through the daemon', () => {
  const tmux = { async hasSession() { return false; }, async listSessions() { return []; }, async capture() { return ''; }, async setOption() {}, attachArgs: (n: string) => ['attach', n] } as unknown as Tmux;
  let srv: Awaited<ReturnType<typeof startServer>>;
  const zip = packZip();
  const gh = fakeGitHub({ 'index.json': index(entry(zip)), 'packs/port/port-1.zip': zip, 'packs/port/preview-dark.png': png(400, 250) });
  beforeEach(async () => {
    process.env.LEDGE_HOME = home;
    srv = await startServer({ store: new Store(), tmux, port: 0, agentEnv: async () => ({ https_proxy: 'http://proxy:3128' }), gallery: { get: gh.get, files: FILES }, daemon: { version: '9.9.9', install: 'npm', systemd: false } });
  });
  afterEach(async () => { await srv.close(); });

  it('offers the gallery, reads it with the user\'s environment, gives a preview, installs a pack and lists it as the gallery\'s', async () => {
    const c = await connect({ port: srv.port });
    expect((await c.next('snapshot')).daemon).toMatchObject({ packs: true, packsFile: true, packsGallery: true });
    c.send({ type: 'packs.gallery', rid: 'g' });
    expect(await c.next('packs.gallery.result')).toEqual({ type: 'packs.gallery.result', rid: 'g', packs: [entry(zip)] });
    expect(gh.reads.at(-1)?.proxy).toBe('http://proxy:3128');
    c.send({ type: 'packs.preview', rid: 'p', pack: 'port', theme: 'dark' });
    expect(await c.next('packs.image.result')).toEqual({ type: 'packs.image.result', rid: 'p', mime: 'image/png', data: png(400, 250).toString('base64') });
    c.send({ type: 'packs.download', rid: 'd', pack: 'port' });
    expect(await c.next('packs.installed')).toEqual({ type: 'packs.installed', rid: 'd', id: 'port' });
    c.send({ type: 'packs.list', rid: 'l' });
    expect((await c.next('packs.listed')).packs).toEqual([{ ok: true, id: 'port', manifest: MANIFEST, from: 'gallery', gallery: 'port', version: 1 }]);
    await c.close();
  });
});
