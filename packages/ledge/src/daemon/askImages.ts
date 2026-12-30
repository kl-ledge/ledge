import { constants } from 'node:fs';
import { open, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { ASK_IMAGES_MAX, CAPTURE_RAW_MAX, type AskImage, type AttachmentRef, type HumanAsk } from '@ledge/protocol';
import { imageInfo } from '../imageInfo.js';
import { AttachmentError } from './attachments.js';
import type { Reduced } from './captureReducer.js';

/**
 * The images a rig's question cites by their path (docs/mockups/ledge-issue-cards.html, 5), so that the person sees them where they
 * answer. The agent wrote the text: a path is only ever read as a picture, by its bytes, and shown to the person alone.
 */

/** Paths looked at in one ask: past it, the rest stays text. */
const CITED_MAX = 40;
const PATH_MAX = 1024;
/** The files kept in memory, the oldest leaving first. */
const KEPT_MAX = 500;
const IMAGE = /\.(?:png|jpe?g|webp|gif)$/i;

/** The image paths of a text, as written: absolute, under `~/`, or relative; never a URL nor a network share. */
export function citedImages(text: string): string[] {
  const found = new Set<string>();
  // A path in backticks may hold spaces; the words of a sentence do not.
  const quoted = [...text.matchAll(/`([^`\n]+)`/g)].map(x => x[1]!.trim()).filter(x => /\s/.test(x) && /^(?:~?\/|\.{1,2}\/)/.test(x));
  for (const raw of [...quoted, ...text.match(/[^\s"'`<>()[\]{}|,;«»“”*?]+/g) ?? []]) {
    if (found.size >= CITED_MAX) break;
    const p = raw.replace(/[.:!…]+$/, '');
    if (p.length > PATH_MAX || !IMAGE.test(p) || p.includes('\0') || /^[\\/]{2}/.test(p) || /^[a-z][a-z0-9+.-]*:/i.test(p)) continue;
    found.add(p);
  }
  return [...found];
}

export interface AskImagesDeps {
  /** The folders of a seat's sessions, which its relative paths start from. */ dirsOf: (seat: string) => readonly string[];
  reduce: (raw: Buffer) => Promise<Reduced>;
  put: (image: Buffer, preview: Buffer | undefined) => Promise<AttachmentRef>;
  /** Whether the store still has an image: it drops those nothing refers to. */ has: (id: string) => boolean;
  /** Called when images came after their ask was listed. */ ready: () => void;
  home?: string;
}

export interface AskImages {
  /** The ask with the images known so far. What is not is read meanwhile, so a question never waits for its pictures. */
  withImages(ask: HumanAsk): HumanAsk;
  /** The stored images of the last asks given, which the store must keep. */ ids(): string[];
}

type Got = { stamp: string; ref: AttachmentRef | null };

export function createAskImages(deps: AskImagesDeps): AskImages {
  const home = deps.home ?? homedir();
  /** By real file: its picture, or null for one that cannot be shown, until the file changes. */
  const files = new Map<string, Got>();
  /** By ask: the text its images were read from, and those found. */
  const asks = new Map<string, { text: string; images: AskImage[]; reading?: true }>();

  async function pictureAt(path: string): Promise<{ file: string; ref: AttachmentRef | null } | null> {
    let file: string;
    try { file = await realpath(path); } catch { return null; }
    // Opened once, so that what is checked is what is read; without blocking, as a path may name a pipe.
    const h = await open(file, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0)).catch(() => null);
    if (!h) return null;
    try {
      const s = await h.stat();
      if (!s.isFile()) return null;
      const stamp = `${s.mtimeMs}:${s.size}`, known = files.get(file);
      if (known?.stamp === stamp && (!known.ref || deps.has(known.ref.id))) return { file, ref: known.ref };
      let ref: AttachmentRef | null = null;
      if (s.size > 0 && s.size <= CAPTURE_RAW_MAX) {
        const raw = await h.readFile();
        if (imageInfo(raw)) {
          try {
            const { image, preview } = await deps.reduce(raw);
            ref = await deps.put(image, preview);
          } catch (e) {
            // A picture that can be shown but was not, such as a full disk, is tried again at the next read.
            if (!(e instanceof AttachmentError) || e.reason === 'unreadable') return null;
          }
        }
      }
      files.delete(file);
      files.set(file, { stamp, ref });
      if (files.size > KEPT_MAX) files.delete(files.keys().next().value!);
      return { file, ref };
    } catch { return null; } finally { await h.close().catch(() => {}); }
  }

  async function read(ask: HumanAsk, text: string): Promise<AskImage[]> {
    const out: AskImage[] = [], met = new Set<string>();
    for (const cited of citedImages(text)) {
      if (out.length >= ASK_IMAGES_MAX) break;
      const p = cited.startsWith('~/') ? join(home, cited.slice(2)) : cited;
      for (const at of isAbsolute(p) ? [p] : deps.dirsOf(ask.from.seat).map(d => resolve(d, p))) {
        const got = await pictureAt(at);
        if (!got) continue;
        if (got.ref && !met.has(got.ref.id)) { met.add(got.ref.id); out.push({ ...got.ref, path: cited }); }
        break;
      }
    }
    return out;
  }

  return {
    withImages(ask) {
      const text = [ask.body, ask.detail ?? '', ask.evidenceRef ?? ''].join('\n');
      if (citedImages(text).length === 0) { asks.delete(ask.id); return ask; }
      const known = asks.get(ask.id), entry = known?.text === text ? known : { text, images: [] as AskImage[] };
      asks.delete(ask.id);
      asks.set(ask.id, entry);
      if (asks.size > KEPT_MAX) asks.delete(asks.keys().next().value!);
      if (!entry.reading) {
        entry.reading = true;
        void read(ask, text).then(images => {
          const changed = images.map(i => i.id).join() !== entry.images.map(i => i.id).join();
          entry.images = images;
          if (changed && asks.get(ask.id) === entry) deps.ready();
        }).catch(() => {}).finally(() => { delete entry.reading; });
      }
      return entry.images.length ? { ...ask, images: entry.images } : ask;
    },
    ids: () => [...asks.values()].flatMap(a => a.images.map(i => i.id))
  };
}
