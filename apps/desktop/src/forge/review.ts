import { useCallback, useEffect, useRef, useState } from 'react';
import type { PrDetail, PrFile, PrText, PrTextAt, PrThread } from '@ledge/protocol';
import { diffRows, rowOfLine, type DiffRow } from './diffModel';

/** A line's comment of the user's review, their own or one an agent offers. */
export type LineText = PrText & { at: Extract<PrTextAt, { kind: 'line' }> };
/** What the local daemon is asked to keep: a new text without `id`, whose id it gives back. */
export type TextChange = Pick<PrText, 'at' | 'body' | 'headSha'> & { id?: string; state: 'proposed' | 'kept' | 'dropped' };
export type SaveText = (text: TextChange) => Promise<string>;

const GONE: ReadonlySet<PrText['state']> = new Set(['dropped', 'sent']);
/** Written by the user; every other one is a session's. */
export const isOwn = (x: PrText): boolean => x.by === 'owner';
const waiting = (texts: readonly PrText[]) => texts.filter(x => !GONE.has(x.state));
export const lineTexts = (texts: readonly PrText[]): LineText[] => waiting(texts).filter((x): x is LineText => x.at.kind === 'line');
/** The user's general message. */
export const generalText = (texts: readonly PrText[]): PrText | undefined => waiting(texts).find(x => isOwn(x) && x.at.kind === 'general');
/** What the agents offer and that is not sent yet: the user sorts it. */
export const agentTexts = (texts: readonly PrText[]): PrText[] => waiting(texts).filter(x => !isOwn(x));

/** Whether the line a comment is about is no longer there, or says something else: published, it would sit on another line. A file whose
 *  lines are not loaded cannot tell, and says no. */
export function lineGone(text: LineText, files: readonly PrFile[]): boolean {
  const file = files.find(f => f.path === text.at.path);
  if (!file) return true;
  return file.patch !== undefined && rowOfLine(diffRows(file.patch), text.at.line, text.at.code) < 0;
}
/** What a publication sends: kept, or stopped on their way the last time. */
export const toSend = (x: PrText): boolean => x.state === 'kept' || x.state === 'failed' || x.state === 'unsure' || x.state === 'sending';

/** Whether a text can go on the request as it is now: its line is still there and was read on this head, its thread still exists. */
export const canGo = (x: PrText, detail: PrDetail): boolean => toSend(x) && (x.at.kind === 'line' ? x.headSha === detail.pr.headSha && !lineGone(x as LineText, detail.files)
  : x.at.kind !== 'reply' || threadOf(x, detail) !== undefined);
export const threadOf = (x: PrText, detail: PrDetail): PrThread | undefined => { const at = x.at; return at.kind === 'reply' ? detail.threads.find(y => y.id === at.threadId) : undefined; };

/** The lines that can be commented, by their number after the change: the added and the unchanged ones of the request's whole change (the
 *  forge refuses a line out of it, which « Depuis ton passage » may show). */
export function commentable(file: PrFile, patch: string): ReadonlyMap<number, LineText['at']> {
  const place = (r: DiffRow & { new: number }): LineText['at'] => ({ kind: 'line', path: file.path, line: r.new, side: 'new', ...(r.kind === 'same' && r.old !== undefined ? { otherLine: r.old } : {}),
    ...(file.from ? { from: file.from } : {}), code: `${r.kind === 'add' ? '+' : ' '}${r.text}`.slice(0, 2000) });
  return new Map(diffRows(patch).filter((r): r is DiffRow & { new: number } => (r.kind === 'add' || r.kind === 'same') && r.new !== undefined).map(r => [r.new, place(r)]));
}

/** Where a comment written on an older head goes now: the same line, or the only one that still says the same; null when that cannot be
 *  told, and the user looks at it again. */
export function anchorOf(text: LineText, files: readonly PrFile[]): LineText['at'] | null {
  const file = files.find(f => f.path === text.at.path || f.from === text.at.path);
  if (file?.patch === undefined || !text.at.code) return null;
  const same = [...commentable(file, file.patch).values()].filter(x => x.code!.slice(1) === text.at.code!.slice(1));
  return same.find(x => x.line === text.at.line) ?? (same.length === 1 ? same[0]! : null);
}

/** How long after the last key a text is kept by the daemon. */
const WAIT_MS = 400;
/** A text being written, kept by the daemon as it is typed: one save at a time and in order, so a new text is made only once. What another
 *  window writes shows here, unless something is being typed. `state`: what a body typed is saved as;
 *  `over`: the text of that id has gone, and the field is for the next one. */
export function useWriting(text: PrText | undefined, save: (body: string, state: TextChange['state'], id?: string) => Promise<string>, state: (body: string) => TextChange['state'], over?: (id: string) => boolean) {
  const [body, setBody] = useState(text?.body ?? '');
  const [error, setError] = useState<unknown>(null);
  const live = useRef({ body, dirty: false, id: text?.id, save, state });
  live.current.save = save; live.current.state = state;
  const queue = useRef<Promise<unknown>>(Promise.resolve()), timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    if (live.current.dirty) return;
    live.current.id = text?.id; live.current.body = text?.body ?? '';
    setBody(live.current.body);
  }, [text?.id, text?.body]);
  useEffect(() => {
    const l = live.current;
    if (l.dirty || l.id === undefined || text || !over?.(l.id)) return;
    l.id = undefined; l.body = '';
    setBody('');
  });
  /** Saves what is written now, as `as` when it is given; resolves with the text's id, undefined when there is none. */
  const flush = useCallback((as?: TextChange['state']): Promise<string | undefined> => {
    clearTimeout(timer.current);
    const run = queue.current.then(async () => {
      const l = live.current, now = l.body;
      if (!l.dirty && as === undefined) return l.id;
      if (l.id === undefined && !now.trim()) { l.dirty = false; return undefined; }
      const to = as ?? l.state(now), id = await l.save(now, to, l.id);
      l.id = to === 'dropped' ? undefined : id;
      if (l.body === now) l.dirty = false;
      setError(null);
      return l.id;
    });
    queue.current = run.catch((e: unknown) => setError(e));
    return run;
  }, []);
  const write = (next: string) => {
    live.current.body = next; live.current.dirty = true;
    setBody(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { flush().catch(() => {}); }, WAIT_MS);
  };
  useEffect(() => () => { if (live.current.dirty) flush().catch(() => {}); }, [flush]);
  return { body, write, flush, error };
}

/** The review as the page holds it: its texts, how to keep one, and the head they are written on. */
export interface Review {
  texts: readonly PrText[]; save: SaveText; headSha: string;
  /** A failure in words. */
  reason(e: unknown): string;
}
/** How a review stands: the comments still to send, those to look at again because their line moved, and whether a last sending stopped. */
export function reviewState(detail: PrDetail, texts: readonly PrText[]) {
  const lines = lineTexts(texts), general = generalText(texts), gone = new Set(lines.filter(x => lineGone(x, detail.files)).map(x => x.id));
  const kept = lines.filter(x => toSend(x) && !gone.has(x.id));
  return { lines, general, gone, kept, stopped: [...kept, ...(general ? [general] : [])].filter(x => x.state === 'failed' || x.state === 'unsure') };
}
