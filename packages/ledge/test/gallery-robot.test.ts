import { beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GalleryIndexSchema, PACK_ZIP_MAX } from '@ledge/protocol';
import { readZipEntries, readZipEntry, writeZip } from '../src/daemon/zip.js';
import { listPacks } from '../src/daemon/packs.js';
import { createGallery } from '../src/daemon/gallery.js';
import { checkSubmission, download, GALLERY_LICENSE, prepareAcceptance, readIndex, readRequest } from '../src/gallery/robot.js';

const u32 = (n: number) => Buffer.from([n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255]);
const png = (w = 10, h = 10, pad = 0) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), u32(13), Buffer.from('IHDR'), u32(w), u32(h), Buffer.from([8, 6, 0, 0, 0]), Buffer.alloc(pad, 7)]);
const MANIFEST = { ledgePack: 1, name: 'Port', palette: { dark: { base: '#102030', coral: '#ff8060' } }, mascots: { claude: { rest: 'boat.png' } }, comment: 'kept as written' };
const sent = (id = 'port', manifest: object = MANIFEST, more: { name: string; data: Buffer }[] = []) =>
  writeZip([{ name: `${id}/pack.json`, data: Buffer.from(JSON.stringify(manifest)) }, { name: `${id}/boat.png`, data: png() }, ...more]);

let root: string, gallery: string, previews: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ledge-robot-'));
  gallery = join(root, 'ledge-packs'); mkdirSync(gallery);
  previews = join(root, 'previews'); mkdirSync(previews);
  writeFileSync(join(previews, 'preview-dark.png'), png(400, 250));
});
const accept = (zip: Buffer, o: { author?: string; issue?: number; date?: string; about?: string; work?: string } = {}) =>
  prepareAcceptance({ zip, author: o.author ?? '@mila-r', issue: o.issue ?? 7, date: o.date ?? '2026-12-26', ...(o.about ? { about: o.about } : {}), gallery, previews, work: o.work ?? mkdtempSync(join(root, 'work-')) });

describe('readRequest', () => {
  const form = (pack: string, about = '_No response_') => `### Le pack\n\n${pack}\n\n### Une phrase sur votre pack (facultatif)\n\n${about}\n`;
  it('finds the one .zip dropped in the request, by GitHub\'s own addresses only', () => {
    expect(readRequest(form('Déposez ici.\n[port.zip](https://github.com/user-attachments/files/18000001/port.zip)'))).toEqual({ zips: ['https://github.com/user-attachments/files/18000001/port.zip'] });
    expect(readRequest(form('https://github.com/kl-ledge/ledge-packs/files/123/port.zip')).zips).toEqual(['https://github.com/kl-ledge/ledge-packs/files/123/port.zip']);
    expect(readRequest(form('https://evil.example/files/1/port.zip https://github.com.evil.example/user-attachments/files/1/x.zip http://github.com/user-attachments/files/1/x.zip')).zips).toEqual([]);
    expect(readRequest(form('https://github.com/user-attachments/files/1/a.zip and https://github.com/user-attachments/files/2/b.zip')).zips).toHaveLength(2);
  });
  it('reads the author\'s sentence as plain text, cut to 100 characters, and none when left empty', () => {
    expect(readRequest(form('x', 'Des bateaux dans le port.')).about).toBe('Des bateaux dans le port.');
    expect(readRequest(form('x')).about).toBeUndefined();
    expect(readRequest(form('x', `${'é'.repeat(150)}`)).about).toBe('é'.repeat(100));
    expect(readRequest(form('x', 'deux\nlignes\u0007 ici')).about).toBe('deux lignes ici');
    expect(readRequest('no form at all').about).toBeUndefined();
  });
});

describe('download', () => {
  const answer = (bytes: Buffer, headers: Record<string, string> = {}) => (async () => new Response(new Uint8Array(bytes), { status: 200, headers })) as unknown as typeof fetch;
  it('downloads a .zip, and refuses one larger than a pack\'s .zip may be, announced or not', async () => {
    expect(await download('https://github.com/user-attachments/files/1/p.zip', answer(Buffer.from('PK')))).toEqual(Buffer.from('PK'));
    await expect(download('u', answer(Buffer.from('PK'), { 'content-length': String(PACK_ZIP_MAX + 1) }))).rejects.toThrow('too large');
    await expect(download('u', answer(Buffer.alloc(PACK_ZIP_MAX + 1)))).rejects.toThrow('too large');
    await expect(download('u', (async () => new Response('gone', { status: 404 })) as unknown as typeof fetch)).rejects.toThrow('404');
  });
});

describe('checkSubmission', () => {
  it('checks a sent pack with the daemon\'s own code: every reason, or the pack unpacked', async () => {
    expect(await checkSubmission(sent(), join(root, 'w1'))).toMatchObject({ ok: true, id: 'port', images: 1, manifest: { name: 'Port' } });
    expect(await checkSubmission(sent('port', MANIFEST, [{ name: 'port/lisez-moi.exe', data: Buffer.from('MZ') }]), join(root, 'w2'))).toEqual({ ok: false, problems: [{ reason: 'extra_file', where: 'lisez-moi.exe' }] });
    expect(await checkSubmission(Buffer.from('not a zip at all, but long enough to look'), join(root, 'w3'))).toEqual({ ok: false, problems: [{ reason: 'not_zip' }] });
  });
});

describe('prepareAcceptance', () => {
  it('writes the pack with its licence and author, its preview and its line of the index', async () => {
    const r = await accept(sent(), { about: 'Des bateaux.', issue: 7 });
    expect(r).toMatchObject({ ok: true, files: ['packs/port/port-1.zip', 'packs/port/preview-dark.png', 'index.json'] });
    const zip = readFileSync(join(gallery, 'packs/port/port-1.zip'));
    const entries = readZipEntries(zip, { entries: 10, comment: 0 });
    expect(entries.map(e => e.name)).toEqual(['port/pack.json', 'port/boat.png']);
    expect(JSON.parse(readZipEntry(zip, entries[0]!).toString('utf8'))).toEqual({ ...MANIFEST, license: GALLERY_LICENSE, author: '@mila-r' });
    const index = GalleryIndexSchema.parse(JSON.parse(readFileSync(join(gallery, 'index.json'), 'utf8')));
    expect(index.packs).toEqual([{ id: 'port', name: 'Port', author: '@mila-r', themes: ['dark'], images: 1, bytes: zip.length, version: 1, ledgePack: 1,
      zip: 'packs/port/port-1.zip', sha256: createHash('sha256').update(zip).digest('hex'), previews: { dark: 'packs/port/preview-dark.png' },
      license: 'CC-BY-4.0', added: '2026-12-26', about: 'Des bateaux.', issue: 7 }]);
  });
  it('the same account sends a new version: it replaces the old files, the count goes up, the first date stays', async () => {
    await accept(sent());
    const r = await accept(sent('port', MANIFEST, [{ name: 'port/sea.png', data: png() }]), { author: '@Mila-R', date: '2026-12-30', issue: 9 });
    expect(r).toMatchObject({ ok: true, entry: { version: 2, added: '2026-12-26', updated: '2026-12-30', issue: 9 } });
    expect(readdirSync(join(gallery, 'packs/port')).sort()).toEqual(['port-2.zip', 'preview-dark.png']);
    expect((await readIndex(gallery)).packs).toHaveLength(1);
  });
  it('another account sending a pack of that folder name is refused, naming who has it, and nothing changes', async () => {
    await accept(sent());
    const index = readFileSync(join(gallery, 'index.json'), 'utf8');
    expect(await accept(sent(), { author: '@someone' })).toEqual({ ok: false, owner: '@mila-r' });
    expect(readFileSync(join(gallery, 'index.json'), 'utf8')).toBe(index);
    expect(existsSync(join(gallery, 'packs/port/port-1.zip'))).toBe(true);
  });
  it('runs again on the same work folder, as a request edited after a first run does', async () => {
    const work = join(root, 'accept');
    expect(await accept(sent(), { work })).toMatchObject({ ok: true, entry: { version: 1 } });
    expect(await accept(sent(), { work })).toMatchObject({ ok: true, entry: { version: 2 } });
  });
  it('a refused pack writes nothing', async () => {
    expect(await accept(sent('port', { ledgePack: 1 }))).toMatchObject({ ok: false, problems: [{ reason: 'bad_manifest' }] });
    expect(readdirSync(gallery)).toEqual([]);
  });
  it('keeps the index in name order, every pack readable by Ledge', async () => {
    await accept(sent('zebre', { ...MANIFEST, name: 'Zèbre' }));
    await accept(sent('abeille', { ...MANIFEST, name: 'Abeille' }), { author: '@other' });
    expect((await readIndex(gallery)).packs.map(p => p.id)).toEqual(['abeille', 'zebre']);
  });
  it('what it writes is what Ledge installs from the gallery, licence and author read, not reported as unknown', async () => {
    await accept(sent());
    const files = (p: string) => readFileSync(join(gallery, p));
    const g = createGallery({ get: async url => { const p = url.slice('https://g/'.length); return existsSync(join(gallery, p)) ? { status: 200, bytes: files(p) } : { status: 404, bytes: Buffer.alloc(0) }; },
      env: async () => ({}), packs: () => join(root, 'packs'), root: join(root, 'incoming'), files: 'https://g/' });
    expect(await g.index('r')).toMatchObject({ packs: [{ id: 'port' }] });
    expect(await g.download('d', 'port')).toEqual({ type: 'packs.installed', rid: 'd', id: 'port' });
    const [listed] = await listPacks(join(root, 'packs'));
    expect(listed).toMatchObject({ ok: true, id: 'port', from: 'gallery', version: 1, manifest: { license: 'CC-BY-4.0', author: '@mila-r' } });
    expect(listed).not.toHaveProperty('ignored', expect.arrayContaining(['license']));
  });
});
