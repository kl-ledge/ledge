import { Fragment, useState, type CSSProperties, type ReactNode } from 'react';
import { copy } from '../copy';
import { clock } from '../clock';
import { wokenSessions } from '../model/routines';
import { closingHere } from '../model/sessionEnd';
import { activeHelpers } from '../model/sessions';
import { href, useRoute } from '../router';
import { ProjectOrderSheet } from '../screens/SessionMore';
import { SessionActions } from '../screens/SessionHead';
import { useLiftDrag, useLongPress } from '../screens/longPress';
import { SettingsLink, TabPage } from '../shell/Shell';
import { useMobile, type MobileStore } from '../state/store';
import { iconButtonClass } from '../ui/Button';
import { Icon } from '../ui/icons';
import { EmptyState } from '../ui/kit/Box';
import { kitButtonClass } from '../ui/kit/Controls';
import { Dot } from '../ui/kit/marks';
import { useWide } from '../ui/layout';
import { useNow } from '../useNow';
import { AgentRow, DecisionRow } from './AgentRow';
import { decisionsOf, homeGroups, orphansOf, waitingCount, type HomeGroup, type HomeRow } from './groups';
import { useOrder } from './useOrder';

/** A row or a heading lifted: it follows the finger, a little bigger, with a shadow. */
const liftedStyle = (dy: number): CSSProperties => ({ transform: `translateY(${dy}px) scale(1.02)`, position: 'relative', zIndex: 5, boxShadow: '0 10px 28px #0008', background: 'var(--color-surface)', borderRadius: 16, touchAction: 'none' });
/** Where a lifted row or heading lands. Above the lifted one (#16 review C3): it is drawn where that one is held, and would hide it. */
const InsertLine = () => <div aria-hidden="true" data-insert-line="" className="relative z-10 my-0.5 h-[3px] rounded-full bg-task" />;

interface Drag { onLift(y: number): void; onDrag(y: number): void; onDrop(): void; onCancel(): void; lifted: number | null }

function Row({ row, offline, now, closing, woken, pressed, onPress, drag }: {
  row: HomeRow; offline: boolean; now: number; closing: boolean; woken: boolean; pressed: boolean; onPress: () => void;
  /** It can be lifted and moved among those of its project in the same state. */ drag?: Drag | undefined;
}) {
  const route = useRoute();
  const { session: s, view } = row;
  const longPress = useLongPress(onPress);
  const lift = useLiftDrag({ onLong: onPress, onLift: y => drag?.onLift(y), onDrag: y => drag?.onDrag(y), onDrop: () => drag?.onDrop(), onCancel: () => drag?.onCancel() });
  const lifted = drag?.lifted ?? null;
  const kids = activeHelpers(s);
  return (
    <AgentRow
      session={s} view={view} now={now} href={href({ name: 'thread', sessionId: s.id })} stale={offline} pressed={pressed}
      selected={(route.name === 'thread' || route.name === 'terminal' || route.name === 'request') && route.sessionId === s.id}
      // A close this phone sent says so over the state, until the session ends.
      note={closing ? copy.sessions.closing : undefined}
      press={{ ...(drag ? lift : longPress), 'data-reorder-row': s.id, ...(lifted !== null ? { style: liftedStyle(lifted) } : {}) }}
      marks={<>
        {woken && <span data-woken="" role="img" aria-label={copy.home.woken} className="flex-none self-center text-muted"><Icon name="clock" className="size-3.5" /></span>}
        {kids > 0 && <span role="img" aria-label={copy.sessions.kidsLabel(kids)} className="flex-none text-small text-muted">{copy.sessions.kids(kids)}</span>}
      </>}
    />
  );
}

/** A project: its name, its colour, how many agents, then its rows. Its heading, held, moves it among the projects. */
function Group({ group: g, children, drag }: { group: HomeGroup; children: ReactNode; drag?: (Drag & { onLong(): void }) | undefined }) {
  const rig = g.kind === 'rig';
  const title = rig ? copy.sessions.rigGroup(g.name) : g.name;
  const lift = useLiftDrag({ onLong: () => drag?.onLong(), onLift: y => drag?.onLift(y), onDrag: y => drag?.onDrag(y), onDrop: () => drag?.onDrop(), onCancel: () => drag?.onCancel() });
  return (
    <section aria-label={title} data-reorder-section={g.id} className="edge" style={drag && drag.lifted !== null ? liftedStyle(drag.lifted) : undefined}>
      <h2 className="flex items-center gap-[9px] px-5 pt-5 pb-2 text-body font-semibold select-none" {...(drag ? lift : {})}>
        {rig ? <Dot state="rig" /> : <span aria-hidden="true" className="size-2.5 flex-none rounded-full bg-input" style={g.color ? { background: g.color } : undefined} />}
        <span className="min-w-0 truncate">{title}</span>
        <span className="font-normal text-muted"><span aria-hidden="true">{g.rows.length}</span><span className="sr-only">, {copy.home.count(g.rows.length)}</span></span>
      </h2>
      {children}
    </section>
  );
}

/** « + »: opens « Nouvelle session », even when the PC cannot launch; its button there says why. */
const NewSession = () => (
  <a href={href({ name: 'launch' })} aria-label={copy.home.newSession} title={copy.home.newSession} className={iconButtonClass({ variant: 'primary', round: true })}><Icon name="plus" className="size-6" stroke={1.8} /></a>
);

/** No agent on the PC: says so, and leads to « Nouvelle session ». Shared with the Atelier. */
export function NoAgents() {
  return (
    <EmptyState list glyph={<Icon name="list" />} title={copy.agents.empty} body={copy.agents.emptyHint}
      action={<a href={href({ name: 'launch' })} className={kitButtonClass({ variant: 'primary', size: 'sm' })}><Icon name="plus" className="size-4" />{copy.home.newSession}</a>} />
  );
}

/**
 * « Agents », the app's home: how many agents wait on the person (a tap opens the first one), then every agent of the PC by
 * project, those who wait first. A tap opens the chat; a long press, the agent's actions or, moved, its place.
 */
export function Home({ store }: { store: MobileStore }) {
  const state = useMobile(store);
  const now = useNow();
  const wide = useWide();
  // A long press's session: its actions' sheet is open, its row ringed.
  const [pressed, setPressed] = useState<string | null>(null);
  const pressedSession = pressed ? state.sessions.get(pressed) : undefined;
  const sessions = [...state.sessions.values()];
  const offline = !state.fresh;
  // Issue #16: the PC keeps an order, and a row or a project's heading can be moved.
  const kept = state.daemon?.sessionOrder && state.daemon.atelier ? { projects: state.projects, order: state.sessionOrder ?? {} } : null;
  // The decisions count where they can be answered: on a PC that takes `task.answer` (#40 D2).
  const decisions = decisionsOf(state.daemon?.taskAnswer ? state.tasks.values() : []);
  const groups = homeGroups(sessions, { now, projects: state.projects, kept, decisions, seatsElsewhere: !!state.daemon?.missions });
  const order = useOrder(store, kept, offline);
  const woken = wokenSessions(state.routines, sessions);
  const orphans = orphansOf(decisions, state.sessions);
  const waiting = waitingCount(state.sessions, decisions);
  const first = orphans[0]?.giver ?? groups.flatMap(g => g.rows).find(r => r.view.standing === 'waiting')?.session.id;
  const route = useRoute();
  const subtitle = offline ? (state.syncedAt ? copy.link.lastKnownAt(clock(state.syncedAt)) : copy.agents.offline) : undefined;
  const l = order.lift;

  return (
    <TabPage title={copy.home.title} subtitle={subtitle} bodyClassName="flex flex-col" actions={<>{!wide && <SettingsLink />}<NewSession /></>}>
      {pressedSession && <SessionActions store={store} session={pressedSession} onDone={() => setPressed(null)} {...(order.can ? { order: order.stepsOf(groups, pressedSession.id) } : {})} />}
      {order.sheet && <ProjectOrderSheet name={order.sheet.name} up={order.projectStep(groups, order.sheet, -1)} down={order.projectStep(groups, order.sheet, 1)} onClose={() => order.setSheet(null)} />}
      {/* « Ida est maintenant 1re sur 3 dans ledge. », for screen readers; a move not saved, said on screen. */}
      <div className="sr-only" aria-live="polite" aria-atomic="true" data-reorder-said="">{order.said}</div>
      {order.problem && <p role="alert" className="mb-3 rounded-card border border-destructive/40 px-4 py-3 text-body text-danger-fg">{order.problem}</p>}
      {first && (
        <a data-banner="" href={href({ name: 'thread', sessionId: first })} className="-mx-1 flex min-h-[52px] items-center gap-2.5 rounded-card bg-primary px-4 py-3.5 text-base font-semibold text-primary-fg active:bg-primary-hover">
          <span className="min-w-0 flex-1">{copy.home.waiting(waiting)}</span><Icon name="chevron" className="size-5" stroke={1.8} />
        </a>
      )}
      {orphans.length > 0 && (
        <div className="edge pt-2">
          {orphans.map(t => <DecisionRow key={t.id} task={t} now={now} stale={offline} href={href({ name: 'thread', sessionId: t.giver! })} selected={route.name === 'thread' && route.sessionId === t.giver} />)}
        </div>
      )}
      {groups.length === 0 && <NoAgents />}
      {groups.map((g, gi) => {
        const movable = order.can && g.kind === 'project';
        const lifted = l && l.kind === 'session' && l.gid === g.id && l.to !== l.from ? l : null;
        // The line goes before the row the lifted one would push down (or after the last).
        const on = lifted ? g.rows.findIndex(r => r.session.id === lifted.ids[lifted.to]) : -1;
        const lineAt = lifted && on >= 0 ? (lifted.to < lifted.from ? on : on + 1) : -1;
        const project = l && l.kind === 'project' && l.to !== l.from ? l : null;
        const onProject = project ? groups.findIndex(x => x.project === project.ids[project.to]) : -1;
        const last = groups.filter(x => x.kind === 'project' && x.project).length - 1;
        return (
          <Fragment key={g.id}>
            {project && onProject >= 0 && (project.to < project.from ? onProject : onProject + 1) === gi && <InsertLine />}
            <Group group={g} {...(movable && g.project ? { drag: order.projectDrag(groups, g) } : {})}>
              {g.rows.map((row, i) => (
                <Fragment key={row.session.id}>
                  {i === lineAt && <InsertLine />}
                  <Row row={row} offline={offline} now={now} closing={closingHere(row.session, state.ops, now)} woken={woken.has(row.session.id)}
                    pressed={pressed === row.session.id} onPress={() => setPressed(row.session.id)} {...(movable ? { drag: order.rowDrag(g, i) } : {})} />
                </Fragment>
              ))}
              {lineAt === g.rows.length && <InsertLine />}
            </Group>
            {project && project.to > project.from && onProject === gi && gi === last && gi === groups.length - 1 && <InsertLine />}
          </Fragment>
        );
      })}
    </TabPage>
  );
}
