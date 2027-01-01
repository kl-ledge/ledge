// Who holds an agent's seat once another relieved it, as far as the phone knows (`heirsOf` in the protocol, on the PC). Pure.
import type { PhoneSession } from '@ledge/protocol';

type Sessions = ReadonlyMap<string, Pick<PhoneSession, 'id' | 'state' | 'handover' | 'relieves'>>;

/** The agent that answers for `id` now: itself, or the last of those who took over from it, one after the other. */
export function heirOf(sessions: Sessions, id: string): string {
  const seen = new Set<string>();
  for (let at = id; !seen.has(at); ) {
    seen.add(at);
    const s = sessions.get(at);
    // Relieved, yet running: it was resumed, and has its seat back.
    if (s && s.state !== 'exited' && s.handover?.state === 'done') return at;
    // Relieved twice, the last one holds the seat, as on the PC.
    let next: { id: string; time: number } | undefined;
    for (const x of sessions.values()) {
      if (x.relieves?.id !== at) continue;
      const time = Date.parse(x.relieves.at);
      if (!next || time > next.time) next = { id: x.id, time };
    }
    if (!next) return at;
    at = next.id;
  }
  // A chain that comes back on itself has no last one.
  return id;
}
