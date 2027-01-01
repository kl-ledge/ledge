import { useEffect, useId, useState } from 'react';
import type { PhoneSession } from '@ledge/protocol';
import { factsOf } from '../chat/facts';
import { copy } from '../copy';
import { effortLabel } from '../model/modelChoice';
import { indicators, modelName } from '../model/usage';
import { useMobile, type MobileStore } from '../state/store';
import { iconButtonClass } from '../ui/Button';
import { Sheet } from '../ui/Dialog';
import { Icon } from '../ui/icons';
import { useNow } from '../useNow';
import { available } from './SessionModel';

const TURN = 2 * Math.PI * 7;
/** What is left of the context, as a ring that empties. */
const Ring = ({ left }: { left: number }) => (
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" fill="none" strokeWidth="2.6" className="flex-none -rotate-90">
    <circle cx="9" cy="9" r="7" className="stroke-input" />
    {left > 0 && <circle cx="9" cy="9" r="7" stroke="currentColor" strokeLinecap="round" strokeDasharray={`${TURN * left / 100} ${TURN}`} />}
  </svg>
);

/**
 * What the message field says of its agent (docs/mockups/telephone-modele-contexte.html, C): its model and effort, a tap changing them
 * when the phone can, and what is left of its context, a tap giving the detail. What is not known is not there.
 */
export function SessionBar({ store, session, threshold, onModel }: { store: MobileStore; session: PhoneSession; threshold: number; onModel: () => void }) {
  const { daemon, fresh } = useMobile(store);
  const now = useNow();
  const [detail, setDetail] = useState(false);
  const { model, effort, context } = indicators(session, now, threshold);
  const B = copy.chat.bar;
  const left = context && 100 - context.pct;
  // No longer known: the detail closes, and does not open again by itself.
  useEffect(() => { if (left === undefined) setDetail(false); }, [left]);
  const words = model && <><b>{model}</b>{effort && <span>{effort}</span>}</>;
  return (
    <>
      <div className="mf-bar">
        {words && (available(daemon, session)
          ? <button type="button" disabled={!fresh} aria-haspopup="dialog" aria-label={copy.model.chip([model, effort].filter(Boolean).join(', '))} onClick={onModel}>{words}<Icon name="down" className="size-4 flex-none" /></button>
          : <span>{words}</span>)}
        {left !== undefined && (
          <button type="button" data-context="" aria-haspopup="dialog" aria-label={B.left(left)} onClick={() => setDetail(true)} className={context!.near ? 'text-attention' : ''}>
            <Ring left={left} />{copy.chat.percent(left)}
          </button>
        )}
      </div>
      {detail && left !== undefined && <ContextSheet store={store} session={session} threshold={threshold} left={left} near={context!.near} onClose={() => setDetail(false)} />}
    </>
  );
}

/** Over the field: the context almost full, and the model change that waits for the end of the agent's turn. */
export function SessionBarNote({ session, threshold }: { session: PhoneSession; threshold: number }) {
  const now = useNow();
  const B = copy.chat.bar, next = session.modelNext;
  const { context } = indicators(session, now, threshold);
  const to = next && [next.model ? modelName(next.model) : copy.model.byDefault, next.effort && effortLabel(next.effort).toLowerCase()].filter(Boolean).join(', ');
  return (
    <>
      {context?.near && <p role="status" className="pb-2 text-small text-attention">{context.pct >= 80 ? B.near : B.over}</p>}
      {to && <p role="status" className="pb-2 text-small text-muted">{B.next(to, session.name)}</p>}
    </>
  );
}

function ContextSheet({ store, session, threshold, left, near, onClose }: { store: MobileStore; session: PhoneSession; threshold: number; left: number; near: boolean; onClose: () => void }) {
  const state = useMobile(store);
  const now = useNow();
  const id = useId();
  const B = copy.chat.bar;
  const facts = factsOf(session, { now, threshold, usage: state.usage, usageAlert: state.usageAlert, fresh: state.fresh, projects: state.projects });
  return (
    <Sheet labelledBy={id} onClose={onClose}>
      <div className="flex items-center justify-between gap-3">
        <h2 id={id} className="text-heading font-semibold">{copy.chat.facts.context}</h2>
        <button type="button" aria-label={B.close} title={B.close} onClick={onClose} className={iconButtonClass({ variant: 'outline', round: true })}><Icon name="close" /></button>
      </div>
      <div className={near ? 'text-attention' : ''}>
        <p className="flex items-baseline gap-2 pb-2.5"><b className="text-display font-semibold tabular-nums">{copy.chat.percent(left)}</b> {B.remaining}</p>
        <span aria-hidden="true" className="block h-2 overflow-hidden rounded-full bg-input"><span className="block h-full rounded-full bg-current" style={{ width: `${left}%` }} /></span>
      </div>
      <dl className="flex flex-col">
        {facts.map((f, i) => (
          <div key={f.label} className="flex min-h-11 items-center gap-4 border-t border-line py-2.5 text-body">
            <dt className="flex-none text-muted">{i === 0 ? B.used : f.label}</dt>
            <dd className={`ml-auto min-w-0 text-right tabular-nums [overflow-wrap:anywhere] ${i === 0 ? '' : f.tone === 'red' ? 'text-approval' : f.tone === 'amber' ? 'text-attention' : ''}`}>{f.value}</dd>
          </div>
        ))}
      </dl>
    </Sheet>
  );
}
