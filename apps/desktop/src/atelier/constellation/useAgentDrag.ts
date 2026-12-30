import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { Session } from '@ledge/protocol';
import type { Spot } from './place';
import { CLICK_SLOP } from './useCamera';

export interface PressMoves {
  /** The press went past a click. */
  start?(): void;
  /** `dx`, `dy`: window pixels since the press; `at`: where the pointer is. */
  move(dx: number, dy: number, at: Spot): void;
  /** Released after a move, or given up (Escape, a lost pointer, a release this window never heard of). */
  end(dropped: boolean): void;
}

/** A mouse moving with no button held: its release was lost, outside the window or under another one. */
const released = (e: PointerEvent): boolean => e.pointerType !== 'touch' && e.buttons === 0;

/**
 * Follows a press that may become a drag, on the window: a render in between, or the pressed element gone, changes nothing.
 * Under CLICK_SLOP nothing is called and the click stays one; past it, the click that ends the press is swallowed, even when
 * Escape or another window gave the drag up before. Returns what gives the drag up.
 */
export function followPress(e: ReactPointerEvent<HTMLElement>, on: PressMoves): () => void {
  const view = e.currentTarget.ownerDocument.defaultView ?? window;
  const { pointerId, clientX, clientY } = e;
  let phase: 'pressed' | 'dragging' | 'given up' = 'pressed';
  const swallow = (c: Event) => { c.stopPropagation(); c.preventDefault(); };
  const stop = () => {
    view.removeEventListener('pointermove', move);
    view.removeEventListener('pointerup', up);
    view.removeEventListener('pointercancel', cancel);
    view.removeEventListener('blur', giveUp);
    view.removeEventListener('pointerdown', again, true);
    view.removeEventListener('keydown', key, true);
  };
  /** Nothing more is heard of this press. */
  const finish = (dropped: boolean) => {
    stop();
    const dragging = phase === 'dragging';
    phase = 'given up';
    if (dragging) on.end(dropped);
  };
  const lose = () => finish(false);
  const move = (m: PointerEvent) => {
    if (m.pointerId !== pointerId) return;
    if (released(m)) { lose(); return; }
    if (phase === 'given up') return;
    const dx = m.clientX - clientX, dy = m.clientY - clientY;
    if (phase === 'pressed') {
      if (Math.hypot(dx, dy) < CLICK_SLOP) return;
      phase = 'dragging';
      on.start?.();
    }
    on.move(dx, dy, { x: m.clientX, y: m.clientY });
  };
  const up = (u: PointerEvent) => {
    if (u.pointerId !== pointerId) return;
    if (phase !== 'pressed') {
      view.addEventListener('click', swallow, true);
      view.setTimeout(() => view.removeEventListener('click', swallow, true), 0);
    }
    finish(true);
  };
  const cancel = (c: PointerEvent) => { if (c.pointerId === pointerId) lose(); };
  // The button is still down: its release is waited for, to swallow its click.
  const giveUp = () => {
    if (phase === 'pressed') lose();
    if (phase !== 'dragging') return;
    phase = 'given up';
    on.end(false);
  };
  const key = (k: KeyboardEvent) => {
    if (k.key !== 'Escape' || phase !== 'dragging') return;
    swallow(k);
    giveUp();
  };
  /** Another press: the release of this one was lost. */
  const again = (d: PointerEvent) => { if (d.pointerId === pointerId && d !== e.nativeEvent) lose(); };
  view.addEventListener('pointermove', move);
  view.addEventListener('pointerup', up);
  view.addEventListener('pointercancel', cancel);
  view.addEventListener('blur', giveUp);
  view.addEventListener('pointerdown', again, true);
  view.addEventListener('keydown', key, true);
  return lose;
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
