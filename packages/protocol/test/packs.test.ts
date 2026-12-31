import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { GALLERY_FILES, GALLERY_REPO, GalleryIndexSchema, GalleryPackSchema, PACK_FORMAT, PACK_IMAGES_MAX, PACK_REASONS, PACK_SLOTS, PACK_ZIP_PART, packFiles, PackEntrySchema, PackManifestSchema, unreadableColour, parseClientMessage, parseServerMessage, withoutPacks } from '../src/index.js';

const manifest = { ledgePack: 1, name: 'Port', palette: { dark: { base: '#2a2c20', coral: '#e3ab45' } }, mascots: { claude: { rest: 'boat.png', working: 'sail.png', backdrop: 'sea.jpg' }, codex: { rest: 'boat.png' } }, icons: { codex: 'anchor.png' }, surfaces: { frame: 'wood.jpg' }, atelier: { floor: 'harbour.jpg', clouds: 'mist.webp', plaque: 'sign.png', note: 'paper.webp', ink: '#2b2416', message: 'gull.png', props: ['crate.png', 'boat.png'], walls: false } };

describe('packs', () => {
  it('reads a manifest where only the name is required, and drops keys it does not know', () => {
    expect(PackManifestSchema.parse(manifest)).toEqual(manifest);
    expect(PackManifestSchema.parse({ ledgePack: 1, name: ' Port ', script: 'x.js', mascots: { later: { rest: 'a.png' } } })).toEqual({ ledgePack: 1, name: 'Port', mascots: {} });
  });
  it('refuses an image outside the folder, on the web, or of a type that can carry code', () => {
    for (const rest of ['../a.png', 'a/b.png', 'a\\b.png', '/etc/a.png', 'https://x.test/a.png', 'a.svg', 'a.gif', '.png', 'a.png\n'])
      expect(PackManifestSchema.safeParse({ ...manifest, mascots: { claude: { rest } } }).success, rest).toBe(false);
  });
  it('refuses an icon that is not a plain image', () => {
    for (const claude of ['a.svg', '../a.png', '']) expect(PackManifestSchema.safeParse({ ...manifest, icons: { claude } }).success, claude).toBe(false);
  });
  it('refuses a colour that is not #rrggbb and a name with control characters', () => {
    expect(PackManifestSchema.safeParse({ ...manifest, palette: { dark: { base: 'red;}', coral: '#e3ab45' } } }).success).toBe(false);
    for (const name of ['', 'a\u0007b', 'a\u202eb', 'x'.repeat(41)]) expect(PackManifestSchema.safeParse({ ...manifest, name }).success).toBe(false);
  });
  it('refuses scenery outside the folder and too many props', () => {
    for (const atelier of [{ floor: '../map.jpg' }, { props: ['a.svg'] }, { props: Array(9).fill('a.png') }, { walls: 'no' }, { ink: 'red;}' }, { message: 'a.gif' }])
      expect(PackManifestSchema.safeParse({ ...manifest, atelier }).success, JSON.stringify(atelier)).toBe(false);
  });
  it('takes a family of mascots, and names all of its images', () => {
    const family = { ...manifest, icons: undefined, surfaces: undefined, atelier: undefined, mascots: { codex: [{ rest: 'a.png' }, { rest: 'b.png', working: 'c.png', backdrop: 'a.png' }] } };
    expect(packFiles(PackManifestSchema.parse(family))).toEqual(['a.png', 'b.png', 'c.png']);
    for (const codex of [[], Array(9).fill({ rest: 'a.png' }), [{ working: 'a.png' }], [{ rest: '../a.png' }]])
      expect(PackManifestSchema.safeParse({ ...manifest, mascots: { codex } }).success, JSON.stringify(codex)).toBe(false);
  });
  it('names each image once', () => {
    expect(packFiles(PackManifestSchema.parse(manifest))).toEqual(['boat.png', 'sail.png', 'sea.jpg', 'anchor.png', 'wood.jpg', 'harbour.jpg', 'mist.webp', 'sign.png', 'paper.webp', 'gull.png', 'crate.png']);
    expect(packFiles({ ledgePack: 1, name: 'x' })).toEqual([]);
  });
  it('checks the image of every place, so that none can be left unread', () => {
    for (const [group, slots] of Object.entries(PACK_SLOTS)) for (const slot of Object.keys(slots))
      expect(packFiles(PackManifestSchema.parse({ ledgePack: 1, name: 'x', [group]: { [slot]: 'a.png' } })), `${group}.${slot}`).toEqual(['a.png']);
  });
  it('has a guide that names every place and every refusal, and a model to copy that is readable', () => {
    const guide = readFileSync(new URL('../../../docs/guides/packs.md', import.meta.url), 'utf8');
    for (const [group, slots] of Object.entries(PACK_SLOTS)) for (const slot of Object.keys(slots)) expect(guide, `${group}.${slot}`).toMatch(new RegExp(`\\| .*\`(${group})?\\.${slot}\``));
    for (const reason of PACK_REASONS) expect(guide).toContain(`\`${reason}\``);
    const model = PackManifestSchema.parse(JSON.parse(readFileSync(new URL('../../../docs/guides/pack-modele/pack.json', import.meta.url), 'utf8')));
    expect(unreadableColour(model)).toBeUndefined();
  });
  it('finds a background the text could not be read on, in each theme', () => {
    const palette = (dark: string, light: string) => ({ palette: { dark: { base: dark, coral: '#e3ab45' }, light: { base: light, coral: '#e3ab45' } } });
    // Ledge's own backgrounds (skin.ts, PALETTES), then the palest of a dark pack.
    for (const [dark, light] of [['#221f1b', '#fbf7f1'], ['#262119', '#f7f0e1'], ['#1b211e', '#f1f5f0'], ['#161a26', '#eef1f9'], ['#2a2c20', '#f6f6f5']] as const) expect(unreadableColour(palette(dark, light)), `${dark} ${light}`).toBeUndefined();
    expect(unreadableColour(palette('#e8e8e8', '#ffffff'))).toBe('palette.dark.base');
    expect(unreadableColour(palette('#101010', '#808080'))).toBe('palette.light.base');
    expect(unreadableColour({})).toBeUndefined();
  });
  it('shows a pack from a newer daemon as newer, and keeps the others', () => {
    const packs = [{ ok: true, id: 'port', manifest }, { ok: true, id: 'later', manifest: { ...manifest, ledgePack: 2 } }, { ok: true, id: 'big', manifest: { ...manifest, mascots: { claude: Array(9).fill({ rest: 'a.png' }) } } }, null];
    expect(parseServerMessage({ type: 'packs.listed', rid: 'r', dir: '/d', packs })).toMatchObject({ packs: [packs[0], { ok: false, id: 'later', reason: 'newer' }, { ok: false, id: 'big', reason: 'newer' }, { ok: false, id: '', reason: 'newer' }] });
  });
  it('carries the messages, and a reason from a later version reads as unreadable', () => {
    const ask = { type: 'packs.image', rid: 'r', pack: 'port', file: 'boat.png' };
    expect(parseClientMessage(ask)).toEqual(ask);
    expect(() => parseClientMessage({ ...ask, pack: '..' })).toThrow();
    const listed = { type: 'packs.listed', rid: 'r', dir: '/h/.ledge/packs', packs: [{ ok: true, id: 'port', manifest }, { ok: false, id: 'Bad', reason: 'bad_folder' }] };
    expect(parseServerMessage(listed)).toEqual(listed);
    expect(PackEntrySchema.parse({ ok: false, id: 'x', reason: 'from_the_future' })).toMatchObject({ reason: 'unreadable' });
  });

  describe('animations', () => {
    // The spec's example (2026-12-30-atelier-constellation-design.md, §8), word for word.
    const SPEC = JSON.parse(`{
"mascots": { "claude": { "rest": "a.webp", "working": "b.webp", "moving": "marche.webp" } },
"atelier": { "animations": {
  "arrive":  { "duration": 900, "moves": [ { "at": 0, "y": -260, "opacity": 0 }, { "at": 0.6, "y": 0, "opacity": 1 } ],
               "effect": { "image": "feuilles.webp", "frames": 12, "size": 240, "at": 0.55 } },
  "leave":   { "moves": "walk", "image": "moving" },
  "relay":   { "moves": "flip" },
  "connect": { "effect": { "image": "luciole.webp", "frames": 8, "size": 64, "loop": true }, "line": "#ffe08a" }
} }
}`);
    const read = (animations: unknown) => PackManifestSchema.safeParse({ ledgePack: 1, name: 'x', atelier: { animations } });
    const strip = { image: 'a.webp', frames: 12 };

    it("accepts the spec's example", () => {
      const example = { ledgePack: 1, name: 'x', ...SPEC };
      expect(PackManifestSchema.parse(example)).toEqual(example);
      expect(read({ arrive: { moves: 'walk' }, leave: { moves: 'fade' }, relay: { moves: 'hop', duration: 2000 }, connect: {} }).success).toBe(true);
    });
    it.each([
      ['13 steps', { arrive: { moves: Array.from({ length: 13 }, (_, i) => ({ at: i / 13 })) } }],
      ['no step', { arrive: { moves: [] } }],
      ['steps out of order', { arrive: { moves: [{ at: 0.5 }, { at: 0.2 }] } }],
      ['two steps at once', { arrive: { moves: [{ at: 0.5 }, { at: 0.5 }] } }],
      ['a duration of 90000', { arrive: { moves: 'walk', duration: 90000 } }],
      ['a movement nobody knows', { arrive: { moves: 'boom' } }],
      ['no movement', { arrive: { duration: 800 } }],
      ['flip on arrive', { arrive: { moves: 'flip' } }],
      ['walk on relay', { relay: { moves: 'walk' } }],
      ['25 frames', { arrive: { moves: 'walk', effect: { ...strip, frames: 25 } } }],
      ['half a frame', { arrive: { moves: 'walk', effect: { ...strip, frames: 2.5 } } }],
      ['an image with a folder', { connect: { effect: { ...strip, image: '../a.webp' } } }],
      ['an image on the web', { connect: { effect: { ...strip, image: 'https://x.test/a.webp' } } }],
      ['line: "red"', { connect: { line: 'red' } }],
      ['a step too far', { leave: { moves: [{ at: 1, x: 401 }] } }],
      ['another image than moving', { leave: { moves: 'walk', image: 'rest' } }]
    ])('refuses %s', (_, animations) => { expect(read(animations).success).toBe(false); });
    it('packFiles lists strips and moving images', () => {
      expect(packFiles(PackManifestSchema.parse({ ledgePack: 1, name: 'x', ...SPEC }))).toEqual(['a.webp', 'b.webp', 'marche.webp', 'feuilles.webp', 'luciole.webp']);
    });
    it('a pack without animations is unchanged', () => {
      expect(PackManifestSchema.parse(manifest)).toEqual(manifest);
      expect(PackManifestSchema.parse(manifest).atelier).not.toHaveProperty('animations');
    });
    it('has a guide whose example is valid', () => {
      const guide = readFileSync(new URL('../../../docs/guides/packs.md', import.meta.url), 'utf8');
      const example = /```json\n([\s\S]*?)```/.exec(guide.slice(guide.indexOf('## Les animations')))![1]!;
      const parsed = PackManifestSchema.parse(JSON.parse(example));
      expect(parsed).toEqual(JSON.parse(example));
      expect(Object.keys(parsed.atelier!.animations!)).toEqual(['arrive', 'leave', 'relay', 'connect']);
    });
  });

  describe('étape 1 « Fichier »', () => {
    it('carries a .zip in parts, its inspection, its installation, an export and a removal', () => {
      for (const m of [
        { type: 'packs.upload', rid: 'r', upload: 'u1', part: 0, data: 'UEsDBA==' },
        { type: 'packs.inspect', rid: 'r', upload: 'u1', file: 'lapins.zip' },
        { type: 'packs.install', rid: 'r', upload: 'u1', as: 'keep' },
        { type: 'packs.export', rid: 'r', pack: 'port' },
        { type: 'packs.remove', rid: 'r', pack: 'port' },
        { type: 'packs.image', rid: 'r', pack: 'port', file: 'boat.png', upload: 'u1' }
      ]) expect(parseClientMessage(m), m.type).toEqual(m);
      for (const m of [
        { type: 'packs.uploaded', rid: 'r', upload: 'u1', part: 0 },
        { type: 'packs.inspected', rid: 'r', upload: 'u1', problems: [], id: 'port', manifest, images: 11, bytes: 1200, same: 'different', keep: 'port-2' },
        { type: 'packs.installed', rid: 'r', id: 'port-2' },
        { type: 'packs.exported', rid: 'r', file: 'port.zip', path: '/mnt/c/Users/x/Downloads/port.zip' },
        { type: 'packs.removed', rid: 'r', pack: 'port' }
      ]) expect(parseServerMessage(m), m.type).toEqual(m);
    });
    it('refuses a part larger than a frame holds, a strange upload id, an unknown way to install and a folder outside the packs', () => {
      expect(() => parseClientMessage({ type: 'packs.upload', rid: 'r', upload: 'u', part: 0, data: 'A'.repeat(Math.ceil(PACK_ZIP_PART / 3) * 4 + 4) })).toThrow();
      expect(() => parseClientMessage({ type: 'packs.upload', rid: 'r', upload: '../u', part: 0, data: 'AA==' })).toThrow();
      expect(() => parseClientMessage({ type: 'packs.install', rid: 'r', upload: 'u', as: 'merge' })).toThrow();
      for (const pack of ['..', 'a/b', 'Port']) expect(() => parseClientMessage({ type: 'packs.remove', rid: 'r', pack }), pack).toThrow();
    });
    it('lets an older front read what a newer daemon says: unknown reasons as unreadable, an unknown origin or standing dropped', () => {
      const inspected = parseServerMessage({ type: 'packs.inspected', rid: 'r', upload: 'u', problems: [{ reason: 'from_the_future', where: 'x' }, { reason: 'extra_file', where: 'lisez-moi.exe' }], same: 'similar', id: 'Bad' });
      expect(inspected).toMatchObject({ problems: [{ reason: 'unreadable', where: 'x' }, { reason: 'extra_file', where: 'lisez-moi.exe' }], same: 'different' });
      expect(inspected).not.toHaveProperty('id', 'Bad');
      expect(PackEntrySchema.parse({ ok: true, id: 'port', manifest, from: 'gallery-of-2030' })).toEqual({ ok: true, id: 'port', manifest });
      expect(PackEntrySchema.parse({ ok: true, id: 'port', manifest, from: 'zip' })).toEqual({ ok: true, id: 'port', manifest, from: 'zip' });
      expect(PACK_REASONS).toEqual(expect.arrayContaining(['extra_file', 'not_zip']));
    });
    it('keeps the new offer from fronts of another machine, as the first one', () => {
      const snapshot = { type: 'snapshot', daemon: { version: '1', packs: true, packsFile: true } };
      expect(withoutPacks(snapshot)).toEqual({ type: 'snapshot', daemon: { version: '1' } });
      expect(withoutPacks({ type: 'snapshot', daemon: { version: '1', packsFile: true } })).toEqual({ type: 'snapshot', daemon: { version: '1' } });
    });
    it('bounds a .zip to the images a manifest can name, and pack.json', () => {
      expect(PACK_IMAGES_MAX).toBe(5 + 4 + 7 + 5 * 8 * 4 + 8 + 4);
    });
  });

  describe('étape 2 « Galerie »', () => {
    const pack = { id: 'lapins-cochons-dinde', name: 'Lapins & cochons d’Inde', author: '@Kruril', themes: ['dark', 'light'], images: 45, bytes: 800_000,
      version: 2, ledgePack: 1, zip: 'packs/lapins-cochons-dinde/lapins-cochons-dinde-2.zip', sha256: 'a'.repeat(64),
      previews: { dark: 'packs/lapins-cochons-dinde/preview-dark.png', light: 'packs/lapins-cochons-dinde/preview-light.png' },
      license: 'CC-BY-4.0', added: '2026-12-26', updated: '2026-12-27', about: 'Des lapins et des cochons d’Inde dans l’Atelier.', issue: 12 };

    it('names its repository once, and reads its files from that repository only', () => {
      expect(GALLERY_FILES).toBe(`https://raw.githubusercontent.com/${GALLERY_REPO}/main/`);
      expect(PACK_FORMAT).toBe(1);
    });
    it('reads an index pack, and drops what it does not know', () => {
      expect(GalleryPackSchema.parse({ ...pack, stars: 5 })).toEqual(pack);
      expect(GalleryIndexSchema.parse({ gallery: 1, packs: [pack], next: 'x' })).toEqual({ gallery: 1, packs: [pack] });
    });
    it('leaves out a pack it cannot read, and keeps the others', () => {
      const broken = [{ ...pack, id: '../etc' }, { ...pack, sha256: 'nope' }, { ...pack, author: 'Kruril' }, { ...pack, zip: 'https://evil.example/x.zip' }, 'pack', null];
      expect(GalleryIndexSchema.parse({ gallery: 1, packs: [...broken, pack] }).packs).toEqual([pack]);
    });
    it('never takes a path out of the pack\'s folder of the repository', () => {
      for (const zip of ['packs/a/../../x.zip', '/packs/a/x.zip', 'packs/a/b/x.zip', 'index.json', 'packs/a/x.exe', 'packs/A/x.zip', 'packs/a/.x.zip'])
        expect(GalleryPackSchema.safeParse({ ...pack, zip }).success, zip).toBe(false);
      expect(GalleryPackSchema.parse({ ...pack, previews: { dark: 'packs/a/../b.png', light: pack.previews.light } }).previews).toEqual({ light: pack.previews.light });
    });
    it('keeps a pack that needs a newer format, for « Demande une version plus récente de Ledge »', () => {
      expect(GalleryPackSchema.parse({ ...pack, ledgePack: 2 }).ledgePack).toBe(2);
    });
    it('tolerates themes, counts and dates it does not read', () => {
      const p = GalleryPackSchema.parse({ ...pack, themes: ['dark', 'sepia', 'dark'], images: -1, added: 'hier', about: 'a\u0007b' });
      expect(p).toMatchObject({ themes: ['dark'], images: 0, added: undefined, about: undefined });
    });
    it('carries the gallery, a preview and a download; an older daemon refuses none of the rest', () => {
      for (const m of [{ type: 'packs.gallery', rid: 'r' }, { type: 'packs.preview', rid: 'r', pack: 'ocean', theme: 'light' }, { type: 'packs.download', rid: 'r', pack: 'ocean' }])
        expect(parseClientMessage(m), m.type).toEqual(m);
      expect(() => parseClientMessage({ type: 'packs.preview', rid: 'r', pack: 'ocean', theme: 'sepia' })).toThrow();
      expect(parseServerMessage({ type: 'packs.gallery.result', rid: 'r', packs: [pack, { id: 'x' }] })).toEqual({ type: 'packs.gallery.result', rid: 'r', packs: [pack] });
      expect(parseServerMessage({ type: 'packs.gallery.result', rid: 'r', error: 'unreachable' })).toEqual({ type: 'packs.gallery.result', rid: 'r', error: 'unreachable' });
      expect(parseServerMessage({ type: 'packs.gallery.result', rid: 'r', error: 'dns' })).toMatchObject({ error: 'unreadable' });
    });
    it('says a listed pack came from the gallery, which of its packs and at which version; an older front reads it as local', () => {
      const listed = { ok: true, id: 'ocean-2', manifest: { ledgePack: 1, name: 'Ocean' }, from: 'gallery', gallery: 'ocean', version: 3 };
      expect(PackEntrySchema.parse(listed)).toMatchObject({ from: 'gallery', gallery: 'ocean', version: 3 });
      expect(PackEntrySchema.parse({ ...listed, from: 'shop', gallery: '../x', version: 0 })).toMatchObject({ from: undefined, gallery: undefined, version: undefined });
    });
    it('reads the licence and author the robot writes into pack.json, and drops a value it cannot read', () => {
      expect(PackManifestSchema.parse({ ledgePack: 1, name: 'Ocean', license: 'CC-BY-4.0', author: '@mila-r' })).toMatchObject({ license: 'CC-BY-4.0', author: '@mila-r' });
      expect(PackManifestSchema.parse({ ledgePack: 1, name: 'Ocean', license: 'CC BY <script>', author: 'mila' })).toEqual({ ledgePack: 1, name: 'Ocean' });
    });
    it('keeps the gallery off a snapshot for another machine', () => {
      const snap = { type: 'snapshot', daemon: { version: '1', packs: true, packsFile: true, packsGallery: true } };
      expect(withoutPacks(snap)).toEqual({ type: 'snapshot', daemon: { version: '1' } });
    });
  });

  describe('étape 3 « Partage »', () => {
    it('carries a share, checked only or written; a share is for a pack id', () => {
      for (const m of [{ type: 'packs.share', rid: 'r', pack: 'ocean' }, { type: 'packs.share', rid: 'r', pack: 'ocean', check: true }])
        expect(parseClientMessage(m)).toEqual(m);
      expect(() => parseClientMessage({ type: 'packs.share', rid: 'r', pack: '../ocean' })).toThrow();
    });
    it('answers the .zip written, every refusal, or a pack that came from the gallery; an unknown reason reads unreadable', () => {
      const ok = { type: 'packs.shared', rid: 'r', pack: 'ocean', images: 3, bytes: 800_000, file: 'ocean.zip', path: '/home/me/Downloads/ocean.zip' };
      expect(parseServerMessage(ok)).toEqual(ok);
      expect(parseServerMessage({ type: 'packs.shared', rid: 'r', pack: 'ocean', gallery: true })).toMatchObject({ gallery: true });
      expect(parseServerMessage({ type: 'packs.shared', rid: 'r', pack: 'ocean', problems: [{ reason: 'missing_image', where: 'sea.png' }, { reason: 'sunburn' }] }))
        .toMatchObject({ problems: [{ reason: 'missing_image', where: 'sea.png' }, { reason: 'unreadable' }] });
    });
    it('keeps the share off a snapshot for another machine', () => {
      expect(withoutPacks({ type: 'snapshot', daemon: { version: '1', packsShare: true } })).toEqual({ type: 'snapshot', daemon: { version: '1' } });
    });
  });
});
