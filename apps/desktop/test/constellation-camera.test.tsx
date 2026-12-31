import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
import './pointer';
import { labelScale, useCamera, type CameraApi } from '../src/atelier/constellation/useCamera';

// The unit suite forces reduced motion: the camera goes where it is sent at once.
const VIEW = { w: 1000, h: 700 };
let cam: CameraApi;
let drawn = 0;
function Stage({ world = { w: 2000, h: 1200 }, corner = false }: { world?: { x?: number; y?: number; w: number; h: number }; corner?: boolean }) {
  cam = useCamera(world);
  drawn++;
  return (
    <div ref={cam.stageRef} data-testid="stage">
      <div ref={cam.worldRef} data-testid="world"><button type="button">Ada</button><span data-agent="a" /><span className="board-chip" /><h2 data-grip="">Site</h2><i /></div>
      {corner && <div className="ledge-corner" />}
    </div>
  );
}
const stage = () => document.querySelector<HTMLElement>('[data-testid=stage]')!;
const world = () => document.querySelector<HTMLElement>('[data-testid=world]')!;
const key = (k: string, target: Element = document.body) => {
  let taken = false;
  act(() => { taken = cam.keys({ key: k, target, repeat: false } as unknown as KeyboardEvent); });
  return taken;
};
const press = (el: Element, dx: number, dy: number, o: object = {}) => {
  fireEvent.pointerDown(el, { pointerId: 1, button: 0, clientX: 300, clientY: 300, ...o });
  fireEvent.pointerMove(el, { pointerId: 1, clientX: 300 + dx, clientY: 300 + dy, buttons: 1, ...o });
};
const release = (el: Element) => fireEvent.pointerUp(el, { pointerId: 1 });

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(VIEW.w);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(VIEW.h);
});
afterEach(() => { vi.restoreAllMocks(); });

describe("the board's camera", () => {
  it('opens on the whole board, and stays whole when it grows', () => {
    const { rerender } = render(<Stage />);
    const inside = (w: number, h: number) => {
      const a = cam.toScreen({ x: 0, y: 0 }), b = cam.toScreen({ x: w, y: h });
      expect(a.x).toBeGreaterThanOrEqual(0); expect(a.y).toBeGreaterThanOrEqual(0);
      expect(b.x).toBeLessThanOrEqual(VIEW.w); expect(b.y).toBeLessThanOrEqual(VIEW.h);
    };
    expect(cam.fitted).toBe(true);
    inside(2000, 1200);
    rerender(<Stage world={{ w: 2600, h: 1500 }} />);
    inside(2600, 1500);
  });

  describe("beside Ledge's corner", () => {
    let width = 100;
    /** What the browser tells once the corner took another width. */
    let told: (() => void)[] = [];
    const say = (w: number) => { width = w; act(() => { for (const tell of told) tell(); }); };
    // As CSS does it: no wider than its limit.
    const shown = (el: HTMLElement) => Math.min(width, parseFloat(el.style.maxWidth) || Infinity);
    beforeEach(() => {
      width = 100; told = [];
      vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockReturnValue(18);
      vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) { return shown(this); });
      vi.stubGlobal('ResizeObserver', class { constructor(private readonly tell: () => void) {} observe() { told.push(this.tell); } unobserve() {} disconnect() { told = told.filter(t => t !== this.tell); } });
    });
    afterEach(() => { vi.unstubAllGlobals(); });
    const corner = () => document.querySelector<HTMLElement>('.ledge-corner')!;
    const middle = () => cam.toScreen({ x: 200, y: 600 }).x;
    // Tall enough for the place beside the corner to show more than the one under it.
    const TALL = { w: 400, h: 1200 };

    it('a longer word makes the whole board leave it its room; a shorter one moves nothing', () => {
      render(<Stage world={TALL} corner />);
      expect(middle()).toBeCloseTo((236 + VIEW.w - 24) / 2);
      say(282);
      expect(middle()).toBeCloseTo((300 + VIEW.w - 24) / 2);
      say(150);
      expect(middle()).toBeCloseTo((300 + VIEW.w - 24) / 2);
      expect(cam.fitted).toBe(true);
    });

    it('while the view is held it stays, then leaves the longer word its room, unless a hand moved it meanwhile', () => {
      render(<Stage world={TALL} corner />);
      const at = middle();
      act(() => cam.hold(true));
      say(282);
      expect(middle()).toBe(at);
      act(() => cam.hold(false));
      expect(middle()).toBeCloseTo((300 + VIEW.w - 24) / 2);
      act(() => cam.hold(true));
      say(320);
      act(() => cam.panBy(10, 0));
      const moved = middle();
      act(() => cam.hold(false));
      expect(middle()).toBe(moved);
    });

    it('once the view was moved by hand, the view stays and the corner keeps the room it had', () => {
      render(<Stage world={TALL} corner />);
      act(() => cam.panBy(10, 0));
      const at = middle();
      say(282);
      expect(middle()).toBe(at);
      expect(shown(corner())).toBe(236 - 18);
      // Fitted again, it says all of it.
      key('0');
      expect(shown(corner())).toBe(282);
      expect(middle()).toBeCloseTo((300 + VIEW.w - 24) / 2);
    });
  });

  it('wheel keeps the point under the pointer still', () => {
    render(<Stage />);
    const at = { x: 700, y: 200 }, before = cam.toBoard(at), s = cam.live().s;
    fireEvent.wheel(stage(), { ctrlKey: true, deltaY: -200, clientX: at.x, clientY: at.y });
    expect(cam.live().s).toBeCloseTo(s * Math.exp(0.44));
    expect(cam.toScreen(before).x).toBeCloseTo(at.x);
    expect(cam.toScreen(before).y).toBeCloseTo(at.y);
    expect(cam.fitted).toBe(false);
  });

  it('the wheel alone slides the board, Shift sideways', () => {
    render(<Stage />);
    const from = cam.live();
    fireEvent.wheel(stage(), { deltaX: 10, deltaY: 30 });
    expect(cam.live()).toEqual({ s: from.s, x: from.x - 10, y: from.y - 30 });
    fireEvent.wheel(stage(), { deltaY: 30, shiftKey: true });
    expect(cam.live()).toEqual({ s: from.s, x: from.x - 40, y: from.y - 30 });
  });

  it('bounds .3 and 2.5', () => {
    render(<Stage />);
    act(() => cam.zoomTo(9)); expect(cam.camera.s).toBe(2.5);
    act(() => cam.zoomTo(0.01)); expect(cam.camera.s).toBe(0.3);
    fireEvent.wheel(stage(), { ctrlKey: true, deltaY: 5000 }); expect(cam.live().s).toBe(0.3);
  });

  it('frames a box, and enlarges it no more than 130 %', () => {
    render(<Stage />);
    act(() => cam.frame({ x: 500, y: 400, w: 300, h: 200 }));
    expect(cam.camera.s).toBe(1.3);
    expect(cam.toScreen({ x: 650, y: 500 }).x).toBeCloseTo(VIEW.w / 2);
    expect(cam.fitted).toBe(false);
  });

  it('keys + − 0 and Space', () => {
    render(<Stage />);
    const s = cam.camera.s;
    expect(key('+')).toBe(true); expect(cam.camera.s).toBeCloseTo(s * 1.2);
    key('-'); key('-'); expect(cam.camera.s).toBeCloseTo(s / 1.2);
    expect(cam.fitted).toBe(false);
    key('0'); expect([cam.camera.s, cam.fitted]).toEqual([s, true]);
    expect(key('x')).toBe(false);
    // Space: a zone's title, which moves the zone, is floor while it is held; a focused button keeps its own Space.
    const grip = document.querySelector('[data-grip]')!, from = cam.live();
    press(grip, 40, 0); release(grip); expect(cam.live()).toEqual(from);
    expect(key(' ')).toBe(true); expect(stage()).toHaveClass('can-pan');
    press(grip, 40, 0); release(grip); expect(cam.live().x).toBe(from.x + 40);
    fireEvent.keyUp(window, { key: ' ' }); expect(stage()).not.toHaveClass('can-pan');
    expect(key(' ', document.querySelector('button')!)).toBe(false);
  });

  it('a pan draws nothing in React until it ends, and its click says nothing', () => {
    render(<Stage />);
    const clicked = vi.fn(), seen = vi.fn();
    world().addEventListener('click', clicked);
    cam.onMove(seen);
    const floor = document.querySelector('i')!, from = cam.live();
    press(floor, 7, 0);
    expect(cam.live()).toEqual(from);
    fireEvent.pointerMove(floor, { pointerId: 1, buttons: 1, clientX: 320, clientY: 300 });
    const count = drawn;
    for (let i = 21; i < 60; i++) fireEvent.pointerMove(floor, { pointerId: 1, buttons: 1, clientX: 300 + i, clientY: 310 });
    expect(drawn).toBe(count);
    expect(seen).toHaveBeenCalledTimes(40);
    expect(world().style.transform).toBe(`translate(${from.x + 59}px, ${from.y + 10}px) scale(${from.s})`);
    release(floor);
    expect(cam.camera).toEqual(cam.live());
    fireEvent.click(floor, { detail: 1 });
    expect(clicked).not.toHaveBeenCalled();
    fireEvent.click(floor, { detail: 1 });
    expect(clicked).toHaveBeenCalledTimes(1);
  });

  it.each(['[data-agent]', '.board-chip'])('a press on %s never pans, not even with Space or the middle button', selector => {
    render(<Stage />);
    const el = document.querySelector(selector)!, from = cam.live();
    press(el, 60, 0); release(el);
    press(el, 60, 0, { button: 1 }); release(el);
    key(' '); press(el, 60, 0); release(el);
    expect(cam.live()).toEqual(from);
  });

  it('the click of a pan the window left in the middle is swallowed, the next one is not', () => {
    render(<Stage />);
    const clicked = vi.fn(), floor = document.querySelector('i')!;
    world().addEventListener('click', clicked);
    press(floor, 40, 0); fireEvent.blur(window); release(floor);
    fireEvent.click(floor, { detail: 1 });
    expect(clicked).not.toHaveBeenCalled();
    fireEvent.pointerDown(floor, { pointerId: 1, button: 0 }); release(floor); fireEvent.click(floor, { detail: 1 });
    expect(clicked).toHaveBeenCalledTimes(1);
  });

  it.each([['the window left', () => fireEvent.blur(window)], ['no button held any more', () => fireEvent.pointerMove(window, { pointerId: 1, buttons: 0, clientX: 500, clientY: 500 })]])('a pan whose release is lost ends: %s', (_, lose) => {
    render(<Stage />);
    const clicked = vi.fn(), floor = document.querySelector('i')!;
    world().addEventListener('click', clicked);
    press(floor, 40, 0);
    const from = cam.live();
    lose();
    expect(stage()).not.toHaveClass('panning');
    fireEvent.pointerMove(floor, { pointerId: 1, buttons: 1, clientX: 600, clientY: 600 });
    expect(cam.live()).toEqual(from);
    expect(cam.camera).toEqual(from);
    // The next click is a click.
    fireEvent.pointerDown(document.querySelector('[data-agent]')!, { pointerId: 1, button: 0 });
    fireEvent.click(document.querySelector('[data-agent]')!, { detail: 1 });
    expect(clicked).toHaveBeenCalledTimes(1);
  });

  it('two fingers pinch around their middle', () => {
    render(<Stage />);
    const floor = document.querySelector('i')!, s = cam.live().s;
    const finger = (type: 'pointerDown' | 'pointerMove', pointerId: number, clientX: number) => fireEvent[type](floor, { pointerId, pointerType: 'touch', button: type === 'pointerDown' ? 0 : -1, clientX, clientY: 300 });
    finger('pointerDown', 1, 400); finger('pointerDown', 2, 600);
    const middle = cam.toBoard({ x: 500, y: 300 });
    finger('pointerMove', 1, 350); finger('pointerMove', 2, 650);
    expect(cam.live().s).toBeCloseTo(s * 1.5);
    expect(cam.toScreen(middle).x).toBeCloseTo(500);
  });

  it('some of the board stays in sight', () => {
    render(<Stage />);
    act(() => cam.panBy(9000, 9000));
    expect(cam.toScreen({ x: 0, y: 0 })).toEqual({ x: VIEW.w - 120, y: VIEW.h - 120 });
  });

  it('brings into sight only what is out of it', () => {
    render(<Stage />);
    act(() => cam.zoomTo(1)); act(() => cam.panBy(-cam.live().x, -cam.live().y));
    act(() => cam.reveal({ x: 500, y: 300 })); expect(cam.toScreen({ x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
    act(() => cam.reveal({ x: 1500, y: 800 })); expect(cam.toScreen({ x: 1500, y: 800 })).toEqual({ x: 500, y: 350 });
  });

  it('the names grow inside the board as it shrinks', () => {
    render(<Stage />);
    expect(labelScale(1)).toBe(1);
    act(() => cam.zoomTo(0.43));
    expect(Number(world().style.getPropertyValue('--k'))).toBeCloseTo(2);
    expect(world()).toHaveClass('far');
    act(() => cam.zoomTo(0.7));
    expect(world()).not.toHaveClass('far');
  });
});
