import type { PackEffect, PackMove, PackStep } from '@ledge/protocol';

/** What a pack describes of an animation, as keyframes and times: play.ts plays them. Pure. The mockup's `track`, `strip` and `NAMED`. */

/** A movement, and one pass of a strip beside it, unless told otherwise. */
const MOVE_MS = 800, STRIP_MS = 700;
/** One pass of the strip that draws a line, when it is played again and again. */
const FLIGHT_MS = 600;
const STRIP_SIZE = 120;

export type Moment = 'arrive' | 'leave' | 'relay';
/** Which way is outwards: 1 to the right, -1 to the left. */
export type Side = 1 | -1;

export const moveMs = (m: PackMove): number => m.duration ?? MOVE_MS;
/** A walk slows down where it arrives and gathers speed where it leaves; steps follow their own times. */
export const easingOf = (m: PackMove, moment: Moment): string => (m.moves !== 'walk' ? 'linear' : moment === 'leave' ? 'ease-in' : 'ease-out');
/** `moving` is drawn to the right: this turns it the way the agent goes. */
export const facing = (moment: Moment, side: Side): Side => (moment === 'leave' ? side : side === 1 ? -1 : 1);

/** Four small jumps from one place to another, 17 steps long. */
const walk = (from: number, to: number, opacity: (step: number) => number): PackStep[] => Array.from({ length: 17 }, (_, i) => {
  const swing = Math.sin(i / 4 * Math.PI);
  return { at: i / 16, x: from + (to - from) * i / 16, y: -Math.abs(swing) * 9, rotate: swing * 3, opacity: Math.min(1, opacity(i)) };
});
const NAMED: Record<'walk' | 'hop' | 'fade', Partial<Record<Moment, PackStep[]>>> = {
  walk: { arrive: walk(210, 0, i => i / 4), leave: walk(0, 230, i => (16 - i) / 5) },
  hop: {
    arrive: [{ at: 0, y: -30, opacity: 0 }, { at: 0.5, y: 0, opacity: 1 }, { at: 0.7, y: -12 }],
    leave: [{ at: 1, y: -30, opacity: 0 }],
    relay: [{ at: 0.35, y: -26 }, { at: 0.55, y: 0 }, { at: 0.75, y: -9 }]
  },
  fade: { arrive: [{ at: 0, opacity: 0 }], leave: [{ at: 1, opacity: 0 }], relay: [{ at: 0.5, opacity: 0.15 }] }
};
/** Round its own axis, unseen from its edge: the one that comes back is the one that takes over. */
const FLIP: Keyframe[] = [{ transform: 'none' }, { transform: 'rotateY(90deg)', offset: 0.45 }, { transform: 'rotateY(270deg)', offset: 0.55 }, { transform: 'rotateY(360deg)' }];

const REST = { x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 };

/** A movement's keyframes. Whatever the pack says, an arrival ends at the agent's place, an exit starts there, a relay does both.
 *  `moving`: that image is shown. Mirrored, it turns the other way too, so that the same step lowers its nose on both sides. */
export function keyframesOf(m: PackMove, moment: Moment, side: Side, moving = false): Keyframe[] {
  if (m.moves === 'flip') return FLIP;
  const turns = moving ? facing(moment, side) : 1;
  let steps = typeof m.moves === 'string' ? NAMED[m.moves][moment] ?? [] : m.moves;
  if (moment !== 'leave') steps = [...steps.filter(s => s.at < 1), { at: 1, ...REST }];
  if (moment !== 'arrive') steps = [{ at: 0, ...REST }, ...steps.filter(s => s.at > 0)];
  // Before its first step it is where that step puts it, and after its last one it stays there.
  if (steps[0]!.at > 0) steps = [{ ...steps[0]!, at: 0 }, ...steps];
  if (steps.at(-1)!.at < 1) steps = [...steps, { at: 1 }];
  let now = REST;
  return steps.map(({ at, ...said }) => {
    now = { ...now, ...said };
    return { offset: at, opacity: now.opacity, transform: `translate(${now.x * side}px, ${now.y}px) rotate(${now.rotate * turns}deg) scale(${now.scale})` };
  });
}

/** When a strip plays: how long after the movement starts, one pass, and how many. */
export interface Passes { delay: number; ms: number; times: number }
/** Beside a movement of `ms`: once, or in whole passes that end with it, a little faster or slower for that. */
export function besideMove(effect: PackEffect, ms: number): Passes {
  const delay = ms * (effect.at ?? 0), left = ms - delay;
  // Too late for a whole pass, it plays one all the same.
  if (!effect.loop || left < STRIP_MS) return { delay, ms: STRIP_MS, times: 1 };
  const times = Math.round(left / STRIP_MS);
  return { delay, ms: left / times, times };
}
/** All along a flight of `ms`: once, or in whole passes, so that it is there until the line is drawn. */
export function alongFlight(effect: PackEffect, ms: number): Passes {
  const times = effect.loop ? Math.max(1, Math.round(ms / FLIGHT_MS)) : 1;
  return { delay: 0, ms: ms / times, times };
}

/** The square a strip is seen through, centred on where its parent puts it. */
export function stripOf(page: Document, effect: PackEffect): { el: HTMLElement; frames: Keyframe[]; easing: string } {
  const el = page.createElement('div'), size = effect.size ?? STRIP_SIZE, long = size * effect.frames;
  el.className = 'board-strip';
  el.setAttribute('aria-hidden', 'true');
  // Its URL is one this app made (`packAnimations`).
  Object.assign(el.style, { width: `${size}px`, height: `${size}px`, margin: `${-size / 2}px`, backgroundImage: `url("${effect.image}")`, backgroundSize: `${long}px ${size}px` });
  return { el, frames: [{ backgroundPosition: '0px 0px' }, { backgroundPosition: `${-long}px 0px` }], easing: `steps(${effect.frames})` };
}
