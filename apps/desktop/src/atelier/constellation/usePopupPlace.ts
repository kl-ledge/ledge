import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import type { LinkEnd } from './LinkLayer';
import { fits, popupAt, popupPlace, popupSize, type PopupKind, type PopupSide, type Size } from './popupPlace';
import type { Rect } from './speech';
import type { Camera, CameraApi } from './useCamera';

/** Between the popup and what must keep off it. */
export interface PopupArea {
  /** What it covers now, in the stage's points; null while nothing is open. */
  rect(): Rect | null;
  /** Called when it takes another side or size, which no move of the camera tells. */
  changed(): void;
}

export interface PopupPlaceProps {
  cam: CameraApi;
  /** The agent it is about, or the two of an exchange. */
  ends: readonly LinkEnd[];
  /** The side where the agent has most of its exchanges. */
  busier: PopupSide;
  /** For what must not stand under the popup. */
  area: PopupArea;
}

/** A label's box is a little wider than its text. */
const LABEL_OVERLAP = 8;
/** From the popup's top or bottom to the middle of its tail, at least. */
const TAIL_ROOM = 20;

/**
 * Puts the popup beside its agent and keeps it there: it opens on the calmer side, the board slides just enough, then it follows the
 * camera without a draw. Its size is the screen's, whatever the zoom.
 */
export function usePopupPlace(el: RefObject<HTMLElement | null>, kind: PopupKind, { cam, ends, busier, area }: PopupPlaceProps): void {
  /** The side it took, and which of `ends` it stands by. */
  const at = useRef<{ side: PopupSide; by: number }>({ side: 'right', by: 0 });
  const stageSize = () => ({ w: cam.stageRef.current?.clientWidth ?? 0, h: cam.stageRef.current?.clientHeight ?? 0 });
  const seen = ({ x, y, s }: Camera) => ends.map(e => {
    const label = e.taken.at(-1);
    return { x: e.x * s + x, y: e.y * s + y, r: e.r * s, reach: (Math.max(label && 'x1' in label ? label.x1 : e.x, e.badge?.x1 ?? e.x) - e.x) * s - LABEL_OVERLAP };
  });
  const now = () => {
    const view = stageSize();
    // A hidden tab, or a stage too small for anything: it waits where it is.
    if (view.w < 60 || view.h < 120) return null;
    const { width, height } = popupSize(kind, view), agent = seen(cam.live())[at.current.by] ?? seen(cam.live())[0]!;
    return { agent, width, height, ...popupAt(agent, view, width, height, at.current.side) };
  };
  /** Of two agents, the one the popup can stand beside without covering the other. */
  const choose = (camera: Camera, first: boolean) => {
    const view = stageSize();
    if (view.w < 60 || view.h < 120) return null;
    const { width, height } = popupSize(kind, view), all = seen(camera);
    if (all.length > 1) {
      const right = all[0]!.x >= all[1]!.x ? 0 : 1, left = 1 - right;
      const side = fits(all[right]!, view, width, 'right') || !fits(all[left]!, view, width, 'left') ? 'right' : 'left';
      at.current = { side, by: side === 'right' ? right : left };
      return popupPlace({ agent: all[at.current.by]!, view, width, height, busier: side === 'right' ? 'left' : 'right' });
    }
    if (first) {
      const place = popupPlace({ agent: all[0]!, view, width, height, busier });
      at.current = { side: place.side, by: 0 };
      return place;
    }
    const other = at.current.side === 'right' ? 'left' : 'right';
    if (!fits(all[0]!, view, width, at.current.side) && fits(all[0]!, view, width, other)) at.current = { side: other, by: 0 };
    return null;
  };

  const follow = useRef(() => {});
  follow.current = () => {
    const box = el.current, to = now();
    if (!box || !to) return;
    const { x, y, width, height, agent } = to, { side } = at.current;
    const turned = box.dataset.side !== side || box.style.width !== `${width}px` || box.style.height !== `${height}px`;
    box.style.width = `${width}px`;
    box.style.height = `${height}px`;
    box.style.translate = `${Math.round(x)}px ${Math.round(y)}px`;
    box.dataset.side = side;
    // The tail points at its agent, or is not there.
    const beside = side === 'right' ? agent.x < x : agent.x > x + width, tip = agent.y - y;
    box.toggleAttribute('data-tail', beside && tip >= TAIL_ROOM && tip <= height - TAIL_ROOM);
    box.style.setProperty('--tip', `${Math.round(tip)}px`);
    if (turned) area.changed();
  };

  /** How far the board must slide for the side it already has. */
  const widened = () => {
    const view = stageSize(), agent = seen(cam.heading())[at.current.by];
    if (view.w < 60 || view.h < 120 || !agent) return null;
    return popupPlace({ agent, view, ...popupSize(kind, view), busier: at.current.side === 'right' ? 'left' : 'right' });
  };
  // Opened, or turned to a view of another width. From where the camera is going, should it be on its way.
  const opened = useRef(false);
  useLayoutEffect(() => {
    const place = choose(cam.heading(), !opened.current || ends.length > 1);
    opened.current = true;
    const { x, y } = (place ?? widened())?.pan ?? { x: 0, y: 0 };
    if (x !== 0 || y !== 0) cam.slide(x, y);
  }, [kind]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    area.rect = () => { const to = now(); return to && { x0: to.x, y0: to.y, x1: to.x + to.width, y1: to.y + to.height }; };
    follow.current();
  });
  useLayoutEffect(() => () => { area.rect = () => null; }, [area]);
  const { onMove, camera } = cam;
  useLayoutEffect(() => { resized.current(); return onMove(() => { resized.current(); follow.current(); }); }, [onMove]);
  // The stage took another size: the other side if this one is too narrow, and the board slides when neither holds it.
  const sized = useRef<Size | null>(null);
  const resized = useRef(() => {});
  resized.current = () => {
    const view = stageSize(), before = sized.current;
    if (view.w < 60 || view.h < 120) return;
    sized.current = view;
    if (!before || (before.w === view.w && before.h === view.h)) return;
    choose(cam.live(), false);
    const agent = seen(cam.live())[at.current.by], { width } = popupSize(kind, view);
    const pan = agent && !fits(agent, view, width, at.current.side) ? widened()?.pan : null;
    if (pan) cam.slide(pan.x, pan.y);
    follow.current();
  };
  // A move that ended may have left it no room on its side.
  useEffect(() => { choose(cam.live(), false); follow.current(); }, [camera]); // eslint-disable-line react-hooks/exhaustive-deps
}
