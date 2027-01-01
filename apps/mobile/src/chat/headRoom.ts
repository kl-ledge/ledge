import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

/** What follows a button in the head (chat.css). */
const GAP = 10;

/**
 * How many of a chat head's spare buttons must leave it for its words to be whole, now and for the hour to come: nothing moves under a
 * finger as the time passes. In the head, `[data-words]` is the room of the words,
 * `.chat-state > span` the words, `[data-longest]` the longest they get, and `[data-spare="0"]`, `"1"`… the buttons, the first to leave
 * first; the focus of one that leaves goes to `[data-more]`, the menu that takes it. `on`: false, all of them stay.
 */
export function useHeadRoom(head: RefObject<HTMLElement | null>, on: boolean, spare: number): number {
  const [gone, setGone] = useState(0);
  /** What each took when last seen: one that left is not there to be measured. */
  const widths = useRef<number[]>([]);
  useLayoutEffect(() => {
    const el = head.current;
    if (!on || !el) { setGone(0); return; }
    const measure = () => {
      const box = el.querySelector('[data-words]'), words = el.querySelector('.chat-state > span'), longest = el.querySelector('[data-longest]');
      if (!box || !words) return;
      const seen = new Set<number>();
      for (const b of el.querySelectorAll<HTMLElement>('[data-spare]')) { const i = Number(b.dataset.spare); seen.add(i); widths.current[i] = b.getBoundingClientRect().width + GAP; }
      let room = box.getBoundingClientRect().width, n = 0;
      for (let i = 0; i < spare; i++) if (!seen.has(i)) room -= widths.current[i] ?? 0;
      const need = Math.max(words.getBoundingClientRect().width, longest?.getBoundingClientRect().width ?? 0) - 0.5;
      while (n < spare && room < need) room += widths.current[n++] ?? 0;
      const held = document.activeElement?.closest<HTMLElement>('[data-spare]');
      if (held && el.contains(held) && Number(held.dataset.spare) < n) el.querySelector<HTMLElement>('[data-more]')?.focus({ preventScroll: true });
      setGone(n);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    for (const words of el.querySelectorAll('.chat-state > span')) watch.observe(words);
    return () => watch.disconnect();
  });
  return on ? gone : 0;
}
