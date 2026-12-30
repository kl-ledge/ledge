import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type RefObject } from 'react';
import type { Projects, Session } from '@ledge/protocol';
import type { ScreenKeys } from '../../nav/screenKeys';
import { sceneOf } from '../layout';
import type { LinkEnd } from './LinkLayer';
import type { BoardLink } from './links';
import type { PopupTarget } from './types';
import { NO_PAN, type CameraApi } from './useCamera';
import type { PopupArea, PopupPlaceProps } from './usePopupPlace';

/** The board's one popup: whose it is while sessions end, move and change names, how it opens and closes, and where the focus goes. */

/** An exchange of the last minutes weighs as much as this many of the day's, for the side the popup leaves free. */
const HOT_WEIGHT = 5;

export interface PopupReading {
  wanted: PopupTarget | null;
  setTarget: (next: PopupTarget | null | ((now: PopupTarget | null) => PopupTarget | null)) => void;
  /** The session whose chat is open: ended, archived or offline since, it is still the one read; null once it was deleted. */
  reading: Session | null;
  /** The same, for the board to keep its place: null where the filter and the grouping would not show it. */
  held: Session | null;
}

/** What is read. It comes before the board's zones, which keep a place for it. */
export function usePopupReading({ sessions, archived, projects, projectIdOf, filter, byRig, machines }: {
  sessions: readonly Session[]; archived: readonly Session[]; projects: Projects | null; projectIdOf(s: Session): string | null; filter: string; byRig: boolean; machines: readonly { id: string; ready: boolean }[];
}): PopupReading {
  const [wanted, setTarget] = useState<PopupTarget | null>(null);
  const id = wanted?.kind === 'agent' ? wanted.id : null;
  const last = useRef<Session | null>(null);
  const reading = useMemo(() => {
    if (id === null) return null;
    const known = sessions.find(s => s.id === id) ?? archived.find(s => s.id === id);
    if (known) return known;
    // A session leaves every list when it is deleted, or with its machine's connection, which marks it offline first. Its machine
    // back without it, it is gone too.
    const before = last.current;
    return before?.id === id && before.offline && machines.some(m => m.id === (before.machineId ?? 'local') && !m.ready) ? before : null;
  }, [id, sessions, archived, machines]);
  useLayoutEffect(() => { last.current = reading; }, [reading]);
  const held = useMemo(() => {
    if (!reading) return null;
    const own = sceneOf([reading], projects, projectIdOf, filter, byRig);
    return own.rooms.length + own.unassigned.length > 0 ? reading : null;
  }, [reading, projects, projectIdOf, filter, byRig]);
  return { wanted, setTarget, reading, held };
}

/** The same choice once relays changed the sessions drawn; null when what it showed is not on the board. An agent's chat stays on the
 *  session being read, whoever has its seat since. */
function follow(target: PopupTarget, drawn: ReadonlyMap<string, string>): PopupTarget | null {
  if (target.kind === 'agent') return drawn.has(target.id) ? target : null;
  const [a, b] = [drawn.get(target.a), drawn.get(target.b)].sort();
  return a === target.a && b === target.b ? target : a === undefined || b === undefined || a === b ? null : { kind: 'pair', a, b };
}

export interface PopupApi {
  target: PopupTarget | null;
  /** The agent drawn at the seat of the session read. */
  selected: string | null;
  pair: { a: string; b: string } | null;
  close(): void;
  /** Its chat, or nothing when it was open. */
  toggle(id: string, helper?: string): void;
  /** A chat asked from another popup. */
  chat(id: string): void;
  togglePair(line: Pick<BoardLink, 'a' | 'b'>): void;
  /** The keys of the page inside. */
  pageKeys: ScreenKeys;
  /** True once the popup, or the page inside, answered for this key; false when nobody may take it; undefined when it is the board's. */
  keys(e: KeyboardEvent): boolean | undefined;
  /** Whether a click is on the board's floor. */
  onFloor(e: MouseEvent): boolean;
  /** On the stage: a click on the floor closes. */
  floor: { onPointerDownCapture(e: MouseEvent): void; onClick(e: MouseEvent): void };
  area: PopupArea;
  /** Where the popup of these agents stands. */
  placed(ids: readonly string[], ends: ReadonlyMap<string, LinkEnd>, lines: readonly BoardLink[]): PopupPlaceProps;
}

/** Call it after what gives a lost focus back to the board's own elements: the popup's comes last. */
export function usePopup({ wanted, setTarget, reading }: PopupReading, { cam, drawn, seat, refocus }: {
  cam: CameraApi;
  /** Any session of a relay → the one drawn. */
  drawn: ReadonlyMap<string, string>;
  seat(id: string): HTMLElement | undefined;
  /** Focuses without lighting the agent nor moving the view. */
  refocus(el: HTMLElement | null | undefined): void;
}): PopupApi {
  const target = useMemo(() => (wanted && (wanted.kind === 'pair' || reading) ? follow(wanted, drawn) : null), [wanted, reading, drawn]);
  // Renamed by a relay it keeps its new name; what a filter hid, or was deleted, is closed for good.
  useEffect(() => { setTarget(now => (now === wanted ? target : now)); }, [target, wanted, setTarget]);
  const shownOf = (id: string) => drawn.get(id) ?? null;
  const selected = target?.kind === 'agent' ? shownOf(target.id) : null;
  const pair = target?.kind === 'pair' ? target : null;

  /** The count an exchange was opened from: it gets the focus back. */
  const count = useRef<HTMLElement | null>(null);
  /** The agent that gets the focus back once the popup closes. */
  const owner = useRef<string | null>(null);
  const openOn = selected ?? pair?.a ?? null;
  useLayoutEffect(() => {
    const from = owner.current, stage = cam.stageRef.current, page = stage?.ownerDocument, on = page?.activeElement;
    owner.current = openOn;
    // The popup went with the focus it had, or a click on the floor gave it to the stage; elsewhere, it stays there.
    if (openOn !== null || from === null || (on && on !== page?.body && on !== stage)) return;
    refocus(count.current?.isConnected ? count.current : seat(shownOf(from) ?? from) ?? stage);
    count.current = null;
  }, [openOn]); // eslint-disable-line react-hooks/exhaustive-deps

  const close = () => setTarget(null);
  const pageKeys: ScreenKeys = useRef(null);
  const area: PopupArea = useRef({ rect: () => null, changed: () => {} }).current;
  // A menu of the page inside the popup may be drawn outside the stage: React still tells the stage of its clicks.
  const onFloor = (e: MouseEvent) => e.target instanceof Element && !e.target.closest(NO_PAN) && !!cam.stageRef.current?.contains(e.target);
  /** Text selected from the popup and released on the floor is not a click on the floor. */
  const pressed = useRef(true);
  const togglePair = useCallback(({ a, b }: Pick<BoardLink, 'a' | 'b'>) => {
    const on = cam.stageRef.current?.ownerDocument.activeElement;
    count.current = on?.matches('.board-chip') ? on as HTMLElement : null;
    setTarget(now => (now?.kind === 'pair' && now.a === a && now.b === b ? null : { kind: 'pair', a, b }));
  }, [cam.stageRef, setTarget]);
  return {
    target, selected, pair, close, togglePair, pageKeys, onFloor, area,
    toggle(id, helper) {
      count.current = null;
      setTarget(now => (now?.kind === 'agent' && shownOf(now.id) === id && now.helper === helper ? null : { kind: 'agent', id, ...(helper !== undefined && { helper }) }));
    },
    chat(id) { count.current = null; setTarget({ kind: 'agent', id }); },
    keys(e) {
      const el = e.target instanceof Element ? e.target : null;
      // A focus lost on the way (a button of the page that went away) is still the popup's.
      const inside = el !== null && (el === el.ownerDocument.body || el.closest('.board-popup') !== null);
      if (!target || (!inside && e.key !== 'Escape')) return undefined;
      // What the page inside has open closes first.
      if (pageKeys.current?.(e)) return true;
      if (e.key === 'Escape') { if (!e.repeat) close(); return true; }
      return false;
    },
    floor: {
      onPointerDownCapture(e) { pressed.current = onFloor(e); },
      onClick(e) { if (onFloor(e) && pressed.current) close(); pressed.current = true; }
    },
    placed(ids, all, lines) {
      const own = ids.flatMap(id => all.get(id) ?? []);
      const pull = own.length !== 1 ? 0 : lines.reduce((sum, l) => {
        const other = l.a === ids[0] ? l.b : l.b === ids[0] ? l.a : null, end = other === null ? undefined : all.get(other);
        return end ? sum + (l.hot ? HOT_WEIGHT : 1) * Math.sign(end.x - own[0]!.x) : sum;
      }, 0);
      return { cam, ends: own, area, busier: pull > 0 ? 'right' : 'left' };
    }
  };
}
