// The packs gallery's robot (docs/mockups/ledge-packs-share.md, step 2), run by the gallery repository's workflow from a checkout of
// Ledge at a fixed version: it checks a pack sent in a request with the daemon's own code, and prepares what the pull request the
// gallery's owner merges adds. Never part of the daemon or the CLI.
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  GALLERY_INDEX, GalleryIndexSchema, PACK_ZIP_MAX, packFiles,
  type GalleryIndex, type GalleryPack, type PackManifest, type PackProblem
} from '@ledge/protocol';
import { unpackZip } from '../daemon/packs.js';
import { writeZip } from '../daemon/zip.js';

/** The licence every gallery pack is shared under (decision 3), as `pack.json` and the index write it. */
export const GALLERY_LICENSE = 'CC-BY-4.0';
/** The gallery's request form (`.github/ISSUE_TEMPLATE/pack.yml` of the gallery): the heading of its optional sentence. */
export const ABOUT_HEADING = /^###\s+Une phrase sur votre pack\b.*$/m;
export const ABOUT_MAX = 100;

/** What a request holds for the robot: the .zip files dropped in it, and the author's sentence. Nothing else of its text is read. */
export function readRequest(body: string): { zips: string[]; about?: string } {
  // A file dropped in an issue is served under github.com: by user-attachments now, under the repository's own files before.
  const links = body.match(/https:\/\/github\.com\/(?:user-attachments\/files|[A-Za-z0-9-]+\/[A-Za-z0-9._-]+\/files)\/\d+\/[^\s)<>"']+\.zip\b/g) ?? [];
  const zips = [...new Set(links)];
  const at = ABOUT_HEADING.exec(body);
  if (!at) return { zips };
  const rest = body.slice(at.index + at[0].length);
  const section = rest.split(/^###\s/m)[0] ?? '';
  const text = section.replace(/[\p{Cc}\p{Cf}]+/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!text || text === '_No response_') return { zips };
  return { zips, about: [...text].slice(0, ABOUT_MAX).join('').trim() };
}

/** Downloads a dropped .zip, at most the largest a pack's .zip may be. */
export async function download(url: string, fetcher: typeof fetch = fetch): Promise<Buffer> {
  const res = await fetcher(url, { redirect: 'follow' });
  if (!res.ok || !res.body) throw new Error(`the .zip could not be downloaded (${res.status})`);
  if (Number(res.headers.get('content-length') ?? 0) > PACK_ZIP_MAX) throw new Error('the .zip is too large');
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    if (size > PACK_ZIP_MAX) throw new Error('the .zip is too large');
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

/** A sent pack, checked as Ledge checks a .zip: refused with every reason, or unpacked in `<work>/<id>/`. */
export type Checked = { ok: false; problems: PackProblem[] } | { ok: true; id: string; folder: string; manifest: PackManifest; images: number; bytes: number };

export async function checkSubmission(zip: Buffer, work: string): Promise<Checked> {
  if (zip.length > PACK_ZIP_MAX) return { ok: false, problems: [{ reason: 'pack_too_large' }] };
  await mkdir(work, { recursive: true });
  const found = await unpackZip(zip, work, undefined);
  if (found.problems.length || !found.id || !found.manifest) return { ok: false, problems: found.problems.length ? found.problems : [{ reason: 'unreadable' }] };
  return { ok: true, id: found.id, folder: join(work, found.id), manifest: found.manifest, images: found.images ?? 0, bytes: found.bytes ?? 0 };
}

/** The gallery's index in its checkout; an empty one when it has none yet. */
export async function readIndex(gallery: string): Promise<GalleryIndex> {
  try { return GalleryIndexSchema.parse(JSON.parse(await readFile(join(gallery, GALLERY_INDEX), 'utf8'))); } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { gallery: 1, packs: [] };
    throw e;
  }
}

export interface Acceptance { zip: Buffer; author: string; issue: number; date: string; about?: string; gallery: string; previews: string; work: string }
export type Prepared = { ok: true; entry: GalleryPack; files: string[] } | { ok: false; problems: PackProblem[] } | { ok: false; owner: string };

/**
 * Writes into the gallery's checkout what accepting the pack adds: `packs/<id>/<id>-<version>.zip` (its `pack.json` with the licence
 * and author, decision 9), its previews, and its line of `index.json`. A pack of that folder name is a new version when the same
 * account sent it; another account's is refused (`owner` names the account that has it).
 */
export async function prepareAcceptance(a: Acceptance): Promise<Prepared> {
  // The work folder is the robot's own: a second run on it starts from nothing rather than meeting the first run's files.
  await rm(a.work, { recursive: true, force: true });
  const checked = await checkSubmission(a.zip, a.work);
  if (!checked.ok) return checked;
  const index = await readIndex(a.gallery);
  const before = index.packs.find(p => p.id === checked.id);
  if (before && before.author.toLowerCase() !== a.author.toLowerCase()) return { ok: false, owner: before.author };
  const version = (before?.version ?? 0) + 1;
  // The author's own pack.json, its fields kept as written, with the licence and the author added.
  const raw = JSON.parse(await readFile(join(checked.folder, 'pack.json'), 'utf8')) as Record<string, unknown>;
  const manifest = { ...raw, license: GALLERY_LICENSE, author: a.author };
  const files = [{ name: `${checked.id}/pack.json`, data: Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`) }];
  for (const name of packFiles(checked.manifest)) files.push({ name: `${checked.id}/${name}`, data: await readFile(join(checked.folder, name)) });
  const zip = writeZip(files);
  const dir = join(a.gallery, 'packs', checked.id);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const zipPath = `packs/${checked.id}/${checked.id}-${version}.zip`;
  await writeFile(join(a.gallery, zipPath), zip);
  const written = [zipPath];
  const previews: GalleryPack['previews'] = {};
  const drawn = await readdir(a.previews).catch(() => [] as string[]);
  for (const theme of ['dark', 'light'] as const) {
    if (!drawn.includes(`preview-${theme}.png`)) continue;
    const path = `packs/${checked.id}/preview-${theme}.png`;
    await copyFile(join(a.previews, `preview-${theme}.png`), join(a.gallery, path));
    previews[theme] = path;
    written.push(path);
  }
  const themes = (['dark', 'light'] as const).filter(t => checked.manifest.palette?.[t]);
  const entry: GalleryPack = {
    id: checked.id, name: checked.manifest.name, author: a.author, themes, images: checked.images, bytes: zip.length,
    version, ledgePack: checked.manifest.ledgePack, zip: zipPath, sha256: createHash('sha256').update(zip).digest('hex'), previews,
    license: GALLERY_LICENSE, added: before?.added ?? a.date, ...(before ? { updated: a.date } : {}), ...(a.about ? { about: a.about } : {}), issue: a.issue
  };
  const packs = [...index.packs.filter(p => p.id !== checked.id), entry].sort((x, y) => x.name.localeCompare(y.name, 'fr') || x.id.localeCompare(y.id));
  await writeFile(join(a.gallery, GALLERY_INDEX), `${JSON.stringify({ gallery: 1, packs }, null, 2)}\n`);
  written.push(GALLERY_INDEX);
  return { ok: true, entry, files: written };
}
