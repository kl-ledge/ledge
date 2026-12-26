import { createHash } from 'node:crypto';
import { lstat, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import {
  GALLERY_FILES, GALLERY_INDEX, GALLERY_INDEX_MAX, GALLERY_PREVIEW_MAX, GalleryIndexSchema, PACK_ZIP_MAX,
  type GalleryPack, type ImageMime, type PackReason, type ServerMessage
} from '@ledge/protocol';
import { imageInfo } from '../imageInfo.js';
import { failure, galleryFolder, installStaged, unpackZip } from './packs.js';
import type { HttpsGetBytes } from './usage/net.js';

type GalleryResult = Extract<ServerMessage, { type: 'packs.gallery.result' }>;
type Installed = Extract<ServerMessage, { type: 'packs.installed' }>;

export interface GalleryOptions {
  get: HttpsGetBytes;
  /** The user's environment, for the proxy (`https_proxy`, `no_proxy`) and its certificate authority: the daemon's own has none under systemd. */
  env: () => Promise<NodeJS.ProcessEnv>;
  packs: () => string;
  /** Where a downloaded pack is unpacked and checked: never `~/.ledge/packs` itself, on its disk. */
  root: string;
  log?: (line: string) => void;
  /** Where the gallery's files are read; tests give their own. */
  files?: string;
}

/** How long one read may take: the index and a preview within a front's wait, a pack's .zip longer. */
const INDEX_MS = 8_000, PREVIEW_MS = 8_000, ZIP_MS = 60_000;
/** The previews kept in memory, newest last: a gallery's window shows each one again as it scrolls. */
const PREVIEWS_KEPT = 64;

/**
 * The packs gallery (docs/mockups/ledge-packs-share.md, step 2): its index, its previews and its packs, read on GitHub through the
 * user's proxy. Only files under `files` (GALLERY_FILES) are read, at the paths the index gives, which its schema keeps inside a
 * pack's folder. A downloaded pack must be the index's (`sha256`) and is then checked as any .zip before it is installed.
 */
export function createGallery(o: GalleryOptions) {
  const files = o.files ?? GALLERY_FILES;
  const log = o.log ?? (() => {});
  /** The index last read, for a preview or a download asked after it. */
  let known: GalleryPack[] | undefined;
  const previews = new Map<string, { mime: ImageMime; data: string }>();
  /** One install at a time: two clicks on the same pack never race for its folder. */
  let installing: Promise<unknown> = Promise.resolve();

  async function readIndex(): Promise<{ packs: GalleryPack[] } | { error: 'unreachable' | 'unreadable' }> {
    const res = await o.get(`${files}${GALLERY_INDEX}`, await o.env(), INDEX_MS, GALLERY_INDEX_MAX);
    if (res.status === 0) { log(`packs.gallery: ${res.error ?? 'no answer'}`); return { error: res.error === 'too large' ? 'unreadable' : 'unreachable' }; }
    if (res.status !== 200) { log(`packs.gallery: GitHub answered ${res.status}`); return { error: res.status >= 500 || res.status === 407 ? 'unreachable' : 'unreadable' }; }
    let json: unknown;
    try { json = JSON.parse(res.bytes.toString('utf8')); } catch { return { error: 'unreadable' }; }
    const index = GalleryIndexSchema.safeParse(json);
    if (!index.success) return { error: 'unreadable' };
    known = index.data.packs;
    return { packs: index.data.packs };
  }

  /** The index's entry for `id`, read again when it is not known yet. */
  async function entry(id: string): Promise<GalleryPack | undefined> {
    if (!known?.some(p => p.id === id)) await readIndex();
    return known?.find(p => p.id === id);
  }

  async function install(rid: string, id: string): Promise<Installed> {
    const refuse = (reason: PackReason, where?: string): Installed => ({ type: 'packs.installed', rid, reason, ...(where ? { where } : {}) });
    const pack = await entry(id);
    if (!pack) return refuse('download_failed');
    const res = await o.get(`${files}${pack.zip}`, await o.env(), ZIP_MS, PACK_ZIP_MAX);
    if (res.status !== 200) { log(`packs.download ${id}: ${res.error ?? `GitHub answered ${res.status}`}`); return refuse('download_failed'); }
    if (createHash('sha256').update(res.bytes).digest('hex') !== pack.sha256) { log(`packs.download ${id}: not the index's .zip`); return refuse('download_failed'); }
    await mkdir(o.root, { recursive: true, mode: 0o700 });
    const dir = await mkdtemp(join(o.root, 'gallery-'));
    try {
      const found = await unpackZip(res.bytes, dir, `${pack.id}.zip`, log);
      const first = found.problems[0];
      if (first) return refuse(first.reason, first.where);
      // The robot zips a pack in a folder of its id: another folder is not the pack the index names.
      if (found.id !== pack.id) return refuse('bad_folder', found.id);
      // A newer version takes the place of the folder holding this gallery pack, whatever its name; a pack of that name from elsewhere
      // is kept, and this one goes beside it.
      const origin = { from: 'gallery' as const, gallery: pack.id, version: pack.version };
      const held = await galleryFolder(o.packs(), pack.id);
      if (held) return { type: 'packs.installed', rid, id: await installStaged(dir, pack.id, o.packs(), 'replace', origin, held) };
      const taken = await lstat(join(o.packs(), pack.id)).then(() => true, () => false);
      return { type: 'packs.installed', rid, id: await installStaged(dir, pack.id, o.packs(), taken ? 'keep' : undefined, origin) };
    } catch (e) {
      const p = failure(e);
      if (p.reason === 'unreadable') log(`packs.download ${id} failed: ${(e as Error).message}`);
      return refuse(p.reason, p.where);
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(e => log(`packs: a download's folder stays: ${(e as Error).message}`));
    }
  }

  return {
    /** `packs.gallery`: the index, or why it could not be read. */
    async index(rid: string): Promise<GalleryResult> {
      return { type: 'packs.gallery.result', rid, ...await readIndex() };
    },

    /** `packs.preview`: one preview of a gallery pack, or why not. */
    async preview(id: string, theme: 'dark' | 'light'): Promise<{ mime: ImageMime; data: string } | { reason: PackReason }> {
      const pack = await entry(id), path = pack?.previews[theme];
      if (!pack || !path) return { reason: 'missing_image' };
      // A new version may keep its preview's name: the version is part of what is kept.
      const key = `${path}@${pack.version}`;
      const kept = previews.get(key);
      if (kept) { previews.delete(key); previews.set(key, kept); return kept; }
      const res = await o.get(`${files}${path}`, await o.env(), PREVIEW_MS, GALLERY_PREVIEW_MAX);
      if (res.status !== 200) return { reason: 'download_failed' };
      const info = imageInfo(res.bytes);
      if (!info || info.mime === 'image/gif') return { reason: 'not_image' };
      const image = { mime: info.mime, data: res.bytes.toString('base64') };
      previews.set(key, image);
      if (previews.size > PREVIEWS_KEPT) previews.delete(previews.keys().next().value as string);
      return image;
    },

    /** `packs.download`: the gallery pack downloaded, checked and installed, or why not. */
    download(rid: string, id: string): Promise<Installed> {
      const run = installing.then(() => install(rid, id));
      installing = run.catch(() => {});
      return run;
    }
  };
}
