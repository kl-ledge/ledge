import { useEffect, useState, type ReactNode } from 'react';
import { COORDINATOR_RIG, COORDINATOR_SEAT, KERNEL_RIG, type PhoneOpenRigState, type PhoneSession } from '@ledge/protocol';
import { AgentRow } from '../agents/AgentRow';
import { decisionsOf } from '../agents/groups';
import { RANK, viewOf } from '../agents/standing';
import { copy } from '../copy';
import { daemonDown, listedRigs, operatorName, panelStateOf, permLevelOf, rigStatus, runRig, runs as isUp, seatName, sessionOfSeat } from '../model/rigs';
import { href, type Route } from '../router';
import { DaemonRow, Stopped } from '../screens/rigs/RigsList';
import { RunNote, isRunning, lastRun } from '../screens/rigs/runs';
import { PermissionsSheet, SnapshotsSheet, StopSheet } from '../screens/rigs/sheets';
import { hostName, useShell } from '../shell/Shell';
import type { Board } from '../state/missions';
import { useRigs, type RigsStore } from '../state/rigs';
import { useMobile, type MobileStore } from '../state/store';
import { Icon } from '../ui/icons';
import { useNow } from '../useNow';
import { SeatWithout } from './Mission';

const T = copy.missions.teams;
const C = copy.rigs;
type Rig = PhoneOpenRigState['rigs'][number];

/** A rig's upkeep, folded: its permissions and its last snapshot, a restart, a stop, and its whole view. */
function Upkeep({ rig, rigs, store }: { rig: Rig; rigs: RigsStore; store: MobileStore }) {
  const state = useMobile(store);
  const r = useRigs(rigs);
  const { pc } = useShell();
  const [open, setOpen] = useState(false);
  const [sheet, setSheet] = useState<'permissions' | 'snapshots' | 'restart' | 'stop' | null>(null);
  const status = rigStatus(rig);
  const run = lastRun(r.runs, x => runRig(x.subject) === rig.name);
  const busy = isRunning(run);
  const live = state.fresh && !!state.daemon?.rigs;
  const perms = r.permissions[rig.name];
  const level = perms?.data ? permLevelOf(perms.data.seats) : null;
  const confirm = state.device?.confirm === true;
  const act = (a: Parameters<RigsStore['act']>[0]) => { void rigs.act(a); };
  const close = () => setSheet(null);
  useEffect(() => { if (open && live && !perms) rigs.readPermissions(rig.name); }, [open, live]);
  const line = (label: string, value: string | null, onClick: () => void, off = false, danger = false) => (
    <button type="button" className={`or-line ${danger ? 'text-danger-fg' : ''}`} disabled={off} onClick={onClick}>{label}{value !== null && <small>{value}</small>}</button>
  );
  return (
    <>
      <div className="or-upkeep">
        <button type="button" className="or-line" aria-expanded={open} aria-label={`${T.upkeepOf(rig.name)}, ${C.status[status]}`} onClick={() => setOpen(!open)}>
          {T.upkeep}<small>{open ? '' : C.status[status]}</small><Icon name="chevron" className={`size-5 flex-none text-muted ${open ? 'rotate-90' : ''}`} />
        </button>
        {open && <>
          {line(T.permissions, level ? C.level[level] : '…', () => setSheet('permissions'), !live)}
          {line(T.snapshot, rig.snapshot ?? T.none, () => { rigs.readSnapshots(rig.name); setSheet('snapshots'); }, !live)}
          {isUp(status) && line(T.restart, null, () => setSheet('restart'), !live || busy)}
          {isUp(status) && line(T.stop, null, () => setSheet('stop'), !live || busy, true)}
          {/* The rest of a rig: its topology, its queue, its seats by role, and how a stopped one starts. */}
          <a href={href({ name: 'rig', rig: rig.name })} className="or-line">{isUp(status) ? T.whole : T.start}<Icon name="chevron" className="ml-auto size-5 flex-none text-muted" /></a>
        </>}
      </div>
      {run && <div className="mb-3"><RunNote run={run} rigs={rigs} pc={hostName(pc)} /></div>}
      {(sheet === 'stop' || sheet === 'restart') && <StopSheet rig={rig} sessions={[...state.sessions.values()]} pc={hostName(pc)} verb={sheet} confirm={confirm} live={live && !busy} onAct={act} onClose={close} />}
      {sheet === 'permissions' && <PermissionsSheet rig={rig} read={perms} level={level} confirm={confirm} live={live && !busy} onAct={act} onClose={close} />}
      {sheet === 'snapshots' && <SnapshotsSheet rig={rig.name} read={r.snapshots[rig.name]} live={live} running={busy} onSnapshot={() => act({ kind: 'rig.snapshot', rig: rig.name })} onRetry={() => rigs.readSnapshots(rig.name)} onClose={close} />}
    </>
  );
}

/**
 * « Équipes »: the coordinator, then each rig's agents, those who wait first, with the rig's upkeep folded under them; last, OpenRig
 * itself. The agents are the PC's sessions; a seat with none still shows. `session`: where an agent's session opens.
 */
export function Teams({ rigs, store, board, session: route, selected }: { rigs: RigsStore; store: MobileStore; board: Board | null; session: (id: string) => Route; selected?: string | undefined }) {
  const state = useMobile(store);
  const r = useRigs(rigs);
  const now = useNow();
  const { pc, look } = useShell();
  const offline = look === 'offline';
  const offered = !!state.daemon?.rigs || !state.fresh;
  useEffect(() => { rigs.follow(); }, [rigs]);
  const rig = offered ? r.state : null;
  const decisions = decisionsOf(state.daemon?.taskAnswer ? state.tasks.values() : []);
  const seats = [...state.sessions.values()].filter(s => s.rig);
  const row = (s: PhoneSession) => ({ s, view: viewOf(s, now, decisions.get(s.id)) });
  const rows = (list: readonly PhoneSession[]): ReactNode => list.map(row).sort((a, b) => RANK[a.view.standing] - RANK[b.view.standing])
    .map(({ s, view }) => <AgentRow key={s.id} session={s} view={view} now={now} href={href(route(s.id))} selected={selected === s.id} stale={!state.fresh} />);

  const coordinator = board?.coordinator;
  const lead = seats.find(s => s.rig!.name === COORDINATOR_RIG && s.state !== 'exited');
  const listed = rig?.installed ? listedRigs(rig) : [];
  const known = new Set([...listed.map(x => x.name)]);
  /** The rigs whose agents the PC shows without OpenRig naming them: an older PC, a read still to come, the kernel. */
  const others = [...new Set(seats.filter(s => s !== lead && !known.has(s.rig!.name)).map(s => s.rig!.name))];
  const head = (name: string, n: number) => <h2 className="flex items-center gap-[9px] pt-5 pb-2 text-body font-semibold"><span className="min-w-0 truncate">{name}</span><span className="font-normal text-muted">{T.count(n)}</span></h2>;
  const down = !!rig && !offline && rig.installed && daemonDown(rig);

  return (
    <>
      {state.daemon?.rigs && !offline && (down || (!rig && r.error === 'daemon_stopped')) && <div className="flex flex-col gap-3 pb-3"><Stopped state={rig} rigs={rigs} store={store} pc={hostName(pc)} /></div>}
      {offered && !rig && (r.loading ? <p role="status" className="py-3 text-body text-muted">{T.loading}</p>
        : r.error && r.error !== 'daemon_stopped' && r.error !== 'not_installed' && <p role="alert" className="flex flex-wrap items-center gap-x-3 text-body text-muted">{T.failed}<button type="button" onClick={() => rigs.retry()} className="min-h-11 font-semibold text-fg underline underline-offset-4">{copy.missions.detail.retry}</button></p>)}
      {rig && r.error && !offline && !down && <p role="alert" className="flex flex-wrap items-center gap-x-3 text-body text-muted">{T.failed}<button type="button" onClick={() => rigs.retry()} className="min-h-11 font-semibold text-fg underline underline-offset-4">{copy.missions.detail.retry}</button></p>}
      {lead ? <div className="edge">{rows([lead])}</div>
        : coordinator && (
          <a href={href({ name: 'kernel' })} className="agent-row edge">
            <span aria-hidden="true" className="grid size-[42px] flex-none place-items-center rounded-full border-2 border-input"><Icon name="ledge" className="size-5" /></span>
            <span className="min-w-0"><b className="block text-lead font-semibold">{coordinator.seat === COORDINATOR_SEAT ? 'Ledge' : seatName('', coordinator.seat)}</b>
              <span className="block text-body text-muted">{[T.coordinator, coordinator.handling > 0 ? T.handling(coordinator.handling) : C.kernelState[coordinator.state]].join(' · ')}</span></span>
          </a>
        )}
      <div className="or-teams-grid">
        {listed.map(x => {
          const of = x.nodes.map(n => ({ n, s: sessionOfSeat(seats, x.name, n.logicalId) }));
          const linked = new Set(of.map(o => o.s?.id));
          const extra = seats.filter(s => s.rig!.name === x.name && !linked.has(s.id) && s.state !== 'exited');
          return (
            <section key={x.id} aria-label={x.name}>
              {head(x.name, x.seats)}
              <div className="edge">
                {rows([...of.flatMap(o => (o.s ? [o.s] : [])), ...extra])}
                {of.filter(o => !o.s).map(({ n }) => <SeatWithout key={n.logicalId} name={seatName(n.logicalId, n.session)} words={n.stopped ? C.seatState.off : copy.missions.agents.noSession} />)}
              </div>
              <Upkeep rig={x} rigs={rigs} store={store} />
            </section>
          );
        })}
        {others.map(name => {
          const list = seats.filter(s => s !== lead && s.rig!.name === name);
          return <section key={name} aria-label={name === KERNEL_RIG ? C.kernel : name}>{head(name === KERNEL_RIG ? C.kernel : name, list.length)}<div className="edge">{rows(list)}</div></section>;
        })}
        {rig?.installed && !down && (
          <section aria-label={T.infra}>
            <h2 className="pt-5 pb-2 text-body font-semibold">{T.infra}</h2>
            <div className="or-upkeep mt-0">
              {offline ? <DaemonRow state={rig} /> : <DaemonRow state={rig} href={href({ name: 'kernel' })} />}
              <a href={href({ name: 'kernel' })} className="or-line border-t border-line">{operatorName(rig) === 'Ledge' ? C.coordination.title : C.kernel}<small>{C.kernelState[panelStateOf(rig)]}</small></a>
              <a href={href({ name: 'max' })} className="or-line">{T.talk(operatorName(rig))}<Icon name="chevron" className="ml-auto size-5 flex-none text-muted" /></a>
            </div>
          </section>
        )}
      </div>
      {!lead && !coordinator && !listed.length && !others.length && !down && !(offered && !rig && (r.loading || r.error)) && <p className="py-6 text-body text-muted">{T.empty}</p>}
    </>
  );
}
