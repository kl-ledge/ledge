import { useEffect, useLayoutEffect, useRef, useState, type JSX, type RefObject } from 'react';
import { useI18n } from '../../i18n/lang';

/** How much of a row must show inside the list for its request to count as seen. */
const SEEN = 20;

interface Out { down: boolean; n: number }

/** The rows that carry a request (`data-waits`, how many) out of the list's view: the ones below when there are, else the ones above. */
function outOfView(list: HTMLElement): { down: boolean; rows: HTMLElement[] } | null {
  const view = list.getBoundingClientRect();
  if (view.height === 0) return null;
  const rows = [...list.querySelectorAll<HTMLElement>('[data-waits]')];
  const below = rows.filter(r => r.getBoundingClientRect().top > view.bottom - SEEN);
  if (below.length > 0) return { down: true, rows: below };
  const above = rows.filter(r => r.getBoundingClientRect().bottom < view.top + SEEN);
  return above.length > 0 ? { down: false, rows: above } : null;
}

/** « ↓ 2 demandes »: the requests the list has scrolled out of view; a click brings the nearest one back. The tree renders it, so it
 *  measures again whenever a row comes, goes or folds. */
export function RequestsPill({ list }: { list: RefObject<HTMLElement | null> }): JSX.Element | null {
  const { t } = useI18n();
  const [out, setOut] = useState<Out | null>(null);
  const measure = useRef(() => {
    const found = list.current && outOfView(list.current);
    const next = found ? { down: found.down, n: found.rows.reduce((n, r) => n + Number(r.dataset.waits), 0) } : null;
    setOut(was => (was?.down === next?.down && was?.n === next?.n ? was : next));
  }).current;
  useLayoutEffect(measure);
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    el.addEventListener('scroll', measure, { passive: true });
    const resized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    resized?.observe(el);
    return () => { el.removeEventListener('scroll', measure); resized?.disconnect(); };
  }, []);
  if (!out) return null;
  const go = () => {
    const found = list.current && outOfView(list.current);
    if (!found) return;
    const row = found.down ? found.rows[0]! : found.rows.at(-1)!;
    row.scrollIntoView?.({ block: 'center' });
    // The pill goes once its request shows: the focus follows to the row, not to the page.
    row.querySelector<HTMLElement>('[data-tree-key]')?.focus({ preventScroll: true });
  };
  return <button type="button" className={`st-jump ${out.down ? 'down' : 'up'}`} aria-label={t.side.requestsOut(out.n, out.down)} onClick={go}>{out.down ? '↓' : '↑'} {t.side.requests(out.n)}</button>;
}
