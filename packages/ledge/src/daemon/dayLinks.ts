import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { z } from 'zod';
import { heirsOf, LINKS_MAX, mergeLinks, SessionLinkSchema, type ServerMessage, type Session, type SessionLink, type ThreadItem } from '@ledge/protocol';
import { renameRetry } from '../fs-retry.js';
import { log } from '../log.js';

const SAVE_MS = 1000;
/** A change waits this long at most for its save, however steady the traffic. */
const SAVE_MAX_MS = 5000;
/** The day is looked at again this often at least: a timer set for midnight comes late after the computer slept or its clock moved. */
const DAY_CHECK_MS = 60_000;

/** `seen`: each message counted, by `<session id>/<item id>`, with its two sessions and its date, to count it once and take it back if it fails.
 *  `open`: a sent message its recipient has not read yet. */
const SeenSchema = z.object({ a: z.string(), b: z.string(), at: z.string(), open: z.literal(true).optional() });
const FileSchema = z.object({ day: z.string(), links: z.array(SessionLinkSchema), seen: z.record(z.string(), SeenSchema) });

/** Whether an item is an exchange counted on this side, and whether it failed; undefined for any other item. */
function exchangeOf(item: ThreadItem): 'made' | 'failed' | undefined {
  if (item.kind === 'sent') return item.status === 'failed' ? 'failed' : 'made';
  // Paired with its sent item, it is the same message, counted from the sender's side.
  if (item.kind === 'received') return item.sent === undefined ? 'made' : undefined;
  // Work handed over, on the giver's side only: a Ledge task, or the seat's own OpenRig row.
  if (item.kind !== 'notice' || !item.outgoing) return undefined;
  if (item.taskOp !== undefined) return item.taskOp === 'give' || item.taskOp === 'pass' ? 'made' : undefined;
  if (item.rig?.kind !== 'handoff') return undefined;
  return item.status === 'refused' ? 'failed' : 'made';
}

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
  private lastSaveTimer: NodeJS.Timeout | undefined;
  private unsaved = false;
  private writing: Promise<void> = Promise.resolve();

  constructor(o: { file: string; now?: () => Date }) {
    this.file = o.file; this.now = o.now ?? (() => new Date());
    this.day = dayOf(this.now());
    this.watchDay();
  }

  /** Reads today's file, then completes it with `seed` (each session's items), which gives today's start without one. */
  async load(seed: () => Iterable<[id: string, items: ThreadItem[]]>): Promise<void> {
    let kept: z.infer<typeof FileSchema> | undefined;
    try { kept = FileSchema.parse(JSON.parse(await readFile(this.file, 'utf8'))); }
    catch (e) {
      // A file that cannot be read counts as none: the histories hold most of the day. Its error's kind only is logged, as a parser quotes the file.
      const { code, name } = e as NodeJS.ErrnoException;
      if (code !== 'ENOENT') log(`day's links unreadable, rebuilt from the histories: ${code ?? name}`);
    }
    if (kept?.day === this.day) {
      this.links = new Map(kept.links.map(l => [pairKey(l), l]));
      this.seen = new Map(Object.entries(kept.seen));
    }
    // With today's file, what is already counted stays so: the histories add what a kill left unsaved, and say which messages
    // the restart failed (those still being sent).
    for (const [id, items] of seed()) for (const item of items) this.note(id, item);
  }

  /** Counts an exchange between two sessions (a message, a task handed over), at most once however many times its item
   *  changes; a failed one no longer counts. */
  note(id: string, item: ThreadItem): void {
    this.checkDay();
    const exchange = exchangeOf(item);
    if (!exchange || (item.kind !== 'sent' && item.kind !== 'received' && item.kind !== 'notice')) return;
    const key = `${id}/${item.id}`, before = this.seen.get(key);
    if (exchange === 'failed') { if (before) this.takeBack(key, before); return; }
    if (before?.open && item.kind === 'sent' && item.status === 'read') { this.close(key, before); return; }
    const date = new Date(item.at);
    if (!item.peer || item.peer === id || dayOf(date) !== this.day) return;
    const at = date.toISOString();
    // A session found again under its id (an OpenRig seat) starts its turns over: a received item's id then names another message.
    if (before && (item.kind !== 'received' || before.at === at)) return;
    const pair = id < item.peer ? { a: id, b: item.peer } : { a: item.peer, b: id };
    const cleared = item.kind === 'received' ? this.openFrom(item.peer, pair, at) : undefined;
    this.seen.set(key, { ...pair, at, ...(item.kind === 'sent' && item.status !== 'read' ? { open: true as const } : {}) });
    if (cleared) { this.close(...cleared); return; }
    const link = this.links.get(pairKey(pair));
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
    this.stopSaving();
    return this.writing = this.writing.then(() => this.write());
  }

  stop(): void { clearTimeout(this.dayTimer); this.dayTimer = undefined; this.stopSaving(); }

  /** The oldest message `from` sent to the other of `pair` by `at` and not read yet: a received item without its sent one is
   *  that message when the sender's `/clear` took its card away. */
  private openFrom(from: string, pair: { a: string; b: string }, at: string): [key: string, message: z.infer<typeof SeenSchema>] | undefined {
    return [...this.seen].find(([key, m]) => m.open && m.at <= at && key.startsWith(`${from}/`) && pairKey(m) === pairKey(pair));
  }

  /** The message was read: no received item is it any more. The count stays as it is. */
  private close(key: string, { open: _open, ...message }: z.infer<typeof SeenSchema>): void {
    this.seen.set(key, message);
    this.saveSoon();
  }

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
    this.saveSoon();
    for (const l of this.listeners) { try { l(); } catch (e) { log(`links listener failed: ${(e as Error).message}`); } }
  }

  private saveSoon(): void {
    this.unsaved = true;
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => { void this.flush(); }, SAVE_MS).unref();
    this.lastSaveTimer ??= setTimeout(() => { void this.flush(); }, SAVE_MAX_MS).unref();
  }
  private stopSaving(): void {
    clearTimeout(this.saveTimer); clearTimeout(this.lastSaveTimer);
    this.saveTimer = this.lastSaveTimer = undefined;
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
