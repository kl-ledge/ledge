import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { clampZoom, FLOOR_KEEP, stepZoom, wheelZoom, ZOOM_MIN } from '@ledge/ui/atelier/zoom';
import { useMotionPreferences } from '../../motionPreferences';
import { elementOf, type ScreenKeyHandler } from '../../nav/screenKeys';
import { useOwnWindow } from '../../shell/ownWindow';
import type { Spot } from './place';

/** Where the board stands in its stage: a board point `p` shows at `p * s + (x, y)`. */
export interface Camera { x: number; y: number; s: number }
export interface Box { x: number; y: number; w: number; h: number }

export interface CameraApi {
  /** The camera once a gesture is over: a pan or a wheel turn draws nothing in React while it lasts. `live` and `onMove` follow it. */
  camera: Camera;
  /** The whole board is shown, and stays so when it grows or the window changes. */
  fitted: boolean;
  stageRef: RefObject<HTMLDivElement | null>;
  /** The element the camera moves. */
  worldRef: RefObject<HTMLDivElement | null>;
  /** The dotted floor, which only slides. */
  dotsRef: RefObject<HTMLDivElement | null>;
  /** The window the board is in: it follows its tab when that is detached, and back. */
  view: Window & typeof globalThis;
  live(): Camera;
  /** Where the camera is going, or stands. */
  heading(): Camera;
  /** Calls back at each move; returns what stops it. */
  onMove(listener: () => void): () => void;
  toScreen(p: Spot): Spot;
  /** The board point under a point of the window. */
  toBoard(client: Spot): Spot;
  /** Also leaves the fit, whatever the distance: `panBy(0, 0)` holds the view still while the board changes under it. */
  panBy(dx: number, dy: number): void;
  /** Slides by that much from where the camera is going, and leaves the fit. */
  slide(dx: number, dy: number): void;
  /** `at`, a point of the stage, stays still; its centre by default. */
  zoomTo(s: number, at?: Spot): void;
  step(d: 1 | -1): void;
  fit(): void;
  frame(box: Box): void;
  /** Brings a board point to the centre when it is out of sight or against an edge. */
  reveal(p: Spot): void;
  /** While the user reads a popup or carries an agent, a longer word in Ledge's corner does not move the board: it waits for the end. */
  hold(on: boolean): void;
  /** + (and =), −, 0, Space. */
  keys: ScreenKeyHandler;
  /** Space is held: a press on a zone's title holds the board, not the zone. */
  armed(): boolean;
}

/** A press here is never a hold on the board. */
export const NO_PAN = '[data-agent],.board-chip,.board-popup,.zoom-controls,.ledge-desk,button,a,input,textarea,select';
/** A zone's title moves the zone; with Space held, it is floor like the rest. */
export const GRIP = '[data-grip]';
/** Up to this many pixels, a press is a click. */
export const CLICK_SLOP = 8;
/** Space on these keeps its own activation. */
const OWN_SPACE = 'button,a,input,textarea,select,[role=button],[role=checkbox],[role=menuitem],[role=tab],[contenteditable=true]';

/** What the fit and a framed zone leave around them: under Ledge's corner or beside it, whichever shows more, and above the zoom bar.
 *  Beside it, this much at least: what it says is longer in one language than in the other. */
const UNDER = { left: 24, top: 104 }, BESIDE = { left: 236, top: 21 };
const CORNER = ':scope > .ledge-corner';
const ROOM_RIGHT = 24, ROOM_BOTTOM = 65;
/** The most a fit and a framed zone enlarge. */
const FIT_MAX = 1.15, FRAME_MAX = 1.3;
const GLIDE_MS = 320;
/** The wheel has no end of its own: the camera is drawn once it rests this long. */
const WHEEL_REST_MS = 120;
/** A wheel that counts in lines. */
const LINE_PX = 18;
/** The names are kept this big, and a zone's title too, once the board is smaller. */
const NAME_SCALE = 0.86, TITLE_SCALE = 0.9;
/** Under the first zoom an agent's topic takes one line and what it does goes; under the second only the names and what waits for the user are shown. */
export const FAR = 0.62, NAMES_ONLY = 0.42;
/** How much the names, the badges and the counts are enlarged inside the board. */
export const labelScale = (s: number): number => Math.max(1, NAME_SCALE / s);
/** The floor's dots, in board units; twice as far apart from afar. */
const DOT_STEP = 48, DOT_FAR = 0.6;
/** Where an agent is against an edge. */
const EDGE = { x: 60, top: 60, bottom: 90 };

const HOME: Camera = { x: 0, y: 0, s: 1 };

/**
 * The board's camera: the wheel, the hand, two fingers, the keys and the zoom bar move one element, by its transform alone.
 * `world`: the box of all the zones, in board units; it may start below zero, a zone being put anywhere by hand.
 */
export function useCamera(world: { x?: number; y?: number; w: number; h: number }): CameraApi {
  const { x: worldX = 0, y: worldY = 0, w: worldW, h: worldH } = world;
  const stageRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const dotsRef = useRef<HTMLDivElement>(null);
  const [camera, setCamera] = useState(HOME);
  const [fitted, setFitted] = useState(true);
  const { reduced } = useMotionPreferences();
  const view = useOwnWindow(stageRef);
  const own = useRef(view);
  own.current = view;

  const box = useRef<Box>({ x: worldX, y: worldY, w: worldW, h: worldH });
  box.current = { x: worldX, y: worldY, w: worldW, h: worldH };
  const still = useRef(reduced);
  still.current = reduced;

  // Everything below lives as long as the stage and reads the refs, so that no gesture depends on a render.
  const api = useMemo(() => {
    let now = HOME;
    let size = { w: 0, h: 0 };
    let whole = true;
    /** Where Ledge's corner ended at the last fit of the whole board: what it says since then may be longer. */
    let cornerEnd = BESIDE.left;
    let held = false;
    /** Stops the frame a glide waits for, in the window that owes it. */
    let drop = () => {};
    /** Where a glide ends. */
    let end: Camera | null = null;
    let rested = () => {};
    const listeners = new Set<() => void>();

    const paint = () => {
      const el = worldRef.current;
      if (el) {
        el.style.transform = `translate(${now.x}px, ${now.y}px) scale(${now.s})`;
        el.style.setProperty('--k', String(labelScale(now.s)));
        el.style.setProperty('--k2', String(Math.max(1, TITLE_SCALE / now.s)));
        el.classList.toggle('far', now.s < FAR);
        el.classList.toggle('names', now.s < NAMES_ONLY);
      }
      const dots = dotsRef.current;
      if (dots) {
        const gap = DOT_STEP * now.s * (now.s < DOT_FAR ? 2 : 1);
        dots.style.backgroundSize = `${gap}px ${gap}px`;
        dots.style.transform = `translate(${now.x % gap}px, ${now.y % gap}px)`;
      }
    };
    /** Some of the board always stays in sight. */
    const inSight = (c: Camera): Camera => {
      if (size.w === 0 || size.h === 0) return c;
      const { x, y, w, h } = box.current;
      const keepX = Math.min(FLOOR_KEEP, w * c.s), keepY = Math.min(FLOOR_KEEP, h * c.s);
      return {
        s: c.s,
        x: Math.min(size.w - keepX - x * c.s, Math.max(keepX - (x + w) * c.s, c.x)),
        y: Math.min(size.h - keepY - y * c.s, Math.max(keepY - (y + h) * c.s, c.y))
      };
    };
    const move = (c: Camera) => { now = c; paint(); for (const l of listeners) l(); };
    const settle = () => { rested(); setCamera(c => (c.x === now.x && c.y === now.y && c.s === now.s ? c : now)); };
    const halt = () => { end = null; drop(); rested(); };
    const cornerOf = () => stageRef.current?.querySelector<HTMLElement>(CORNER) ?? null;
    const endOf = (corner: HTMLElement | null) => Math.max(BESIDE.left, corner ? corner.offsetLeft + corner.offsetWidth : 0);
    /** A whole board makes room for the corner; the hand's view does not move for it, and the corner keeps within the room it had. */
    const keepWhole = (on: boolean) => {
      if (!on && !whole) return;
      whole = on;
      const corner = cornerOf();
      if (corner) corner.style.maxWidth = on ? '' : `${cornerEnd - corner.offsetLeft}px`;
      setFitted(on);
    };

    const jump = (c: Camera) => { halt(); move(inSight(c)); };
    const glide = (to: Camera) => {
      const seen = own.current;
      if (still.current || seen.document.hidden) { jump(to); settle(); return; }
      halt();
      const from = now, last = inSight(to);
      end = last;
      const start = seen.performance.now();
      const ask = () => { const frame = seen.requestAnimationFrame(tick); drop = () => seen.cancelAnimationFrame(frame); };
      const tick = (t: number) => {
        const k = Math.min(1, Math.max(0, (t - start) / GLIDE_MS)), e = 1 - (1 - k) ** 3;
        move({ x: from.x + (last.x - from.x) * e, y: from.y + (last.y - from.y) * e, s: from.s + (last.s - from.s) * e });
        if (k < 1) ask();
        else { end = null; settle(); }
      };
      ask();
    };
    const framing = (b: Box, max: number): Camera => {
      if (size.w === 0 || size.h === 0 || b.w <= 0 || b.h <= 0) return HOME;
      if (whole) cornerEnd = endOf(cornerOf());
      const [best] = [UNDER, { ...BESIDE, left: cornerEnd }].map(({ left, top }) => {
        const w = size.w - left - ROOM_RIGHT, h = size.h - top - ROOM_BOTTOM;
        const s = Math.max(ZOOM_MIN, Math.min(max, w / b.w, h / b.h));
        return { s, x: left + w / 2 - (b.x + b.w / 2) * s, y: top + h / 2 - (b.y + b.h / 2) * s };
      }).sort((p, q) => q.s - p.s);
      return best!;
    };
    const around = (s: number, at: Spot = { x: size.w / 2, y: size.h / 2 }): Camera => {
      const z = clampZoom(s), k = z / now.s;
      return { s: z, x: at.x - (at.x - now.x) * k, y: at.y - (at.y - now.y) * k };
    };
    /** The board or the stage changed: fitted, it stays whole. */
    const refit = (smooth: boolean) => {
      // A hidden tab has no size: the view is kept for its return.
      if (size.w === 0 || size.h === 0) return;
      if (!whole) { jump(now); settle(); return; }
      const to = framing(box.current, FIT_MAX);
      if (smooth) glide(to);
      else { jump(to); settle(); }
    };
    /** The corner says something longer: a whole board leaves it its room. Shorter, it moves nothing. */
    const makeRoom = () => { if (!held && whole && endOf(cornerOf()) > cornerEnd) refit(true); };
    const toScreen = (p: Spot): Spot => ({ x: p.x * now.s + now.x, y: p.y * now.s + now.y });

    return {
      live: () => now,
      heading: () => end ?? now,
      onMove(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
      toScreen,
      toBoard({ x, y }: Spot): Spot {
        const r = stageRef.current?.getBoundingClientRect();
        return { x: (x - (r?.left ?? 0) - now.x) / now.s, y: (y - (r?.top ?? 0) - now.y) / now.s };
      },
      panBy(dx: number, dy: number) { keepWhole(false); jump({ s: now.s, x: now.x + dx, y: now.y + dy }); settle(); },
      slide(dx: number, dy: number) { const c = end ?? now; keepWhole(false); glide({ s: c.s, x: c.x + dx, y: c.y + dy }); },
      zoomTo(s: number, at?: Spot) { keepWhole(false); glide(around(s, at)); },
      step(d: 1 | -1) { keepWhole(false); glide(around(stepZoom(now.s, d))); },
      fit() { keepWhole(true); glide(framing(box.current, FIT_MAX)); },
      frame(b: Box) { keepWhole(false); glide(framing(b, FRAME_MAX)); },
      reveal(p: Spot) {
        const { x, y } = toScreen(p);
        if (size.w === 0 || (x >= EDGE.x && x <= size.w - EDGE.x && y >= EDGE.top && y <= size.h - EDGE.bottom)) return;
        keepWhole(false);
        glide({ s: now.s, x: now.x + size.w / 2 - x, y: now.y + size.h / 2 - y });
      },
      hold(on: boolean) { held = on; if (!on) makeRoom(); },
      // For the hook's own effects and gestures.
      hand: {
        halt, settle, around, jump, wheel(c: Camera) {
          keepWhole(false);
          jump(c);
          const seen = own.current, timer = seen.setTimeout(settle, WHEEL_REST_MS);
          rested = () => seen.clearTimeout(timer);
        },
        /** What was under way ends now where it was going: its window may give it no frame any more. */
        land() { if (end) jump(end); settle(); },
        pan(c: Camera) { if (whole) keepWhole(false); jump(c); },
        /** The stage's size, read again; true when it changed. */
        measure(): boolean {
          const el = stageRef.current;
          const next = { w: el?.clientWidth ?? 0, h: el?.clientHeight ?? 0 };
          const changed = next.w !== size.w || next.h !== size.h;
          size = next;
          return changed;
        },
        makeRoom, refit
      }
    };
  }, []);

  const shown = useRef(false);
  // The board's box asks for a new fit by changing; the fit reads it through its ref.
  useLayoutEffect(() => {
    const first = api.hand.measure() || !shown.current;
    // An empty board has no place yet: the first agents appear where they stand, without a glide.
    shown.current = worldW > 0;
    api.hand.refit(!first);
  }, [api, worldX, worldY, worldW, worldH]);
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    // Each window tells sizes as it draws: a main window out of sight would tell nothing of a detached one.
    const observer = new (view.ResizeObserver ?? ResizeObserver)(() => { if (api.hand.measure()) api.hand.refit(false); else api.hand.makeRoom(); });
    observer.observe(stage);
    const corner = stage.querySelector(CORNER);
    if (corner) observer.observe(corner);
    return () => { observer.disconnect(); api.hand.land(); };
  }, [api, view]);
  useEffect(() => () => api.hand.halt(), [api]);

  const space = useRef(false);
  const arm = useCallback((on: boolean) => { space.current = on; stageRef.current?.classList.toggle('can-pan', on); }, []);
  const armed = useCallback(() => space.current, []);
  const keys = useCallback<ScreenKeyHandler>(e => {
    if (e.key === ' ') {
      if (elementOf(e.target)?.closest(OWN_SPACE)) return false;
      if (!e.repeat) arm(true);
      return true;
    }
    if (e.key === '+' || e.key === '=') { api.step(1); return true; }
    if (e.key === '-') { api.step(-1); return true; }
    if (e.key === '0') { api.fit(); return true; }
    return false;
  }, [api, arm]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const { hand } = api;
    const inStage = (e: { clientX: number; clientY: number }): Spot => {
      const r = stage.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };

    const wheel = (e: WheelEvent) => {
      const zooming = e.ctrlKey || e.metaKey;
      if (elementOf(e.target)?.closest('.board-popup')) { if (zooming) e.preventDefault(); return; }
      e.preventDefault();
      const unit = e.deltaMode ? LINE_PX : 1, dx = e.deltaX * unit, dy = e.deltaY * unit;
      const c = api.live();
      if (zooming) hand.wheel(hand.around(wheelZoom(c.s, dy), inStage(e)));
      else hand.wheel({ s: c.s, x: c.x - (e.shiftKey ? dy : dx), y: c.y - (e.shiftKey ? 0 : dy) });
    };

    // One pointer holds the board, two fingers pinch it; each change in their number starts again from where they are.
    const held = new Map<number, Spot>();
    let from: { camera: Camera; at: Spot; apart: number } | null = null;
    // Past the click: the board moves, and the click that ends the press says nothing.
    let moved = false;
    const regrip = () => {
      const [a, b] = [...held.values()];
      from = !a ? null : b
        ? { camera: api.live(), at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, apart: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) }
        : { camera: api.live(), at: a, apart: 0 };
    };
    const down = (e: PointerEvent) => {
      if (held.size === 0 || e.pointerType !== 'touch') moved = false;
      const target = elementOf(e.target);
      if (e.button > 1 || target?.closest(NO_PAN) || (e.button === 0 && !space.current && target?.closest(GRIP))) return;
      // The middle button would start the browser's own scrolling.
      if (e.button === 1) e.preventDefault();
      if (e.pointerType !== 'touch') held.clear();
      held.set(e.pointerId, inStage(e));
      regrip();
    };
    /** The window left, or a release it never heard of: the board is let go where it is. If the button is still down, the click of its
     *  release is swallowed (`moved`); the next press starts afresh. */
    const letGo = () => {
      if (held.size === 0) return;
      held.clear();
      from = null;
      stage.classList.remove('panning');
      if (moved) hand.settle();
    };
    const move = (e: PointerEvent) => {
      if (!from || !held.has(e.pointerId)) return;
      // A mouse moving with no button held.
      if (e.pointerType !== 'touch' && e.buttons === 0) { letGo(); return; }
      held.set(e.pointerId, inStage(e));
      const [a, b] = [...held.values()];
      const { camera: c, at, apart } = from;
      if (a && b && apart > 0) {
        moved = true;
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const s = clampZoom(c.s * Math.hypot(a.x - b.x, a.y - b.y) / apart), k = s / c.s;
        hand.pan({ s, x: mid.x - (at.x - c.x) * k, y: mid.y - (at.y - c.y) * k });
        return;
      }
      const dx = a!.x - at.x, dy = a!.y - at.y;
      if (!moved) {
        if (Math.hypot(dx, dy) < CLICK_SLOP) return;
        moved = true;
        stage.setPointerCapture?.(e.pointerId);
        stage.classList.add('panning');
      }
      hand.pan({ s: c.s, x: c.x + dx, y: c.y + dy });
    };
    const up = (e: PointerEvent) => {
      if (!held.delete(e.pointerId)) return;
      regrip();
      if (held.size > 0) return;
      stage.classList.remove('panning');
      if (moved) hand.settle();
    };
    const click = (e: MouseEvent) => {
      // A key's click has no press before it.
      if (!moved || e.detail === 0) return;
      moved = false;
      e.stopPropagation();
      e.preventDefault();
    };
    const keyup = (e: KeyboardEvent) => { if (e.key === ' ') arm(false); };
    const blur = () => { arm(false); letGo(); };
    stage.addEventListener('wheel', wheel, { passive: false });
    stage.addEventListener('pointerdown', down);
    stage.addEventListener('click', click, true);
    view.addEventListener('pointermove', move);
    view.addEventListener('pointerup', up);
    view.addEventListener('pointercancel', up);
    view.addEventListener('keyup', keyup);
    view.addEventListener('blur', blur);
    return () => {
      stage.removeEventListener('wheel', wheel);
      stage.removeEventListener('pointerdown', down);
      stage.removeEventListener('click', click, true);
      view.removeEventListener('pointermove', move);
      view.removeEventListener('pointerup', up);
      view.removeEventListener('pointercancel', up);
      view.removeEventListener('keyup', keyup);
      view.removeEventListener('blur', blur);
      // The window left keeps its releases for itself.
      blur();
    };
  }, [api, arm, view]);

  return useMemo(() => {
    const { hand: _hand, ...rest } = api;
    return { ...rest, view, camera, fitted, stageRef, worldRef, dotsRef, keys, armed };
  }, [api, view, camera, fitted, keys, armed]);
}
