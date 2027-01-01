import { useState } from 'react';
import { placeSessions } from '@ledge/protocol';
import { copy } from '../copy';
import type { KeptOrder } from '../model/sessions';
import { useMobile, type MobileStore } from '../state/store';
import type { HomeGroup } from './groups';
import { RANK } from './standing';

type Lift = { kind: 'session' | 'project'; gid: string;
  /** The one held, and those it moves among, by id: what the PC says meanwhile may move them on screen. */
  id: string; ids: string[];
  /** A session's state when it was lifted: in another one, it has left those it was moved among. */
  rank?: number;
  from: number; to: number; y0: number; dy: number; mids: number[] };

/** Where a finger at `y` puts the lifted item among the others' middles (its own excluded). */
const placeAt = (mids: readonly number[], from: number, y: number): number => mids.filter((m, k) => k !== from && m < y).length;
const moveTo = <T,>(list: readonly T[], from: number, to: number): T[] => { const n = [...list]; const [x] = n.splice(from, 1); n.splice(to, 0, x!); return n; };

/** The rows that stand like row `i`, one after the other: a move stays among them, since the state comes first. */
function bandOf(g: HomeGroup, i: number): { start: number; rows: HomeGroup['rows'] } {
  const rank = (k: number) => RANK[g.rows[k]!.view.standing];
  let start = i;
  let end = i + 1;
  while (start > 0 && rank(start - 1) === rank(i)) start -= 1;
  while (end < g.rows.length && rank(end) === rank(i)) end += 1;
  return { start, rows: g.rows.slice(start, end) };
}

/**
 * Issue #16 on the phone (docs/mockups/ledge-reorder.html, cards 6 and 7): a session moves among those of its project in the same
 * state, a project among the projects, by a long press then a drag, or Monter / Descendre in the actions. The PC keeps the order (`session.order`,
 * `project.order`): nothing moves before it answers; a move not saved is said, the move said for screen readers.
 */
export function useOrder(store: MobileStore, kept: KeptOrder | null, offline: boolean) {
  const R = copy.sessions.reorder;
  const state = useMobile(store);
  const [lift, setLift] = useState<Lift | null>(null);
  const [said, setSaid] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [sheet, setSheet] = useState<HomeGroup | null>(null);
  const can = !!kept && !offline;
  const failure = (r: Awaited<ReturnType<MobileStore['orderSessions']>>, name: string): string | null =>
    r.status === 'applied' ? null : r.status === 'rejected' && r.reason === 'unavailable' ? R.outdated(name) : r.status === 'rejected' ? R.stale(name) : R.offline(name);

  /** `from` and `to` count inside the band that starts at row `start`. */
  const moveSession = (g: HomeGroup, start: number, from: number, to: number) => {
    const { rows } = bandOf(g, start);
    if (from === to || to < 0 || to >= rows.length) return;
    const s = rows[from]!.session;
    // Only the band is moved: its sessions take the places theirs had in the order the PC keeps, whatever state shows first.
    const ids = placeSessions(g.kept, moveTo(rows, from, to).map(r => r.session.id));
    setProblem(null);
    void store.orderSessions(g.project ?? null, ids).then(r => {
      const p = failure(r, s.name);
      if (p) setProblem(p); else setSaid(R.moved(s.name, R.ordinal(start + to + 1, true), g.rows.length, g.name));
    });
  };
  const projectIds = () => (kept?.projects ?? []).map(p => p.id);
  const moveProject = (g: HomeGroup, to: number) => {
    const ids = projectIds();
    const from = ids.indexOf(g.project ?? '');
    if (from < 0 || from === to || to < 0 || to >= ids.length) return;
    setProblem(null);
    void store.orderProjects(moveTo(ids, from, to)).then(r => {
      const p = failure(r, g.name);
      if (p) setProblem(p); else setSaid(R.movedProject(g.name, R.ordinal(to + 1, false), ids.length));
    });
  };
  const measure = (selector: string): number[] => [...document.querySelectorAll<HTMLElement>(selector)].map(el => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; });

  return {
    can, said, problem, lift, sheet, setSheet,
    rowDrag: (g: HomeGroup, i: number) => ({
      lifted: lift && lift.kind === 'session' && lift.gid === g.id && lift.id === g.rows[i]!.session.id ? lift.dy : null,
      onLift: (y: number) => {
        const { start, rows } = bandOf(g, i);
        const mids = measure(`[data-reorder-section="${CSS.escape(g.id)}"] [data-reorder-row]`).slice(start, start + rows.length);
        setLift({ kind: 'session', gid: g.id, id: g.rows[i]!.session.id, ids: rows.map(r => r.session.id), rank: RANK[g.rows[i]!.view.standing], from: i - start, to: i - start, y0: y, dy: 0, mids });
      },
      onDrag: (y: number) => setLift(l => (l ? { ...l, dy: y - l.y0, to: placeAt(l.mids, l.from, y) } : l)),
      // `g` and `i` are those of now. It lands where the one it was dropped on stands now; if either left the state, nothing moves.
      onDrop: () => {
        const l = lift; setLift(null);
        if (!l || l.to === l.from || l.id !== g.rows[i]?.session.id || l.rank !== RANK[g.rows[i]!.view.standing]) return;
        const { start, rows } = bandOf(g, i);
        moveSession(g, start, i - start, rows.findIndex(r => r.session.id === l.ids[l.to]));
      },
      onCancel: () => setLift(null)
    }),
    projectDrag: (groups: readonly HomeGroup[], g: HomeGroup) => {
      const movable = groups.filter(x => x.kind === 'project' && x.project);
      const i = movable.indexOf(g);
      return {
        lifted: lift && lift.kind === 'project' && lift.gid === g.id ? lift.dy : null,
        onLong: () => setSheet(g),
        onLift: (y: number) => setLift({ kind: 'project', gid: g.id, id: g.project ?? '', ids: movable.map(x => x.project!), from: i, to: i, y0: y, dy: 0, mids: movable.map(x => measure(`[data-reorder-section="${CSS.escape(x.id)}"]`)[0] ?? 0) }),
        onDrag: (y: number) => setLift(l => (l ? { ...l, dy: y - l.y0, to: placeAt(l.mids, l.from, y) } : l)),
        onDrop: () => {
          const l = lift; setLift(null);
          if (!l || l.to === l.from) return;
          // The place among the projects shown, as an index in the PC's whole list.
          const at = projectIds().indexOf(l.ids[l.to] ?? '');
          if (at >= 0) moveProject(g, at);
        },
        onCancel: () => setLift(null)
      };
    },
    /** Monter / Descendre of a session's actions (card 6), in its project's group. */
    stepsOf: (groups: readonly HomeGroup[], id: string) => {
      const g = groups.find(x => x.kind === 'project' && x.rows.some(r => r.session.id === id));
      if (!g) return {};
      const at = g.rows.findIndex(r => r.session.id === id);
      const { start, rows } = bandOf(g, at);
      const i = at - start;
      return { ...(i > 0 ? { up: () => moveSession(g, start, i, i - 1) } : {}), ...(i < rows.length - 1 ? { down: () => moveSession(g, start, i, i + 1) } : {}) };
    },
    projectStep: (_groups: readonly HomeGroup[], g: HomeGroup, by: -1 | 1) => {
      const ids = projectIds();
      const i = ids.indexOf(g.project ?? '');
      const to = i + by;
      return i < 0 || to < 0 || to >= ids.length || !state.daemon?.projectEdit ? undefined : () => moveProject(g, to);
    }
  };
}
