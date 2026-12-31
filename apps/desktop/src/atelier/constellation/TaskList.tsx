import type { JSX } from 'react';
import type { Task } from '@ledge/protocol';
import { Icon } from '@ledge/ui/ui/icons';
import { useI18n } from '../../i18n/lang';
import { sayWhos } from '../../session/remote';
import { cls } from '../../shell/cls';
import { SHELL_ICONS } from '../../shell/icons';
import { span } from '../../usage/model';
import { givenAt, takenAt } from './tasks';

/** The open tasks of a popup, those under way first; each one unfolds on its detail. To read only: they are answered elsewhere. */
export function TaskList({ tasks, now }: { tasks: readonly Task[]; now: number }): JSX.Element {
  const { t, lang } = useI18n();
  const c = t.board.tasks;
  const running = tasks.filter(x => x.state === 'taken'), waiting = tasks.filter(x => x.state !== 'taken');
  const row = (task: Task) => {
    const taken = task.state === 'taken', ms = now - Date.parse(taken ? takenAt(task) : givenAt(task));
    const ago = ms < 60_000 ? c.underMinute : span(ms, lang), className = cls('board-task', taken && 'is-running');
    const head = <><b>{task.title}</b><small>{sayWhos(t.board.says, [task.giverName, task.ownerName])} · {taken ? c.taken(ago) : c.given(ago)}</small></>;
    return task.text ? <details key={task.id} className={className}><summary>{head}</summary><p>{task.text}</p></details> : <div key={task.id} className={className}>{head}</div>;
  };
  return (
    <div className="board-tasks">
      {tasks.length === 0 && <p className="board-tasks-none">{c.none}</p>}
      {running.length > 0 && <section><h3 className="is-running"><Icon d={SHELL_ICONS.plan} size={14} />{c.running(running.length)}</h3>{running.map(row)}</section>}
      {waiting.length > 0 && <section><h3><Icon d={SHELL_ICONS.clock} size={14} />{c.waiting(waiting.length)}</h3>{waiting.map(row)}</section>}
    </div>
  );
}
