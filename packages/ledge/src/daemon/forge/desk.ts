import { readFileSync, renameSync } from 'node:fs';
import { chmod, mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { ForgeDeskEntrySchema, prKey, type ForgeDeskChange, type ForgeDeskMessage, type PullRequest } from '@ledge/protocol';
import { z } from 'zod';
import { renameRetry } from '../../fs-retry.js';
import { log } from '../../log.js';

/**
 * What the owner did with the pull and merge requests, on this machine (docs/superpowers/specs/2026-12-31-mr-pr-design.md, §8): the ones
 * hidden and the files marked « Vu », by the request's web address so that every window, and every machine that reads it, share them.
 * Nothing here goes to a forge.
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
const EntrySchema = ForgeDeskEntrySchema.extend({ listed: z.literal(true).optional(), goneAt: z.string().optional() });
type Entry = z.infer<typeof EntrySchema>;
const FileSchema = z.object({ version: z.literal(1), requests: z.record(EntrySchema) });

export interface ForgeDesk {
  state(): ForgeDeskMessage;
  onChange(cb: () => void): () => void;
  /** Applies a change and writes the file; throws when it could not be kept, the change then undone. */
  set(url: string, change: ForgeDeskChange): Promise<void>;
  /** Drops the entries whose request is gone. `hosts`: the forges whose lists were all read; the others' entries are left alone. */
  sync(prs: readonly PullRequest[], hosts: ReadonlySet<string>): void;
}

const hostOf = (key: string): string => { try { return new URL(key).host; } catch { return ''; } };

export function createForgeDesk(path: string, now: () => number = Date.now): ForgeDesk {
  let requests = new Map<string, Entry>();
  let text: string | null = null;
  /** The file is there and could not be read: writing would lose what it holds. */
  let unread: string | null = null;
  try { text = readFileSync(path, 'utf8'); } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') { unread = (e as Error).message; log(`forge desk: not read: ${unread}`); } }
  if (text !== null) {
    try { requests = new Map(Object.entries(FileSchema.parse(JSON.parse(text)).requests)); }
    catch {
      const aside = `${path}.broken-${now()}`;
      try { renameSync(path, aside); log(`forge desk: ${path} cannot be read, set aside as ${aside}`); }
      catch (e) { log(`forge desk: ${path} cannot be read, and was not set aside: ${(e as Error).message}`); }
    }
  }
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
  const changed = () => { for (const cb of listeners) cb(); };
  /** One entry replaced, or dropped once it says nothing any more. */
  const put = (key: string, e: Entry | undefined): void => {
    if (e && (e.hidden !== undefined || Object.keys(e.seen ?? {}).length)) requests.set(key, e); else requests.delete(key);
  };

  return {
    state() {
      const hidden: Record<string, string> = {}, seen: Record<string, Record<string, string>> = {};
      for (const [k, e] of requests) { if (e.hidden !== undefined) hidden[k] = e.hidden; if (e.seen && Object.keys(e.seen).length) seen[k] = e.seen; }
      return { type: 'forge.desk', hidden, seen };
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
    sync(prs, hosts) {
      const by = new Map(prs.map(p => [prKey(p.url), p] as const));
      let moved = false, dropped = false;
      for (const [key, e] of [...requests]) {
        const p = by.get(key);
        const closed = p && (p.state === 'merged' || p.state === 'closed');
        // Not listed: gone only when this daemon listed it once, and its forge answered in full.
        const goneAt = closed ? p.updatedAt : p ? undefined : e.goneAt ?? (e.listed && hosts.has(hostOf(key)) ? new Date(now()).toISOString() : undefined);
        if (goneAt !== undefined && now() - Date.parse(goneAt) >= DESK_KEEP_MS && (p || hosts.has(hostOf(key)))) { requests.delete(key); moved = dropped = true; continue; }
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
