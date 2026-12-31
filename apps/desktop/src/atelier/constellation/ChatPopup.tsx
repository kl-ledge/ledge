import { useLayoutEffect, useMemo, useRef, useState, type JSX, type MouseEvent } from 'react';
import { isArchived, isOmpSeat, type Session, type Task } from '@ledge/protocol';
import { AgentMark } from '../../session/AgentMark';
import { Icon, ICONS } from '@ledge/ui/ui/icons';
import { useI18n } from '../../i18n/lang';
import { ScreenKeysContext, type ScreenKeys } from '../../nav/screenKeys';
import { startViewOf } from '../../session/defaultView';
import type { SessionView } from '../../session/prefs';
import { SESSION_VIEWS } from '../../session/views';
import { cls } from '../../shell/cls';
import { SHELL_ICONS } from '../../shell/icons';
import { TabPlaceContext, useTabPlace } from '../../workspace/tabPlace';
import { badgeOf, minutesSince, scriptsOf, stateOf } from './model';
import { PopupTabs } from './PopupTabs';
import { tasksKnown } from './tasks';
import { TaskList } from './TaskList';
import type { RenderChat } from './types';
import { usePopupPlace, type PopupPlaceProps } from './usePopupPlace';

export interface ChatPopupProps extends PopupPlaceProps {
  /** The session being read, which may have ended, or have been relieved, since. */
  session: Session;
  /** One of its helpers: its thread. */
  helper?: string;
  /** The open tasks it holds, whoever gave them. */
  tasks: readonly Task[];
  /** Whether its agent's screen can be shown here. */
  screen: boolean;
  /** The session that took its seat meanwhile. */
  heir: Session | null;
  /** The board's clock. */
  now: number;
  renderChat: RenderChat;
  /** The keys of the page inside, which the board asks before its own. */
  keys: ScreenKeys;
  onHeir(): void;
  onTab(view: SessionView, e: MouseEvent): void;
  onClose(): void;
}

/**
 * An agent's real chat beside it: its session's page, compact, under a small header, and the tasks it holds. The view starts on « Vue par défaut d'une session »
 * and lasts until the popup closes; mount it again for another session.
 */
export function ChatPopup({ session, helper, tasks, now, screen, heir, renderChat, keys, onHeir, onTab, onClose, ...place }: ChatPopupProps): JSX.Element {
  const { t } = useI18n();
  const el = useRef<HTMLElement>(null);
  const [chosen, setView] = useState<SessionView>(() => (helper === undefined ? startViewOf(session, undefined, screen) : 'thread'));
  /** Its tasks, in place of the page: a tab of this popup only, no view of a session. */
  const [listed, setListed] = useState(false);
  const ended = isArchived(session) || session.state === 'exited';
  // A stopped OMP seat has no terminal left, as on its page.
  const gone = ended && isOmpSeat(session), view = gone ? 'thread' : chosen;
  usePopupPlace(el, listed ? 'thread' : view, place);
  // Before the page inside takes it for its field.
  useLayoutEffect(() => { el.current?.focus({ preventScroll: true }); }, []);

  // The page inside is a view of its own: it leaves the agent's screen to a tab that shows it, and says so.
  const tab = useTabPlace();
  const group = tab?.group ?? '', visible = tab?.visible ?? true, active = tab?.active ?? true;
  const inside = useMemo(() => ({ key: `atelier-popup:${session.id}`, group, visible, active, asks: false }), [session.id, group, visible, active]);
  const chat = useMemo(() => renderChat({ session, ...(helper !== undefined && { helper }), view, onView: setView }), [renderChat, session, helper, view]);

  const state = stateOf(session), tone = badgeOf({ state, session }) ?? state;
  const scripts = helper === undefined ? scriptsOf(session) : [];
  const kid = helper === undefined ? undefined : session.helpers.find(h => h.id === helper);
  const name = session.label ?? session.name;
  const asked = (listed || view === 'terminal') && session.pending && !session.offline;
  const tabs = [
    ...SESSION_VIEWS.map(({ view: id }) => ({
      id, label: <>{t.session.views[id]}{id === 'thread' && asked && <span className="view-badge">1</span>}</>, ...(id === 'terminal' && gone && { off: t.top.terminalGone })
    })),
    // The tasks are the agent's, not its helper's.
    ...(helper === undefined && tasksKnown(session) ? [{ id: 'tasks' as const, label: t.board.tasks.tab(tasks.length) }] : [])
  ];
  return (
    <section ref={el} className="board-popup" role="dialog" aria-label={t.board.popup.chat(name)} tabIndex={-1} data-popup={session.id}>
      <header className="board-popup-head">
        <AgentMark session={session} size={16} />
        <b title={session.label ? `${session.label} (${session.name})` : session.name}>{name}</b>
        <span className={cls('board-popup-state', `is-${ended ? 'free' : tone}`)}>{helper !== undefined ? t.board.popup.helper(kid?.kind) : ended ? t.stateLabel.done : t.board.state[tone]}</span>
        <PopupTabs label={t.session.views.label} tabs={tabs} shown={listed ? 'tasks' : view} onShow={id => { setListed(id === 'tasks'); if (id !== 'tasks') setView(id); }} />
        <button type="button" className="board-popup-act" data-keep aria-label={t.board.popup.tab} title={t.board.popup.tab} onClick={e => onTab(view, e)}><Icon d={ICONS.external.d} size={15} /></button>
        <button type="button" className="board-popup-act" aria-label={t.board.popup.close} title={t.board.popup.closeKey} onClick={onClose}><Icon d={ICONS.close.d} size={15} /></button>
      </header>
      {heir && (
        <div className="board-popup-relay" role="status">
          <span><b>{t.board.popup.relay}</b> · {t.board.popup.relieved(heir.label ?? heir.name)}</span>
          <button type="button" className="board-popup-go" onClick={onHeir}>{t.board.popup.open(heir.label ?? heir.name)}</button>
        </div>
      )}
      <div className="board-popup-body">
        {scripts.length > 0 && (
          <ul className="board-popup-live" aria-label={t.board.popup.scripts}>
            {scripts.map(c => <li key={c.id}><Icon d={SHELL_ICONS.terminal} size={16} /><code>{c.label}</code><small>{t.board.popup.scriptSince(minutesSince(c.since, now))}</small></li>)}
          </ul>
        )}
        {listed ? <TaskList tasks={tasks} now={now} /> : <ScreenKeysContext value={keys}><TabPlaceContext value={inside}>{chat}</TabPlaceContext></ScreenKeysContext>}
      </div>
    </section>
  );
}
