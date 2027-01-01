import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { PhoneRoutine, PhoneSession } from '@ledge/protocol';
import { copy } from '../copy';
import { coveredIds, failureWhy, nextLine, routineFailed, routineGroups, routineItems, scheduleView, sessionOf } from '../model/routines';
import type { ActionResult } from '../state/actionResult';
import { useMobile, type MobileStore } from '../state/store';
import { Icon } from '../ui/icons';
import { Card } from '../ui/kit/Box';
import { Pill } from '../ui/kit/marks';
import { SettingsNote } from '../settings/kit';
import { MobileBot } from '../ui/MobileBot';
import { useNow } from '../useNow';
import { Spin } from './cards/SessionCard';
import { RoutineItem } from './cards/RoutineItem';
import { usePlatform } from './device';

/** A routine card's 44 px buttons, side by side (card 17), each as wide as its words plus an equal share of the rest, so « Lancer
 *  maintenant » is whole on a 390 px phone, and with a large text goes on a line of its own; in the kit's outline and primary colours. */
export const routineButton = (primary = false) => ['inline-flex min-h-11 min-w-0 flex-auto items-center justify-center gap-1.5 rounded-card border px-2.5 py-1 text-small font-medium transition-colors duration-100 disabled:opacity-45',
  primary ? 'border-transparent bg-primary text-primary-fg active:bg-primary-hover' : 'border-input bg-surface text-fg active:bg-raised'].join(' ');

/** What a routine command's end says when it did not go, with the words the phone already has for it; null when it went. */
export function routineError(r: ActionResult): string | null {
  switch (r.status) {
    case 'applied': return null;
    case 'cancelled': return copy.confirm.cancelled;
    case 'expired': return copy.confirm.expired;
    case 'failed': return copy.cards.note.failed;
    case 'rejected':
      if (r.reason === 'not_pending' || r.reason === 'stale' || r.reason === 'not_found') return copy.cards.note.stale;
      return copy.confirm.refused[r.reason] ?? copy.cards.note.failed;
  }
}

/** A session's mascot as a routine names it: its live session's, else the tool's, at rest. */
export function RoutineBot({ routine, session, frozen }: { routine: Pick<PhoneRoutine, 'id' | 'target'>; session: PhoneSession | undefined; frozen: boolean }) {
  return <MobileBot tool={session?.tool ?? routine.target.tool} seed={session?.id ?? routine.id} state={session?.state ?? 'exited'} frozen={frozen} />;
}

/** « en retard », outlined in dashes (the mockup's `.pill.late`). */
function Late() {
  return <span className="inline-flex h-5 flex-none items-center rounded-lg border border-dashed border-attention/50 px-[7px] text-meta whitespace-nowrap text-attention">{copy.routines.late}</span>;
}

/** One routine (card 17): who it wakes, when, its next and last run, then « Lancer maintenant » and « Pause » / « Reprendre »; a
 *  routine waiting on the user has its request at the top (#40 D4). */
function RoutineCard({ store, routine: r, session, offline, now, focused }: { store: MobileStore; routine: PhoneRoutine; session: PhoneSession | undefined; offline: boolean; now: number; focused: boolean }) {
  const R = copy.routines;
  const [busy, setBusy] = useState<'run' | 'toggle' | null>(null);
  // Opened from a failure's « Voir » (card 29): scrolled to, ringed and tinted in the violet of links for 1.5 s.
  const ref = useRef<HTMLDivElement>(null);
  const [ringed, setRinged] = useState(focused);
  useEffect(() => {
    if (!focused) return;
    ref.current?.scrollIntoView?.({ block: 'center' });
    setRinged(true);
    const t = setTimeout(() => setRinged(false), RING_MS);
    return () => clearTimeout(t);
  }, [focused]);
  const [error, setError] = useState<string | null>(null);
  const pending = r.state === 'pending';
  const failed = routineFailed(r);
  const paused = r.state === 'paused';
  const go = async (which: 'run' | 'toggle', action: 'run' | 'pause' | 'resume') => {
    setBusy(which); setError(null);
    setError(routineError(await store.routineCmd(r.id, action)));
    setBusy(null);
  };
  const next = pending || paused ? null : nextLine(r, now);
  const last = r.lastRun;
  const spin = (which: 'run' | 'toggle') => busy === which ? <Spin /> : null;
  let lastLine: ReactNode;
  if (pending) lastLine = <Pill tone="ask">{R.pending}</Pill>;
  else if (last) lastLine = <>
    <span aria-hidden="true" className={`w-3.5 text-center text-meta ${last.outcome === 'failed' ? 'text-approval' : 'text-ok'}`}>{last.outcome === 'failed' ? '!' : '✓'}</span>
    <span>{R.lastAt(last.slot, R.outcome[last.outcome])}</span>
    {last.late && <Late />}
  </>;
  else lastLine = <span>{R.never}</span>;
  return (
    <div ref={ref} data-focused={ringed || undefined} className={`rounded-lg transition-shadow duration-200 ${ringed ? 'shadow-[0_0_0_2px_var(--color-task)] [&>article]:bg-[color-mix(in_srgb,var(--color-task)_10%,var(--color-surface))]' : ''}`}>
    <Card tone={pending ? 'ask' : failed ? 'perm' : 'plain'} label={r.name}>
      <div data-routine={r.id} className="flex min-w-0 items-center gap-[9px]">
        <RoutineBot routine={r} session={session} frozen={offline} />
        <div className="flex min-w-0 flex-1 flex-col">
          <b className="truncate text-body font-semibold">{r.name}</b>
          <span className="truncate text-small text-muted">{r.target.name} · {scheduleView(r.schedule).card}</span>
        </div>
      </div>
      {paused ? <div><Pill>{R.paused}</Pill></div> : next && <p className="text-small text-muted">{next}</p>}
      <div className="flex flex-wrap items-center gap-1.5 text-small text-muted">{lastLine}</div>
      {failed && failureWhy(r) && <p className="text-small [overflow-wrap:anywhere] text-muted">{failureWhy(r)}</p>}
      <div className="flex flex-wrap gap-2">
        {pending ? null : (
          <>
            <button type="button" disabled={offline || busy !== null} onClick={() => { void go('run', 'run'); }} className={routineButton()}>
              {spin('run') ?? <Icon name="play" className="size-3.5" />}<span>{failed ? R.retry : R.runNow}</span>
            </button>
            <button type="button" disabled={offline || busy !== null} onClick={() => { void go('toggle', paused ? 'resume' : 'pause'); }} className={routineButton()}>
              {spin('toggle')}<span>{paused ? R.resume : R.pause}</span>
            </button>
          </>
        )}
      </div>
      {error && <p role="alert" className="text-small text-destructive">{error}</p>}
    </Card>
    </div>
  );
}

/** How long a routine opened from « Voir » stays ringed (card 29). */
export const RING_MS = 1_500;

/** A group's title over its cards (card 25): « RÉCURRENTES », « UNIQUES ». */
function GroupTitle({ children }: { children: string }) {
  return <h2 className="mx-1 mt-2 -mb-1.5 text-body font-semibold text-muted">{children}</h2>;
}

/**
 * The Routines screen (docs/mockups/ledge-routines.html, cards 17 and 25), opened from Réglages: the PC's routines,
 * read-only, recurring ones then one-shots, each with « Lancer maintenant » and « Pause » / « Reprendre »; a sentence at the foot
 * says where to create or change one.
 */
export function Routines({ store, focus }: { store: MobileStore; focus?: string | undefined }) {
  const state = useMobile(store);
  const now = useNow();
  const R = copy.routines;
  const groups = routineGroups(state.routines ?? []);
  const offline = !state.fresh;
  const sessions = [...state.sessions.values()];
  // The routines waiting for the person's approval, at the top, answered here (#40 D4, docs/mockups/ledge-remove-chat-p2.html,
  // card 3): Activer / Refuser, or « Activer les {n} » for several proposed together. A failed run keeps « Relancer » on its row.
  const platform = usePlatform();
  const asking = routineItems(state.tasks.values()).filter(t => t.routine.kind === 'approve');
  const asked = new Set(asking.flatMap(t => coveredIds(t.routine)));
  const requests = asking.map(task => <RoutineItem key={task.id} store={store} task={task} state={state} canConfirm={state.device?.confirm === true && platform} />);
  // A routine whose request is shown above is not listed again.
  const listed = (list: PhoneRoutine[]) => list.filter(r => !asked.has(r.id));
  const cards = (list: PhoneRoutine[]) => listed(list).map(r => <RoutineCard key={r.id} store={store} routine={r} session={sessionOf(r, sessions)} offline={offline} now={now} focused={r.id === focus} />);
  return (
    <>
      {requests}
      {listed(groups.recurring).length > 0 && <><GroupTitle>{R.groups.recurring}</GroupTitle>{cards(groups.recurring)}</>}
      {listed(groups.once).length > 0 && <><GroupTitle>{R.groups.once}</GroupTitle>{cards(groups.once)}</>}
      <SettingsNote>{R.readonly}</SettingsNote>
    </>
  );
}
