import { useEffect, useId, useState } from 'react';
import type { PhoneSession } from '@ledge/protocol';
import { copy } from '../copy';
import { ageLabel } from '../model/requests';
import { scriptsOf } from '../model/scripts';
import { iconButtonClass } from '../ui/Button';
import { Sheet } from '../ui/Dialog';
import { Icon } from '../ui/icons';
import { useNow } from '../useNow';

/** « +2 », and its words for a screen reader. */
export const Others = ({ n }: { n: number }) => (n > 0 ? <><span aria-hidden="true" className="flex-none">+{n}</span><span className="sr-only">{copy.home.scripts.others(n)}</span></> : null);

/** Over the field: the script its agent left running, the newest when there are several. A tap lists them all, each with how long it has run. */
export function ScriptsLine({ session }: { session: PhoneSession }) {
  const [open, setOpen] = useState(false);
  const scripts = scriptsOf(session), none = scripts.length === 0;
  // The last one over: the list closes, and the next script does not open it by itself.
  useEffect(() => { if (none) setOpen(false); }, [none]);
  if (none) return null;
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className="scripts-line">
        <Icon name="terminal" className="size-4 flex-none text-info" /><span className="sr-only">{copy.home.scripts.title}, </span>
        <span className="min-w-0 truncate">{scripts[0]!.label}</span><Others n={scripts.length - 1} />
        <Icon name="chevron" className="ml-auto size-4 flex-none" />
      </button>
      {open && <ScriptsSheet scripts={scripts} onClose={() => setOpen(false)} />}
    </>
  );
}

function ScriptsSheet({ scripts, onClose }: { scripts: ReturnType<typeof scriptsOf>; onClose: () => void }) {
  const id = useId(), now = useNow(), close = copy.chat.bar.close;
  return (
    <Sheet labelledBy={id} onClose={onClose}>
      <div className="flex items-center justify-between gap-3">
        <h2 id={id} className="text-heading font-semibold">{copy.home.scripts.title}</h2>
        <button type="button" aria-label={close} title={close} onClick={onClose} className={iconButtonClass({ variant: 'outline', round: true })}><Icon name="close" /></button>
      </div>
      <ul className="flex flex-col">
        {scripts.map(s => (
          <li key={s.id} className="flex min-h-12 items-baseline gap-4 border-t border-line py-3 text-body first:border-t-0">
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{s.label}</span>
            <span className="flex-none text-small text-muted tabular-nums">{now - Date.parse(s.since) < 60_000 ? copy.home.now : copy.chat.since(ageLabel(s.since, now))}</span>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
