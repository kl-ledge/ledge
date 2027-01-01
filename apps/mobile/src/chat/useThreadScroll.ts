import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { ThreadItem } from '../model/thread';
import { href } from '../router';

/** How close to its foot the thread counts as read to the end. */
const FOOT_SLACK = 48;
/** What stays free above the message the thread opens on. */
const ABOVE = 16;
/** Where a thread was left for its terminal: coming straight back finds it there, and any other screen on the way forgets it. */
let kept: { sessionId: string; top: number } | null = null;
const forget = () => { kept = null; globalThis.removeEventListener('hashchange', elsewhere); };
function elsewhere() {
  const id = kept?.sessionId;
  if (id !== undefined && ([{ name: 'terminal', sessionId: id }, { name: 'thread', sessionId: id }, { name: 'atelier', sessionId: id }] as const).some(r => href(r) === location.hash)) return;
  forget();
}

const itemsOf = (main: HTMLElement) => [...main.querySelectorAll<HTMLElement>('[data-item]')];
const topIn = (main: HTMLElement, el: HTMLElement) => el.getBoundingClientRect().top - main.getBoundingClientRect().top;

/**
 * Where a thread is read from. It opens on the question still open, else on the start of the agent's last message, and nothing that
 * comes after moves it: the person reads on by themselves. Only one who went down to the foot, or has just written, is kept there. What
 * changes above what is read (older rows leaving a long thread) is made up for, which Safari does not do by itself.
 * `live`: the line of what the agent does now ends the thread. `ready`: the PC sent the thread; until then the place is only provisional. `version`: changes with the thread's content.
 */
export function useThreadScroll({ sessionId, items, ready, version, live, extra = '' }: {
  sessionId: string; items: readonly ThreadItem[]; ready: boolean; version: unknown; live: boolean;
  /** What shows among the items without being one: it changes when that comes or goes. */ extra?: string;
}): {
  main: RefObject<HTMLElement | null>; onScroll: () => void; onClick: (e: { target: EventTarget }) => void; toFoot: () => void;
  /** A field touched in the thread comes above the keyboard. */ onFocus: () => void;
  /** The next change shows the foot: the person has just written. */ follow: () => void;
  /** Keeps the place, before the terminal. */ keep: () => void;
  /** A request waits under what is shown. */ below: boolean;
} {
  const main = useRef<HTMLElement>(null);
  const placed = useRef(false);
  /** Nothing has moved since it opened: a text that folds or an image that comes puts it back where it opens. */
  const opening = useRef(false);
  const atFoot = useRef(false);
  /** Where this hook put the scroll: the event that follows is not the person's. */
  const set = useRef(-1);
  const read = useRef<{ key: string; top: number } | null>(null);
  /** The person just unfolded or folded something: it does so in place, even at the foot. */
  const unfolding = useRef(false);
  /** Where the scroll was when the place was last read. */
  const seen = useRef(0);
  const [below, setBelow] = useState(false);

  const scrollTo = (el: HTMLElement, top: number) => { el.scrollTop = top; set.current = el.scrollTop; };
  const remember = (el: HTMLElement) => {
    const first = itemsOf(el).find(i => topIn(el, i) + i.getBoundingClientRect().height > 0);
    seen.current = el.scrollTop;
    read.current = first ? { key: first.dataset.item!, top: topIn(el, first) } : null;
  };
  const toFoot = () => {
    const el = main.current;
    if (el) { scrollTo(el, el.scrollHeight); remember(el); }
    atFoot.current = true;
    setBelow(false);
  };

  const find = (el: HTMLElement, key: string | undefined) => (key === undefined ? undefined : itemsOf(el).find(i => i.dataset.item === key));
  /** The question still open, else the agent's last words; without either, the foot. */
  const place = (el: HTMLElement) => {
    const last = items.at(-1);
    const target = find(el, last?.kind === 'awaiting' ? last.key : items.filter(i => i.kind === 'agent').at(-1)?.key);
    scrollTo(el, target ? el.scrollTop + topIn(el, target) - ABOVE : el.scrollHeight);
  };
  /** What was read keeps its place on the screen. */
  const hold = (el: HTMLElement) => {
    const same = find(el, read.current?.key);
    const moved = same ? topIn(el, same) - read.current!.top : 0;
    if (moved) scrollTo(el, el.scrollTop + moved);
  };
  /** A field being written in, its foot above the edge: the keyboard has just taken its place. */
  const showField = (el: HTMLElement) => {
    const field = document.activeElement;
    if (!(field instanceof HTMLElement) || !el.contains(field) || !field.matches('input, textarea')) return;
    const top = topIn(el, field), under = top + field.getBoundingClientRect().height + ABOVE - el.clientHeight;
    if (under > 0) scrollTo(el, el.scrollTop + Math.min(under, top - ABOVE));
    else if (top < 0) scrollTo(el, el.scrollTop + top - ABOVE);
  };
  const waitsBelow = (el: HTMLElement) => {
    const last = items.at(-1);
    const ask = last?.kind === 'awaiting' ? find(el, last.key) : undefined;
    return !!ask && el.scrollHeight - el.scrollTop - el.clientHeight >= FOOT_SLACK && topIn(el, ask) > el.clientHeight - FOOT_SLACK;
  };

  useLayoutEffect(() => {
    const el = main.current;
    if (!el || items.length === 0) return;
    if (!placed.current) {
      placed.current = ready;
      const was = kept?.sessionId === sessionId ? kept.top : undefined;
      if (was !== undefined) {
        scrollTo(el, was);
        if (ready) { forget(); atFoot.current = el.scrollHeight - el.scrollTop - el.clientHeight < FOOT_SLACK; }
      } else if (atFoot.current) scrollTo(el, el.scrollHeight);
      else { place(el); opening.current = true; }
    } else {
      opening.current = false;
      if (atFoot.current) toFoot();
      else hold(el);
    }
    remember(el);
    setBelow(waitsBelow(el));
  // The thread's own items too: a reply that grows in place, or a tool joining its folded group, keeps its key and the count.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.length, items.at(-1)?.key, ready, version, sessionId]);

  // What changes height by itself: a long text that folds, an image that comes, the keyboard that takes half the screen.
  const resized = useRef(() => {});
  resized.current = () => {
    const el = main.current;
    if (!el) return;
    // Scrolled by someone else since (a text folded back to its start): that is the place now.
    const elsewhere = Math.abs(el.scrollTop - seen.current) >= 1 && el.scrollHeight - el.scrollTop - el.clientHeight >= 1;
    if (unfolding.current) {
      unfolding.current = false;
      if (!elsewhere) hold(el);
      atFoot.current = el.scrollHeight - el.scrollTop - el.clientHeight < FOOT_SLACK;
    } else if (opening.current) place(el);
    else if (atFoot.current) scrollTo(el, el.scrollHeight);
    else if (!elsewhere) hold(el);
    showField(el);
    remember(el);
    setBelow(waitsBelow(el));
  };
  // What the agent does now comes under the last row: whoever reads the foot sees it.
  useLayoutEffect(() => { if (placed.current) resized.current(); }, [live]);
  const keys = `${items.map(i => i.key).join(' ')} ${extra}`;
  useEffect(() => {
    const el = main.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => resized.current());
    ro.observe(el);
    for (const i of el.children) ro.observe(i);
    return () => ro.disconnect();
  }, [keys, live]);

  return {
    main, below, toFoot,
    follow: () => { atFoot.current = true; },
    keep: () => {
      if (!main.current) return;
      kept = { sessionId, top: main.current.scrollTop };
      globalThis.addEventListener('hashchange', elsewhere);
    },
    onFocus: () => {
      const el = main.current;
      if (!el || !(document.activeElement instanceof HTMLElement) || !document.activeElement.matches('input, textarea')) return;
      opening.current = false;
      atFoot.current = false;
      showField(el);
      remember(el);
    },
    onClick: e => {
      if (!(e.target instanceof Element) || !e.target.closest('[aria-expanded]')) return;
      unfolding.current = true;
      opening.current = false;
      if (main.current) remember(main.current);
    },
    onScroll: () => {
      const el = main.current;
      if (!el) return;
      if (Math.abs(el.scrollTop - set.current) >= 1) {
        set.current = -1;
        opening.current = false;
        atFoot.current = el.scrollHeight - el.scrollTop - el.clientHeight < FOOT_SLACK;
      }
      remember(el);
      setBelow(waitsBelow(el));
    }
  };
}
