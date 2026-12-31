import { useId, useLayoutEffect, type JSX } from 'react';
import type { PrDetail, PrText, PrVerdict } from '@ledge/protocol';
import { useI18n } from '../i18n/lang';
import { AgentText, type Sorting } from './AgentText';
import type { DiffTarget } from './PrChanges';
import { canGo, fileGone, isOwn, reviewState, toSend, useWriting, type Review } from './review';

/** How the last publication ended, or that one is on its way. */
export type Publishing = { s: 'idle' | 'sending' } | { s: 'failed'; reason: string } | { s: 'verdict'; reason: string };
export interface ReviewPanelProps {
  detail: PrDetail; review: Review;
  verdict: PrVerdict; onVerdict(v: PrVerdict): void;
  publishing: Publishing;
  /** The texts named, and the verdict chosen. */
  onPublish(texts: string[]): void;
  /** What an agent offers besides the lines: a general comment, read here; the rest, sorted elsewhere, goes with the review. */
  offers?: readonly PrText[]; sorting?: Sorting;
  /** The request moved since it was read: nothing goes before the user has seen it. */
  moved: boolean; onSeeMoved(): void;
  /** The user already approved it. */
  approved: boolean;
  /** Its machine cannot act now, and why. */
  down: boolean; why?: string;
  onGo(at: DiffTarget): void;
}

/** « Ta review » (docs/mockups/mr-pr/index.html): the comments written on the lines, a general message, what the review says, and its
 *  publication. Nothing goes to the forge before « Publier ». */
export function ReviewPanel({ detail, review, verdict, onVerdict, publishing, onPublish, moved, onSeeMoved, approved, down, why, onGo, offers = [], sorting }: ReviewPanelProps): JSX.Element {
  const { t } = useI18n();
  const f = t.forge, name = useId(), host = f.host[detail.pr.forge];
  const { lines, general, gone, kept, stopped } = reviewState(detail, review.texts);
  const note = useWriting(`${review.pr}:general`, general, (b, state, id) => review.save({ ...(id !== undefined ? { id } : {}), at: { kind: 'general' }, body: b, state, headSha: review.headSha }), b => (b.trim() ? 'kept' : 'dropped'),
    id => review.texts.some(x => x.id === id && x.state === 'sent'));
  useLayoutEffect(() => {
    const field = review.general;
    field.current = note.append;
    return () => { field.current = null; };
  });
  const offered = detail.verdicts ?? [], chosen = offered.includes(verdict) ? verdict : offered[0];
  const more = offers.filter(x => canGo(x, detail)), count = kept.length + more.length, byAgent = offers.length > 0 || lines.some(x => !isOwn(x));
  const said = note.body.trim() !== '', sending = publishing.s === 'sending';
  // GitHub refuses changes asked without a word on the whole.
  const wordless = chosen === 'changes' && detail.pr.forge === 'github' && !said;
  const again = publishing.s === 'failed' || publishing.s === 'verdict' || stopped.length > 0 || more.some(x => x.state === 'failed' || x.state === 'unsure');
  const ready = publishing.s === 'verdict' || ((chosen === 'approve' || count > 0 || said) && !wordless);
  const send = () => {
    // What was just typed goes too.
    note.flush().then(id => onPublish([...kept, ...more].map(x => x.id).concat(id !== undefined ? [id] : [])), () => {});
  };
  if (approved && !lines.length && !offers.length && !said) return <section className="prp-cd"><h2 className="prp-h">{f.yourReview}</h2><div className="prp-in"><span className="ok">{f.youApproved}</span></div></section>;
  return (
    <section className="prp-cd prp-rev" aria-label={f.yourReview}>
      <h2 className="prp-h">{f.yourReview} {lines.length > 0 && <span>{f.keptOf(kept.length, lines.length)}</span>}</h2>
      <div className="prp-in">
        {lines.length ? lines.map(x => {
          const on = toSend(x) && !gone.has(x.id), bad = x.state === 'failed' || x.state === 'unsure';
          return <button key={x.id} type="button" className="prp-pd" onClick={() => onGo({ file: x.at.path, line: x.at.line, code: x.at.code })}>
            <span className="prs-r"><span className={bad ? 'bad' : on ? 'ok' : 'mut'} aria-hidden="true">{bad ? '✕' : on ? '✓' : '○'}</span><b>{isOwn(x) ? f.yourComment : x.level ? f.level[x.level] : f.agentOffers}</b><small className="mono"><span>{x.at.path.split('/').pop()}</span><span>:{x.at.line}</span></small></span>
            <small className="two">{x.body.trim() || f.toWrite}</small>
            {x.state === 'unsure' ? <small className="bad">{f.unsure}</small> : gone.has(x.id) ? <small className="bad">{fileGone(x, detail.files) ? f.fileGone : isOwn(x) ? f.lineGone : f.sortAgain.moved}</small> : bad && <small className="bad">{f.notSent(x.error ?? '')}</small>}
          </button>;
        }) : offered.length > 0 && <small>{f.howToComment}</small>}
        {sorting && offers.filter(x => x.at.kind === 'general').map(x => <AgentText key={x.id} text={x} sorting={sorting} label={f.generalOffer} />)}
        {!offered.length ? <small className="fin">{f.reviewShut}</small> : <>
          <textarea rows={2} className="prp-area" aria-label={f.generalMessage} placeholder={f.generalMessagePh} value={note.body} disabled={sending || general?.state === 'unsure' || general?.state === 'sending'} onChange={e => note.write(e.target.value)} onBlur={() => { note.flush().catch(() => {}); }} />
          {general?.state === 'unsure' && <small className="bad">{f.unsure}</small>}
          {general?.state === 'failed' && <small className="bad">{f.notSent(general.error ?? '')}</small>}
          {note.error !== null && <small className="bad" role="alert">{f.textNotKept(review.reason(note.error))}</small>}
          {offered.length > 1 && <div className="prp-vd" role="radiogroup" aria-label={f.yourReview}>{offered.map(v => <label key={v}><input type="radio" name={name} checked={v === chosen} disabled={sending} onChange={() => onVerdict(v)} />{f.verdict[v]}</label>)}</div>}
          {!offered.includes('changes') && offered.includes('approve') && <small className="fin">{f.noChanges(host)}</small>}
          {moved ? <div className="prp-moved" role="alert"><span className="bad">{f.fileMoved}</span><button type="button" className="prs-btn l pri" onClick={onSeeMoved}>{f.seeMoved}</button></div>
            : <button type="button" className="prs-btn l pri go" disabled={down || sending || !ready} title={why} onClick={send}>{sending ? f.publishing : again ? f.retry : f.publish(chosen === 'approve', count)}</button>}
          {wordless && !moved && !sending && publishing.s !== 'verdict' && <small className="fin">{f.wordless}</small>}
          {!ready && !wordless && !moved && !sending && <small className="fin">{f.nothingToSend}</small>}
          {byAgent && <small className="fin">{f.agentCannot}</small>}
          {publishing.s === 'failed' && <small className="bad fin" role="alert">{f.reviewFailed(publishing.reason)}</small>}
          {publishing.s === 'verdict' && <small className="bad fin" role="alert">{f.verdictFailed(publishing.reason)}</small>}
        </>}
      </div>
    </section>
  );
}
