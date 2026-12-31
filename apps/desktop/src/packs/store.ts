import { useEffect, useState, useSyncExternalStore } from 'react';
import type { DaemonClient } from '@ledge/fleet';
import { PACK_ZIP_MAX, PACK_ZIP_PART, packFiles, type GalleryPack, type PackEntry, type PackManifest, type PackProblem, type ServerMessage } from '@ledge/protocol';
import { setPack, wornPack, type Pack } from '@ledge/ui/pack';

/** The packs of the local daemon's `~/.ledge/packs` (Settings › Appearance), and the one Ledge wears. The choice is this window's
 *  (`desktop.pack`): it is worn again at each start, once the daemon has given the pack's images. */

const KEY = 'desktop.pack';
/** An answer that has not come by then will not. */
export const PACKS_TIMEOUT_MS = 10_000;
/** The gallery's index, read on GitHub by the daemon, and one of its packs downloaded and checked: longer, through the user's proxy. */
export const GALLERY_TIMEOUT_MS = 20_000;
export const DOWNLOAD_TIMEOUT_MS = 90_000;
/** Images asked for at once: each is a frame of up to 2.7 MB on the socket the rest of Ledge uses. */
const AT_ONCE = 4;

type Listed = Extract<ServerMessage, { type: 'packs.listed' }>;
const ANSWERS = ['packs.listed', 'packs.image.result', 'packs.uploaded', 'packs.inspected', 'packs.installed', 'packs.exported', 'packs.removed', 'packs.gallery.result', 'packs.shared'] as const;
type Answer = Extract<ServerMessage, { type: (typeof ANSWERS)[number] }>;
export type Inspected = Extract<ServerMessage, { type: 'packs.inspected' }>;
export type WearableEntry = Extract<PackEntry, { ok: true }>;
export interface PacksState {
  /** The local daemon answers for packs. */ offered: boolean;
  /** The list has come. */ read: boolean;
  /** Where a pack is put. */ dir: string;
  entries: readonly PackEntry[];
  /** The pack chosen, by its folder's name; null for Ledge's own look. */ chosen: string | null;
  /** Goes up when the folders are read again on request: their images may have changed under the same names. */ round: number;
  /** The daemon installs a .zip, exports and removes a pack (`packsFile`); `version`, its own, said when it does not. */ file: boolean; version: string;
  /** The daemon reads the gallery and installs its packs (`packsGallery`). */ gallery: boolean;
  /** The daemon checks a pack and writes it as a .zip for the gallery (`packsShare`). */ share: boolean;
  /** The gallery as last read: its packs, or why it could not be; null before it is, or when the daemon did not answer. */
  index: { packs: readonly GalleryPack[] } | { error: 'unreachable' | 'unreadable' } | null;
  /** The gallery pack being downloaded: the daemon takes them one at a time, so Ledge asks for one at a time. */ downloading: string | null;
}

const loadChoice = (): string | null => { try { return localStorage.getItem(KEY); } catch { return null; } };
const keepChoice = (id: string | null): void => { try { if (id === null) localStorage.removeItem(KEY); else localStorage.setItem(KEY, id); } catch { /* storage unavailable: the choice lasts as long as the window */ } };

const nothing = (): PacksState => ({ offered: false, read: false, dir: '', entries: [], chosen: loadChoice(), round: 0, file: false, version: '', gallery: false, share: false, index: null, downloading: null });
let state = nothing();
const listeners = new Set<() => void>();
const set = (next: Partial<PacksState>): void => { state = { ...state, ...next }; listeners.forEach(l => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const usePacks = (): PacksState => useSyncExternalStore(subscribe, () => state, () => state);

let link: DaemonClient | null = null;
let sequence = 0;
const waiting = new Map<string, (m: Answer | null) => void>();
/** Asks the local daemon; null when it is away or does not answer. */
type Ask = { type: 'packs.list' } | { type: 'packs.image'; pack: string; file: string; upload?: string } | { type: 'packs.upload'; upload: string; part: number; data: string }
  | { type: 'packs.inspect'; upload: string; file: string } | { type: 'packs.install'; upload: string; as?: 'replace' | 'keep' } | { type: 'packs.export' | 'packs.remove' | 'packs.download'; pack: string }
  | { type: 'packs.gallery' } | { type: 'packs.preview'; pack: string; theme: 'dark' | 'light' } | { type: 'packs.share'; pack: string; check?: boolean };
function ask(message: Ask, wait = PACKS_TIMEOUT_MS): Promise<Answer | null> {
  const client = link;
  if (!client || client.status() !== 'open') return Promise.resolve(null);
  const rid = `packs-${Date.now()}-${++sequence}`;
  return new Promise(done => {
    const timer = setTimeout(() => { waiting.delete(rid); done(null); }, wait);
    waiting.set(rid, m => { clearTimeout(timer); waiting.delete(rid); done(m); });
    client.send({ ...message, rid });
  });
}

/** An image's URL, `null` when the pack cannot give it, `undefined` when the daemon did not answer. */
type Image = string | null | undefined;
/** The images of this round, each asked for once; `made`, the URLs to give back when it ends. */
let images = new Map<string, Promise<Image>>(), made: string[] = [];
function imageOf(pack: string, file: string): Promise<Image> {
  const key = `${pack}/${file}`, cache = images, urls = made;
  let got = cache.get(key);
  if (!got) {
    got = ask({ type: 'packs.image', pack, file }).then(m => {
      if (m?.type !== 'packs.image.result') { cache.delete(key); return undefined; }
      if (!m.data || !m.mime) return null;
      const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(m.data), c => c.charCodeAt(0))], { type: m.mime }));
      urls.push(url);
      return url;
    });
    cache.set(key, got);
  }
  return got;
}

/** The manifest with its images' names replaced by their URLs; a name without one stays, and draws nothing. */
function dressed(id: string, manifest: PackManifest, urls: ReadonlyMap<string, string>): Pack {
  const walk = <T,>(v: T): T => (typeof v === 'string' ? (urls.get(v) ?? v) as T
    : Array.isArray(v) ? v.map(walk) as T
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)])) as T : v);
  const { ledgePack: _format, name, palette, ...pictures } = manifest;
  return { id, name, palette, ...walk(pictures) };
}

/** The images to ask for: all a manifest names, but those of the tables and the sheets the Atelier no longer has. */
const shownFiles = (m: PackManifest): string[] => packFiles({ ...m, atelier: m.atelier && { ...m.atelier, table: undefined, note: undefined } });
/** The images the Atelier's animations show for a moment. */
const animatedFiles = ({ mascots, atelier }: PackManifest): Set<string> => new Set([
  ...Object.values(mascots ?? {}).flat().flatMap(m => m?.moving ?? []), ...Object.values(atelier?.animations ?? {}).flatMap(a => a?.effect?.image ?? [])
]);
/** The same images of the pack worn, decoded once and kept: an animation is too short to wait for its own. */
let decoded: HTMLImageElement[] = [];
/** The pack is worn without those that take longer than this, and again with them once they are all there. */
const DECODE_MS = 1_500;
/** The image ready to be drawn; null when its bytes are no picture after all, which the daemon does not look into. */
async function decode(url: string): Promise<HTMLImageElement | null> {
  const picture = new Image();
  picture.src = url;
  try { await picture.decode?.(); return picture; } catch { return null; }
}

/** Only the last call dresses Ledge: another pack may be chosen while this one's images come. */
let turn = 0;
/** What the pack on screen was made from, to leave it alone when the daemon comes back with the same. */
let wornFrom = '';
async function wear(entry: WearableEntry): Promise<void> {
  const mine = ++turn, files = shownFiles(entry.manifest), urls = new Map<string, string>(), animated = animatedFiles(entry.manifest), pictures: HTMLImageElement[] = [], decoding: Promise<void>[] = [];
  let next = 0, silent = false;
  const worker = async () => {
    while (next < files.length && !silent && mine === turn) {
      const file = files[next++]!, url = await imageOf(entry.id, file);
      if (url === undefined) { silent = true; continue; }
      if (url && animated.has(file)) decoding.push(decode(url).then(picture => { if (picture) { pictures.push(picture); urls.set(file, url); } }));
      else if (url) urls.set(file, url);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  // The daemon left meanwhile: Ledge keeps its look, and reads the packs again when it comes back.
  if (silent || mine !== turn) return;
  const all = Promise.all(decoding).then(() => true);
  const ready = await Promise.race([all, new Promise<false>(done => { setTimeout(() => done(false), DECODE_MS); })]);
  if (mine !== turn) return;
  const dress = () => setPack(dressed(entry.id, entry.manifest, urls));
  wornFrom = JSON.stringify(entry);
  decoded = pictures;
  dress();
  if (!ready) void all.then(() => { if (mine === turn) dress(); });
}
function undress(): void { turn++; wornFrom = ''; decoded = []; setPack(null); }

/** Dresses Ledge as chosen. A pack broken since keeps the look on screen, and the list says what is wrong; one that is gone gives
 *  Ledge's own back, its choice kept in case the folder returns. */
async function follow(): Promise<void> {
  const entry = state.entries.find(e => e.id === state.chosen);
  if (!entry) { if (wornPack()) undress(); return; }
  if (!entry.ok) { if (wornPack() && wornPack()!.id !== entry.id) undress(); return; }
  if (wornPack()?.id !== entry.id || wornFrom !== JSON.stringify(entry)) await wear(entry);
}

let reading = 0;
async function read(): Promise<boolean> {
  const mine = ++reading, m = await ask({ type: 'packs.list' });
  if (m?.type !== 'packs.listed' || mine !== reading) return false;
  set({ read: true, dir: m.dir, entries: m.packs });
  return true;
}

/** « Actualiser »: the folders again, and their images, whose content may have changed under the same names. */
export async function refreshPacks(): Promise<void> {
  if (!await read()) return;
  const old = made;
  images = new Map(); made = []; wornFrom = '';
  set({ round: state.round + 1 });
  const before = turn;
  await follow();
  // A broken pack stays as it is: the images it still waited for would come with URLs given back below.
  if (turn === before) turn++;
  // The former URLs once nothing on screen names them any more; a broken pack keeps its own.
  const kept = JSON.stringify(wornPack() ?? {});
  setTimeout(() => { for (const url of old) if (!kept.includes(url)) URL.revokeObjectURL(url); }, PACKS_TIMEOUT_MS);
}

export function choosePack(id: string | null): void {
  keepChoice(id);
  set({ chosen: id });
  if (id === null) undress(); else void follow();
}

/** Mounted once by the Shell: reads the packs when the local daemon offers them, and again each time it comes back. */
export function usePacksLink(client: DaemonClient, offered: boolean, file?: { offered: boolean; version: string; gallery?: boolean; share?: boolean }): void {
  const fileOffered = !!file?.offered, version = file?.version ?? '', gallery = !!file?.gallery, share = !!file?.share;
  useEffect(() => { set({ file: fileOffered, version, gallery, share }); }, [fileOffered, version, gallery, share]);
  useEffect(() => {
    if (!offered) return;
    link = client;
    set({ offered: true });
    const start = () => { void read().then(ok => { if (ok) void follow(); }); };
    const offMessage = client.onMessage(m => { if ((ANSWERS as readonly string[]).includes(m.type)) waiting.get((m as Answer).rid)?.(m as Answer); });
    const offStatus = client.onStatus(s => { if (s === 'open') start(); });
    start();
    return () => {
      offMessage(); offStatus();
      for (const done of [...waiting.values()]) done(null);
      link = null;
      set({ offered: false });
    };
  }, [client, offered]);
}

/** The URLs of a few of a pack's images (its card's preview), by name, as they come. */
export function usePackImages(pack: string, files: readonly string[]): ReadonlyMap<string, string> {
  const { round, offered } = usePacks();
  const [urls, setUrls] = useState<ReadonlyMap<string, string>>(new Map());
  const names = files.join('\n');
  useEffect(() => {
    let on = true;
    if (names && offered) void Promise.all(names.split('\n').map(async f => [f, await imageOf(pack, f)] as const))
      .then(all => { if (on) setUrls(new Map(all.flatMap(([f, url]) => (url ? [[f, url] as const] : [])))); });
    return () => { on = false; };
  }, [pack, names, round, offered]);
  return urls;
}

/** A .zip as the daemon read it, or why not. `problems` empty: it can be installed. */
export type Received = { upload: string; file: string; inspected: Inspected } | { upload?: undefined; file: string; problems: PackProblem[] } | null;
let uploads = 0;
const toBase64 = (bytes: Uint8Array): string => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
/** Sends a .zip to the daemon in parts, each kept before the next, then has it checked. null: the daemon did not answer. */
export async function receiveZip(zip: File): Promise<Received> {
  const file = zip.name;
  if (zip.size > PACK_ZIP_MAX || zip.size === 0) return { file, problems: [{ reason: 'not_zip' }] };
  const bytes = new Uint8Array(await zip.arrayBuffer()), upload = `zip-${Date.now()}-${++uploads}`;
  for (let part = 0; part * PACK_ZIP_PART < bytes.length; part++) {
    const m = await ask({ type: 'packs.upload', upload, part, data: toBase64(bytes.subarray(part * PACK_ZIP_PART, (part + 1) * PACK_ZIP_PART)) });
    if (m?.type !== 'packs.uploaded') return null;
    if (m.reason) return { file, problems: [{ reason: m.reason }] };
  }
  const m = await ask({ type: 'packs.inspect', upload, file });
  if (m?.type !== 'packs.inspected') return null;
  // Nothing wrong but nothing to show (no manifest or no folder) cannot be offered either.
  if (!m.problems.length && (!m.manifest || !m.id)) return { file, problems: [{ reason: 'unreadable' }] };
  return m.problems.length ? { file, problems: m.problems } : { upload, file, inspected: m };
}

/** The checked .zip into `~/.ledge/packs`, then the folders read again: the folder it went into, or why not; null without an answer. */
export async function installZip(upload: string, as?: 'replace' | 'keep'): Promise<{ id: string } | { problems: PackProblem[] } | null> {
  const m = await ask({ type: 'packs.install', upload, ...(as ? { as } : {}) });
  if (m?.type !== 'packs.installed') return null;
  if (!m.id) return { problems: [{ reason: m.reason ?? 'unreadable', ...(m.where ? { where: m.where } : {}) }] };
  await refreshPacks();
  return { id: m.id };
}

/** A pack as a .zip in the daemon user's Downloads: its file's name, or why not; null without an answer. */
export async function exportPack(id: string): Promise<{ file: string } | { problem: PackProblem } | null> {
  const m = await ask({ type: 'packs.export', pack: id });
  if (m?.type !== 'packs.exported') return null;
  return m.file ? { file: m.file } : { problem: { reason: m.reason ?? 'unreadable', ...(m.where ? { where: m.where } : {}) } };
}

/** A pack's folder deleted, Ledge's own look back when it was worn; or why not; null without an answer. */
export async function removePack(id: string): Promise<{ removed: true } | { problem: PackProblem } | null> {
  const m = await ask({ type: 'packs.remove', pack: id });
  if (m?.type !== 'packs.removed') return null;
  if (m.reason) return { problem: { reason: m.reason } };
  if (state.chosen === id) choosePack(null);
  await refreshPacks();
  return { removed: true };
}

/** The images of a checked .zip, by name, for its card before it is installed; given back when the card goes. */
export function useUploadImages(upload: string, pack: string, files: readonly string[]): ReadonlyMap<string, string> {
  const [urls, setUrls] = useState<ReadonlyMap<string, string>>(new Map());
  const names = files.join('\n');
  useEffect(() => {
    let on = true;
    const mine: string[] = [];
    if (names) void Promise.all(names.split('\n').map(async f => {
      const m = await ask({ type: 'packs.image', pack, file: f, upload });
      if (m?.type !== 'packs.image.result' || !m.data || !m.mime) return [f, null] as const;
      const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(m.data), c => c.charCodeAt(0))], { type: m.mime }));
      mine.push(url);
      return [f, url] as const;
    })).then(all => { if (on) setUrls(new Map(all.flatMap(([f, url]) => (url ? [[f, url] as const] : [])))); else mine.forEach(u => URL.revokeObjectURL(u)); });
    return () => { on = false; mine.forEach(u => URL.revokeObjectURL(u)); };
  }, [upload, pack, names]);
  return urls;
}

/** The gallery's index, read again by the daemon on GitHub; kept for « Nouvelle version » in the row. false: no answer. */
let galleryReads = 0;
export async function readGallery(): Promise<boolean> {
  const mine = ++galleryReads, m = await ask({ type: 'packs.gallery' }, GALLERY_TIMEOUT_MS);
  if (mine !== galleryReads) return false;
  if (m?.type !== 'packs.gallery.result') { set({ index: null }); return false; }
  set({ index: m.packs ? { packs: m.packs } : { error: m.error ?? 'unreadable' } });
  return true;
}

/** A gallery pack's preview, by pack, theme and version: each asked for once a window, `null` when there is none. */
const previews = new Map<string, Promise<string | null>>();
export function galleryPreview(pack: GalleryPack, theme: 'dark' | 'light'): Promise<string | null> {
  if (!pack.previews[theme]) return Promise.resolve(null);
  const key = `${pack.id}/${theme}/${pack.version}`;
  let got = previews.get(key);
  if (!got) {
    got = ask({ type: 'packs.preview', pack: pack.id, theme }, GALLERY_TIMEOUT_MS).then(m => {
      if (m?.type !== 'packs.image.result') { previews.delete(key); return null; }
      if (!m.data || !m.mime) return null;
      return URL.createObjectURL(new Blob([Uint8Array.from(atob(m.data), c => c.charCodeAt(0))], { type: m.mime }));
    });
    previews.set(key, got);
  }
  return got;
}
export function useGalleryPreview(pack: GalleryPack, theme: 'dark' | 'light'): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let on = true;
    setUrl(null);
    void galleryPreview(pack, theme).then(u => { if (on) setUrl(u); });
    return () => { on = false; };
  }, [pack.id, pack.version, theme]);
  return url;
}

/** A gallery pack downloaded, checked and installed (or updated) by the daemon, then the folders read again: the folder it went
 *  into, or why not; null without an answer. */
export async function downloadPack(id: string): Promise<{ id: string } | { problems: PackProblem[] } | null> {
  if (state.downloading) return null;
  set({ downloading: id });
  const m = await ask({ type: 'packs.download', pack: id }, DOWNLOAD_TIMEOUT_MS).finally(() => set({ downloading: null }));
  if (m?.type !== 'packs.installed') return null;
  if (!m.id) return { problems: [{ reason: m.reason ?? 'unreadable', ...(m.where ? { where: m.where } : {}) }] };
  await refreshPacks();
  return { id: m.id };
}

/** Test hook: as a window just opened. */
/** A pack as the gallery would get it (`check`, nothing written), or written as a .zip in Downloads for it: its images and its .zip's
 *  size, and the file written; or every reason it cannot be shared, or `gallery` when it already comes from the gallery; null without
 *  an answer. */
export type Shared = { images: number; bytes: number; file?: string; path?: string } | { problems: PackProblem[] } | { gallery: true };
export async function sharePack(id: string, check: boolean): Promise<Shared | null> {
  const m = await ask({ type: 'packs.share', pack: id, ...(check ? { check: true } : {}) }, GALLERY_TIMEOUT_MS);
  if (m?.type !== 'packs.shared') return null;
  if (m.gallery) return { gallery: true };
  if (m.problems?.length) return { problems: m.problems };
  return { images: m.images ?? 0, bytes: m.bytes ?? 0, ...(m.file ? { file: m.file } : {}), ...(m.path ? { path: m.path } : {}) };
}

export function resetPacksForTests(): void { turn++; reading++; galleryReads++; images = new Map(); made = []; wornFrom = ''; previews.clear(); setPack(null); state = nothing(); listeners.forEach(l => l()); }
