// What the Atelier draws of the home's groups and the day's links: each project with the links inside it, and those between two projects. Pure.
import type { PhonePairLink, PhoneSession } from '@ledge/protocol';
import type { HomeGroup } from '../agents/groups';
import type { Standing } from '../agents/standing';

export interface MapZone { group: HomeGroup; /** Its agents, the oldest first: an order no state changes. */ ids: string[]; links: PhonePairLink[] }
export interface MapModel {
  zones: MapZone[];
  /** The links between two projects, the last one that spoke first. */
  across: PhonePairLink[];
  counts: Record<'working' | 'waiting' | 'free', number>;
}

const byStart = (x: PhoneSession, y: PhoneSession) => (x.startedAt === y.startedAt ? (x.id < y.id ? -1 : 1) : x.startedAt < y.startedAt ? -1 : 1);

export function mapOf(groups: readonly HomeGroup[], links: readonly PhonePairLink[]): MapModel {
  const home = new Map(groups.flatMap(g => g.rows.map(r => [r.session.id, g.id] as const)));
  const known = links.filter(l => home.has(l.a) && home.has(l.b) && l.a !== l.b);
  const stands = (s: Standing) => groups.reduce((n, g) => n + g.rows.filter(r => r.view.standing === s).length, 0);
  return {
    zones: groups.map(group => ({
      group, ids: group.rows.map(r => r.session).sort(byStart).map(s => s.id), links: known.filter(l => home.get(l.a) === group.id && home.get(l.b) === group.id)
    })),
    across: known.filter(l => home.get(l.a) !== home.get(l.b)).sort((x, y) => (x.at < y.at ? 1 : x.at > y.at ? -1 : 0)),
    counts: { working: stands('working'), waiting: stands('waiting'), free: stands('free') }
  };
}
