import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { LEDGE_GIVER, taskClosed, type Session, type Task, type ThreadItem } from '@ledge/protocol';
import { ANSWER_SILENT, type TasksApi } from '../tasks/useTasksApi';
import { chatRequests, isQuestion } from '../tasks/requests';
import type { SessionMemory } from './memory';

/* What the chats of this window share: one session may show in a tab and in the Atelier's popup. Kept until Ledge closes. */
let folded: ReadonlySet<string> = new Set();
/** The last request the user opened, by its line or a notice: nothing stands in front of it. */
let asked: { readonly id: string } | null = null;
/** The answers sent from here, by request (`aside`: what an option sent instead had set aside): one that closes with it was not handled elsewhere. */
const sent = new Map<string, { text: string; aside?: string }>();
/** The requests a chat showed while open: once closed, the thread says so until the agent's own notice does (useAnswered). */
const witnessed = new Set<string>();
/** The requests already in front of the user: a message being written does not fold them. */
const opened = new Set<string>();
/** Where the answer being written to a request is kept, in the shell's memory beside the sessions' ordinary messages: each text has
 *  its own recipient, and showing another one's field never hands it over. */
const answerKey = (id: string): string => `request:${id}`;
const readers = new Set<() => void>();
const put = (next: ReadonlySet<string>) => { folded = next; for (const fn of [...readers]) fn(); };
const subscribe = (fn: () => void) => { readers.add(fn); return () => { readers.delete(fn); }; };
/** « Plus tard »: the request takes one line, and the message field is the ordinary one again. */
export const foldRequest = (id: string): void => { opened.delete(id); put(new Set(folded).add(id)); };
/** Opens one of a session's requests (`ids`, oldest first): the one that was open and the older ones take a line each, since one is answered at a time. */
function openRequest(ids: readonly string[], id: string): void {
  const was = ids.find(x => !folded.has(x));
  opened.add(id); asked = { id };
  put(new Set([...folded, ...(was === undefined ? [] : [was]), ...ids.slice(0, ids.indexOf(id))].filter(x => x !== id)));
}
/** Opens a session's chat on that request. */
export function revealRequest(tasks: readonly Task[], id: string): void {
  const own = chatRequests(tasks), giver = own.find(t => t.id === id)?.giver;
  if (giver !== undefined) openRequest(own.filter(t => t.giver === giver).map(t => t.id), id);
}
export function resetRequestsForTests(): void { sent.clear(); witnessed.clear(); opened.clear(); asked = null; put(new Set()); }

/** A text on one line, as the daemon quotes it. */
const flat = (s: string | undefined): string => (s ?? '').trim().replace(/\s+/g, ' ');
/** The daemon's word for a request no longer open, in an action's refusal as in a note's. */
const handled = (reason: string): boolean => /is closed|déjà close/i.test(reason);

/** Whether a closed request closed with the answer sent from here, whole or cut short with « … »: nothing else is that answer. */
function isMine(t: Task): boolean {
  const mine = flat(sent.get(t.id)?.text), result = flat(t.result);
  return mine !== '' && (mine === result || (result.length > 1 && result.endsWith('…') && mine.startsWith(result.slice(0, -1))));
}

/** Whether a text still in its field left with the answer: it is that answer, or what an option sent instead had set aside. */
function wasSent(id: string, text: string): boolean {
  const was = sent.get(id);
  return was !== undefined && (text.trim() === was.text || text === was.aside);
}

/** What a request needs from the message field while it answers it. */
export interface Answering {
  asker: string; title: string;
  /** Where the field keeps its text, its own to this question. */
  field: string;
  /** The question closed before the text was sent: it stays there to be read, and goes nowhere. */
  closed: boolean;
  /** Options are offered: the field is the other way to answer. */
  options: boolean;
  sending: boolean;
  send(text: string): void;
  /** What picking an option took out of the field, given back; false when there was nothing. */
  takeBack(): boolean;
}

export interface Requests {
  /** Put away with « Plus tard », a line each. */
  lines: readonly Task[];
  /** The one to answer now, its place among all of them. */
  shown: Task | null; index: number; total: number;
  /** Closed with words of the user's that were not sent (`text`, empty for a choice). `arrived`: an answer sent from here did, before these words. `ended`: that, or its session ended; nobody else answered it. */
  gone: { task: Task; text: string; ended: boolean; arrived: boolean } | null;
  pick: number | null; choose(i: number): void;
  sending: boolean; error: 'silent' | { reason: string } | null;
  send(text: string): void;
  /** The text being written in a request's own card (a note's): folding the card does not lose it. */
  kept(id: string): string | undefined; keep(id: string, text: string | null): void;
  /** `dismissGone`: an answer not sent is left in the ordinary message, after what that one holds. */
  fold(id: string): void; unfold(id: string): void; dismissGone(): void;
  /** It was answered elsewhere, as a report's buttons found. */
  stale(task: Task): void;
  /** A card's button found its request closed: true when that is what `reason` says. */
  refused(task: Task, reason: string, text?: string): boolean;
  /** The message field answers the request shown; null: it sends an ordinary message. */
  answering(options: boolean): Answering | null;
}

/**
 * The requests a session put to the user, as its chat shows them (docs/mockups/requests-in-chat): the folded ones, then the oldest
 * of the others. A question is answered by an option or in the message field, one undoing the other. `off`: none can be answered
 * here now; `helper`: a subagent's page, which has none. `held`: the agent's own tool waits for a yes or a no, which goes first.
 * `writing`: the field is in use without a word in it yet (an image, a dictation).
 */
export function useRequests({ session, tasksApi, memory, memoKey: key, off, helper = false, held, writing }: {
  session: string; tasksApi: TasksApi | undefined; memory: SessionMemory; memoKey: string; off: boolean; helper?: boolean; held: boolean; writing?: { current: boolean };
}): Requests {
  const tasks = tasksApi?.tasks;
  const all = useMemo(() => (off || helper ? [] : chatRequests(tasks ?? []).filter(t => t.giver === session)), [tasks, session, off, helper]);
  const closed = useMemo(() => (helper ? [] : (tasks ?? []).filter(t => t.owner === LEDGE_GIVER && t.giver === session && taskClosed(t))), [tasks, session, helper]);
  const textOf = useCallback((id: string) => memory.get(answerKey(id)).draft, [memory]);
  const put = useSyncExternalStore(subscribe, () => folded);
  const over = useSyncExternalStore(subscribe, () => asked);
  // An answer never sent is found again, whatever happened meanwhile: its card folded, its chat closed, its asker ended.
  const left = useSyncExternalStore(
    useCallback(fn => { const offs = closed.map(t => memory.subscribe(answerKey(t.id), fn)); return () => { for (const stop of offs) stop(); }; }, [closed, memory]),
    () => closed.find(t => textOf(t.id).trim() !== '' && !(isMine(t) && wasSent(t.id, textOf(t.id)))));
  const [closing, setClosing] = useState<Task | null>(null);

  // A question never takes the field from a message being written: it comes folded, without showing first. One already in front of
  // the user stays.
  const coming: string[] = [];
  let first: Task | null = null;
  for (const t of all) {
    if (put.has(t.id)) continue;
    if (held || !isQuestion(t) || opened.has(t.id) || (memory.get(key).draft.trim() === '' && !writing?.current)) { first = t; break; }
    coming.push(t.id);
  }
  const unsent = closing?.giver === session ? closing : first ? null : left ?? null;
  const gone = unsent && !held && !helper && !(first && over?.id === first.id) ? unsent : null;
  const shown = held || gone ? null : first;
  const question = shown && isQuestion(shown) ? shown : null;
  const at = question ?? gone;
  const draft = useSyncExternalStore(useCallback(fn => (at ? memory.subscribe(answerKey(at.id), fn) : () => {}), [memory, at?.id]), () => (at ? textOf(at.id) : '')); // eslint-disable-line react-hooks/exhaustive-deps

  const [picked, setPicked] = useState<{ id: string; i: number } | null>(null);
  const [sending, setSending] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ id: string; error: 'silent' | { reason: string } } | null>(null);
  const stash = useRef<{ id: string; text: string } | null>(null);
  const pick = picked && picked.id === shown?.id ? picked.i : null;

  /** What picking took out of a question's field goes back there, unless something was written since. */
  const takeBack = useCallback(() => {
    const was = stash.current; stash.current = null;
    if (!was || textOf(was.id) !== '') return false;
    memory.set(answerKey(was.id), { draft: was.text }); setPicked(null);
    return true;
  }, [memory, textOf]);
  // A chat that closes, or shows another question, leaves that text in the field it came from.
  useEffect(() => () => { takeBack(); }, [takeBack, question?.id]);
  /** An answer that arrived leaves its field; anything written since stays. */
  const settle = useCallback((id: string) => {
    if (wasSent(id, textOf(id))) memory.set(answerKey(id), { draft: '' });
    if (stash.current?.id === id) stash.current = null;
    setPicked(p => (p?.id === id ? null : p));
  }, [memory, textOf]);
  const close = useCallback((task: Task) => { takeBack(); setPicked(null); setFailed(null); setClosing(task); }, [takeBack]);

  // Writing in the field undoes the choice.
  useEffect(() => { if (draft.trim() !== '' && pick !== null) { stash.current = null; setPicked(null); } }, [draft, pick]);

  useEffect(() => { for (const t of all) witnessed.add(t.id); }, [all]);
  // Opening a request puts away a card that only said another one was handled elsewhere; one that holds a text comes back after.
  useEffect(() => { if (over) setClosing(t => (t && textOf(t.id).trim() === '' ? null : t)); }, [over, textOf]);

  // The request shown closes: by an answer from here, or elsewhere while one was being written.
  const before = useRef<Task | null>(null);
  useLayoutEffect(() => {
    const was = before.current;
    before.current = shown;
    if (!was || was.id === shown?.id) return;
    const now = (tasks ?? []).find(t => t.id === was.id);
    // Still open: put away, or the pane went to another session.
    if ((now && !taskClosed(now)) || off) return;
    // What was added after the sending has not left: it stays too.
    if (now && isMine(now)) { settle(was.id); if (textOf(was.id).trim() !== '') close(now); return; }
    // Closed with another answer than the one sent from here: someone was faster, and this one stays in its field.
    sent.delete(was.id);
    takeBack();
    const text = textOf(was.id).trim();
    if (text !== '' || (picked?.id === was.id && now?.state !== 'dropped')) close(now ?? was);
  }, [shown, tasks, off, picked, settle, takeBack, close, textOf]);
  const comes = coming.join('\n');
  useLayoutEffect(() => {
    if (question) opened.add(question.id);
    if (comes) for (const id of comes.split('\n')) foldRequest(id);
  }, [question, comes]);

  const answer = tasksApi?.answer;
  const send = (text: string) => {
    if (!question || !answer || sending !== null) return;
    const { id } = question;
    sent.set(id, { text, ...(stash.current?.id === id ? { aside: stash.current.text } : {}) }); setSending(id); setFailed(null);
    void answer(id, text).then(reason => {
      setSending(null);
      if (reason === undefined) { settle(id); return; }
      // No word from the daemon: it may have arrived, so the request closing later may still be this answer's doing.
      if (reason === ANSWER_SILENT) { setFailed({ id, error: 'silent' }); return; }
      sent.delete(id);
      if (handled(reason)) close(question); else setFailed({ id, error: { reason } });
    });
  };
  const keep = (id: string, text: string | null) => memory.set(answerKey(id), { draft: text ?? '' });
  return {
    lines: held ? [] : all.filter(t => put.has(t.id) || coming.includes(t.id)), shown, index: shown ? all.indexOf(shown) + 1 : 0, total: all.length,
    gone: gone && { task: gone, text: draft, ended: gone.state === 'dropped' || isMine(gone), arrived: isMine(gone) }, pick, sending: sending !== null && sending === shown?.id, error: failed && failed.id === shown?.id ? failed.error : null, send,
    choose: i => { if (!shown) return; const text = textOf(shown.id); if (text !== '') { stash.current = { id: shown.id, text }; keep(shown.id, null); } setPicked({ id: shown.id, i }); },
    kept: id => textOf(id) || undefined, keep,
    fold: id => { takeBack(); setPicked(null); foldRequest(id); },
    unfold: id => { takeBack(); setPicked(null); openRequest(all.map(t => t.id), id); },
    dismissGone: () => {
      if (!gone) return;
      const text = textOf(gone.id);
      keep(gone.id, null); setClosing(null);
      if (isQuestion(gone) && text.trim() !== '') { const was = memory.get(key).draft; memory.set(key, { draft: was.trim() === '' ? text : `${was}\n\n${text}` }); }
    },
    stale: task => close(task),
    refused: (task, reason, text) => { const is = handled(reason); if (is) { if (text !== undefined) keep(task.id, text); close(task); } return is; },
    answering: options => {
      if (question) return { asker: question.giverName, title: question.title, field: answerKey(question.id), closed: false, options, sending: sending === question.id, send, takeBack };
      // Until the card is closed, the text stays where it was typed.
      return gone && isQuestion(gone) && draft.trim() !== '' ? { asker: gone.giverName, title: gone.title, field: answerKey(gone.id), closed: true, options: false, sending: false, send: () => {}, takeBack: () => false } : null;
    }
  };
}

/** The exchange a row written at `at` belongs to: the one under way then, or the next when its reply was already given (a reply closes its exchange, and shows last in it). */
function turnAt(items: readonly ThreadItem[], at: string): number {
  const before = items.filter(i => !i.helperId && i.at <= at);
  const turn = before.reduce((n, i) => Math.max(n, i.turn), 0);
  return before.some(i => i.kind === 'reply' && i.turn === turn) ? turn + 1 : turn;
}

/** The ids of the rows `useAnswered` adds: a visit that ends on one has seen the item before it. */
export const ANSWERED = 'answered:';
/**
 * The thread with the requests just closed in it. The daemon tells the agent at its next free moment, and only that notice is in
 * the thread: until then the closed task takes its place, in the same words, so « Tu as répondu » shows at once and only once.
 */
export function useAnswered(items: ThreadItem[] | undefined, session: Session, tasks: readonly Task[] | undefined): ThreadItem[] | undefined {
  return useMemo(() => {
    const closed = (tasks ?? []).filter(t => t.owner === LEDGE_GIVER && t.giver === session.id && taskClosed(t) && t.state !== 'dropped' && witnessed.has(t.id));
    if (!items || closed.length === 0) return items;
    const told = new Set(items.flatMap(i => (i.kind === 'notice' && i.task && !i.outgoing ? [i.task] : [])));
    const add = closed.filter(t => !told.has(t.id)).map((t): ThreadItem => ({
      kind: 'notice', turn: turnAt(items, t.updatedAt), id: `${ANSWERED}${t.id}`, at: t.updatedAt, notice: 'other', name: 'Ledge', task: t.id,
      text: `Tâche « ${t.title} » ${t.state === 'done' ? 'terminée' : 'refusée'} par Ledge : ${flat(t.result)} (ledge task show ${t.id})`
    }));
    if (add.length === 0) return items;
    const out = [...items];
    for (const row of add) { let i = out.length; while (i > 0 && out[i - 1]!.at > row.at) i--; out.splice(i, 0, row); }
    return out;
  }, [items, session.id, tasks]);
}
