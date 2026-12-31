import { useCallback, useEffect, useRef, useState } from 'react';
import type { PrDetail, PrFile, PrText, PrTextAt } from '@ledge/protocol';
import { diffRows, rowOfLine, type DiffRow } from './diffModel';

/** A line's comment of the user's review. */
export type LineText = PrText & { at: Extract<PrTextAt, { kind: 'line' }> };
/** What the local daemon is asked to keep: a new text without `id`, whose id it gives back. */
export type TextChange = Pick<PrText, 'at' | 'body' | 'headSha'> & { id?: string; state: 'proposed' | 'kept' | 'dropped' };
export type SaveText = (text: TextChange) => Promise<string>;

const GONE: ReadonlySet<PrText['state']> = new Set(['dropped', 'sent']);
/** The user's own texts not sent yet. A session's are told apart by `by`. */
const own = (texts: readonly PrText[]) => texts.filter(x => x.by === 'owner' && !GONE.has(x.state));
export const lineTexts = (texts: readonly PrText[]): LineText[] => own(texts).filter((x): x is LineText => x.at.kind === 'line');
export const generalText = (texts: readonly PrText[]): PrText | undefined => own(texts).find(x => x.at.kind === 'general');

/** Whether the line a comment is about is no longer there, or says something else: published, it would sit on another line. A file whose
 *  lines are not loaded cannot tell, and says no. */
export function lineGone(text: LineText, files: readonly PrFile[]): boolean {
  const file = files.find(f => f.path === text.at.path);
  if (!file) return true;
  return file.patch !== undefined && rowOfLine(diffRows(file.patch), text.at.line, text.at.code) < 0;
}
/** What a publication sends: kept, or stopped on their way the last time. */
export const toSend = (x: PrText): boolean => x.state === 'kept' || x.state === 'failed' || x.state === 'unsure' || x.state === 'sending';

/** The lines that can be commented, by their number after the change: the added and the unchanged ones of the request's whole change (the
 *  forge refuses a line out of it, which « Depuis ton passage » may show). */
export function commentable(file: PrFile, patch: string): ReadonlyMap<number, LineText['at']> {
  const place = (r: DiffRow & { new: number }): LineText['at'] => ({ kind: 'line', path: file.path, line: r.new, side: 'new', ...(r.kind === 'same' && r.old !== undefined ? { otherLine: r.old } : {}),
    ...(file.from ? { from: file.from } : {}), code: `${r.kind === 'add' ? '+' : ' '}${r.text}`.slice(0, 2000) });
  return new Map(diffRows(patch).filter((r): r is DiffRow & { new: number } => (r.kind === 'add' || r.kind === 'same') && r.new !== undefined).map(r => [r.new, place(r)]));
}

/** Where a comment written on an older head goes now: the only line that still says the same, or, among lines that repeat, the only one
 *  between the same neighbours. `before`: the files of the head it was written on, when this page has read them. Null when that cannot be
 *  told, and the user looks at it again: a comment never goes to a line that only looks like its own. */
export function anchorOf(text: LineText, files: readonly PrFile[], before?: readonly PrFile[]): LineText['at'] | null {
  const file = files.find(f => f.path === text.at.path || f.from === text.at.path);
  if (file?.patch === undefined || !text.at.code) return null;
  const now = commentable(file, file.patch), same = [...now.values()].filter(x => x.code!.slice(1) === text.at.code!.slice(1));
  const old = before?.find(f => f.path === text.at.path);
  if (old?.patch !== undefined) {
    if (old.patch === file.patch) return same.find(x => x.line === text.at.line) ?? null;
    const was = commentable(old, old.patch), says = (of: ReadonlyMap<number, LineText['at']>, n: number) => of.get(n)?.code?.slice(1);
    const near = same.filter(x => [-1, 1].every(d => { const a = says(was, text.at.line + d); return a !== undefined && a === says(now, x.line + d); }));
    if (near.length === 1) return near[0]!;
  }
  // A brace or an empty line alone in the patch proves nothing: its own may have left it.
  return same.length === 1 && /\w/.test(text.at.code) ? same[0]! : null;
}

/** How long after the last key a text is kept by the daemon. */
const WAIT_MS = 400;
/** How long before a text that could not be kept is tried again. */
const RETRY_MS = 5000;
/** What is typed and the daemon has not kept yet, by field: closing the tab, or the daemon stopping meanwhile, does not lose it. */
const UNSAVED = new Map<string, string>();
/** A text being written, kept by the daemon as it is typed: one save at a time and in order, so a new text is made only once. What another
 *  window writes shows here, unless something is being typed. `state`: what a body typed is saved as;
 *  `field`: which field it is, over a reload of the page's parts; `over`: the text of that id has gone, and the field is for the next one. */
export function useWriting(field: string, text: PrText | undefined, save: (body: string, state: TextChange['state'], id?: string) => Promise<string>, state: (body: string) => TextChange['state'], over?: (id: string) => boolean) {
  const [left] = useState(() => (!text || text.state === 'proposed' || (text.at.kind === 'general' && text.state !== 'unsure' && text.state !== 'sending') ? UNSAVED.get(field) : undefined));
  const [body, setBody] = useState(left ?? text?.body ?? '');
  const [error, setError] = useState<unknown>(null);
  const live = useRef({ body, dirty: left !== undefined, id: text?.id, save, state, on: true });
  live.current.save = save; live.current.state = state;
  const queue = useRef<Promise<unknown>>(Promise.resolve()), timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    if (live.current.dirty) { live.current.id ??= text?.id; return; }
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
      if (l.id === undefined && !now.trim()) { l.dirty = false; UNSAVED.delete(field); return undefined; }
      const to = as ?? l.state(now), id = await l.save(now, to, l.id);
      l.id = to === 'dropped' ? undefined : id;
      if (l.body === now) { l.dirty = false; UNSAVED.delete(field); }
      setError(null);
      return l.id;
    });
    queue.current = run.catch((e: unknown) => {
      setError(e);
      if (!live.current.dirty || !live.current.on) return;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => { flush().catch(() => {}); }, RETRY_MS);
    });
    return run;
  }, [field]);
  const write = (next: string) => {
    live.current.body = next; live.current.dirty = true; UNSAVED.set(field, next);
    setBody(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { flush().catch(() => {}); }, WAIT_MS);
  };
  useEffect(() => {
    live.current.on = true;
    if (live.current.dirty) flush().catch(() => {});
    return () => { live.current.on = false; clearTimeout(timer.current); if (live.current.dirty) flush().catch(() => {}); };
  }, [flush]);
  return { body, write, flush, error };
}

/** Whether the request no longer changes the comment's file. */
export const fileGone = (text: LineText, files: readonly PrFile[]): boolean => !files.some(f => f.path === text.at.path || f.from === text.at.path);

/** Puts a comment that has no line any more at the end of the general message, then aside: in that order, so that it is always somewhere. */
export async function toGeneral(review: Review, id: string, body: string): Promise<void> {
  const general = generalText(review.texts), before = (UNSAVED.get(`${review.pr}:general`) ?? general?.body ?? '').trimEnd(), text = review.texts.find(x => x.id === id);
  await review.save({ ...(general ? { id: general.id } : {}), at: { kind: 'general' }, body: before ? `${before}\n\n${body}` : body, state: 'kept', headSha: review.headSha });
  if (text) await review.save({ id, at: text.at, body, state: 'dropped', headSha: text.headSha });
}

/** The review as the page holds it: its texts, how to keep one, and the head they are written on. */
export interface Review {
  /** The request's id. */
  pr: string;
  texts: readonly PrText[]; save: SaveText; headSha: string;
  /** A publication is on its way: its texts cannot be changed. */
  locked: boolean;
  /** A failure in words. */
  reason(e: unknown): string;
}
/** How a review stands: the comments still to send, those to look at again because their line moved, and whether a last sending stopped. */
export function reviewState(detail: PrDetail, texts: readonly PrText[]) {
  const lines = lineTexts(texts), general = generalText(texts), gone = new Set(lines.filter(x => lineGone(x, detail.files)).map(x => x.id));
  // One whose sending was cut off is named again whatever its line became: the daemon looks for it on the forge first.
  const kept = lines.filter(x => toSend(x) && (x.state === 'unsure' || !gone.has(x.id)));
  return { lines, general, gone, kept, stopped: [...kept, ...(general ? [general] : [])].filter(x => x.state === 'failed' || x.state === 'unsure') };
}
