import { visible } from './brief.js';

/**
 * What stops the issue watch from handing work over, read from what `rig`, `claude` and the disk answered. Pure: the
 * caller runs them. The texts are French and reach the owner, who may be on their phone: they name no machine, and a
 * problem's key never holds text someone else wrote.
 */

export const TMP_TELL_PERCENT = 60;
export const TMP_CLEAR_PERCENT = 50;
export const LOGIN_WARN_MS = 3 * 24 * 3600_000;

export type SeatState = { state: 'running' | 'starting' | 'stopped' | 'absent' | 'unreadable' } | { state: 'refused'; why: 'auth' | 'billing' };
export interface Problem { key: string; text: string; cleared?: string }

const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : {});

const LIVE = new Set<unknown>(['running', 'idle', 'attached']);
/** `exited`, `detached` and `superseded` are OpenRig's own terminal states (its `TERMINAL_SESSION_STATUSES`): a rig gone with the
 *  machine reads `detached`. null is a seat never started. */
const ENDED = new Set<unknown>(['exited', 'stopped', 'detached', 'superseded', null]);

/** The seat's entry; of several, one with a live session, then one OpenRig says nothing sure of, before one that ended. */
function nodeOf(nodes: unknown[], seat: string): Record<string, unknown> | undefined {
  const rank = (n: Record<string, unknown>): number =>
    LIVE.has(n.sessionStatus) ? (stateOf(n).state === 'running' ? 0 : 1) : ENDED.has(n.sessionStatus) ? 3 : 2;
  return nodes.map(obj).filter(n => n.canonicalSessionName === seat).sort((a, b) => rank(a) - rank(b))[0];
}

/** The seat in the parsed answer of `rig ps --nodes --json --full`. */
export function seatOf(nodes: unknown, seat: string): SeatState {
  if (!Array.isArray(nodes)) return { state: 'unreadable' };
  const node = nodeOf(nodes, seat);
  return node ? stateOf(node) : { state: 'absent' };
}

function stateOf(node: Record<string, unknown>): SeatState {
  // Before the session's status: a seat that exited on a refused sign-in would only fail again if it were woken.
  const activity = obj(node.agentActivity);
  if (activity.rawEvent === 'StopFailure' && activity.stale !== true) {
    if (activity.reason === 'provider_auth_error') return { state: 'refused', why: 'auth' };
    if (activity.reason === 'provider_billing_error') return { state: 'refused', why: 'billing' };
  }
  // A stopped rig's seats keep `startupStatus: 'ready'`, so only a live session's startup says anything.
  if (LIVE.has(node.sessionStatus)) return { state: node.startupStatus === 'ready' ? 'running' : 'starting' };
  return { state: ENDED.has(node.sessionStatus) ? 'stopped' : 'unreadable' };
}

/** Whether another seat of the rig is live: OpenRig then refuses to restore the rig (`rig_not_stopped`), and a stopped seat is
 *  launched alone. An `attached` session is a person's own, which OpenRig leaves out of that check. */
export const othersLive = (nodes: unknown, seat: string): boolean =>
  Array.isArray(nodes) && nodes.map(obj).some(n => n.canonicalSessionName !== seat && (n.sessionStatus === 'running' || n.sessionStatus === 'idle'));

export function runtimeOf(nodes: unknown, seat: string): string | undefined {
  const runtime = Array.isArray(nodes) ? nodeOf(nodes, seat)?.runtime : undefined;
  return typeof runtime === 'string' ? runtime : undefined;
}

const SIGN_IN = 'Lance claude puis /login sur la machine où tourne Ledge.';
/** In the machine's own time zone. */
const day = (d: Date): string => d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' });
const time = (d: Date): string => d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

/** Claude signed out, or a sign-in that ends soon or has ended, from `claude auth status --json`; null when that answer is unreadable. */
export function loginProblems(status: unknown, now: number): Problem[] | null {
  const { loggedIn, loginExpiresAt } = obj(status);
  if (typeof loggedIn !== 'boolean') return null;
  if (!loggedIn) {
    return [{
      key: 'login',
      text: `Claude n’est plus connecté : les sièges qui l’utilisent ne peuvent pas travailler et les issues attendent. ${SIGN_IN}`,
      cleared: 'Claude est de nouveau connecté.'
    }];
  }
  const end = typeof loginExpiresAt === 'string' ? Date.parse(loginExpiresAt) : NaN;
  if (!(end - now <= LOGIN_WARN_MS)) return [];
  const date = new Date(end);
  const on = `le ${day(date)} à ${time(date)}`;
  return [{
    key: `login-expiry:${date.toISOString()}`,
    text: end > now
      ? `La connexion de Claude expire ${on}. Après, les sièges qui l’utilisent s’arrêtent et les issues attendent. ${SIGN_IN}`
      : `La connexion de Claude a expiré ${on} : les sièges qui l’utilisent ne peuvent pas travailler et les issues attendent. ${SIGN_IN}`
  }];
}

const gib = (bytes: number): string => `${(bytes / 1024 ** 3).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} Go`;

/** `/tmp` too full; once told (`alerted`), until it is well below, so a level near the threshold does not ring at every
 *  pass. `top` lists its biggest folders, as lines of `du`. */
export function tmpProblems({ size, used }: { size: number; used: number }, { alerted, top }: { alerted: boolean; top: string[] }): Problem[] {
  const percent = Math.round((100 * used) / size);
  if (!(percent >= (alerted ? TMP_CLEAR_PERCENT : TMP_TELL_PERCENT))) return [];
  const folders = top.length ? `\nPlus gros dossiers :\n${top.map(visible).join('\n')}` : '';
  return [{
    key: 'tmp',
    text: `/tmp est plein à ${percent} % (${gib(used)} sur ${gib(size)}). Plein, il bloque les commandes des agents, et les issues en cours avec. ` +
      `Libère de la place dans /tmp.${folders}`,
    cleared: `/tmp est redescendu sous ${TMP_CLEAR_PERCENT} %.`
  }];
}

/** The problems to tell (not in `told`) and the told keys to clear: those gone whose source `read` says was read this pass. */
export function diffProblems(told: Record<string, unknown>, current: Problem[], read: (key: string) => boolean): { raise: Problem[]; clear: string[] } {
  const now = new Set(current.map(p => p.key));
  return {
    raise: current.filter(p => !Object.hasOwn(told, p.key)),
    clear: Object.keys(told).filter(key => !now.has(key) && read(key))
  };
}
