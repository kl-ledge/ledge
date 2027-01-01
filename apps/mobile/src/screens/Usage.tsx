import { copy } from '../copy';
import { overWindows, resetIsDate, resetLabel, shownUsage } from '../model/usage';
import { useMobile, type MobileStore } from '../state/store';
import { Limits, windowLabel } from '../ui/Limits';
import { Notice } from '../ui/Notice';
import { useNow } from '../useNow';

/** The usage alert of the moment: a reached window first, else one past the PC's threshold; only from a fresh link (M9). */
export function useUsageAlert(store: MobileStore) {
  const state = useMobile(store);
  const now = useNow();
  // Never from values the link may have outdated, as the point did (M9): offline, no alert.
  if (!state.daemon?.usage || !state.usage || !state.fresh) return null;
  const over = overWindows(shownUsage(state.usage, now, state.fresh), state.usageAlert, now);
  return over.find(o => o.tone === 'red') ?? over[0] ?? null;
}

/**
 * Réglages › Usage: each harness's limits, 5 h and week (a month for Cursor), as the PC last read them; a limit reached is said at
 * their head. Reading, a PC that does not answer (« Pas de lecture depuis … ») and a harness to reconnect say so.
 */
export function Usage({ store }: { store: MobileStore }) {
  const state = useMobile(store);
  const now = useNow();
  const P = copy.limits;
  const alert = useUsageAlert(store);
  const name = (h: string) => P.harness[h] ?? h;
  // A limit near its end is already said by its own row, in amber; one reached is said first.
  const said = alert?.tone === 'red' && (() => {
    const which = windowLabel(alert.window);
    const head = P.reachedLabel(name(alert.harness), which);
    const at = alert.window.resetsAt ? resetLabel(alert.window.resetsAt, now) : null;
    return at ? `${head} · ${resetIsDate(alert.window.resetsAt!, now) ? P.resumesOn(at) : P.resumes(at)}` : head;
  })();
  // « Contexte max » alone, from a PC that reads no limits.
  if (!state.daemon?.usage) return null;
  return (
    <>
      {said && <Notice title={said} tone="danger" role="status" />}
      {state.usage === null
        ? <p role="status" className="px-1 text-small text-muted">{state.fresh ? P.loading : copy.settings.noAnswer}</p>
        : <Limits usage={state.usage} now={now} alert={state.usageAlert} fresh={state.fresh} />}
    </>
  );
}
