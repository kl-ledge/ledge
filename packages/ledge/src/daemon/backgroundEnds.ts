import { open } from 'node:fs/promises';
import type { BackgroundCommand, Session } from '@ledge/protocol';
import { log } from '../log.js';
import { taskNotifications, withBackgroundList } from './state.js';
import type { Store } from './store.js';

// The ends of background commands that no hook told: one finished while the daemon was stopped (every update restarts it), or its
// hook was dropped. Claude Code writes them in its transcript whatever Ledge does.

const CHUNK = 1024 * 1024;
/** The most read of a transcript at once, from its end: some weigh hundreds of megabytes. */
const READ_MAX = 64 * CHUNK;
/** A short command may be over before the hook that dates it arrives. */
const MARGIN_MS = 60_000;
/** Failed reads in a row before a transcript is taken as gone. */
const TRIES = 3;

type Json = Record<string, unknown>;
const obj = (v: unknown): Json | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : undefined);
const parse = (line: string): Json | undefined => { try { return obj(JSON.parse(line)); } catch { return undefined; } };

/** The task and call ids a transcript's line says are over: a notification Claude Code gave, or a TaskStop that worked. Text that only quotes one says nothing. */
export function endedIn(line: string): string[] {
  if (!line.includes('<task-notification>') && !line.includes('Successfully stopped task')) return [];
  const e = parse(line);
  if (!e) return [];
  const stopped = obj(e.toolUseResult);
  if (typeof stopped?.message === 'string' && stopped.message.startsWith('Successfully stopped task')) {
    const id = stopped.task_id ?? stopped.shell_id;
    return typeof id === 'string' ? [id] : [];
  }
  const attachment = obj(e.attachment);
  const said = e.type === 'queue-operation' ? e.content : e.type === 'user' ? obj(e.message)?.content : attachment?.type === 'queued_command' ? attachment.prompt : undefined;
  if (typeof said !== 'string' || !said.trimStart().startsWith('<task-notification>')) return [];
  return taskNotifications(said).flatMap(n => [n.taskId, n.toolUseId].filter(id => id !== undefined));
}

/**
 * The ids over in a transcript, read from its end back to `floor` (a line's start), to a line older than `since` or to READ_MAX.
 * `end`: past the last whole line, the next read's floor.
 */
export async function readEnds(path: string, floor: number, since: number, max = READ_MAX): Promise<{ ids: string[]; end: number }> {
  const f = await open(path, 'r');
  try {
    const { size } = await f.stat();
    // Shorter than what was read: written anew.
    const from = size < floor ? 0 : floor, stop = Math.max(from, size - max);
    const ids: string[] = [];
    let end = from, whole = false, pos = size;
    /** The start of the lines read so far, whose own start is in an earlier piece. */
    let rest: Buffer[] = [];
    while (pos > stop) {
      const start = Math.max(stop, pos - CHUNK), buf = Buffer.alloc(pos - start);
      let got = 0;
      while (got < buf.length) { const { bytesRead } = await f.read(buf, got, buf.length - got, start + got); if (bytesRead === 0) throw new Error('transcript cut while read'); got += bytesRead; }
      pos = start;
      let piece = buf;
      if (!whole) {
        const last = buf.lastIndexOf(10);
        if (last < 0) continue;
        whole = true;
        end = start + last + 1;
        piece = buf.subarray(0, last);
      }
      // Cut at a newline's byte, never inside a character.
      const first = start === from ? -1 : piece.indexOf(10);
      if (first < 0 && start !== from) { rest.unshift(piece); continue; }
      const lines = Buffer.concat([piece.subarray(first + 1), ...rest]).toString('utf8').split('\n');
      rest = first < 0 ? [] : [piece.subarray(0, first)];
      for (const line of lines) ids.push(...endedIn(line));
      for (const line of lines) {
        const at = Date.parse(String(parse(line)?.timestamp));
        if (Number.isNaN(at)) continue;
        if (at < since) return { ids, end };
        break;
      }
    }
    return { ids, end };
  } finally { await f.close(); }
}

/**
 * Checks the background commands of the live Claude Code sessions against their transcripts: at the start, then each time one grew.
 * One said to be over leaves; any other stays, with its date, for as long as it takes.
 *
 * A command read from the journal whose transcript is missing or cannot be read leaves too: nothing says that it still runs, and its
 * end, if it came while the daemon was stopped, will never be told. Wrongly dropped, the agent looks available until that script ends;
 * wrongly kept, it would look at work for good. One heard since the start stays: its end will be heard as well.
 */
export function startBackgroundWatch({ store, intervalMs = 5000 }: { store: Store; intervalMs?: number }): { tick(): Promise<void>; stop(): void } {
  const journaled = new Set(store.all().flatMap(s => (s.background ?? []).map(c => c.id)));
  const watched = new Map<string, { path: string | undefined; end: number; over: Set<string>; failed: number }>();
  let running = false, stopped = false;

  async function check(s: Session): Promise<void> {
    const path = s.transcriptPath;
    let w = watched.get(s.id);
    if (!w || w.path !== path) { w = { path, end: 0, over: new Set(), failed: 0 }; watched.set(s.id, w); }
    let gone = (_c: BackgroundCommand): boolean => false;
    try {
      if (!path) throw new Error('no transcript');
      const read = await readEnds(path, w.end, Math.min(...s.background!.map(c => Date.parse(c.since))) - MARGIN_MS);
      w.end = read.end;
      w.failed = 0;
      for (const id of read.ids) w.over.add(id);
      const { over } = w;
      gone = c => over.has(c.id) || (c.taskId !== undefined && over.has(c.taskId));
    } catch (e) {
      if (++w.failed < TRIES) return;
      if (w.failed === TRIES) log(`background commands of ${s.id} not checked: ${(e as Error).message}`);
      gone = c => journaled.has(c.id);
    }
    // The session as it is now: hooks came in while the file was read.
    const now = store.get(s.id), kept = now?.background?.filter(c => !gone(c));
    if (!stopped && now && kept && kept.length < now.background!.length) store.upsert(withBackgroundList(now, kept));
  }

  async function tick(): Promise<void> {
    if (running) return;
    running = true;
    try {
      const live = store.all().filter(s => s.tool === 'claude' && s.state !== 'exited' && !s.archivedAt && s.background?.length);
      for (const id of watched.keys()) if (!live.some(s => s.id === id)) watched.delete(id);
      for (const s of live) await check(s);
    } catch (e) { log(`background watch failed: ${(e as Error).message}`); }
    finally { running = false; }
  }
  const timer = setInterval(() => void tick(), intervalMs);
  timer.unref?.();
  void tick();
  return { tick, stop: () => { stopped = true; clearInterval(timer); } };
}
