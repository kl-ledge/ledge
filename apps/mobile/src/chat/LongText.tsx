import { useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { copy } from '../copy';
import { Icon } from '../ui/icons';
import { inline } from '../ui/ReplyView';

/** How many lines a long message shows. */
export const SHOWN_LINES = 8;
/** One that runs over by this many lines or fewer shows whole: the button would take as much room. */
const SPARE_LINES = 2;

/** The punctuation that ends a word, with the space French puts before it. */
const WORD_END = /([ \u00a0\u202f]*[.,;:!?…]+)(?=\s|$)/;
/** A stretch of a long text, each word's closing punctuation in an element of its own, so that the last one shown can go. */
const marked = (text: string): ReactNode => text.split(WORD_END).map((t, i) => (i % 2 ? <span key={i} className="long-end">{t}</span> : t));

/** Marks the punctuation the fold falls right after: the ellipsis drawn there takes its place (« facture… », not « facture.… »). */
function markEnd(el: HTMLElement, line: number): void {
  for (const old of el.querySelectorAll('[data-last]')) old.removeAttribute('data-last');
  const top = el.getBoundingClientRect().top;
  const lineOf = (r: DOMRect) => Math.ceil(((r.top + r.bottom) / 2 - top) / line);
  let last: Element | undefined;
  for (const end of el.querySelectorAll('.long-end')) {
    const at = lineOf(end.getBoundingClientRect());
    if (at > SHOWN_LINES) break;
    if (at === SHOWN_LINES) last = end;
  }
  if (!last) return;
  // What comes next, past the spaces: on the same line, the punctuation is inside what shows.
  const after = document.createRange();
  after.selectNodeContents(el);
  const next = last.nextSibling;
  if (next instanceof Text) after.setStart(next, /^\s*/.exec(next.data)![0].length);
  else after.setStartAfter(last);
  const rest = [...after.getClientRects()].find(r => r.width > 0);
  if (rest && lineOf(rest) > SHOWN_LINES) last.setAttribute('data-last', '');
}

/** What unfolds in place. Folded from its foot, a long text would leave the person far below it: the start of `box` comes back. */
export function useFold(box: RefObject<HTMLElement | null>): [open: boolean, toggle: () => void] {
  const [open, setOpen] = useState(false);
  return [open, () => {
    if (!open) { setOpen(true); return; }
    flushSync(() => setOpen(false));
    box.current?.scrollIntoView?.({ block: 'nearest' });
  }];
}

/** A text as it was written, its lines kept; a long one folds to its first lines, opened and folded again in place. */
export function LongText({ text, className = '' }: { text: string; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [long, setLong] = useState(false);
  const [open, toggle] = useFold(box);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    // Counted on the screen: the same words make more lines on a narrow phone or in a larger text.
    const measure = () => {
      const line = parseFloat(getComputedStyle(el).lineHeight) || 24;
      const over = Math.round(el.scrollHeight / line) > SHOWN_LINES + SPARE_LINES;
      setLong(over);
      if (over) markEnd(el, line);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text, long]);
  const words = useMemo(() => inline(text, 0, long ? marked : undefined), [text, long]);
  return (
    <>
      <div ref={box} data-long="" data-folded={long && !open ? '' : undefined} className={`long-text ${className}`}>{words}</div>
      {long && <FoldButton open={open} onToggle={toggle} more={copy.chat.more} />}
    </>
  );
}

/** What unfolds a text, and folds it again. */
export function FoldButton({ open, onToggle, more }: { open: boolean; onToggle: () => void; more: string }) {
  return (
    <button type="button" aria-expanded={open} onClick={onToggle} className="fold-more">
      <Icon name="chevron" className="size-4" />{open ? copy.chat.less : more}
    </button>
  );
}
