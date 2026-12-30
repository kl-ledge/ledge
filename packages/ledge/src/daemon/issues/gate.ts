import { COORDINATOR_RIG, COORDINATOR_SEAT } from '@ledge/protocol';
import { rowId } from '../seatForward.js';
import { wakeOf } from './brief.js';
import { othersLive, seatOf, type Problem } from './health.js';
import { absent, refused, rigOf, stopped } from './notices.js';
import type { Outbox } from './outbox.js';
import type { IssueRig } from './rig.js';
import type { KeptWatch } from './state.js';

/** Whether a seat can receive work now; when its whole rig is stopped and work waits, the coordinator is asked, once, to start it. */

export const HELD_MS = 30 * 60_000;

/** `why`: a cause that usually passes, told only once it lasts. Shut without `problem` nor `why`: nothing to say of the seat. */
export type Gate = { open: true } | { open: false; problem?: Problem; why?: string };

/** `ready`: the issues that could be given now. `signedOut`: the seat's agent cannot work, which is told on its own. `wokeAt`:
 *  when the machine last woke, since the coordinator slept with it. */
export async function gateOf(
  kept: KeptWatch, o: { nodes: unknown; ready: number[]; signedOut: boolean; may: () => boolean; wokeAt: number | undefined },
  d: { rig: IssueRig; outbox: Outbox; now: () => number }
): Promise<Gate> {
  const { origin, seat } = kept.watch, { ready } = o, s = seatOf(o.nodes, seat);
  if (s.state === 'absent') return { open: false, problem: absent(origin, seat, ready) };
  if (o.signedOut) return { open: false };
  switch (s.state) {
    case 'running': return { open: true };
    case 'refused': return { open: false, problem: refused(origin, seat, ready, s.why) };
    case 'starting': return { open: false, why: `le siège ${seat} n’a pas fini de démarrer` };
    case 'unreadable': return { open: false, why: `OpenRig ne dit pas l’état du siège ${seat}` };
    case 'stopped': return ready.length ? wake() : { open: false };
  }

  async function wake(): Promise<Gate> {
    const alone = othersLive(o.nodes, seat);
    if (kept.watch.wake === 'no') return { open: false, problem: stopped(origin, seat, ready, 'no-wake', alone) };
    const now = d.now();
    // A request dated in the future was made before the clock was set back.
    if (kept.wake && Date.parse(kept.wake.at) > now) {
      kept.wake.at = new Date(now).toISOString();
      d.outbox.save();
    }
    const late = kept.wake !== undefined && now - Math.max(Date.parse(kept.wake.at), o.wokeAt ?? 0) >= HELD_MS;
    if (!kept.wake?.asked) {
      // The one command the coordinator may run restores a whole rig, which OpenRig refuses while a seat of it is live. Once it
      // was asked, the other seats may just be back first.
      if (alone) return { open: false, problem: stopped(origin, seat, ready, 'seat-only', alone) };
      const coordinator = seatOf(await d.rig.nodes(COORDINATOR_RIG), COORDINATOR_SEAT).state;
      if (coordinator === 'unreadable') return { open: false, why: 'OpenRig ne dit pas l’état du coordinateur, qui relancerait le rig' };
      if (coordinator !== 'running') return { open: false, problem: stopped(origin, seat, ready, 'no-coordinator', alone) };
      if (!o.may()) return { open: false };
      if (!kept.wake) {
        const at = new Date(now).toISOString();
        kept.wake = { id: rowId('ext:github-issues', `wake:${origin}:${at}`), at };
        d.outbox.save();
      }
      const request = kept.wake;
      if (await d.outbox.send(o.may, () => d.rig.wake(request.id, wakeOf({ rig: rigOf(seat), numbers: ready, origin })))) {
        request.asked = true;
        d.outbox.save();
      }
    }
    return late ? { open: false, problem: stopped(origin, seat, ready, kept.wake?.asked ? 'not-back' : 'not-asked', alone) } : { open: false };
  }
}
