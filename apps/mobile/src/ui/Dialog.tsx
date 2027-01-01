import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

const focused = (): HTMLElement | null => (document.activeElement instanceof HTMLElement ? document.activeElement : null);

/** The modals open now, in the order they opened. */
const open: { level: number }[] = [];
/** The one seen above the others: the highest level, and the last opened there. */
const top = () => open.reduce<{ level: number } | undefined>((a, b) => (a && a.level > b.level ? a : b), undefined);

/**
 * What a modal owes the keyboard and the screen reader: the focus goes into it as it opens (on the box itself, so its
 * title is read first), Tab turns inside it, Escape closes it, and the focus comes back where it was when it closes.
 * Over another modal, it alone has the keys. `level`: how high it is drawn, when that is above the sheets, as its `z-index` says.
 */
export function useDialog(box: RefObject<HTMLElement | null>, onClose: () => void, level = 0): void {
  const close = useRef(onClose);
  close.current = onClose;
  // Read before the modal is in the page: a field with `autoFocus` has the focus by the time the effect runs.
  const [opener] = useState(focused);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const now = focused();
    const before = el.contains(now) ? opener : now;
    const me = { level };
    open.push(me);
    if (top() === me) el.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      // A key that closed the modal above is spent, even if this one is on top by now.
      if (top() !== me || e.defaultPrevented) return;
      if (e.key === 'Escape') { e.preventDefault(); close.current(); return; }
      if (e.key !== 'Tab') return;
      const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const first = items[0];
      const last = items.at(-1);
      if (!first || !last) { e.preventDefault(); return; }
      // What had the focus left the page (a button of the step before): back into the modal, not behind it.
      if (!el.contains(document.activeElement)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); return; }
      if (e.shiftKey && (document.activeElement === first || document.activeElement === el)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      open.splice(open.indexOf(me), 1);
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, [box, opener, level]);
}

/** Less than this hidden at the bottom is a browser's bar, not a keyboard. */
const KEYBOARD_MIN = 120;

/** What a touch keyboard leaves visible of the page, which iOS covers without resizing it; null without a keyboard, or zoomed in. */
export function useVisible(): { top: number; height: number } | null {
  const read = () => {
    const v = globalThis.visualViewport;
    if (!v || Math.abs(v.scale - 1) > 0.01 || document.documentElement.clientHeight - v.height < KEYBOARD_MIN) return null;
    return { top: Math.round(v.offsetTop), height: Math.round(v.height) };
  };
  const [visible, setVisible] = useState(read);
  useEffect(() => {
    const v = globalThis.visualViewport;
    if (!v) return;
    const on = () => setVisible(was => { const now = read(); return was?.top === now?.top && was?.height === now?.height ? was : now; });
    on();
    v.addEventListener('resize', on);
    v.addEventListener('scroll', on);
    return () => { v.removeEventListener('resize', on); v.removeEventListener('scroll', on); };
  }, []);
  return visible;
}

/** A sheet risen from the bottom over a dimmed screen, the phone's one form of modal (centred on a wide screen); Escape and a tap on the dim close it.
 *  It keeps above the keyboard, and scrolls once taller than what it has. `step`: what it shows now, when that changes while it stays open. */
export function Sheet({ labelledBy, onClose, step, children }: { labelledBy: string; onClose: () => void; step?: string | undefined; children: ReactNode }) {
  const box = useRef<HTMLElement>(null);
  useDialog(box, onClose);
  // A new step is read from its title, as a sheet that opens.
  const last = useRef(step);
  useEffect(() => {
    if (last.current === step) return;
    last.current = step;
    if (!box.current) return;
    box.current.scrollTop = 0;
    box.current.focus({ preventScroll: true });
  }, [step]);
  const visible = useVisible();
  useEffect(() => {
    const at = document.activeElement;
    if (visible && at !== box.current && box.current?.contains(at)) at?.scrollIntoView?.({ block: 'nearest' });
  }, [visible]);
  return createPortal(
    <div className="fixed inset-0 z-20">
      <div className="absolute inset-0 bg-black/50" aria-hidden="true" onClick={onClose} />
      <div className="pointer-events-none absolute inset-0" style={visible ? { bottom: 'auto', top: visible.top, height: visible.height } : undefined}>
      <section
        ref={box} role="dialog" aria-modal="true" aria-labelledby={labelledBy} tabIndex={-1}
        className="pointer-events-auto absolute inset-x-0 bottom-0 mx-auto flex max-h-[calc(100%-24px-env(safe-area-inset-top))] max-w-[480px] flex-col gap-4 overflow-y-auto overscroll-contain rounded-t-[26px] border-t border-input bg-bg px-5 pt-3 pb-[calc(34px+env(safe-area-inset-bottom))] shadow-[var(--shadow-overlay)] outline-none [&>*]:shrink-0 tablet:inset-x-auto tablet:bottom-auto tablet:top-1/2 tablet:left-1/2 tablet:max-h-[calc(100%-48px-2*env(safe-area-inset-top))] tablet:w-[480px] tablet:-translate-x-1/2 tablet:-translate-y-1/2 tablet:rounded-[24px] tablet:border tablet:border-input tablet:px-6 tablet:pt-6 tablet:pb-6"
      >
        <span className="h-[5px] w-[38px] self-center rounded-full bg-input tablet:hidden" aria-hidden="true" />
        {children}
      </section>
      </div>
    </div>,
    document.body
  );
}
