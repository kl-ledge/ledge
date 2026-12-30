import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import type { Session, SessionLink } from '@ledge/protocol';
import { movingOf, packAnimations, packWears, usePack } from '@ledge/ui/pack';
import { useTheme } from '../../../shell/theme';
import type { LinkEnd } from '../LinkLayer';
import type { BoardLink } from '../links';
import type { PlacedZone } from '../useBoardModel';
import type { Spot } from '../place';
import { zoneColor } from '../Zone';
import { endsOf, newMemory, newsOf, pairOf, refresh, remember, saidBy, seatsBySession, sightOf, type Change, type Sight } from './changes';
import type { Side } from './packMoves';
import { playChange, type Playing } from './play';

/** What comes together follows closely: each arrival, or each exit, this long after the one before. */
const ARRIVAL_STEP = 110, EXIT_STEP = 90;

/** What the last draw put on the board, by seat and by pair of seats. The elements outlive it: an agent that left is copied from its own. */
interface Drawn {
  sight: Sight;
  agents: ReadonlyMap<string, { el: HTMLElement; at: Spot; color: string; side: Side; session: Session }>;
  lines: ReadonlyMap<string, SVGPathElement>;
}
interface Run { change: Change; playing: Playing; /** Its lines, by their seats, until they are drawn. */ pairs: Set<string>; /** When an arrival is complete. */ until: number }

export interface BoardMotion {
  /** Settles once the line of that key (`BoardLink.key`) is drawn to its end; null when nothing is drawing it. */
  ready(key: string): Promise<void> | null;
  /** Two empty layers of the world, under the lines and over the agents, for what the animations draw apart. */
  under: RefObject<HTMLDivElement | null>; over: RefObject<HTMLDivElement | null>;
}

/** Each line's latest message: who sent it, and which it is. */
function messagesOf(sessions: readonly Session[], drawn: ReadonlyMap<string, string>, recipientsOf: (s: Session) => readonly string[]): Map<string, { from: string; at: number; said: string }> {
  const last = new Map<string, { from: string; at: number; said: string }>();
  for (const s of sessions) {
    const from = drawn.get(s.id);
    if (from === undefined || !s.lastMessage) continue;
    const at = Date.parse(s.lastMessage.at);
    for (const id of recipientsOf(s)) {
      const to = drawn.get(id), key = to === undefined ? '' : pairOf(from, to);
      if (key !== '' && at >= (last.get(key)?.at ?? 0)) last.set(key, { from, at, said: saidBy(s) });
    }
  }
  return last;
}
/** The last to write on each line, else who gave its task. */
function talkersOf(lines: readonly BoardLink[], messages: ReturnType<typeof messagesOf>, drawn: ReadonlyMap<string, string>): Map<string, string> {
  return new Map(lines.flatMap(l => { const from = messages.get(l.key)?.from ?? drawn.get(l.task?.giver ?? ''); return from === undefined ? [] : [[l.key, from] as const]; }));
}

/** The side of its zone an agent is on: the one its mascot comes from, and leaves by. In the middle, the left. */
const sideOf = ({ x, y }: Spot, { w, h }: { w: number; h: number }): Side => (x > w / 2 && Math.hypot(x - w / 2, y - h / 2) >= 30 ? 1 : -1);

/** Whether a session of the same seat ended today: an agent that comes after it takes over from it. */
const takesOver = (chain: readonly string[], id: string, all: readonly Session[]): boolean => {
  const today = new Date().toDateString();
  return all.some(s => s.id !== id && chain.includes(s.id) && s.exitedAt !== undefined && new Date(s.exitedAt).toDateString() === today);
};

/**
 * Plays what changes on the board, after each draw: an agent that arrives, leaves or takes over, two that talk for the first time.
 * The board is always drawn at its final state; the animations go over it, and end there whatever interrupts them.
 */
export function useBoardMotion({ stage, page, zones, lines, ends, order, sessions, archived, drawn, recipientsOf, view, links, machines, still, zoom, relay }: {
  stage: RefObject<HTMLElement | null>;
  /** The page the stage is in now. */
  page: Document;
  zones: readonly PlacedZone[]; lines: readonly BoardLink[]; ends: ReadonlyMap<string, LinkEnd>;
  /** Every session the board could draw, whatever the filter. */
  order: readonly Session[];
  sessions: readonly Session[]; archived: readonly Session[];
  /** Any session of a relay → the one drawn. */
  drawn: ReadonlyMap<string, string>;
  recipientsOf(s: Session): readonly string[];
  /** The filter and the grouping, as one word. */
  view: string;
  /** The day's links, null while none came. */
  links: readonly SessionLink[] | null;
  machines: readonly { id: string; ready: boolean }[];
  /** Paused, or motion reduced. */
  still: boolean;
  zoom(): number;
  /** « Relève ». */
  relay: string;
}): BoardMotion {
  const under = useRef<HTMLDivElement>(null), over = useRef<HTMLDivElement>(null);
  const last = useRef<Drawn | null>(null);
  const memory = useRef(newMemory()).current;
  const online = machines.flatMap(m => (m.ready ? [m.id] : [])).join('\n');
  const runs = useRef(new Set<Run>()).current;
  /** When the next arrival or exit may start. */
  const next = useRef(0);
  const pack = usePack(), theme = useTheme();
  const worn = packWears(pack, theme), described = worn ? packAnimations(pack) : null;
  const cut = (which: (run: Run) => boolean = () => true) => { for (const run of [...runs]) if (which(run)) { runs.delete(run); run.playing.cancel(); } };

  // What plays shows the former pack's images, over mascots that are no longer those. Before what this draw may start.
  useLayoutEffect(() => cut(), [pack, worn]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    const el = stage.current, before = last.current;
    if (!el || !under.current || !over.current) return;
    const placed = new Map(zones.flatMap(({ zone, box, agents }) => agents.map(({ agent, slot }) => [agent.seat, { agent, at: { x: box.x + slot.x, y: box.y + slot.y }, color: zoneColor(zone), side: sideOf(slot, box) }] as const)));
    const messages = messagesOf(sessions, drawn, recipientsOf);
    const now: Drawn = {
      sight: sightOf({
        shot: { seats: new Map([...placed].map(([seat, { agent }]) => [seat, agent.session.id])), links: new Set(lines.map(l => l.key)), talkers: talkersOf(lines, messages, drawn) },
        view, order, shown: [...placed.values()].map(p => p.agent.session), sessions, machines
      }),
      agents: new Map([...el.querySelectorAll<HTMLElement>('.board-agent[data-seat]')].flatMap(node => { const it = placed.get(node.dataset.seat!); return it ? [[node.dataset.seat!, { el: node, at: it.at, color: it.color, side: it.side, session: it.agent.session }] as const] : []; })),
      lines: new Map([...el.querySelectorAll<SVGPathElement>('.board-lines path[data-line]')].map(path => [path.dataset.line!, path]))
    };
    last.current = now;
    const { seats } = now.sight.shot;
    // Whether it plays or not, what is drawn has been seen.
    const clock = Date.now();
    refresh(memory, now.sight, clock);
    const news = newsOf(before?.sight ?? null, now.sight, { memory, spoken: new Map([...messages].map(([key, m]) => [key, m.said])), lines, now: clock });
    remember(memory, now.sight, lines, links);

    // What a run is about may be gone, or back.
    const interrupted = new Set<string>(), undrawn = new Set([...runs].flatMap(run => [...run.pairs]));
    cut(({ change, pairs, until }) => {
      if (before?.sight.view !== view) return true;
      // Its line may drop for a moment, between a message and the count that tells it: only its agents matter.
      if (change.kind === 'connect') return [...pairs].some(pair => !endsOf(pair).every(seat => seats.has(seat)));
      if (change.kind === 'leave') return seats.has(change.seat);
      if (seats.has(change.seat)) return false;
      if (change.kind === 'arrive' && performance.now() < until) interrupted.add(change.seat);
      return true;
    });
    // A window that is not drawn would keep them all for its return.
    if (still || typeof Element.prototype.animate !== 'function' || el.ownerDocument.hidden || el.checkVisibility?.() === false) { cut(); return; }
    for (const run of runs) run.playing.follow();

    if (news.length === 0) return;
    const seatOf = seatsBySession(now.sight.shot);
    const arriving = new Map([...runs].flatMap(run => (run.change.kind === 'arrive' ? [[run.change.seat, run.until] as const] : [])));
    const counts = new Map([...el.querySelectorAll<HTMLElement>('.board-chip[data-line]')].map(chip => [chip.dataset.line!, chip]));
    const time = performance.now();
    /** The lines already given to an arrival or an exit. The last to arrive draws the line of two that come together. */
    const given = new Set<string>();
    const linesAt = (seat: string, among: ReadonlyMap<string, SVGPathElement>) => [...among].filter(([pair]) => !given.has(pair) && endsOf(pair).includes(seat));
    const start = (change: Change, on: Drawn, own: readonly (readonly [string, SVGPathElement])[], delay: number, tag: string | null) => {
      const agentsOf = () => (change.kind === 'leave' ? on : last.current ?? on).agents;
      const playing = playChange(change, {
        agent: id => agentsOf().get(change.kind === 'connect' ? seatOf.get(id) ?? id : id)?.el,
        lines: own.map(([, path]) => path), count: path => counts.get(path.dataset.line!),
        stood: seat => { const it = agentsOf().get(seat); return it && { ...it, moving: movingOf(pack, it.session.tool, it.session.id) }; },
        under: under.current!, over: over.current!, delay, zoom: zoom(), relay: tag, pack: described
      });
      const run: Run = { change, playing, pairs: new Set(change.kind === 'leave' ? [] : own.map(([pair]) => pair)), until: time + playing.lasts };
      runs.add(run);
      void run.playing.drawn.then(() => run.pairs.clear());
      void run.playing.done.then(() => runs.delete(run));
      return run;
    };
    const turn = (step: number) => { const at = Math.max(time, next.current); next.current = at + step; return at - time; };

    /** Those still to arrive. */
    const later = new Set(news.flatMap(c => (c.kind === 'arrive' ? [c.seat] : [])));
    for (const change of news) {
      if (change.kind === 'connect') {
        const [a, b] = endsOf(change.key).map(id => seatOf.get(id)!) as [string, string], pair = pairOf(a, b), path = now.lines.get(pair);
        // One of them may still be arriving: the star waits for it.
        if (path) start(change, now, [[pair, path]], Math.max(0, ...[a, b].map(seat => (arriving.get(seat) ?? time) - time)), null);
        continue;
      }
      const { seat } = change;
      if (change.kind === 'leave') {
        if (!before || interrupted.has(seat)) continue;
        const own = linesAt(seat, before.lines).filter(([pair]) => !now.lines.has(pair) && !undrawn.has(pair));
        for (const [pair] of own) given.add(pair);
        start(change, before, own, turn(EXIT_STEP), null);
      } else if (change.kind === 'arrive') {
        later.delete(seat);
        const own = linesAt(seat, now.lines).filter(([pair]) => !endsOf(pair).some(end => later.has(end)));
        for (const [pair] of own) given.add(pair);
        const { agent } = placed.get(seat)!;
        const tag = takesOver(agent.chain, agent.session.id, [...sessions, ...archived]) ? relay : null;
        arriving.set(seat, start(change, now, own, turn(ARRIVAL_STEP), tag).until);
      } else if (![...runs].some(run => run.change.kind !== 'connect' && run.change.seat === seat)) start(change, now, [], 0, relay);
    }
  }, [zones, lines, ends, order, view, links, online, still]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const hide = () => { if (page.hidden) cut(); };
    page.addEventListener('visibilitychange', hide);
    // What played in the page it leaves is over: an animation does not follow its element.
    return () => { page.removeEventListener('visibilitychange', hide); cut(); };
  }, [page]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { last.current = null; }, []);

  const ready = useRef((key: string): Promise<void> | null => {
    const seatOf = last.current ? seatsBySession(last.current.sight.shot) : new Map<string, string>();
    const [a, b] = endsOf(key).map(id => seatOf.get(id));
    const run = a === undefined || b === undefined ? undefined : [...runs].find(r => r.pairs.has(pairOf(a, b)));
    return run?.playing.drawn ?? null;
  }).current;
  return { ready, under, over };
}
