import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readZipEntries, readZipEntry } from '../src/daemon/zip.js';
import { connect } from '../src/client.js';
import { startServer } from '../src/daemon/server.js';
import { Store } from '../src/daemon/store.js';
import type { Tmux } from '../src/tmux.js';

/** Étape 3 « Partage » of docs/mockups/ledge-packs-share.md: `packs.share` checks a pack and writes the .zip sent to the gallery. */
const u32 = (n: number) => Buffer.from([n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255]);
const png = (w = 10, h = 10) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), u32(13), Buffer.from('IHDR'), u32(w), u32(h), Buffer.from([8, 6, 0, 0, 0])]);
const MANIFEST = { ledgePack: 1, name: 'Port', mascots: { claude: { rest: 'boat.png' }, codex: { rest: 'sail.png' } } };
const LIMITS = { entries: 200, comment: 1024 };
const tmux = { async hasSession() { return false; }, async listSessions() { return []; }, async capture() { return ''; }, async setOption() {}, attachArgs: (n: string) => ['attach', n] } as unknown as Tmux;

let home: string, downloads: string, srv: Awaited<ReturnType<typeof startServer>>;
const packs = () => join(home, 'packs');
function pack(id: string, manifest: object = MANIFEST, files: Record<string, Buffer> = { 'boat.png': png(), 'sail.png': png() }, origin?: object) {
  mkdirSync(join(packs(), id), { recursive: true });
  writeFileSync(join(packs(), id, 'pack.json'), JSON.stringify(manifest));
  for (const [name, data] of Object.entries(files)) writeFileSync(join(packs(), id, name), data);
  if (origin) writeFileSync(join(packs(), id, '.ledge-pack.json'), JSON.stringify(origin));
}
const written = () => (existsSync(downloads) ? readdirSync(downloads).sort() : []);

beforeEach(async () => {
  home = mkdtempSync(join(tmpdir(), 'ledge-packshare-'));
  process.env.LEDGE_HOME = home;
  downloads = join(home, 'Downloads');
  srv = await startServer({ store: new Store(), tmux, port: 0, agentEnv: async () => ({ ...process.env }), downloads: async () => downloads, daemon: { version: '9.9.9', install: 'npm', systemd: false } });
});
afterEach(async () => { await srv.close(); });

describe('packs.share', () => {
  it('is offered in the snapshot', async () => {
    const c = await connect({ port: srv.port });
    expect((await c.next('snapshot')).daemon).toMatchObject({ packsShare: true });
    await c.close();
  });

  it('checks a pack without writing anything, with its images and the size of its .zip', async () => {
    pack('port');
    const c = await connect({ port: srv.port }); await c.next('snapshot');
    c.send({ type: 'packs.share', rid: 'k', pack: 'port', check: true });
    const checked = await c.next('packs.shared');
    expect(checked).toEqual({ type: 'packs.shared', rid: 'k', pack: 'port', images: 2, bytes: expect.any(Number) });
    expect(written()).toEqual([]);
    c.send({ type: 'packs.share', rid: 's', pack: 'port' });
    expect(await c.next('packs.shared')).toMatchObject({ bytes: checked.bytes });
    await c.close();
  });

  it('writes the .zip in Downloads as an export does, never over another, the pack.json as written', async () => {
    pack('port', { ...MANIFEST, comment: 'kept' }, { 'boat.png': png(), 'sail.png': png(), 'notes.txt': Buffer.from('mine') }, { from: 'zip' });
    const c = await connect({ port: srv.port }); await c.next('snapshot');
    c.send({ type: 'packs.share', rid: 's', pack: 'port' });
    const shared = await c.next('packs.shared');
    expect(shared).toEqual({ type: 'packs.shared', rid: 's', pack: 'port', images: 2, bytes: expect.any(Number), file: 'port.zip', path: join(downloads, 'port.zip') });
    const zip = readFileSync(join(downloads, 'port.zip'));
    expect(zip.length).toBe(shared.bytes);
    const entries = readZipEntries(zip, LIMITS);
    expect(entries.map(e => e.name)).toEqual(['port/pack.json', 'port/boat.png', 'port/sail.png']);
    expect(JSON.parse(readZipEntry(zip, entries[0]!).toString('utf8'))).toEqual({ ...MANIFEST, comment: 'kept' });
    c.send({ type: 'packs.share', rid: 't', pack: 'port' });
    expect(await c.next('packs.shared')).toMatchObject({ file: 'port-2.zip' });
    expect(written()).toEqual(['port-2.zip', 'port.zip']);
    await c.close();
  });

  it('refuses a pack that cannot be worn with every reason, and writes nothing', async () => {
    pack('port', MANIFEST, { 'boat.png': Buffer.from('not a picture') });
    pack('broken'); writeFileSync(join(packs(), 'broken', 'pack.json'), '{');
    const c = await connect({ port: srv.port }); await c.next('snapshot');
    c.send({ type: 'packs.share', rid: 'a', pack: 'port' });
    expect(await c.next('packs.shared')).toEqual({ type: 'packs.shared', rid: 'a', pack: 'port', problems: [{ reason: 'not_image', where: 'boat.png' }, { reason: 'missing_image', where: 'sail.png' }] });
    c.send({ type: 'packs.share', rid: 'b', pack: 'broken' });
    expect(await c.next('packs.shared')).toMatchObject({ problems: [{ reason: 'bad_manifest' }] });
    c.send({ type: 'packs.share', rid: 'c', pack: 'gone' });
    expect((await c.next('packs.shared')).problems).toHaveLength(1);
    expect(written()).toEqual([]);
    await c.close();
  });

  it('refuses a pack that came from the gallery, installed from it or carrying its author, and writes nothing', async () => {
    pack('ocean-2', MANIFEST, undefined, { from: 'gallery', gallery: 'ocean', version: 3 });
    pack('ocean', { ...MANIFEST, license: 'CC-BY-4.0', author: '@mila-r' }, undefined, { from: 'zip' });
    const c = await connect({ port: srv.port }); await c.next('snapshot');
    for (const id of ['ocean-2', 'ocean']) {
      c.send({ type: 'packs.share', rid: id, pack: id });
      expect(await c.next('packs.shared')).toEqual({ type: 'packs.shared', rid: id, pack: id, gallery: true });
    }
    expect(written()).toEqual([]);
    await c.close();
  });
});
