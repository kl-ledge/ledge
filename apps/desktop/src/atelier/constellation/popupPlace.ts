import type { Spot } from './place';

/** Where the board's popup stands beside its agent, in the stage's points. Pure. */

export type PopupKind = 'thread' | 'terminal' | 'pair';
export type PopupSide = 'left' | 'right';
export interface Size { w: number; h: number }

/** An agent in the stage: `r`, its circle; `reach`, from its middle to what the popup leaves clear at its side (its label). */
export interface Beside extends Spot { r: number; reach?: number }

/** From the agent to the popup, and from the popup to the stage's edges. */
const GAP = 14, EDGE = 14, TOP = 12;
/** Under the popup: the zoom bar. */
const FOOT = 64;
/** Under a circle: its name. */
const NAME = 46;
const WIDTH: Record<PopupKind, number> = { thread: 440, terminal: 760, pair: 440 };
const HEIGHT: Record<PopupKind, number> = { thread: 620, terminal: 620, pair: 520 };

const between = (low: number, v: number, high: number) => Math.max(low, Math.min(high, v));
/** A long label counts for so much beyond the circle: the popup stays by its agent. */
const LABEL_MAX = 36;
const sideOf = ({ r, reach = r }: Beside) => between(r, reach, r + LABEL_MAX);

export const popupSize = (kind: PopupKind, view: Size): { width: number; height: number } =>
  ({ width: Math.min(WIDTH[kind], view.w - 2 * EDGE), height: Math.min(HEIGHT[kind], view.h - TOP - FOOT) });

/** Whether the popup holds on that side of the agent without covering it. */
export function fits(agent: Beside, view: Size, width: number, side: PopupSide): boolean {
  return side === 'right' ? agent.x + sideOf(agent) + GAP + width + EDGE <= view.w : agent.x - sideOf(agent) - GAP - width - EDGE >= 0;
}

/** Its corner on that side of the agent: whole in the stage, even when its agent is not. */
export function popupAt(agent: Beside, view: Size, width: number, height: number, side: PopupSide): Spot {
  return {
    x: between(EDGE, side === 'right' ? agent.x + sideOf(agent) + GAP : agent.x - sideOf(agent) - GAP - width, view.w - EDGE - width),
    y: between(TOP, agent.y - height / 2, view.h - FOOT - height)
  };
}

/**
 * On the side with fewer of its exchanges (`busier`: the other one). `pan`: how far the board must slide, no more than needed, for the
 * popup to stand clear of its agent and the agent to be whole in the stage; `x` and `y` are the popup's once it did.
 */
export function popupPlace({ agent, view, width, height, busier }: {
  agent: Beside; view: Size; width: number; height: number; busier: PopupSide;
}): { x: number; y: number; side: PopupSide; pan: Spot } {
  const side = busier === 'right' ? 'left' : 'right';
  // In a stage too narrow for both, the agent goes to its edge and the popup over what is left.
  const near = agent.r + EDGE, beside = EDGE + width + GAP + sideOf(agent);
  const x = side === 'right' ? between(near, agent.x, Math.max(near, view.w - beside)) : between(Math.min(view.w - near, beside), agent.x, view.w - near);
  const y = between(agent.r + TOP, agent.y, view.h - agent.r - NAME);
  return { ...popupAt({ ...agent, x, y }, view, width, height, side), side, pan: { x: x - agent.x, y: y - agent.y } };
}
