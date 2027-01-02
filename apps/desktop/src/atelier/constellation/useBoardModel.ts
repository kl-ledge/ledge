import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Projects, Session, SessionLink, Task } from '@ledge/protocol';
import type { Askers } from '../../tasks/requests';
import type { AtelierScene } from '../layout';
import { boardLinks, type BoardLink } from './links';
import { boardOf, drawnOf, seatsOf, type BoardAgent, type BoardZone } from './model';
import { placeZones, planZone, type Spot, type ZonePlan, type ZoneRows } from './place';
import type { Box } from './useCamera';

/** The free times and the lines' ten minutes are read again this often. */
const CLOCK_MS = 30_000;

export interface PlacedAgent { agent: BoardAgent; /** Its circle's centre, in its zone. */ slot: Spot }
export interface PlacedZone { zone: BoardZone; box: Box; /** In the order of their places, the centre first. */ agents: readonly PlacedAgent[] }
export interface BoardModel { zones: readonly PlacedZone[]; lines: readonly BoardLink[]; /** Around every zone. */ world: Box; now: number }

/** The time, read again every CLOCK_MS and whenever `news` changes. */
function useNow(news: readonly unknown[]): number {
  const [tick, setTick] = useState(0);
  useEffect(() => { const timer = setInterval(() => setTick(n => n + 1), CLOCK_MS); return () => clearInterval(timer); }, []);
  return useMemo(() => Date.now(), [tick, ...news]);
}

/**
 * The board, from what the daemons push: its zones, everyone's place, the lines. A message changes the lines and never a place:
 * the seats and the plans of the board before are kept, and `planZone` moves nobody while there are as many agents.
 */
export function useBoardModel({ scene, sessions, archived, projects, projectIdOf, helpers, links, tasks, askers, held, byRig, kept, whole, carrying }: {
  scene: AtelierScene; sessions: readonly Session[]; archived: readonly Session[]; projects: Projects | null; projectIdOf(s: Session): string | null;
  helpers: boolean; links: readonly SessionLink[] | null; tasks: readonly Task[];
  /** The sessions that put a request to the user. */
  askers: Askers;
  /** The session read in the popup: it keeps its place once the scene dropped it. */
  held: Session | null; byRig: boolean;
  /** The zones moved by hand. */
  kept: Readonly<Record<string, Spot>>;
  /** No filter hides a zone: one that is missing is gone. */
  whole: boolean;
  /** An agent is carried: no zone closes up under the hand. */
  carrying: boolean;
}): BoardModel {
  const seats = useRef<ReadonlyMap<string, string>>(new Map());
  const plans = useRef<ReadonlyMap<string, ZonePlan>>(new Map());
  const rows = useRef<ZoneRows>(undefined);
  /** The zones' plans as last drawn. */
  const drawnPlans = useRef<ReadonlyMap<string, ZonePlan>>(new Map());
  /** The plans know who talks to whom: at start, the agents come before the day's links. */
  const informed = useRef(false);

  // Only one the scene dropped: opening the popup lays nothing again.
  const extra = useMemo(() => (held && ![...scene.rooms.flatMap(r => r.tables.flatMap(t => t.mains)), ...scene.unassigned].some(s => s.id === held.id) ? held : null), [scene, held]);
  const zones = useMemo(
    () => boardOf(scene, { sessions: [...sessions, ...archived], projectIdOf, helpers, held: extra, byRig, projects, seats: seats.current, askers }),
    [scene, sessions, archived, projectIdOf, helpers, extra, byRig, projects, askers]);
  const now = useNow([links, sessions, tasks]);
  const lines = useMemo(() => boardLinks({ links, sessions, tasks, drawn: drawnOf(zones), now }), [links, sessions, tasks, zones, now]);

  const planned = useMemo(() => {
    const seatOf = new Map(zones.flatMap(z => z.agents.map(a => [a.session.id, a.seat] as const)));
    const talk = new Map(lines.map(l => [[seatOf.get(l.a), seatOf.get(l.b)].sort().join('\n'), l.count]));
    const weight = (a: string, b: string) => talk.get([a, b].sort().join('\n')) ?? 0;
    const again = links !== null && !informed.current;
    const next = zones.map(z => [z.key, planZone(z.agents.map(a => a.seat), weight, again ? undefined : plans.current.get(z.key), carrying)] as const);
    // The same plans in the same order: the same map, so that a message lays no zone again.
    const last = [...drawnPlans.current];
    return next.length === last.length && next.every(([key, plan], i) => key === last[i]![0] && plan === last[i]![1]) ? drawnPlans.current : new Map(next);
  }, [zones, lines, links, carrying]);

  // Alone under a filter, a zone is laid by itself: the whole board's rows wait for its return.
  const laid = useMemo(() => placeZones([...planned].map(([key, { w, h }]) => ({ key, w, h })), kept, whole ? rows.current : undefined), [planned, kept, whole]);

  useLayoutEffect(() => {
    seats.current = seatsOf(zones, seats.current);
    drawnPlans.current = planned;
    plans.current = whole ? planned : new Map([...plans.current, ...planned]);
    if (whole) rows.current = laid.rows;
    if (links !== null && zones.length > 0) informed.current = true;
  }, [zones, planned, laid, links, whole]);

  return useMemo(() => {
    const byKey = new Map(zones.map(z => [z.key, z]));
    // In the order of the rows, which the keys follow, and not of the zones' sizes, which change.
    const placed = [...laid.spots].map(([key, spot]): PlacedZone => {
      const zone = byKey.get(key)!;
      const { w, h, at, slots } = planned.get(key)!;
      return {
        zone, box: { ...spot, w, h },
        agents: [...zone.agents].sort((a, b) => at.get(a.seat)! - at.get(b.seat)!).map(agent => ({ agent, slot: slots[at.get(agent.seat)!]! }))
      };
    });
    const x = Math.min(...placed.map(z => z.box.x)), y = Math.min(...placed.map(z => z.box.y));
    const world = placed.length === 0 ? { x: 0, y: 0, w: 0, h: 0 }
      : { x, y, w: Math.max(...placed.map(z => z.box.x + z.box.w)) - x, h: Math.max(...placed.map(z => z.box.y + z.box.h)) - y };
    return { zones: placed, lines, world, now };
  }, [zones, planned, laid, lines, now]);
}
