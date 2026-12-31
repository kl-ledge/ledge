import { splitId } from '@ledge/fleet';
import { taskClosed, type Session, type Task } from '@ledge/protocol';

/** The open tasks between the agents drawn, and their dates. Pure. `drawn`: any session of a relay → the one drawn for it (`drawnOf`). */

type Drawn = ReadonlyMap<string, string>;

/** Whether its tasks are known here: the fleet has the local daemon's alone, so that nothing can be told of another machine's agent. */
export const tasksKnown = ({ id }: Pick<Session, 'id'>): boolean => (splitId(id)?.machine ?? 'local') === 'local';

/** Those one of the two gave the other. */
export const tasksBetween = (tasks: readonly Task[], drawn: Drawn, a: string, b: string): Task[] => tasks.filter(t => {
  const giver = drawn.get(t.giver), owner = drawn.get(t.owner);
  return !taskClosed(t) && ((giver === a && owner === b) || (giver === b && owner === a));
});
/** Those the agent holds, whoever gave them: another agent, the user, a program, another machine. */
export const tasksHeld = (tasks: readonly Task[], drawn: Drawn, id: string): Task[] => tasks.filter(t => !taskClosed(t) && drawn.get(t.owner) === id);

/** When a task last changed hands: when it was given, unless it was passed on since. */
export const givenAt = (task: Task): string => task.log.filter(e => e.op === 'give' || e.op === 'pass').at(-1)?.at ?? task.at;
/** When its holder took it. A journal written before the ops says no better than its last change. */
export const takenAt = (task: Task): string => task.log.filter(e => e.op === 'take').at(-1)?.at ?? task.updatedAt;
