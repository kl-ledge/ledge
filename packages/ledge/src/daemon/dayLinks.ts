import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { z } from 'zod';
import { heirsOf, LINKS_MAX, mergeLinks, SessionLinkSchema, type ServerMessage, type Session, type SessionLink, type ThreadItem } from '@ledge/protocol';
import { renameRetry } from '../fs-retry.js';
import { log } from '../log.js';

const SAVE_MS = 1000;
/** The day is looked at again this often at least: a timer set for midnight comes late after the computer slept or its clock moved. */
const DAY_CHECK_MS = 60_000;

/** `seen`: each message counted, by `<session id>/<item id>`, with its two sessions and its date, to count it once and take it back if it fails. */
const SeenSchema = z.object({ a: z.string(), b: z.string(), at: z.string() });
const FileSchema = z.object({ day: z.string(), links: z.array(SessionLinkSchema), seen: z.record(z.string(), SeenSchema) });

/** The local date, `YYYY-MM-DD`. */
function dayOf(d: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}
const pairKey = (p: { a: string; b: string }): string => JSON.stringify([p.a, p.b]);

/**
 * The day's messages between sessions, counted apart from the histories: those are capped, and lose items to `/clear`. Kept
 * on disk, so that a restart loses none; the count starts over at local midnight.
 */
export class DayLinks {
  private readonly file: string;
  private readonly now: () => Date;
  private day: string;
  private links = new Map<string, SessionLink>();
  private seen = new Map<string, z.infer<typeof SeenSchema>>();
  private listeners = new Set<() => void>();
  private dayTimer: NodeJS.Timeout | undefined;
  private saveTimer: NodeJS.Timeout | undefined;
  private unsaved = false;
  private writing: Promise<void> = Promise.resolve();

  constructor(o: { file: string; now?: () => Date }) {
    this.file = o.file; this.now = o.now ?? (() => new Date());
    this.day = dayOf(this.now());
    this.watchDay();
  }

  /** Reads today's file; without one, `seed` (each session's items) gives today's start. */
  async load(seed: () => Iterable<[id: string, items: ThreadItem[]]>): Promise<void> {
    let kept: z.infer<typeof FileSchema> | undefined;
    try { kept = FileSchema.parse(JSON.parse(await readFile(this.file, 'utf8'))); }
    catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') { log(`day's links unreadable, starting empty: ${(e as Error).message}`); return; }
    }
    const today = kept?.day === this.day;
    if (kept && today) {
      this.links = new Map(kept.links.map(l => [pairKey(l), l]));
      this.seen = new Map(Object.entries(kept.seen));
    }
    // With today's file the histories only say which messages the restart failed (those still being sent).
    for (const [id, items] of seed()) for (const item of items) if (!today || (item.kind === 'sent' && item.status === 'failed')) this.note(id, item);
  }

  /** Counts a message between two sessions, at most once however many times its item changes; a failed one no longer counts. */
  note(id: string, item: ThreadItem): void {
    this.checkDay();
    // A received item paired with its sent one is the same message, counted from the sender's side.
    if (item.kind !== 'sent' && !(item.kind === 'received' && item.sent === undefined)) return;
    const key = `${id}/${item.id}`, before = this.seen.get(key);
    if (item.kind === 'sent' && item.status === 'failed') { if (before) this.takeBack(key, before); return; }
    const date = new Date(item.at);
    if (!item.peer || item.peer === id || dayOf(date) !== this.day) return;
    const at = date.toISOString();
    // A session found again under its id (an OpenRig seat) starts its turns over: a received item's id then names another message.
    if (before && (item.kind === 'sent' || before.at === at)) return;
    const pair = id < item.peer ? { a: id, b: item.peer } : { a: item.peer, b: id }, link = this.links.get(pairKey(pair));
    this.seen.set(key, { ...pair, at });
    this.links.set(pairKey(pair), { ...pair, n: (link?.n ?? 0) + 1, at: link && link.at > at ? link.at : at });
    this.changed();
  }

  /** The day's links as the clients get them: a relieved session's under the one that holds its seat, the most recent first past the cap. */
  message(sessions: readonly Session[], projectOf: (id: string) => string | null): Extract<ServerMessage, { type: 'links' }> {
    this.checkDay();
    const links = mergeLinks([...this.links.values()], heirsOf(sessions, projectOf));
    if (links.length > LINKS_MAX) links.sort((x, y) => (x.at < y.at ? 1 : x.at > y.at ? -1 : 0)).splice(LINKS_MAX);
    return { type: 'links', day: this.day, links };
  }

  /** Every change of the count, its restart at local midnight included. */
  onChange(fn: () => void): () => void { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  /** Writes what is not on disk yet; a failed write is logged, and tried again at the next change or flush. */
  flush(): Promise<void> {
    clearTimeout(this.saveTimer); this.saveTimer = undefined;
    return this.writing = this.writing.then(() => this.write());
  }

  stop(): void { clearTimeout(this.dayTimer); clearTimeout(this.saveTimer); this.dayTimer = this.saveTimer = undefined; }

  private takeBack(key: string, message: { a: string; b: string }): void {
    this.seen.delete(key);
    const pair = pairKey(message), link = this.links.get(pair);
    if (!link) return;
    if (link.n === 1) this.links.delete(pair);
    else {
      // The pair's date goes back to its last message that did leave.
      let at = '';
      for (const s of this.seen.values()) if (s.at > at && pairKey(s) === pair) at = s.at;
      this.links.set(pair, { ...link, n: link.n - 1, at: at || link.at });
    }
    this.changed();
  }

  /** Starts over once the local date is another one. */
  private checkDay(): void {
    const today = dayOf(this.now());
    if (today === this.day) return;
    this.day = today; this.links.clear(); this.seen.clear();
    this.changed();
  }

  private watchDay(): void {
    const now = this.now();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    this.dayTimer = setTimeout(() => { this.checkDay(); this.watchDay(); }, Math.max(1, Math.min(midnight.getTime() - now.getTime(), DAY_CHECK_MS)));
    this.dayTimer.unref();
  }

  private changed(): void {
    this.unsaved = true;
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => { void this.flush(); }, SAVE_MS);
    this.saveTimer.unref();
    for (const l of this.listeners) { try { l(); } catch (e) { log(`links listener failed: ${(e as Error).message}`); } }
  }

  private async write(): Promise<void> {
    if (!this.unsaved) return;
    this.unsaved = false;
    const tmp = `${this.file}.tmp`;
    try {
      await mkdir(dirname(this.file), { recursive: true });
      await writeFile(tmp, JSON.stringify({ day: this.day, links: [...this.links.values()], seen: Object.fromEntries(this.seen) }));
      await renameRetry(tmp, this.file);
    } catch (e) { this.unsaved = true; log(`day's links not saved: ${(e as Error).message}`); }
  }
}
