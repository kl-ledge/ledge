import { useLayoutEffect, useState, type RefObject } from 'react';

/** A tab keeps its elements when it is detached: the dock moves them, mounted, into another window's page, and back. An effect that ran at
 *  their mount still holds the first window, whose events, frames and timers say nothing of what the user now sees. */

/** The window an element is in now. */
export const windowOf = (el: Element): Window & typeof globalThis => (el.ownerDocument === document ? window : el.ownerDocument.defaultView ?? window);

const MARK = 'ledge-own-window';
/** An element of the page is told when it changes page; React and the dock tell nobody. */
interface Mark extends HTMLElement { onMoved?: () => void }
const mark = (): Mark => {
  if (!customElements.get(MARK)) customElements.define(MARK, class extends HTMLElement { adoptedCallback(): void { (this as Mark).onMoved?.(); } });
  return document.createElement(MARK);
};

/** The window `ref`'s element is in now. What listens to it, or counts its time, starts again when it changes. */
export function useOwnWindow(ref: RefObject<HTMLElement | null>): Window & typeof globalThis {
  const [view, setView] = useState<Window & typeof globalThis>(window);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setView(windowOf(el));
    const told = mark();
    told.hidden = true;
    told.onMoved = read;
    el.append(told);
    read();
    return () => { delete told.onMoved; told.remove(); };
  }, [ref]);
  return view;
}
