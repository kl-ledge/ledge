import { randomUUID } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { chmod, mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { ForgeDeskEntrySchema, MandateSchema, MergeEndSchema, PR_TEXTS_MAX, prKey, PrTextSchema, type ForgeDeskChange, type ForgeDeskMessage, type ForgeTextSet, type Mandate, type PrText, type PullRequest } from '@ledge/protocol';
import { z } from 'zod';
import { renameRetry } from '../../fs-retry.js';
import { log } from '../../log.js';
import { ForgeRefusal } from './types.js';

/**
 * What the owner did with the pull and merge requests, on this machine (docs/superpowers/specs/2026-12-31-mr-pr-design.md, §8): the ones
 * hidden, the files marked « Vu » and the texts of the review being written, by the request's web address so that every window, and every
 * machine that reads it, share them. Nothing here goes to a forge: `publish.ts` sends the texts and marks them here.
 */

/** How long an entry outlives its request, once closed or no longer listed by a forge that does answer. */
export const DESK_KEEP_MS = 7 * 24 * 60 * 60_000;
/** Bounds of the file: requests, and files marked in one request. Past them a change is refused, never another one forgotten. */
export const DESK_REQUESTS_MAX = 2000;
export const DESK_SEEN_MAX = 5000;

/**
 * `listed`: this daemon has read the request itself. One only another machine reads is never taken for gone, as nothing here could tell.
 * `goneAt`: since when it is closed, or no longer listed.
 */
const TextSchema = PrTextSchema.extend({ /** When it last went to the forge, to find it there when no answer came. */ sentAt: z.number().optional(),
  /** How many comments its thread had when an agent wrote it, to tell a later answer. */ answers: z.number().optional(),
  /** The owner corrected or kept this text of an agent: it is no longer written over. Only set on another commit, it still is. */ touched: z.literal(true).optional() });
export type DeskText = z.infer<typeof TextSchema>;
/** A mandate and what only the daemon needs of it: `prompt`, the owner's words; `copies`, every folder made for the request, removed when it
 *  is over; `since`, the forge's time of the last comment when it was handed over; `tried`: the merge was asked for, and never is again. */
const DeskMandateSchema = MandateSchema.extend({ prId: z.string(), prompt: z.string(), copies: z.array(z.string()), folder: z.string().optional(), since: z.string().optional(), tried: z.literal(true).optional(),
  /** The request's title when it was handed over. */ title: z.string().optional(),
  /** How the merge asked for ahead ended, until the owner saw it. */ ended: MergeEndSchema.optional() });
export type DeskMandate = z.infer<typeof DeskMandateSchema>;
const EntrySchema = ForgeDeskEntrySchema.extend({ mandate: DeskMandateSchema.optional(), texts: z.array(TextSchema).optional(), listed: z.literal(true).optional(), goneAt: z.string().optional() });
type Entry = z.infer<typeof EntrySchema>;
const FileSchema = z.object({ version: z.literal(1), requests: z.record(z.unknown()) });
/** What can be read of an entry: one part of it that cannot does not take the others, nor the other requests, with it. */
function salvage(raw: unknown): Entry | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const { mandate, texts, ...rest } = raw as Record<string, unknown>;
  const base = EntrySchema.omit({ mandate: true, texts: true }).safeParse(rest), m = DeskMandateSchema.safeParse(mandate);
  const kept = Array.isArray(texts) ? texts.flatMap(t => { const p = TextSchema.safeParse(t); return p.success ? [p.data] : []; }) : [];
  return { ...(base.success ? base.data : {}), ...(kept.length ? { texts: kept } : {}), ...(m.success ? { mandate: m.data } : {}) };
}

export interface ForgeDesk {
  state(): ForgeDeskMessage;
  onChange(cb: () => void): () => void;
  /** Applies a change and writes the file; throws when it could not be kept, the change then undone. */
  set(url: string, change: ForgeDeskChange): Promise<void>;
  /** Writes one text of the review of a request, and gives its id. Throws ForgeRefusal for one on its way (`busy`) or sent
   *  (`not_offered`), or the disk's error, nothing then changed. An unsure one can only be dropped. */
  setText(url: string, text: ForgeTextSet['text']): Promise<string>;
  /** The texts of a request, as kept. */
  texts(url: string): DeskText[];
  /** Marks texts as they go. When the disk refuses it, the change is undone and it throws; `happened`: it stays in memory, as it is true. */
  mark(url: string, ids: readonly string[], change: Pick<PrText, 'state'> & Partial<Pick<DeskText, 'error' | 'forgeId' | 'sentAt'>>, happened?: boolean): Promise<void>;
  /** Keeps an agent's text as `proposed`, in place of its own earlier one there that the owner has not kept. Throws ForgeRefusal once kept. */
  propose(url: string, text: Pick<DeskText, 'at' | 'body' | 'why' | 'level' | 'headSha' | 'by' | 'answers'>): Promise<string>;
  /** Puts a text back to sort, with the reason; one on its way is left alone. */
  resort(url: string, id: string, note: NonNullable<PrText['note']>, answers?: number): Promise<void>;
  /** The requests handed to an agent, by key. */
  mandates(): Array<[string, DeskMandate]>;
  mandate(url: string): DeskMandate | undefined;
  /** Since when a request is over, or left the lists of a forge that answered in full. */ goneAt(url: string): string | undefined;
  /** Changes a request's mandate, or gives it one. As `mark` when the disk refuses it. */
  setMandate(url: string, m: DeskMandate, happened?: boolean): Promise<void>;
  /** The owner cannot change these texts until the function given back is called. */
  hold(url: string, ids: readonly string[]): () => void;
  /** Drops the entries whose request is gone. `hosts`: the forges whose lists were all read; the others' entries are left alone. */
  sync(prs: readonly PullRequest[], hosts: ReadonlySet<string>): void;
}

/** Where a text goes, as one word: an agent has one text there at a time. */
export const placeOf = (at: PrText['at']): string => (at.kind === 'reply' ? `reply ${at.threadId}` : at.kind === 'line' ? `line ${at.side} ${at.line} ${at.path}` : at.kind);
const titleOf = (at: PrText['at']): string | undefined => (at.kind === 'request' ? at.title : undefined);
const hostOf = (key: string): string => { try { return new URL(key).host; } catch { return ''; } };

export function createForgeDesk(path: string, now: () => number = Date.now): ForgeDesk {
  let requests = new Map<string, Entry>();
  let text: string | null = null;
  /** The file is there and could not be read: writing would lose what it holds. */
  let unread: string | null = null;
  /** A part was left out, and the file as it was is beside: written again without that part. */
  let mended = false;
  try { text = readFileSync(path, 'utf8'); } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') { unread = (e as Error).message; log(`forge desk: not read: ${unread}`); } }
  if (text !== null) {
    try {
      let whole = true;
      for (const [key, raw] of Object.entries(FileSchema.parse(JSON.parse(text)).requests)) {
        const e = EntrySchema.safeParse(raw), entry = e.success ? e.data : salvage(raw);
        if (!e.success) whole = false;
        if (entry && Object.keys(entry).length) requests.set(key, entry);
      }
      if (!whole) {
        const beside = `${path}.broken-${now()}`;
        log(`forge desk: a part of ${path} cannot be read: the rest is kept, and the file as it was beside, as ${beside}`);
        try { writeFileSync(beside, text, { mode: 0o600 }); mended = true; } catch (e) { log(`forge desk: ${beside} not written: ${(e as Error).message}`); }
      }
    }
    catch {
      const aside = `${path}.broken-${now()}`;
      try { renameSync(path, aside); log(`forge desk: ${path} cannot be read, set aside as ${aside}`); }
      catch (e) { log(`forge desk: ${path} cannot be read, and was not set aside: ${(e as Error).message}`); }
    }
  }
  // On its way when the daemon stopped: nobody knows whether it arrived.
  for (const e of requests.values()) for (const t of e.texts ?? []) if (t.state === 'sending') t.state = 'unsure';
  const held = new Set<string>();
  const listeners = new Set<() => void>();
  let writing: Promise<unknown> = Promise.resolve();
  /** Writes the file whole, one write after the other, with what the desk holds when its turn comes. */
  const write = (): Promise<void> => {
    if (unread !== null) return Promise.reject(new Error(unread));
    const next = writing.then(async () => {
      await mkdir(dirname(path), { recursive: true, mode: 0o700 });
      const tmp = `${path}.tmp`;
      await writeFile(tmp, JSON.stringify({ version: 1, requests: Object.fromEntries(requests) }), { mode: 0o600 });
      await chmod(tmp, 0o600);
      await renameRetry(tmp, path);
    });
    writing = next.catch(() => undefined);
    return next;
  };
  if (mended) void write().catch((e: Error) => log(`forge desk: ${path} not written again: ${e.message}`));
  const changed = () => { for (const cb of listeners) cb(); };
  /** One entry replaced, or dropped once it says nothing any more. */
  const put = (key: string, e: Entry | undefined): void => {
    if (e && (e.hidden !== undefined || Object.keys(e.seen ?? {}).length || e.texts?.length || e.mandate)) requests.set(key, e); else requests.delete(key);
  };

  /** Replaces one text by what it is now, whatever else changed in its request meanwhile; undefined: takes it out. */
  const putText = (key: string, id: string, t: DeskText | undefined): void => {
    const cur = requests.get(key), texts = cur?.texts ?? [];
    const next = texts.some(x => x.id === id) ? texts.flatMap(x => (x.id !== id ? [x] : t ? [t] : [])) : t ? [...texts, t] : texts;
    const { texts: _t, ...rest } = cur ?? {};
    put(key, { ...rest, ...(next.length ? { texts: next } : {}) });
  };
  /** Not worth keeping once its request is over: gone to the forge, put aside, or never written. */
  const done = (t: DeskText): boolean => t.state === 'sent' || t.state === 'dropped' || !t.body.trim();

  return {
    state() {
      const hidden: Record<string, string> = {}, seen: Record<string, Record<string, string>> = {}, texts: Record<string, PrText[]> = {}, mandates: Mandate[] = [];
      for (const [k, e] of requests) {
        if (e.texts?.length) texts[k] = e.texts.map(({ sentAt: _s, answers: _a, touched: _t, ...t }) => t);
        if (e.mandate) { const { prId: _i, prompt: _p, copies: _c, folder: _f, since: _w, tried: _t, title: _n, ended: _e, ...m } = e.mandate; mandates.push(m); }
        if (e.hidden !== undefined) hidden[k] = e.hidden; if (e.seen && Object.keys(e.seen).length) seen[k] = e.seen;
      }
      return { type: 'forge.desk', hidden, seen, ...(Object.keys(texts).length ? { texts } : {}), ...(mandates.length ? { mandates } : {}) };
    },
    onChange(cb) { listeners.add(cb); return () => { listeners.delete(cb); }; },
    async set(url, change) {
      const key = prKey(url), had = requests.get(key);
      if (!had && requests.size >= DESK_REQUESTS_MAX) throw new Error('too many requests are kept');
      const next: Entry = { ...had };
      if (change.hidden === null) delete next.hidden; else if (change.hidden !== undefined) next.hidden = change.hidden;
      if (change.seen) {
        const files = new Map(Object.entries(had?.seen ?? {}));
        if (change.seen.print === null) files.delete(change.seen.path); else files.set(change.seen.path, change.seen.print);
        if (files.size > DESK_SEEN_MAX) throw new Error('too many files are marked in this request');
        next.seen = Object.fromEntries(files);
      }
      put(key, next);
      try { await write(); }
      catch (e) {
        // Only this change is taken back: another made while the file was written stays.
        const cur: Entry = { ...requests.get(key) };
        if (change.hidden !== undefined) { if (had?.hidden === undefined) delete cur.hidden; else cur.hidden = had.hidden; }
        if (change.seen) {
          const files = new Map(Object.entries(cur.seen ?? {})), old = had?.seen?.[change.seen.path];
          if (old === undefined) files.delete(change.seen.path); else files.set(change.seen.path, old);
          cur.seen = Object.fromEntries(files);
        }
        put(key, cur);
        throw e;
      }
      changed();
    },
    texts(url) { return (requests.get(prKey(url))?.texts ?? []).map(t => ({ ...t })); },
    async setText(url, { id, ...text }) {
      const key = prKey(url), texts = requests.get(key)?.texts ?? [], had = id === undefined ? undefined : texts.find(t => t.id === id);
      if (id !== undefined && !had) throw new ForgeRefusal('unavailable', 'this text is no longer kept');
      if (had?.state === 'sent') throw new ForgeRefusal('not_offered', 'this text was sent');
      if (had && (held.has(had.id) || had.state === 'sending' || (had.state === 'unsure' && text.state !== 'dropped'))) throw new ForgeRefusal('busy', 'this text is on its way');
      if (!had && (texts.length >= PR_TEXTS_MAX || (!requests.has(key) && requests.size >= DESK_REQUESTS_MAX))) throw new ForgeRefusal('not_offered', 'too many texts are kept');
      const next: DeskText = { id: had?.id ?? randomUUID(), by: had?.by ?? 'owner', ...(had?.why !== undefined ? { why: had.why } : {}), ...(had?.level ? { level: had.level } : {}), ...(had?.answers !== undefined ? { answers: had.answers } : {}), ...(had && had.by !== 'owner' && (had.touched || text.state === 'kept' || text.body !== had.body || titleOf(text.at) !== titleOf(had.at)) ? { touched: true as const } : {}), ...text };
      putText(key, next.id, next);
      try { await write(); }
      catch (e) { if (requests.get(key)?.texts?.find(t => t.id === next.id) === next) putText(key, next.id, had); throw e; }
      changed();
      return next.id;
    },
    async mark(url, ids, change, happened) {
      const key = prKey(url), before = (requests.get(key)?.texts ?? []).filter(t => ids.includes(t.id));
      for (const { error: _e, ...t } of before) putText(key, t.id, { ...t, ...change });
      try { await write(); }
      catch (e) {
        if (!happened) for (const t of before) putText(key, t.id, t);
        else changed();
        throw e;
      }
      changed();
    },
    async propose(url, text) {
      const key = prKey(url), texts = requests.get(key)?.texts ?? [], place = placeOf(text.at);
      const mine = texts.filter(t => t.by === text.by && placeOf(t.at) === place);
      if (mine.some(t => held.has(t.id) || ['kept', 'sending', 'unsure', 'failed'].includes(t.state) || (t.touched && t.state === 'proposed'))) throw new ForgeRefusal('not_offered', 'the owner already kept your text there');
      const had = mine.find(t => t.state === 'proposed');
      if (!had && (texts.length >= PR_TEXTS_MAX || (!requests.has(key) && requests.size >= DESK_REQUESTS_MAX))) throw new ForgeRefusal('not_offered', 'too many texts are kept');
      const next: DeskText = { id: had?.id ?? randomUUID(), ...text, state: 'proposed' };
      putText(key, next.id, next);
      try { await write(); }
      catch (e) { if (requests.get(key)?.texts?.find(t => t.id === next.id) === next) putText(key, next.id, had); throw e; }
      changed();
      return next.id;
    },
    async resort(url, id, note, answers) {
      const key = prKey(url), t = requests.get(key)?.texts?.find(x => x.id === id);
      if (!t || held.has(id) || !(t.state === 'kept' || t.state === 'proposed' || t.state === 'failed')) return;
      putText(key, id, { ...t, state: 'proposed', note, ...(answers !== undefined ? { answers } : {}) });
      changed();
      await write();
    },
    mandates: () => [...requests].flatMap(([k, e]) => (e.mandate ? [[k, { ...e.mandate }] as [string, DeskMandate]] : [])),
    mandate(url) { const m = requests.get(prKey(url))?.mandate; return m && { ...m }; },
    goneAt: url => requests.get(prKey(url))?.goneAt,
    async setMandate(url, m, happened) {
      const key = prKey(url), had = requests.get(key)?.mandate;
      if (!requests.has(key) && requests.size >= DESK_REQUESTS_MAX) throw new ForgeRefusal('not_offered', 'too many requests are kept');
      put(key, { ...requests.get(key), mandate: m });
      try { await write(); }
      catch (e) {
        const { mandate: now, ...rest } = requests.get(key) ?? {};
        if (!happened && now === m) put(key, { ...rest, ...(had ? { mandate: had } : {}) }); else changed();
        throw e;
      }
      changed();
    },
    hold(url, ids) {
      for (const id of ids) held.add(id);
      return () => { for (const id of ids) held.delete(id); };
    },
    sync(prs, hosts) {
      const by = new Map(prs.map(p => [prKey(p.url), p] as const));
      let moved = false, dropped = false;
      for (const [key, e] of [...requests]) {
        const p = by.get(key);
        const closed = p && (p.state === 'merged' || p.state === 'closed');
        // Not listed: gone only when this daemon listed it once, and its forge answered in full.
        const goneAt = closed ? p.updatedAt : p ? undefined : e.goneAt ?? (e.listed && hosts.has(hostOf(key)) ? new Date(now()).toISOString() : undefined);
        if (goneAt !== undefined && now() - Date.parse(goneAt) >= DESK_KEEP_MS && (p || hosts.has(hostOf(key)))) {
          // What the owner wrote and never sent is not lost with the request.
          const left = (e.texts ?? []).filter(t => !done(t));
          // A copy still there is not forgotten: nothing else says where it is.
          const mandate = e.mandate?.copies.length ? e.mandate : undefined;
          if (mandate && left.length === (e.texts?.length ?? 0) && e.hidden === undefined && !e.seen) continue;
          if (mandate) { requests.set(key, { ...(left.length ? { texts: left } : {}), mandate, goneAt, ...(e.listed ? { listed: true as const } : {}) }); moved = dropped = true; continue; }
          if (left.length && left.length === e.texts!.length && !e.mandate && e.hidden === undefined && !e.seen) continue;
          if (left.length) requests.set(key, { texts: left, goneAt, ...(e.listed ? { listed: true as const } : {}) }); else requests.delete(key);
          moved = dropped = true; continue;
        }
        if (goneAt === e.goneAt && (!p || e.listed)) continue;
        const { goneAt: _g, ...rest } = e;
        requests.set(key, { ...rest, ...(p ? { listed: true as const } : {}), ...(goneAt !== undefined ? { goneAt } : {}) });
        moved = true;
      }
      if (moved) void write().catch(err => log(`forge desk: not kept: ${(err as Error).message}`));
      if (dropped) changed();
    }
  };
}
