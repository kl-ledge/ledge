import { useCallback, useEffect, useRef, useState } from 'react';
import type { PrDetail, PrFile, PrText, PrTextAt, PrThread } from '@ledge/protocol';
import { CODE_MAX, diffRows, rowOfLine, type DiffRow } from './diffModel';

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
    ...(file.from ? { from: file.from } : {}), code: `${r.kind === 'add' ? '+' : ' '}${r.text}`.slice(0, CODE_MAX) });
  return new Map(diffRows(patch).filter((r): r is DiffRow & { new: number } => (r.kind === 'add' || r.kind === 'same') && r.new !== undefined).map(r => [r.new, place(r)]));
}

/** Where a comment written on an older head goes now. `sure`: its line is known for certain, by the files of the head it was written on
 *  (`before`, when this page has read them): the only line that says the same in both, or, when it repeats, the only one between the same
 *  neighbours. Not sure, it is a likely place the user confirms. Null when nothing can be told. */
export function anchorOf(text: LineText, files: readonly PrFile[], before?: readonly PrFile[]): { at: LineText['at']; sure: boolean } | null {
  const file = files.find(f => f.path === text.at.path || f.from === text.at.path);
  if (file?.patch === undefined || !text.at.code) return null;
  type Places = ReadonlyMap<number, LineText['at']>;
  const says = (of: Places, n: number) => of.get(n)?.code?.slice(1), alike = (of: Places) => [...of.values()].filter(x => x.code!.slice(1) === text.at.code!.slice(1));
  const now = commentable(file, file.patch), same = alike(now), old = before?.find(f => f.path === text.at.path);
  if (old?.patch !== undefined) {
    if (old.patch === file.patch) { const at = same.find(x => x.line === text.at.line); return at ? { at, sure: true } : null; }
    const was = commentable(old, old.patch);
    const near = same.filter(x => [-1, 1].every(d => { const a = says(was, text.at.line + d); return a !== undefined && a === says(now, x.line + d); }));
    if (near.length === 1) return { at: near[0]!, sure: true };
    // It was there more than once: the one left may well be another.
    if (alike(was).length > 1) return null;
  }
  // A brace or an empty line alone in the patch proves nothing: its own may have left it.
  return same.length === 1 && /\w/.test(text.at.code) ? { at: same[0]!, sure: old?.patch !== undefined } : null;
}

/** A comment just asked for on a line: its field is there at once, and stays the same one when the daemon gives the text its id. */
export interface Draft {
  /** Names the field, for as long as the page shows it. */
  key: string; at: LineText['at'];
  /** The comments there were on that line before it. */
  before: ReadonlySet<string>;
  id?: string;
  /** The daemon is making its text: a field shown again meanwhile waits for that one instead of making another. */
  making?: Promise<string>;
  /** The daemon's text has been shown: once it goes, so does the field. */
  shown?: boolean;
}
/** The new comments of each request, by its id: another tab of the page meanwhile does not lose what the daemon has not kept yet. */
const DRAFTS = new Map<string, readonly Draft[]>();
let drafted = 0;
export const newDraft = (at: LineText['at'], mine: readonly LineText[]): Draft => ({ key: `new:${++drafted}`, at, before: new Set(mine.map(x => x.id)) });
/** Whether something typed in a field is still to be kept. */
export const isUnsaved = (field: string): boolean => UNSAVED.has(field);
/** The new comments whose words are still to be kept, on opening the page again. */
export const draftsLeft = (pr: string): readonly Draft[] => (DRAFTS.get(pr) ?? []).filter(d => UNSAVED.has(`${pr}:${d.key}`));
export const holdDrafts = (pr: string, drafts: readonly Draft[]): void => { if (drafts.length) DRAFTS.set(pr, drafts); else DRAFTS.delete(pr); };
/** Whether nothing is written in it yet. */
export const isBlank = (pr: string, key: string, body: string): boolean => !(UNSAVED.get(`${pr}:${key}`) ?? body).trim();
/** The comments as the page shows them, each with its draft when it has one: a draft stands for its text until the daemon gives it, and the
 *  text that comes before its id is known is not shown beside it. */
export function withDrafts(mine: readonly LineText[], drafts: readonly Draft[], headSha: string): { texts: LineText[]; of: ReadonlyMap<string, Draft> } {
  const of = new Map<string, Draft>(), waiting = drafts.filter(d => d.id === undefined);
  for (const d of drafts) if (d.id !== undefined && mine.some(x => x.id === d.id)) of.set(d.id, d);
  const texts = mine.filter(x => of.has(x.id) || !isOwn(x) || !waiting.some(d => x.at.path === d.at.path && x.at.line === d.at.line && !d.before.has(x.id)));
  for (const d of drafts) {
    if (d.shown || (d.id !== undefined && of.has(d.id))) continue;
    of.set(d.key, d);
    texts.push({ id: d.key, at: d.at, body: '', headSha, by: 'owner', state: 'proposed' });
  }
  return { texts, of };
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
  const [left] = useState(() => (text?.state !== 'unsure' && text?.state !== 'sending' ? UNSAVED.get(field) : undefined));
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
      if (l.id === undefined && (as === 'dropped' || (as === undefined && !now.trim()))) { l.dirty = false; UNSAVED.delete(field); return undefined; }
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
  /** Adds a paragraph to what is written, whatever is still on its way; when it cannot be kept, it is taken out again. */
  const append = (more: string): Promise<unknown> => {
    const before = live.current.body.trimEnd(), next = before ? `${before}\n\n${more}` : more;
    write(next);
    return flush().catch((e: unknown) => { if (live.current.body === next) write(before); throw e; });
  };
  return { body, write, flush, append, error };
}

/** Whether the request no longer changes the comment's file. */
export const fileGone = (text: LineText, files: readonly PrFile[]): boolean => !files.some(f => f.path === text.at.path || f.from === text.at.path);

/** Puts a comment that has no line any more at the end of the general message, then aside: in that order, so that it is always somewhere. */
export async function toGeneral(review: Review, text: LineText, body: string): Promise<void> {
  await review.general.current!(body);
  await review.save({ id: text.id, at: text.at, body, state: 'dropped', headSha: text.headSha });
}

/** The review as the page holds it: its texts, how to keep one, and the head they are written on. */
export interface Review {
  /** The request's id. */
  pr: string;
  texts: readonly PrText[]; save: SaveText; headSha: string;
  /** A publication is on its way: its texts cannot be changed. */
  locked: boolean;
  /** Adds to the general message, through its field; null when there is none to add to. */
  general: { current: ((more: string) => Promise<unknown>) | null };
  /** The request can still be reviewed. */
  open: boolean;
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
