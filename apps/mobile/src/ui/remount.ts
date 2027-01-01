import { useLayoutEffect, type RefObject } from 'react';

type Field = HTMLInputElement | HTMLTextAreaElement;
/** The field whose screen is being taken down, for the length of that one change: nobody else may take its focus later. */
let leaving: { key: string; from: number | null; to: number | null } | null = null;

/**
 * A tablet whose height drops (a split screen, a keyboard that takes its share of the page) goes from two panes to one, and what was
 * on screen is built anew: the field being written in keeps the focus and the cursor. Only across that very change: a field left for
 * another screen is not focused when the person comes back. `key`: what the field is for.
 */
export function useKeptFocus(field: RefObject<Field | null>, key: string): void {
  useLayoutEffect(() => {
    const el = field.current;
    if (el && leaving?.key === key) {
      el.focus({ preventScroll: true });
      el.setSelectionRange(leaving.from, leaving.to);
      leaving = null;
    }
    return () => {
      if (!el || document.activeElement !== el) return;
      const mine = leaving = { key, from: el.selectionStart, to: el.selectionEnd };
      queueMicrotask(() => { if (leaving === mine) leaving = null; });
    };
  }, [field, key]);
}
