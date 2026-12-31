import { useEffect, useRef, useState, type JSX, type ReactNode } from 'react';

/** One of a role's properties on its line (docs/mockups/roles/refonte.html, tab 2): its name and value, and what opens under it.
 *  Escape, a click outside or the focus leaving close it. */
export function Pill({ name, value, icon, children }: { name: string; value: string; icon?: ReactNode; children(close: () => void): ReactNode }): JSX.Element {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    (box.current?.querySelector<HTMLElement>('[aria-pressed=true]') ?? box.current?.querySelector<HTMLElement>('button'))?.focus();
    const doc = wrap.current?.ownerDocument ?? document;
    // The list of models is drawn in the page's body: a click in it is not outside.
    const inside = (n: EventTarget | null) => n instanceof Element && (wrap.current?.contains(n) || !!n.closest('.model-menu'));
    const left = (e: Event) => { if (!inside(e.target)) setOpen(false); };
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); button.current?.focus(); } };
    doc.addEventListener('mousedown', left); doc.addEventListener('focusin', left); doc.addEventListener('keydown', escape);
    return () => { doc.removeEventListener('mousedown', left); doc.removeEventListener('focusin', left); doc.removeEventListener('keydown', escape); };
  }, [open]);
  return (
    <span className="role-prop" ref={wrap}>
      <button ref={button} type="button" className="role-pill" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <i>{name}</i>{' '}{icon}<span>{value}</span>
      </button>
      {open && <div ref={box} className="role-pop" role="dialog" aria-label={name}>{children(() => { setOpen(false); button.current?.focus(); })}</div>}
    </span>
  );
}
