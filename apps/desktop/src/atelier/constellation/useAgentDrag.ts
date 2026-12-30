import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { Session } from '@ledge/protocol';
import type { Spot } from './place';
import { CLICK_SLOP } from './useCamera';

export interface PressMoves {
  /** The press went past a click. */
  start?(): void;
  /** `dx`, `dy`: window pixels since the press; `at`: where the pointer is. */
  move(dx: number, dy: number, at: Spot): void;
  /** Released after a move, or given up (Escape, a lost pointer). */
  end(dropped: boolean): void;
}

/**
 * Follows a press that may become a drag, on the window: a render in between, or the pressed element gone, changes nothing.
 * Under CLICK_SLOP nothing is called and the click stays one; past it, the click that ends the press is swallowed.
 * Returns what gives the drag up.
 */
export function followPress(e: ReactPointerEvent<HTMLElement>, on: PressMoves): () => void {
  const view = e.currentTarget.ownerDocument.defaultView ?? window;
  const { pointerId, clientX, clientY } = e;
  let dragging = false;
  const move = (m: PointerEvent) => {
    if (m.pointerId !== pointerId) return;
    const dx = m.clientX - clientX, dy = m.clientY - clientY;
    if (!dragging) {
      if (Math.hypot(dx, dy) < CLICK_SLOP) return;
      dragging = true;
      on.start?.();
    }
    on.move(dx, dy, { x: m.clientX, y: m.clientY });
  };
  const swallow = (c: Event) => { c.stopPropagation(); c.preventDefault(); };
  const finish = (dropped: boolean) => {
    view.removeEventListener('pointermove', move);
    view.removeEventListener('pointerup', up);
    view.removeEventListener('pointercancel', cancel);
    view.removeEventListener('keydown', key, true);
    if (!dragging) return;
    dragging = false;
    on.end(dropped);
  };
  const up = (u: PointerEvent) => {
    if (u.pointerId !== pointerId) return;
    if (dragging) {
      view.addEventListener('click', swallow, true);
      setTimeout(() => view.removeEventListener('click', swallow, true), 0);
    }
    finish(true);
  };
  const cancel = (c: PointerEvent) => { if (c.pointerId === pointerId) finish(false); };
  const key = (k: KeyboardEvent) => {
    if (k.key !== 'Escape' || !dragging) return;
    swallow(k);
    finish(false);
  };
  view.addEventListener('pointermove', move);
  view.addEventListener('pointerup', up);
  view.addEventListener('pointercancel', cancel);
  view.addEventListener('keydown', key, true);
  return () => finish(false);
}

/** The agent being carried, and the zone under it that would take it. */
export interface Carried { id: string; name: string; over: string | null }

/**
 * Carrying an agent to another project. Its circle follows the pointer outside React: only the zone it is over is a state.
 * Only a session Ledge launched, on a machine that answers, is carried.
 */
export function useAgentDrag(o: {
  /** The zone under a point of the window that takes this session, or null. */
  zoneAt(at: Spot, s: Session): string | null;
  /** The board's zoom now. */
  scale(): number;
  drop(s: Session, zone: string): void;
}): { carried: Carried | null; press(s: Session, e: ReactPointerEvent<HTMLElement>): void } {
  const [carried, setCarried] = useState<Carried | null>(null);
  const latest = useRef(o);
  latest.current = o;
  const giveUp = useRef<(() => void) | null>(null);
  useEffect(() => () => giveUp.current?.(), []);

  const press = useCallback((s: Session, e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0 || s.offline || s.source !== 'launcher') return;
    const circle = e.currentTarget;
    let over: string | null = null;
    giveUp.current = followPress(e, {
      start: () => setCarried({ id: s.id, name: s.name, over: null }),
      move(dx, dy, at) {
        const scale = latest.current.scale();
        circle.style.translate = `${dx / scale}px ${dy / scale}px`;
        const zone = latest.current.zoneAt(at, s);
        if (zone === over) return;
        over = zone;
        setCarried({ id: s.id, name: s.name, over });
      },
      end(dropped) {
        circle.style.translate = '';
        setCarried(null);
        if (dropped && over !== null) latest.current.drop(s, over);
      }
    });
  }, []);
  return { carried, press };
}
