// What covers the app over the screen it was opened from: an agent's mockups, and the reader over them. Each one is a step of the
// browser's history at the same address, so the phone's own « back » closes it, and the screen below stays as it was.
import type { PhoneMockup, PhoneMockupsOf } from '@ledge/protocol';
import { REOPENED } from '../router';

export type Layer =
  | { kind: 'library'; sessionId: string }
  /** `sessionId`: the agent a reply goes to; without it, the mockups are a mission's. */
  | { kind: 'reader'; of: PhoneMockupsOf; items: readonly PhoneMockup[]; index: number; sessionId?: string };

export interface Layers {
  subscribe(fn: () => void): () => void;
  /** From the lowest to the one on top. */ all(): readonly Layer[];
  open(l: Layer): void;
  /** Shows another mockup of the reader on top. */ turn(index: number): void;
  /** Closes the one on top. */ back(): void;
  /** Closes them all: the screen below is where they were opened from. */ leave(): void;
  stop(): void;
}

/** The browser answers « back » in a moment; past this, it will not. */
const BACK_MS = 600;
type Step = { layer?: unknown; stray?: unknown } | null;
const depth = (): number => { const n = (history.state as Step)?.layer; return typeof n === 'number' ? n : 0; };

export function createLayers(): Layers {
  const listeners = new Set<() => void>();
  let stack: readonly Layer[] = [];
  /** A way back under way: a second tap must not leave the screen below. */
  let going: ReturnType<typeof setTimeout> | undefined;
  /** The history's length once the last layer opened: a page shown in the reader may add steps of its own. */
  let length = 0;
  const set = (next: readonly Layer[]) => { stack = next; for (const fn of listeners) fn(); };
  const arrived = () => { clearTimeout(going); going = undefined; };
  const go = (to: number) => {
    const from = stack.length;
    if (from <= to) return;
    // Closed on screen at once, whatever the history answers.
    const clean = !going && depth() === from && !(history.state as Step)?.stray && history.length === length;
    set(stack.slice(0, to));
    // Among steps that are not the app's, one back may lead anywhere: it stays on this one, which `strayed` (router.ts) tells from the screen's own.
    if (!clean) return;
    going = setTimeout(arrived, BACK_MS);
    history.go(to - from);
  };
  // A new address (a notification was tapped) has no layer: everything closes.
  const onMove = () => { arrived(); if (depth() < stack.length) set(stack.slice(0, depth())); };
  const onReopen = () => go(0);
  addEventListener('popstate', onMove);
  addEventListener('hashchange', onMove);
  addEventListener(REOPENED, onReopen);
  // The page was reloaded under a layer, which did not come back: neither does its step.
  if (depth() > 0) history.go(-depth());
  return {
    subscribe(fn) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    all: () => stack,
    open(l) {
      if (going) return;
      // This step may carry the layer of a page since reloaded: going back to it would close nothing.
      const { stray, ...at } = (history.state ?? {}) as Record<string, unknown>;
      history.replaceState({ ...at, layer: stack.length, ...(stray || depth() > stack.length ? { stray: true } : {}) }, '');
      history.pushState({ ...at, layer: stack.length + 1 }, '');
      length = history.length;
      set([...stack, l]);
    },
    turn(index) { const top = stack.at(-1); if (top?.kind === 'reader' && top.items[index]) set([...stack.slice(0, -1), { ...top, index }]); },
    back() { if (!going) go(stack.length - 1); },
    leave: () => go(0),
    stop() { removeEventListener('popstate', onMove); removeEventListener('hashchange', onMove); removeEventListener(REOPENED, onReopen); arrived(); listeners.clear(); }
  };
}
