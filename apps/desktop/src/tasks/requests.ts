import { LEDGE_GIVER, openDecision, type Session, type Task } from '@ledge/protocol';

/** The requests sessions put to the user and their chats carry (docs/mockups/requests-in-chat), oldest first. A routine's is
 *  answered in Routines and a role's in Settings. */
export const chatRequests = (tasks: readonly Task[]): Task[] => tasks.filter(t => openDecision(t) && !t.routine && !t.role).sort((a, b) => a.at.localeCompare(b.at));

/** The sessions that wait for an answer, since when (their oldest request): their row, their tab and the counts of what waits say it. */
export type Askers = ReadonlyMap<string, string>;
export const NO_ASKERS: Askers = new Map();
export const askersOf = (tasks: readonly Task[]): Askers => new Map(chatRequests(tasks).reverse().map(t => [t.giver, t.at]));
/** An offline session raises nothing: its chat cannot answer until its machine is back. */
export const asksUser = (s: Session, askers: Askers): boolean => s.offline !== true && askers.has(s.id);

/** A question: the message field answers it. A note's or a report's request has its own buttons. */
export const isQuestion = (t: Task): boolean => !t.brain && !t.report;

/** Where a link to a task leads: the chat of the session concerned, the page that answers a role's or a routine's request, or
 *  the Atelier when no session here has to do with it. `from`: the session whose chat holds the link; null when the task has
 *  nothing to show elsewhere. `request`: the one that chat unfolds. */
export type TaskPlace = { kind: 'chat'; session: Session; request?: Task } | { kind: 'role'; task: Task } | { kind: 'routine'; task: Task } | { kind: 'atelier' };
export function taskPlace(task: Task | undefined, sessions: readonly Session[], from?: string): TaskPlace | null {
  if (!task) return { kind: 'atelier' };
  const known = (id: string) => sessions.find(s => s.id === id);
  if (openDecision(task)) {
    if (task.role) return { kind: 'role', task };
    if (task.routine) return { kind: 'routine', task };
    const session = known(task.giver);
    return session ? { kind: 'chat', session, request: task } : { kind: 'atelier' };
  }
  const others = [task.owner, task.giver].filter(id => id !== LEDGE_GIVER && id !== from);
  if (others.length === 0) return null;
  const session = others.map(known).find(s => s !== undefined);
  return session ? { kind: 'chat', session } : { kind: 'atelier' };
}
