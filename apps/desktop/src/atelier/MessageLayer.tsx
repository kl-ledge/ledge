import { useEffect, useMemo, useRef, useState } from 'react';
import { transmissions, type Session, type Task, type TaskTransmission } from '@ledge/protocol';

export { peerIdOf } from './peer';

/** What agents say to each other in the Atelier, and since when: a message or a task handed over shows for 5 s. */
export const BUBBLE_MS = 5000;

/** The atelier's clock for the messages. A message's time is the earlier of its date and the moment the atelier first saw
 *  it: a date ahead of the clock (another machine's skew) counts from its arrival, so it shows at once and for 5 s; a message
 *  first seen already old keeps its own date. */
export interface MessageClock {
  /** When it was last read: a new value is a new render, once a bubble ends. */
  now: number;
  /** The session's last message's time (ms), or null without one. */
  timeOf(s: Session): number | null;
}
const seenKey = (s: Session) => `${s.id}\n${s.lastMessage!.id}`;
/** Judged at the time of the render: `clock.now` is still the previous change's when a machine out of reach comes back with old messages. */
export const isRecent = (s: Session, clock: MessageClock, ms: number): boolean => { const at = clock.timeOf(s); return at !== null && Date.now() - at < ms; };

/** Re-read when the sessions change, and at the next moment a bubble ends (a timeout to that moment, none while nothing is due).
 *  `view`: the window it is seen in, whose timers are not slowed while another one is hidden. */
export function useMessageClock(sessions: readonly Session[], view: Window = window): MessageClock {
  const [now, setNow] = useState(() => Date.now());
  const [tick, setTick] = useState(0);
  // When each last message (by session and id) was first seen; dropped once no session carries it.
  const seen = useRef(new Map<string, number>());
  const timeOf = useMemo(() => {
    const n = Date.now(), live = new Set<string>();
    for (const s of sessions) {
      if (!s.lastMessage) continue;
      const k = seenKey(s);
      live.add(k);
      if (!seen.current.has(k)) seen.current.set(k, n);
    }
    for (const k of [...seen.current.keys()]) if (!live.has(k)) seen.current.delete(k);
    return (s: Session): number | null => {
      if (!s.lastMessage) return null;
      const at = Date.parse(s.lastMessage.at);
      return Math.min(at, seen.current.get(seenKey(s)) ?? at);
    };
  }, [sessions]);
  useEffect(() => {
    const n = Date.now();
    let next = Infinity;
    for (const s of sessions) {
      const at = timeOf(s);
      if (at === null) continue;
      const end = at + BUBBLE_MS;
      if (end > n && end < next) next = end;
    }
    setNow(n);
    if (next === Infinity) return;
    const t = view.setTimeout(() => setTick(k => k + 1), next - n);
    return () => view.clearTimeout(t);
  }, [sessions, timeOf, tick, view]);
  return useMemo(() => ({ now, timeOf }), [now, timeOf]);
}

/** `at`: when it counts from, in ms. */
export type Recent = { task: Task; tr: TaskTransmission; at: number };
/** Every transmission of a task in the last 5 s (its first sight counts when its date is ahead of the clock), and a render at
 *  the moment the next one ends. A give then a pass within 5 s are two. */
export function useRecentTransmissions(tasks: readonly Task[], view: Window = window): Recent[] {
  const seen = useRef(new Map<string, number>());
  const [, setTick] = useState(0);
  const now = Date.now();
  let next = Infinity;
  const recent: Recent[] = [];
  for (const task of tasks) for (const tr of transmissions(task)) {
    const k = `${task.id}#${tr.index}`;
    if (!seen.current.has(k)) seen.current.set(k, now);
    const at = Math.min(Date.parse(tr.at), seen.current.get(k)!), end = at + BUBBLE_MS;
    if (end <= now) continue;
    recent.push({ task, tr, at });
    next = Math.min(next, end);
  }
  const due = next === Infinity ? 0 : next;
  useEffect(() => { if (!due) return; const t = view.setTimeout(() => setTick(k => k + 1), Math.max(0, due - Date.now())); return () => view.clearTimeout(t); }, [due, view]);
  return recent;
}
