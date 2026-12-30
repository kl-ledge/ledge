import { cp, lstat, mkdir, open, readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import type { ZodIssue } from 'zod';
import { PACK_ID, PACK_IMAGE_MAX, PACK_IMAGES_MAX, PACK_MANIFEST_MAX, PACK_MOVING_SIDE_MAX, PACK_SIDE_MAX, PACK_TOTAL_MAX, PACKS_MAX, PackFileSchema, PackManifestSchema, packFiles, unreadableColour, type ImageMime, type PackEntry, type PackManifest, type PackProblem, type PackReason } from '@ledge/protocol';
import { imageInfo, type ImageInfo } from '../imageInfo.js';
import { readZipEntries, readZipEntry, writeZip, ZipError, type ZipEntry } from './zip.js';

/** Why a pack or one of its images cannot be used; `where`: the image or the manifest's field. */
class PackError extends Error {
  constructor(readonly reason: PackReason, readonly where?: string) { super(`pack: ${reason}`); this.name = 'PackError'; }
}

/** A regular file directly in `folder`, of `max` bytes at most. A link that leaves the folder reads as missing: a pack copied from
 *  someone else must not show another file of this machine. */
async function readInside(folder: string, name: string, max: number, missing: PackReason, tooLarge: PackReason): Promise<Buffer> {
  let path: string;
  try {
    path = await realpath(join(folder, name));
    // Checked before opening: opening a named pipe would wait for a writer forever.
    if (dirname(path) !== await realpath(folder) || !(await stat(path)).isFile()) throw new PackError(missing, name);
  } catch { throw new PackError(missing, name); }
  const handle = await open(path, 'r').catch(() => { throw new PackError('unreadable', name); });
  try {
    // One byte more than allowed is enough to know, whatever the file's announced size.
    const buffer = Buffer.alloc(Math.min((await handle.stat()).size, max) + 1);
    let length = 0;
    while (length < buffer.length) {
      const { bytesRead } = await handle.read(buffer, length, buffer.length - length, length);
      if (bytesRead === 0) break;
      length += bytesRead;
    }
    if (length > max) throw new PackError(tooLarge, name);
    return buffer.subarray(0, length);
  } catch (e) {
    throw e instanceof PackError ? e : new PackError('unreadable', name);
  } finally { await handle.close(); }
}

/** How many misspelt fields are told, and how much of each. */
const IGNORED_MAX = 20;
/** The fields of `raw` that `kept`, the same thing once checked, no longer has: `atelier.flor`. */
function ignoredFields(raw: unknown, kept: unknown, at = ''): string[] {
  if (!raw || typeof raw !== 'object' || !kept || typeof kept !== 'object') return [];
  return Object.entries(raw).flatMap(([k, v]) =>
    Object.hasOwn(kept, k) ? ignoredFields(v, (kept as Record<string, unknown>)[k], `${at}${k}.`) : [`${at}${k}`.replace(/[\p{Cc}\p{Cf}]/gu, '').slice(0, 80)]);
}

/** The path of what `issue` is about. A field that can be one thing or another says it for each: the deepest is the one its author meant. */
const faultIn = (issue: ZodIssue | undefined): (string | number)[] =>
  issue?.code !== 'invalid_union' ? issue?.path ?? []
    : issue.unionErrors.map(e => faultIn(e.issues[0])).reduce((deepest, path) => (path.length > deepest.length ? path : deepest), issue.path);

async function readManifest(folder: string): Promise<{ manifest: PackManifest; ignored: string[] }> {
  const text = (await readInside(folder, 'pack.json', PACK_MANIFEST_MAX, 'no_manifest', 'bad_manifest')).toString('utf8').replace(/^\uFEFF/, '');
  let json: unknown;
  try { json = JSON.parse(text); } catch { throw new PackError('bad_manifest'); }
  const version = (json as { ledgePack?: unknown } | null)?.ledgePack;
  if (typeof version === 'number' && version > 1) throw new PackError('newer');
  const parsed = PackManifestSchema.safeParse(json);
  if (!parsed.success) throw new PackError('bad_manifest', faultIn(parsed.error.issues[0]).join('.') || undefined);
  const unreadable = unreadableColour(parsed.data);
  if (unreadable) throw new PackError('hard_to_read', unreadable);
  return { manifest: parsed.data, ignored: ignoredFields(json, parsed.data).slice(0, IGNORED_MAX) };
}

/** An image of a pack; its type is read from its bytes, not from its name. */
async function readImage(folder: string, name: string): Promise<ImageInfo & { data: Buffer }> {
  const data = await readInside(folder, name, PACK_IMAGE_MAX, 'missing_image', 'image_too_large');
  const info = imageInfo(data);
  if (!info || info.mime === 'image/gif') throw new PackError('not_image', name);
  if (Math.max(info.width, info.height) > PACK_SIDE_MAX) throw new PackError('image_too_wide', name);
  return { ...info, data };
}

/** The images that do not suit the field that names them. `images`: those read. */
function misfits({ mascots, atelier }: PackManifest, images: ReadonlyMap<string, ImageInfo>): PackError[] {
  const moving = Object.entries(mascots ?? {}).flatMap(([tool, own]) => (Array.isArray(own) ? own : own ? [own] : []).flatMap((mascot, i) => {
    const image = images.get(mascot.moving ?? '');
    return image && Math.max(image.width, image.height) > PACK_MOVING_SIDE_MAX ? [new PackError('image_too_wide', `mascots.${tool}.${Array.isArray(own) ? `${i}.` : ''}moving`)] : [];
  }));
  // A strip not as wide as its frames, squares of its height, would show pieces of two at once.
  const strips = Object.entries(atelier?.animations ?? {}).flatMap(([moment, animation]) => {
    const effect = animation?.effect, image = effect && images.get(effect.image);
    return image && image.width !== effect.frames * image.height ? [new PackError('bad_manifest', `atelier.animations.${moment}.effect.frames`)] : [];
  });
  return [...moving, ...strips];
}

async function readPack(dir: string, id: string): Promise<PackEntry> {
  try {
    if (!PACK_ID.test(id)) throw new PackError('bad_folder');
    const folder = join(dir, id);
    const { manifest, ignored } = await readManifest(folder);
    const images = new Map<string, ImageInfo>();
    let total = 0;
    for (const name of packFiles(manifest)) {
      const { data, ...info } = await readImage(folder, name);
      images.set(name, info);
      total += data.length;
      if (total > PACK_TOTAL_MAX) throw new PackError('pack_too_large');
    }
    const [wrong] = misfits(manifest, images);
    if (wrong) throw wrong;
    const origin = await originOf(folder);
    return { ok: true, id, manifest, ...(ignored.length ? { ignored } : {}), ...origin };
  } catch (e) {
    const { reason, where } = e instanceof PackError ? e : new PackError('unreadable');
    return { ok: false, id, reason, ...(where ? { where } : {}) };
  }
}

/** The packs of `dir`, by name; none when the folder does not exist. Loose files and hidden folders are not packs. */
export async function listPacks(dir: string): Promise<PackEntry[]> {
  const names = await readdir(dir).catch(() => [] as string[]);
  const packs: PackEntry[] = [];
  for (const name of names.filter(n => !n.startsWith('.')).sort()) {
    if (packs.length >= PACKS_MAX) break;
    // `stat` follows a link: a pack being made elsewhere can be linked here.
    if (await stat(join(dir, name)).then(s => s.isDirectory(), () => false)) packs.push(await readPack(dir, name));
  }
  return packs;
}

/** One image for a front, base64: only one that the pack's manifest names. Never throws. */
export async function packImage(dir: string, id: string, name: string): Promise<{ mime: ImageMime; data: string } | { reason: PackReason }> {
  try {
    if (!PACK_ID.test(id)) throw new PackError('bad_folder');
    const folder = join(dir, id);
    if (!packFiles((await readManifest(folder)).manifest).includes(name)) throw new PackError('missing_image', name);
    const { mime, data } = await readImage(folder, name);
    return { mime, data: data.toString('base64') };
  } catch (e) { return { reason: e instanceof PackError ? e.reason : 'unreadable' }; }
}

/** A hidden file Ledge leaves in a pack it installed, saying where the pack came from. It is not part of the pack: not read as an
 *  image, not exported. */
export const ORIGIN_FILE = '.ledge-pack.json';

/** Where Ledge got a pack: a .zip received, or the gallery at a version. Written in the pack's hidden `ORIGIN_FILE`. */
export type PackOrigin = { from: 'zip' } | { from: 'gallery'; gallery: string; version: number };

async function originOf(folder: string): Promise<PackOrigin | undefined> {
  try {
    const raw = JSON.parse((await readInside(folder, ORIGIN_FILE, 1_000, 'unreadable', 'unreadable')).toString('utf8')) as { from?: unknown; gallery?: unknown; version?: unknown };
    if (raw.from === 'zip') return { from: 'zip' };
    if (raw.from === 'gallery' && typeof raw.gallery === 'string' && PACK_ID.test(raw.gallery) && Number.isInteger(raw.version) && (raw.version as number) >= 1)
      return { from: 'gallery', gallery: raw.gallery, version: raw.version as number };
    return undefined;
  } catch { return undefined; }
}

/** The folder of `dir` that holds the gallery's pack `gallery`, whatever its name; undefined when none does. */
export async function galleryFolder(dir: string, gallery: string): Promise<string | undefined> {
  for (const name of (await readdir(dir).catch(() => [] as string[])).filter(n => PACK_ID.test(n)).sort()) {
    const origin = await originOf(join(dir, name));
    if (origin?.from === 'gallery' && origin.gallery === gallery) return name;
  }
  return undefined;
}

/** How many refusals are told about one pack. */
const PROBLEMS_MAX = 20;
const problemOf = (e: unknown): PackProblem => {
  const { reason, where } = e instanceof PackError ? e : new PackError('unreadable');
  return { reason, ...(where ? { where } : {}) };
};
/** A name from a .zip, told back to the person: without control characters, and not endless. */
const told = (name: string): string => name.replace(/[\p{Cc}\p{Cf}]/gu, '').slice(0, 200);

/** What checking a pack found: every refusal (the manifest first, as nothing else can be checked without it, then each image), and
 *  when the manifest reads, the manifest and its images' count and bytes. */
export interface PackCheck { problems: PackProblem[]; manifest?: PackManifest; ignored?: string[]; images?: number; bytes?: number }

/** Checks the pack in `folder` as `listPacks` would, without stopping at the first refusal: the images the manifest names and `more`. */
export async function checkFolder(folder: string, more: string[] = []): Promise<PackCheck> {
  let read: { manifest: PackManifest; ignored: string[] };
  try { read = await readManifest(folder); } catch (e) { return { problems: [problemOf(e)] }; }
  const problems: PackProblem[] = [];
  const images = new Map<string, ImageInfo>();
  let total = 0;
  for (const name of [...new Set([...packFiles(read.manifest), ...more])]) {
    try {
      const { data, ...info } = await readImage(folder, name);
      images.set(name, info);
      total += data.length;
    } catch (e) { problems.push(problemOf(e)); }
  }
  problems.push(...misfits(read.manifest, images).map(problemOf));
  if (total > PACK_TOTAL_MAX) problems.push({ reason: 'pack_too_large' });
  return { problems: problems.slice(0, PROBLEMS_MAX), manifest: read.manifest, ...(read.ignored.length ? { ignored: read.ignored } : {}), images: images.size, bytes: total };
}

/** A folder name from a .zip's folder or file name: lowercase letters, digits and dashes, as `PACK_ID` wants. */
export function packIdFrom(name: string): string | undefined {
  const id = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\.zip$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
  return PACK_ID.test(id) ? id : undefined;
}

/** The first id free in `dir` after `id`: `id-2`, `id-3`…, kept to 40 characters. */
export async function freeId(dir: string, id: string): Promise<string> {
  for (let n = 2; n < 1000; n++) {
    const suffix = `-${n}`, candidate = `${id.slice(0, 40 - suffix.length).replace(/-+$/, '')}${suffix}`;
    if (!await lstat(join(dir, candidate)).then(() => true, () => false)) return candidate;
  }
  throw new PackError('bad_folder', id);
}

/** What unpacking a .zip found: its folder's id when one could be made, then the check of what it holds. */
export interface Unpacked extends PackCheck { id?: string }

/**
 * Unpacks `zip` into `<into>/<id>/` and checks it as a folder. A .zip holds `pack.json` and images, at its root or in one folder,
 * nothing else (`extra_file`); a .zip outside the narrow format of zip.ts is `not_zip`. Announced sizes are checked against the pack's
 * limits before anything is inflated, so a bomb is refused unopened. Nothing is written when it is refused before unpacking.
 */
export async function unpackZip(zip: Buffer, into: string, file: string | undefined, log: (line: string) => void = () => {}): Promise<Unpacked> {
  let entries: ZipEntry[];
  try { entries = readZipEntries(zip, { entries: PACK_IMAGES_MAX + 2, comment: 1_024 }); } catch (e) {
    if (e instanceof ZipError) { log(`packs: ${e.message}`); return { problems: [{ reason: 'not_zip' }] }; }
    throw e;
  }
  const files = entries.filter(e => !e.dir);
  const first = files[0]?.name.split('/')[0];
  // One folder around everything, as a folder zipped by Windows or macOS has; otherwise the files stand at the root.
  const top = first !== undefined && files.every(e => e.name.startsWith(`${first}/`)) ? first : undefined;
  const problems: PackProblem[] = [];
  for (const d of entries.filter(e => e.dir)) if (d.name !== `${top}/`) problems.push({ reason: 'extra_file', where: told(d.name) });
  const kept: { entry: ZipEntry; name: string }[] = [];
  let total = 0;
  for (const entry of files) {
    const name = top === undefined ? entry.name : entry.name.slice(top.length + 1);
    if (name === 'pack.json') {
      if (entry.size > PACK_MANIFEST_MAX) problems.push({ reason: 'bad_manifest', where: 'pack.json' }); else kept.push({ entry, name });
    } else if (!PackFileSchema.safeParse(name).success) problems.push({ reason: 'extra_file', where: told(name) });
    else if (entry.size > PACK_IMAGE_MAX) problems.push({ reason: 'image_too_large', where: name });
    else { total += entry.size; kept.push({ entry, name }); }
  }
  if (total > PACK_TOTAL_MAX) problems.push({ reason: 'pack_too_large' });
  const id = packIdFrom(top ?? file ?? '');
  if (!id) problems.push({ reason: 'bad_folder', ...(top ?? file ? { where: told(top ?? file ?? '') } : {}) });
  if (!kept.some(k => k.name === 'pack.json') && !problems.some(p => p.where === 'pack.json')) problems.push({ reason: 'no_manifest' });
  // Too large in all: nothing is inflated. Otherwise what can be checked is, so that every refusal is told at once.
  if (problems.some(p => p.reason === 'pack_too_large') || !id) return { ...(id ? { id } : {}), problems: problems.slice(0, PROBLEMS_MAX) };
  const folder = join(into, id);
  await mkdir(folder, { recursive: true, mode: 0o700 });
  try {
    for (const { entry, name } of kept) await writeFile(join(folder, name), readZipEntry(zip, entry), { mode: 0o600, flag: 'wx' });
  } catch (e) {
    if (e instanceof ZipError) { log(`packs: ${e.message}`); return { id, problems: [{ reason: 'not_zip' }] }; }
    throw e;
  }
  const check = kept.some(k => k.name === 'pack.json') ? await checkFolder(folder, kept.map(k => k.name).filter(n => n !== 'pack.json')) : { problems: [] };
  const all = [...problems, ...check.problems.filter(p => !problems.some(q => q.reason === p.reason && q.where === p.where))];
  return { ...check, id, problems: all.slice(0, PROBLEMS_MAX) };
}

/** The files of a pack folder, hidden ones left out, sorted. */
const packFilesIn = async (folder: string): Promise<string[]> => (await readdir(folder)).filter(n => !n.startsWith('.')).sort();

/** Whether `a` and `b` hold the same pack: the same files, byte for byte (Ledge's hidden file aside). */
export async function samePack(a: string, b: string): Promise<boolean> {
  try {
    const [left, right] = [await packFilesIn(a), await packFilesIn(b)];
    if (left.length !== right.length || left.some((n, i) => n !== right[i])) return false;
    for (const name of left) {
      const [x, y] = [await stat(join(a, name)), await stat(join(b, name))];
      if (!x.isFile() || !y.isFile() || x.size !== y.size || x.size > PACK_TOTAL_MAX) return false;
      if (!(await readFile(join(a, name))).equals(await readFile(join(b, name)))) return false;
    }
    return true;
  } catch { return false; }
}

/** `from` into `to`, the same disk or not (`~/.ledge/packs` may be a link to another one). */
async function move(from: string, to: string): Promise<void> {
  try { await rename(from, to); } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EXDEV') throw e;
    await cp(from, to, { recursive: true, errorOnExist: true, force: false });
    await rm(from, { recursive: true, force: true });
  }
}

/**
 * Puts the checked pack `<staged>/<id>` into `dir`: under `id`, or when a pack has that id already, in its place (`replace`, the
 * old one kept aside until the new one is in) or beside it under the next free id (`keep`). Without `as`, an id taken is refused.
 * Marks where it came from (a .zip unless told). `into` installs it under another name than its own: the folder a new version of a
 * gallery pack replaces. Returns the id it took.
 */
export async function installStaged(staged: string, id: string, dir: string, as: 'replace' | 'keep' | undefined, origin: PackOrigin = { from: 'zip' }, into = id): Promise<string> {
  await mkdir(dir, { recursive: true });
  const taken = await lstat(join(dir, into)).then(() => true, () => false);
  if (taken && !as) throw new PackError('bad_folder', into);
  const target = taken && as === 'keep' ? await freeId(dir, into) : into;
  // Aside in the packs' own folder, hidden: a rename there never crosses disks.
  const aside = join(dir, `.replaced-${into}-${randomUUID()}`);
  if (taken && as === 'replace') await rename(join(dir, into), aside);
  try { await move(join(staged, id), join(dir, target)); } catch (e) {
    if (taken && as === 'replace') await rename(aside, join(dir, into)).catch(() => {});
    throw e;
  }
  if (taken && as === 'replace') await rm(aside, { recursive: true, force: true });
  await writeFile(join(dir, target, ORIGIN_FILE), `${JSON.stringify(origin)}\n`, { mode: 0o600 });
  return target;
}

/** The pack `id` of `dir` as a .zip: its `pack.json` and the images it names, in a folder of its name. Refused, with why, when
 *  the pack cannot be worn. */
export async function zipPack(dir: string, id: string): Promise<Buffer> {
  const entry = await readPack(dir, id);
  if (!entry.ok) throw new PackError(entry.reason, entry.where);
  const folder = join(dir, id);
  const files = [{ name: `${id}/pack.json`, data: await readInside(folder, 'pack.json', PACK_MANIFEST_MAX, 'no_manifest', 'bad_manifest') }];
  for (const name of packFiles(entry.manifest)) files.push({ name: `${id}/${name}`, data: (await readImage(folder, name)).data });
  return writeZip(files);
}

/** What sharing the pack `id` of `dir` in the gallery gives (étape 3): its .zip, as `zipPack` makes it, and its image count; every
 *  refusal when it cannot be worn; or `gallery` when it came from the gallery, installed from it or carrying the author its robot
 *  writes (decision 9): it is already there, and only its author sends a new version. */
export async function sharePack(dir: string, id: string): Promise<{ problems: PackProblem[] } | { gallery: true } | { zip: Buffer; images: number }> {
  const entry = await readPack(dir, id);
  if (!entry.ok) {
    const found = entry.reason === 'bad_folder' ? [] : (await checkFolder(join(dir, id))).problems;
    return { problems: found.length ? found : [{ reason: entry.reason, ...(entry.where ? { where: entry.where } : {}) }] };
  }
  if (entry.from === 'gallery' || entry.manifest.author !== undefined) return { gallery: true };
  return { zip: await zipPack(dir, id), images: packFiles(entry.manifest).length };
}

/** Writes `zip` as `<id>.zip` in `into`, or `<id>-2.zip`… when that name is taken; never over an existing file. Returns its name. */
export async function writeExport(into: string, id: string, zip: Buffer): Promise<string> {
  await mkdir(into, { recursive: true });
  for (let n = 1; n < 1000; n++) {
    const name = n === 1 ? `${id}.zip` : `${id}-${n}.zip`;
    try { await writeFile(join(into, name), zip, { flag: 'wx' }); return name; } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    }
  }
  throw new PackError('unreadable');
}

/** Deletes the pack `id` of `dir`: its folder, or only the link when the pack is linked from elsewhere. */
export async function removePack(dir: string, id: string): Promise<void> {
  if (!PACK_ID.test(id)) throw new PackError('bad_folder', id);
  const path = join(dir, id);
  const s = await lstat(path).catch(() => { throw new PackError('bad_folder', id); });
  await rm(path, { recursive: !s.isSymbolicLink(), force: true });
}

/** The reason and place of a failed pack operation, for a reply; an unexpected error is `unreadable`. */
export const failure = (e: unknown): PackProblem => problemOf(e);
