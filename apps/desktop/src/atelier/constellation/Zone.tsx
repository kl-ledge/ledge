import { useState, type CSSProperties, type JSX, type PointerEvent, type ReactNode } from 'react';
import { COORDINATOR_ID, COORDINATOR_RIG, PROJECT_COLORS, type Session } from '@ledge/protocol';
import { Icon, ICONS } from '@ledge/ui/ui/icons';
import { ProjectMark } from '../../fleet/ProjectMark';
import { useI18n, type Messages } from '../../i18n/lang';
import type { SessionActions } from '../../manage/useSessionActions';
import { openClick, type NavAction } from '../../nav/state';
import { cls } from '../../shell/cls';
import { SHELL_ICONS } from '../../shell/icons';
import { Menu, MenuItem } from '../../shell/Menu';
import type { BoardZone } from './model';
import type { Box } from './useCamera';

const PENCIL = ['M4 20h4L19 9l-4-4L4 16z', 'M13.5 6.5l4 4'];

/** A zone's name: its project's, its rig's, or « Sans projet ». */
export const zoneName = ({ project, rig }: BoardZone, t: Messages): string =>
  !project ? t.side.unassigned : rig?.kind !== 'kernel' ? project.name : rig.name === COORDINATOR_RIG ? t.rooms.coordination : t.rooms.kernel;
/** Under the pointer, the name whole; a rig's folder and its project with it. */
const zoneTitle = ({ rig }: BoardZone, name: string): string => [name, [rig?.folder, rig?.project].filter(Boolean).join(' · ')].filter(Boolean).join('\n');
/** Its colour; « Sans projet » has none. */
export const zoneColor = ({ project }: BoardZone): string => (project ? PROJECT_COLORS[project.color] : 'var(--at-ink2)');
const place = ({ x, y, w, h }: Box): CSSProperties => ({ left: x, top: y, width: w, height: h });

/** The zone's ground, under the lines. */
export const ZoneGround = ({ zone, box, over }: { zone: BoardZone; box: Box; over: boolean }): JSX.Element =>
  <div className={cls('board-ground', over && 'over')} aria-hidden="true" data-ground={zone.key} style={{ ...place(box), '--c': zoneColor(zone) } as CSSProperties} />;

/** A project's zone, over the lines: its title, which moves it, its menu, and its agents. */
export function Zone({ zone, box, lifted, dropping, isolated, broadcast, actions, dispatch, onGrip, children }: {
  zone: BoardZone; box: Box;
  /** One of its agents is carried: over the other zones. */
  lifted: boolean;
  /** The name of the agent that would be filed here if released now. */
  dropping: string | null;
  /** The filter is on this project. */
  isolated: boolean;
  broadcast: boolean; actions: SessionActions; dispatch: (a: NavAction) => void;
  onGrip(e: PointerEvent<HTMLElement>): void;
  children: ReactNode;
}): JSX.Element {
  const { t } = useI18n();
  const [menu, setMenu] = useState(false);
  const name = zoneName(zone, t);
  const working = zone.agents.filter(a => a.state === 'work').length;
  return (
    <section className={cls('board-zone', (lifted || menu) && 'lifted')} data-zone={zone.key} aria-label={name} style={{ ...place(box), '--c': zoneColor(zone), '--w': `${box.w}px` } as CSSProperties}>
      <h2 data-grip="" onPointerDown={e => { if (e.button === 0 && !(e.target as Element).closest('button,[role=menu]')) onGrip(e); }}>
        <i aria-hidden="true" />
        <span className="board-title">
          <span><b title={zoneTitle(zone, name)}>{name}</b>{zone.project && !zone.rig && <ProjectMark id={zone.project.id} />}</span>
          <small>{dropping !== null ? t.list.dropNow(dropping) : working > 0 ? t.board.working(working) : t.board.calm}</small>
        </span>
        {zone.project && <Menu open={menu} onOpenChange={setMenu} label={t.atelier.actions(name)} className="room-menu-wrap" menuClassName="assign-menu room-menu"
          trigger={tr => (
            <button type="button" className="icon-action" aria-label={t.atelier.actions(name)} title={t.atelier.actionsTitle} {...tr}><Icon d={[]} fill={SHELL_ICONS.dots} size={14} /></button>
          )}>
          {zone.rig ? rigItems(zone, t, dispatch) : projectItems(zone.project.id, zone.agents.map(a => a.session), { t, isolated, broadcast, actions, dispatch })}
        </Menu>}
      </h2>
      {children}
    </section>
  );
}

function projectItems(id: string, sessions: readonly Session[], { t, isolated, broadcast, actions, dispatch }: {
  t: Messages; isolated: boolean; broadcast: boolean; actions: SessionActions; dispatch: (a: NavAction) => void;
}): ReactNode {
  const finished = sessions.filter(s => s.state === 'exited' && !s.offline);
  return <>
    <MenuItem onSelect={() => dispatch({ type: 'modal', modal: { kind: 'launch', project: id } })}><span><Icon d={ICONS.plus.d} size={13} />{t.atelier.newSession}</span></MenuItem>
    <MenuItem onSelect={() => dispatch({ type: 'modal', modal: { kind: 'project', edit: id } })}><span><Icon d={PENCIL} size={13} />{t.atelier.edit}</span></MenuItem>
    <MenuItem onSelect={() => dispatch(isolated ? { type: 'home' } : { type: 'home', project: id })}><span><Icon d={ICONS.expand.d} size={13} />{isolated ? t.atelier.showAll : t.board.isolate}</span></MenuItem>
    {broadcast && <MenuItem onSelect={() => dispatch({ type: 'modal', modal: { kind: 'broadcast', to: { project: id } } })}><span><Icon d={SHELL_ICONS.mail} size={13} />{t.broadcast.project}</span></MenuItem>}
    <MenuItem disabled={!finished.some(s => actions.allowed(s.id))} onSelect={() => actions.request('archive', finished.map(s => s.id))}><span><Icon d={SHELL_ICONS.archive} size={13} />{t.manage.menu.archiveFinished}</span></MenuItem>
  </>;
}

/** A rig's: its OpenRig page, and the seat to write to in the system's rigs. */
function rigItems({ rig, agents }: BoardZone, t: Messages, dispatch: (a: NavAction) => void): ReactNode {
  const coordinator = rig!.name === COORDINATOR_RIG;
  const seats = agents.map(a => a.session);
  const operator = rig!.kind === 'kernel' ? seats.find(s => s.rig?.role === (coordinator ? COORDINATOR_ID : 'operator.agent')) : undefined;
  const machine = seats[0]?.machineId;
  return <>
    {operator && <MenuItem onSelect={e => dispatch(openClick(operator.id, e))}><span><Icon d={SHELL_ICONS.mail} size={13} />{coordinator ? t.openrig.writeToLedge : t.openrig.talkToOperator}</span></MenuItem>}
    <MenuItem onSelect={() => dispatch({ type: 'openrig', ...(machine ? { machine } : {}) })}><span><Icon d={SHELL_ICONS.rig} size={13} />{t.rooms.manageRig}</span></MenuItem>
  </>;
}
