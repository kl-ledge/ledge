/** The day's messages between sessions (the constellation's lines), one list over every connected daemon. */
import { useSyncExternalStore } from 'react';
import type { SessionLink } from '@ledge/protocol';
import type { DaemonClient } from './client';
import { qualify } from './machines';

/** A link of `machine` under the fleet's ids, whose encoding may reverse the pair: `a < b` is restored. */
function qualifyLink(machine: string, link: SessionLink): SessionLink {
  const x = qualify(machine, link.a), y = qualify(machine, link.b);
  return { ...link, ...(x < y ? { a: x, b: y } : { a: y, b: x }) };
}

const sameLinks = (x: readonly SessionLink[], y: readonly SessionLink[]) =>
  x.length === y.length && x.every((l, i) => l.a === y[i]!.a && l.b === y[i]!.b && l.n === y[i]!.n && l.at === y[i]!.at);

/** Each machine's last `links`. Messages between two machines are in neither daemon's list. */
export function createFleetLinks() {
  const byMachine = new Map<string, readonly SessionLink[]>();
  let all: readonly SessionLink[] | null = null;
  const view = () => { all = byMachine.size ? [...byMachine.values()].flat() : null; };
  return {
    /** Null while no connected daemon sends links; the same array while nothing changed. */
    all: () => all,
    /** True when the list changed. */
    set(machine: string, links: readonly SessionLink[]): boolean {
      const next = links.map(l => qualifyLink(machine, l)), before = byMachine.get(machine);
      if (before && sameLinks(before, next)) return false;
      byMachine.set(machine, next); view();
      return true;
    },
    /** A machine that dropped or left takes its own; true when the list changed. */
    drop(machine: string): boolean {
      if (!byMachine.delete(machine)) return false;
      view();
      return true;
    }
  };
}

const noopSubscribe = () => () => {};
const nullSnapshot = () => null;
/** The day's links between sessions, by their fleet ids; null when no connected daemon sends them. */
export function useLinks(fleet: DaemonClient): readonly SessionLink[] | null {
  return useSyncExternalStore(fleet.fleet?.subscribe ?? noopSubscribe, fleet.fleet?.links ?? nullSnapshot, nullSnapshot);
}
