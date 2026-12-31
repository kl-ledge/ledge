import { useLayoutEffect, useMemo, useRef, useState, type JSX } from 'react';
import type { Session, Task } from '@ledge/protocol';
import { AgentMark } from '../../session/AgentMark';
import { Icon, ICONS } from '@ledge/ui/ui/icons';
import { useI18n } from '../../i18n/lang';
import { SHELL_ICONS } from '../../shell/icons';
import { PopupTabs } from './PopupTabs';
import { TaskList } from './TaskList';
import { tasksKnown } from './tasks';
import type { RenderPair } from './types';
import { usePopupPlace, type PopupPlaceProps } from './usePopupPlace';

export interface PairPopupProps extends PopupPlaceProps {
  a: Session; b: Session;
  /** The open tasks between them. */
  tasks: readonly Task[]; now: number;
  renderPair: RenderPair;
  /** One of them's chat, in this popup's place. */
  onChat(id: string): void;
  /** A message in its thread, in that session's tab. */
  onMessage(id: string, item?: string): void;
  onClose(): void;
}

/** What is between two agents, beside them: their open tasks, then what they wrote to each other. It opens on the tasks if there are any.
 *  With an agent of another machine, whose tasks are not known here, the messages alone. */
export function PairPopup({ a, b, tasks, now, renderPair, onChat, onMessage, onClose, ...place }: PairPopupProps): JSX.Element {
  const { t } = useI18n();
  const el = useRef<HTMLElement>(null);
  const [shown, setShown] = useState<'tasks' | 'messages'>(tasks.length > 0 ? 'tasks' : 'messages');
  const known = tasksKnown(a) && tasksKnown(b);
  usePopupPlace(el, 'pair', place);
  useLayoutEffect(() => { el.current?.focus({ preventScroll: true }); }, []);
  const latest = useRef(onMessage);
  latest.current = onMessage;
  const talk = useMemo(() => renderPair({ a, b, onMessage: (id, item) => latest.current(id, item) }), [renderPair, a, b]);
  const nameOf = (s: Session) => s.label ?? s.name;
  return (
    <section ref={el} className="board-popup is-pair" role="dialog" aria-label={t.board.popup.pair(nameOf(a), nameOf(b))} tabIndex={-1} data-popup={`${a.id}\n${b.id}`}>
      <header className="board-popup-head">
        <AgentMark session={a} size={18} /><b title={nameOf(a)}>{nameOf(a)}</b>
        <Icon d={SHELL_ICONS.exchange} size={14} />
        <AgentMark session={b} size={18} /><b title={nameOf(b)}>{nameOf(b)}</b>
        <span className="board-popup-gap" />
        {known && <PopupTabs<'tasks' | 'messages'> label={t.board.popup.pair(nameOf(a), nameOf(b))} shown={shown} onShow={setShown} tabs={[{ id: 'tasks', label: t.board.tasks.tab(tasks.length) }, { id: 'messages', label: t.board.popup.messages }]} />}
        <button type="button" className="board-popup-act" aria-label={t.board.popup.closePair} title={t.board.popup.closeKey} onClick={onClose}><Icon d={ICONS.close.d} size={15} /></button>
      </header>
      <div className="board-popup-body">{known && shown === 'tasks' ? <TaskList tasks={tasks} now={now} /> : talk}</div>
      <footer className="board-popup-foot">
        {[a, b].map(s => <button key={s.id} type="button" className="board-popup-go" onClick={() => onChat(s.id)}>{t.board.popup.open(nameOf(s))}</button>)}
      </footer>
    </section>
  );
}
