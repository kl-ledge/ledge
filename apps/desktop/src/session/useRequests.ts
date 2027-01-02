import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { LEDGE_GIVER, taskClosed, type Session, type Task, type ThreadItem } from '@ledge/protocol';
import { ANSWER_SILENT, type TasksApi } from '../tasks/useTasksApi';
import { chatRequests, isQuestion } from '../tasks/requests';
import type { SessionMemory } from './memory';

/* What the chats of this window share: one session may show in a tab and in the Atelier's popup. Kept until Ledge closes. */
let folded: ReadonlySet<string> = new Set();
/** The answers sent from here, by request: a request that closes with one was not handled elsewhere. */
const sent = new Map<string, string>();
/** The question each message field was last meant for, by memo key: what it holds may be that question's answer. */
const fields = new Map<string, string>();
/** The requests a chat showed while open: once closed, the thread says so until the agent's own notice does (useAnswered). */
const witnessed = new Set<string>();
/** The requests the user opened themselves: the field answers them, whatever it held. */
const opened = new Set<string>();
/** The text being written in a request's own card (a note's), by request: folding the card does not lose it. */
const texts = new Map<string, string>();
export const keptText = (id: string): string | undefined => texts.get(id);
export const keepText = (id: string, text: string | null): void => { if (text === null) texts.delete(id); else texts.set(id, text); };
const readers = new Set<() => void>();
const put = (next: ReadonlySet<string>) => { folded = next; for (const fn of [...readers]) fn(); };
const subscribe = (fn: () => void) => { readers.add(fn); return () => { readers.delete(fn); }; };
/** « Plus tard »: the request takes one line, and the message field is the ordinary one again. */
export const foldRequest = (id: string): void => { opened.delete(id); put(new Set(folded).add(id)); };
export const unfoldRequest = (id: string): void => { opened.add(id); put(new Set([...folded].filter(x => x !== id))); };
/** Opens a session's chat on that request: unfolded, the older ones a line each, since one is answered at a time. */
export function revealRequest(tasks: readonly Task[], id: string): void {
  const own = chatRequests(tasks), giver = own.find(t => t.id === id)?.giver;
  if (giver === undefined) return;
  const ids = own.filter(t => t.giver === giver).map(t => t.id);
  opened.add(id);
  put(new Set([...folded, ...ids.slice(0, ids.indexOf(id))].filter(x => x !== id)));
}
export function resetRequestsForTests(): void { sent.clear(); fields.clear(); witnessed.clear(); opened.clear(); texts.clear(); put(new Set()); }

/** A text on one line, as the daemon quotes it. */
const flat = (s: string | undefined): string => (s ?? '').trim().replace(/\s+/g, ' ');
/** The daemon's word for a request no longer open, in an action's refusal as in a note's. */
const handled = (reason: string): boolean => /is closed|déjà close/i.test(reason);

/** What a request needs from the message field while it answers it. */
export interface Answering {
  asker: string; title: string;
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
  /** Closed elsewhere while the user was answering it; `text`: what they had written in its card. */
  gone: { task: Task; text?: string } | null;
  pick: number | null; choose(i: number): void;
  sending: boolean; error: 'silent' | { reason: string } | null;
  send(text: string): void;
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
 * of the others. A question is answered by an option or in the message field, one undoing the other. `held`: the agent's own tool
 * waits for a yes or a no, which goes first. `holdsImages`: the field has images, a message being written even without a word.
 */
export function useRequests({ session, tasksApi, memory, memoKey: key, off, held, holdsImages }: {
  session: string; tasksApi: TasksApi | undefined; memory: SessionMemory; memoKey: string; off: boolean; held: boolean; holdsImages?: { current: boolean };
}): Requests {
  const tasks = tasksApi?.tasks;
  const all = useMemo(() => (off ? [] : chatRequests(tasks ?? []).filter(t => t.giver === session)), [tasks, session, off]);
  const put = useSyncExternalStore(subscribe, () => folded);
  const [gone, setGone] = useState<Requests['gone']>(null);
  const shown = held || gone ? null : all.find(t => !put.has(t.id)) ?? null;
  const question = shown && isQuestion(shown) ? shown : null;
  const draft = useSyncExternalStore(useCallback(fn => memory.subscribe(key, fn), [memory, key]), () => memory.get(key).draft);

  const [picked, setPicked] = useState<{ id: string; i: number } | null>(null);
  const [sending, setSending] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ id: string; error: 'silent' | { reason: string } } | null>(null);
  const stash = useRef('');
  const pick = picked && picked.id === shown?.id ? picked.i : null;

  /** What picking took out of the field goes back there, unless something was written since. */
  const takeBack = useCallback(() => {
    const was = stash.current; stash.current = '';
    if (was === '' || memory.get(key).draft !== '') return false;
    memory.set(key, { draft: was }); setPicked(null);
    return true;
  }, [memory, key]);
  // A chat that closes, or goes to another session, leaves that text in the field it came from.
  useEffect(() => () => { takeBack(); }, [takeBack]);
  /** An answer that arrived leaves the field; anything written since stays. */
  const settle = useCallback((id: string) => {
    if (memory.get(key).draft.trim() === sent.get(id)) memory.set(key, { draft: '' });
    stash.current = ''; setPicked(null);
  }, [memory, key]);
  const close = useCallback((task: Task, text?: string) => { takeBack(); setPicked(null); setFailed(null); setGone({ task, ...(text ? { text } : {}) }); }, [takeBack]);

  // Writing in the field undoes the choice.
  useEffect(() => { if (draft.trim() !== '' && pick !== null) { stash.current = ''; setPicked(null); } }, [draft, pick]);

  useEffect(() => { for (const t of all) witnessed.add(t.id); }, [all]);

  // The request shown closes: by an answer from here, or elsewhere while one was being written.
  const before = useRef<Task | null>(null);
  useLayoutEffect(() => {
    const was = before.current;
    before.current = shown;
    if (!was || was.id === shown?.id) return;
    const now = (tasks ?? []).find(t => t.id === was.id);
    // Still open: put away, or the pane went to another session.
    if ((now && !taskClosed(now)) || off) return;
    const text = keptText(was.id); keepText(was.id, null);
    // Closed with another answer than the one sent from here: someone was faster, and this one goes back to its field.
    const mine = sent.get(was.id);
    if (mine !== undefined && flat(mine).startsWith(flat(now?.result).replace(/…$/, ''))) { settle(was.id); return; }
    sent.delete(was.id);
    if (now?.state === 'dropped') return;
    if (picked?.id === was.id || text || (isQuestion(was) && memory.get(key).draft.trim() !== '')) close(was, text);
  }, [shown, tasks, off, picked, settle, close, memory, key]);
  // A question never turns a message being written into its answer: it comes folded. One the field already answered stays.
  useLayoutEffect(() => {
    if (!question || fields.get(key) === question.id) return;
    if (!opened.has(question.id) && (memory.get(key).draft.trim() !== '' || holdsImages?.current)) foldRequest(question.id); else fields.set(key, question.id);
  }, [question, memory, key, holdsImages]);

  const answer = tasksApi?.answer;
  const send = (text: string) => {
    if (!question || !answer || sending !== null) return;
    const { id } = question;
    sent.set(id, text); setSending(id); setFailed(null);
    void answer(id, text).then(reason => {
      setSending(null);
      if (reason === undefined) { settle(id); return; }
      // No word from the daemon: it may have arrived, so the request closing later is still this answer's doing.
      if (reason === ANSWER_SILENT) { setFailed({ id, error: 'silent' }); return; }
      sent.delete(id);
      if (handled(reason)) close(question); else setFailed({ id, error: { reason } });
    });
  };
  return {
    lines: held ? [] : all.filter(t => put.has(t.id)), shown, index: shown ? all.indexOf(shown) + 1 : 0, total: all.length,
    gone: held ? null : gone, pick, sending: sending !== null && sending === shown?.id, error: failed && failed.id === shown?.id ? failed.error : null, send,
    choose: i => { if (!shown) return; const text = memory.get(key).draft; if (text !== '') { stash.current = text; memory.set(key, { draft: '' }); } setPicked({ id: shown.id, i }); },
    fold: id => { takeBack(); setPicked(null); foldRequest(id); },
    unfold: id => { setGone(null); unfoldRequest(id); },
    dismissGone: () => setGone(null),
    stale: task => close(task),
    refused: (task, reason, text) => { const is = handled(reason); if (is) close(task, text); return is; },
    answering: options => (question ? { asker: question.giverName, title: question.title, options, sending: sending === question.id, send, takeBack } : null)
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
