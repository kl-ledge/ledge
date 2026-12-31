import { useEffect, useId, useRef, useState, type JSX } from 'react';
import { createPortal } from 'react-dom';
import type { FleetPullRequest } from '@ledge/fleet';
import type { PrPerson } from '@ledge/protocol';
import { useI18n } from '../i18n/lang';
import { trapTab } from '../shell/trapTab';
import { Avatar } from './bits';
import { personName } from './names';

/** Reads who can be asked: those who already review the repository first, or its members whose name holds `query`. */
export type FindReviewers = (pr: FleetPullRequest, query?: string) => Promise<readonly PrPerson[]>;
/** Asks one; rejects with the reason in words. */
export type AskForReview = (pr: FleetPullRequest, who: PrPerson, message?: string) => Promise<void>;

/** « Demander une review » (docs/mockups/mr-pr/index.html): one person, and a message left as a comment. Those already asked stay, and are
 *  not listed. Closed once the forge took it; refused, the reason shows and the choice stays. */
export function AskReviewer({ pr, find, ask, reason, onClose }: { pr: FleetPullRequest; find: FindReviewers; ask: AskForReview; reason(e: unknown): string; onClose(): void }): JSX.Element {
  const { t } = useI18n();
  const f = t.forge, id = useId();
  const [host, setHost] = useState<HTMLElement | null>(null);
  const box = useRef<HTMLElement>(null);
  const [before] = useState(() => document.activeElement as HTMLElement | null);
  const [query, setQuery] = useState(''), [message, setMessage] = useState('');
  const [found, setFound] = useState<{ people: readonly PrPerson[]; query: string } | { error: string } | null>(null);
  const [picked, setPicked] = useState<PrPerson | null>(null);
  const [state, setState] = useState<{ sending: boolean; error?: string }>({ sending: false });
  const read = useRef(find); read.current = find;
  const words = useRef(reason); words.current = reason;
  useEffect(() => { box.current?.focus(); return () => { if (before?.isConnected) before.focus(); }; }, [host, before]);
  useEffect(() => {
    let live = true;
    const q = query.trim();
    const timer = setTimeout(() => {
      read.current(pr, q || undefined).then(people => { if (live) setFound({ people, query: q }); }, (e: unknown) => { if (live) setFound({ error: words.current(e) }); });
    }, q ? 250 : 0);
    return () => { live = false; clearTimeout(timer); };
  }, [pr.id, query]); // eslint-disable-line react-hooks/exhaustive-deps
  const already = new Set([pr.author, pr.me, ...(pr.reviewers ?? []), ...(pr.approvedBy ?? [])]);
  const people = found && 'people' in found ? found.people.filter(p => !already.has(p.login)) : [];
  // Someone chosen stays in the list while another name is looked for: what « Demander » does is always on screen.
  const listed = picked && !people.some(p => p.login === picked.login) ? [picked, ...people] : people;
  const one = picked ?? listed[0];
  const go = () => {
    if (!one || state.sending) return;
    setState({ sending: true });
    ask(pr, one, message.trim() || undefined).then(onClose, (e: unknown) => setState({ sending: false, error: reason(e) }));
  };
  const label = (p: PrPerson) => p.name || personName(p.login);
  const dialog = (
    <div className="modal-backdrop">
      <section ref={box} className="modal prp-ask" role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1}
        onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); if (!state.sending) onClose(); } else trapTab(e, box.current); }}>
        <h2 id={id}>{f.askReview}</h2>
        <small className="of">{pr.ref} · {pr.title}</small>
        <input type="search" aria-label={f.findMember} placeholder={f.findMember} value={query} onChange={e => setQuery(e.target.value)} />
        <div className="opts" role="radiogroup" aria-label={f.askReview}>
          {listed.map(p => (
            <label key={p.login} className="opt"><input type="radio" name={`${id}-who`} checked={p.login === one?.login} onChange={() => setPicked(p)} /><Avatar login={p.login} />
              <span><b>{label(p)}</b>{p.knows && <small>{f.knowsRepo}</small>}</span></label>
          ))}
          {found === null ? <small role="status">{f.loading}</small> : 'error' in found ? <small className="bad" role="alert">{f.notRead(found.error)}</small> : !people.length && <small>{found.query ? f.nobodyFound : f.nobodyKnown}</small>}
        </div>
        <label className="l">{f.optionalMessage}<textarea rows={2} value={message} onChange={e => setMessage(e.target.value)} /></label>
        {state.error !== undefined && <small className="bad" role="alert">{f.askFailed(state.error)}</small>}
        <div className="foot"><button type="button" className="prs-btn" disabled={state.sending} onClick={onClose}>{f.cancel}</button><button type="button" className="prs-btn pri" disabled={!one || state.sending} onClick={go}>{f.ask}</button></div>
      </section>
    </div>
  );
  // In the body of its own window: the page is a container, where a fixed box would stop at its edges.
  return <><span hidden ref={el => { if (el) setHost(el.ownerDocument.body); }} />{host && createPortal(dialog, host)}</>;
}
