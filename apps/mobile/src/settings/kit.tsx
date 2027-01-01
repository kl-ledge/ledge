import { useId, type ReactNode } from 'react';

/*
 * What Réglages' pages are made of (rework of 2027-01-01): a filled box of rows without a border, a title over a box, a note under
 * it. A row puts its control on its right, or under its words when the text is too large to hold both on a line.
 */

/** A button or a link of the pages that holds its words alone, underlined, 44 px high. */
export const LINK_BUTTON = 'inline-flex min-h-11 flex-none items-center px-1 text-base underline underline-offset-4 disabled:opacity-45';
/** A row that is itself a button or a link. */
export const ROW_BUTTON = 'flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left active:bg-raised disabled:opacity-45 focus-visible:-outline-offset-2';

export function SettingsBox({ children, label }: { children: ReactNode; label?: string }) {
  return <div {...(label ? { role: 'group', 'aria-label': label } : {})} className="flex flex-none flex-col overflow-hidden rounded-card bg-surface empty:hidden [&>*+*]:border-t [&>*+*]:border-line">{children}</div>;
}

/** A setting: its name, a few words about it, and its control or its value. `below`: what goes under, across the row. */
export function SettingRow({ label, hint, below, children }: { label: ReactNode; hint?: ReactNode; below?: ReactNode; children?: (describedBy: string | undefined) => ReactNode }) {
  const id = useId();
  return (
    <div className="flex min-h-14 flex-col justify-center gap-2.5 px-4 py-2.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="max-w-full min-w-min flex-1">
          <b className="block text-base leading-6 font-semibold break-words">{label}</b>
          {hint && <p id={id} className="mt-0.5 text-small text-muted">{hint}</p>}
        </div>
        {children?.(hint ? id : undefined)}
      </div>
      {below}
    </div>
  );
}

/** A value only the PC or the app sets: read, never changed here. */
export function ValueRow({ label, hint, value, tone = '', mono = false }: { label: string; hint?: string | undefined; value: string; tone?: string; mono?: boolean }) {
  return <SettingRow label={label} hint={hint}>{() => <span className={`max-w-full min-w-0 text-small [overflow-wrap:anywhere] ${tone || 'text-muted'} ${mono ? 'font-mono' : ''}`}>{value}</span>}</SettingRow>;
}

/** A title over a box. */
export function SettingsTitle({ id, children }: { id: string; children: ReactNode }) {
  return <h2 id={id} className="mx-1 mt-2 -mb-1.5 text-body font-semibold text-muted">{children}</h2>;
}

export const SettingsNote = ({ children }: { children: ReactNode }) => <p className="px-1 text-small leading-normal text-muted">{children}</p>;
