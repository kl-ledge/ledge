import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { BoardCard } from '@ledge/protocol';
import { copy } from '../copy';
import { loadDraft, saveDraft } from '../state/drafts';
import { noteKey, REQUEST_KEY, useMissions, type Act, type MissionsStore } from '../state/missions';
import { iconButtonClass } from '../ui/Button';
import { Sheet } from '../ui/Dialog';
import { Icon } from '../ui/icons';
import { physicalKeyboard } from '../ui/MessageField';
import { kitButtonClass } from '../ui/kit/Controls';
import { seatLabels } from './model';

const W = copy.missions.write;
const going = (a: Act | undefined) => a?.phase === 'sending' || a?.phase === 'received';
/** The main button waits for a look first when the words may have gone: « Renvoyer quand même » is its own gesture. */
const held = (a: Act | undefined) => going(a) || a?.phase === 'uncertain';

/** How a send ended, in words; nothing before the first one. `done`: what to say once it went. */
function Outcome({ act, done, live, onAgain }: { act: Act | undefined; done: string; live: boolean; /** The same words once more, which the person chose. */ onAgain: () => void }): ReactNode {
  if (!act) return null;
  const line = (text: string, tone: string, role: 'status' | 'alert') => <p role={role} className={`text-small [overflow-wrap:anywhere] ${tone}`}>{text}</p>;
  switch (act.phase) {
    case 'sending': case 'received': return line(W.sending, 'text-muted', 'status');
    case 'done': return line(done, 'text-ok', 'status');
    case 'uncertain': return (
      <div className="flex flex-wrap items-center gap-x-3">
        {line(W.uncertain, 'text-attention', 'alert')}
        <button type="button" disabled={!live} onClick={onAgain} className="min-h-11 text-small font-semibold underline underline-offset-4 disabled:opacity-50">{W.again}</button>
      </div>
    );
    case 'unsent': return line(W.unsent, 'text-danger-fg', 'alert');
    case 'failed': return line(W.failed(copy.missions.errors[act.error ?? ''] ?? act.message ?? copy.missions.errors.refused!), 'text-danger-fg', 'alert');
  }
}

/** The words typed for one address, kept on this device until they arrived. */
function useDraft(key: string, act: Act | undefined): [string, (v: string) => void] {
  const [typed, setTyped] = useState<Record<string, string>>({});
  const text = typed[key] ?? loadDraft(key);
  const put = (v: string) => { saveDraft(key, v); setTyped(t => ({ ...t, [key]: v })); };
  // What arrived is no longer a draft, even when the screen was left in between.
  useEffect(() => { if (act?.phase === 'done' && loadDraft(key).trim() === act.text) put(''); }, [act?.op, act?.phase, key]);
  return [text, put];
}

/** The bar under a mission: words to one of its agents. Who it goes to never changes while there are words. */
export function WriteBar({ missions, card, recipients, live }: { missions: MissionsStore; card: BoardCard; recipients: readonly string[]; live: boolean }) {
  const acts = useMissions(missions).acts;
  const [chosen, setChosen] = useState<string | null>(null);
  /** The person went to the field once: who it goes to stays in sight from then on. */
  const [used, setUsed] = useState(false);
  const id = useId();
  const seat = chosen !== null ? chosen : recipients[0] ?? '';
  const key = noteKey(card.id, 'say_now', seat);
  const act = acts[key];
  const [text, put] = useDraft(`mission:${card.id}:${seat}`, act);
  const choices = recipients.includes(seat) ? recipients : [seat, ...recipients];
  const label = seatLabels(choices);
  const words = text.trim();
  // One who stopped on a permission since keeps the words typed for it, and takes none.
  const able = recipients.includes(seat);
  const can = live && able && !!words && !held(act);
  const send = () => { if (can) void missions.note(card.id, 'say_now', words, seat); };
  const again = () => { void missions.note(card.id, 'say_now', act!.text, seat, act!.told); };
  if (!seat) return null;
  return (
    <form data-used={used || undefined} className="or-write -mx-1 flex flex-none flex-col gap-2 border-t border-line px-1 pt-2.5 pb-[calc(10px+var(--foot-inset,0px))]" onSubmit={e => { e.preventDefault(); send(); }}>
      <Outcome act={act} done={W.told(label(seat))} live={live && able} onAgain={again} />
      {!able && <p role="status" className="text-small text-muted">{W.stuck(label(seat))}</p>}
      {choices.length > 1 && (
        <label className="flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-muted">
          {W.recipient}
          <select value={seat} onChange={e => setChosen(e.target.value)} className="min-h-11 min-w-0 flex-[1_1_8rem] rounded-control border border-input bg-surface px-2.5 text-base text-fg">
            {choices.map(s => <option key={s} value={s} disabled={!recipients.includes(s)}>{label(s)}</option>)}
          </select>
        </label>
      )}
      <div className="flex items-end gap-[9px]">
        <label htmlFor={id} className="sr-only">{W.to(label(seat))}</label>
        <textarea id={id} rows={1} value={text} placeholder={live ? W.to(label(seat)) : W.offline} disabled={going(act)} onFocus={() => setUsed(true)}
          onChange={e => { setChosen(seat); put(e.target.value); if (act) missions.dismiss(key); }}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && physicalKeyboard()) { e.preventDefault(); send(); } }} />
        <button type="submit" disabled={!can} aria-label={W.send} title={W.send} className={iconButtonClass({ variant: 'primary', round: true, className: 'size-12' })}><Icon name="arrowUp" /></button>
      </div>
    </form>
  );
}

/** Under a delivered mission: « Relancer la mission », then the new request it takes. */
export function RelaunchBar({ missions, card, live }: { missions: MissionsStore; card: BoardCard; live: boolean }) {
  const key = noteKey(card.id, 'relaunch');
  const act = useMissions(missions).acts[key];
  const [text, put] = useDraft(`mission:${card.id}:relaunch`, act);
  const [open, setOpen] = useState(text !== '');
  const id = useId();
  const words = text.trim();
  useEffect(() => { if (act?.phase === 'done') setOpen(false); }, [act?.phase]);
  return (
    <form className="-mx-1 flex flex-none flex-col gap-2.5 border-t border-line px-1 pt-3 pb-[calc(12px+var(--foot-inset,0px))]" onSubmit={e => { e.preventDefault(); if (live && words && !held(act)) void missions.note(card.id, 'relaunch', words); }}>
      <Outcome act={act} done={W.relaunched} live={live} onAgain={() => { void missions.note(card.id, 'relaunch', act!.text, undefined, act!.told); }} />
      {open && <>
        <label htmlFor={id} className="sr-only">{W.relaunchField}</label>
        <textarea id={id} autoFocus rows={3} className="or-field" value={text} placeholder={W.relaunchField} disabled={going(act)} onChange={e => { put(e.target.value); if (act) missions.dismiss(key); }} />
      </>}
      {open
        ? <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setOpen(false)} className={kitButtonClass({ className: 'min-h-12' })}>{W.cancel}</button>
            <button type="submit" disabled={!live || !words || held(act)} className={kitButtonClass({ variant: 'primary', className: 'min-h-12' })}>{W.relaunchSend}</button>
          </div>
        : <button type="button" disabled={going(act)} onClick={() => { if (act) missions.dismiss(key); setOpen(true); }} className={kitButtonClass({ className: 'min-h-12 w-full' })}>{W.relaunch}</button>}
    </form>
  );
}

/** « Nouvelle demande »: what the person wants, given to the coordinator, who picks the agent. It closes once it arrived. */
export function RequestSheet({ missions, live, onClose }: { missions: MissionsStore; live: boolean; onClose: () => void }) {
  const R = copy.missions.request;
  const act = useMissions(missions).acts[REQUEST_KEY];
  const [text, put] = useDraft('mission:request', act);
  const title = useId(), field = useId();
  const words = text.trim();
  // It closes once the request arrived, even long after « Peut-être envoyé »; one that had arrived before it opened is not its own.
  const before = useRef(act?.phase === 'done' ? act.op : null);
  useEffect(() => { if (act?.phase === 'done' && act.op !== before.current) onClose(); }, [act?.op, act?.phase]);
  const send = (what: string, again?: true) => { if (live && what && !going(act)) void missions.request(what, again); };
  return (
    <Sheet labelledBy={title} onClose={onClose}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1"><h2 id={title} className="text-title font-semibold">{R.title}</h2><p className="text-small text-muted">{R.sub}</p></div>
        <button type="button" onClick={onClose} aria-label={R.close} title={R.close} className={iconButtonClass({ className: '-mt-1.5 -mr-2' })}><Icon name="close" /></button>
      </div>
      <label htmlFor={field} className="sr-only">{R.field}</label>
      <textarea id={field} className="or-field h-[150px]" value={text} placeholder={R.placeholder} disabled={going(act)} onChange={e => { put(e.target.value); if (act) missions.dismiss(REQUEST_KEY); }} />
      {act?.phase !== 'done' && <Outcome act={act} done={R.sent} live={live} onAgain={() => send(act!.text, act!.told)} />}
      <button type="button" disabled={!live || !words || held(act)} onClick={() => send(words)} className={kitButtonClass({ variant: 'primary', className: 'min-h-12 w-full' })}>{R.send}</button>
    </Sheet>
  );
}
