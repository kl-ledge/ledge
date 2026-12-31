import type { JSX, KeyboardEvent, ReactNode } from 'react';

export interface PopupTab<T extends string> { id: T; label: ReactNode; /** Why it cannot be chosen. */ off?: string }

/** The tabs in a popup's header. The arrows go from one to the next, past those that cannot be chosen. */
export function PopupTabs<T extends string>({ label, tabs, shown, onShow }: { label: string; tabs: readonly PopupTab<T>[]; shown: T; onShow(id: T): void }): JSX.Element {
  const turn = (e: KeyboardEvent<HTMLElement>) => {
    if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    const open = tabs.filter(x => x.off === undefined), step = e.key === 'ArrowRight' ? 1 : -1;
    const next = open[(open.findIndex(x => x.id === shown) + step + open.length) % open.length];
    if (!next || next.id === shown) return;
    onShow(next.id);
    e.currentTarget.querySelectorAll<HTMLElement>('[role=tab]')[tabs.indexOf(next)]?.focus();
  };
  return (
    <div className="view-switch" role="tablist" aria-label={label} onKeyDown={turn}>
      {tabs.map(({ id, label: text, off }) => (
        <button key={id} type="button" role="tab" aria-selected={shown === id} tabIndex={shown === id ? 0 : -1} {...(off !== undefined && { 'aria-disabled': true, title: off })}
          onClick={() => { if (off === undefined) onShow(id); }}>{text}</button>
      ))}
    </div>
  );
}
