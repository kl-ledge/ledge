import { useState, type JSX } from 'react';
import type { PrText } from '@ledge/protocol';
import { ProviderLogo } from '../ide/ProviderLogo';
import { useI18n } from '../i18n/lang';
import type { PrAgent } from './PrPage';
import { useWriting, type Review } from './review';

/** What the texts an agent offers need: the desk that keeps them, and who a session is, as far as it is still known. */
export interface Sorting { review: Review; writer(by: string): PrAgent | null }
export interface AgentTextProps {
  text: PrText; sorting: Sorting;
  /** What it is, once sent: « Réponse à Lea, sous ton nom ». */
  label: string;
  /** What it answers is no longer there, in words: it can only be put aside. */
  gone?: string;
}

/** What an agent offers to say in the user's name (docs/mockups/mr-pr/index.html, « Fil »): why, then the text, theirs to correct, to
 *  keep or to put aside. Nothing is kept beforehand, and nothing goes from here. */
export function AgentText({ text, sorting, label, gone }: AgentTextProps): JSX.Element {
  const { t } = useI18n();
  const f = t.forge, { review } = sorting, writer = sorting.writer(text.by);
  // What the user typed; until then, the agent may offer another title.
  const [typed, setTyped] = useState<string | null>(null), title = typed ?? (text.at.kind === 'request' ? text.at.title : '');
  const at = text.at.kind === 'request' ? { ...text.at, title: title.trim() || text.at.title } : text.at;
  const { body, write, flush, error } = useWriting(`${review.pr}:${text.id}`, text, (b, state) => review.save({ id: text.id, at, body: b, state, headSha: review.headSha }), () => 'proposed');
  const editing = text.state === 'proposed', stopped = text.state === 'failed' || text.state === 'unsure';
  const set = (state: 'proposed' | 'kept' | 'dropped') => { flush(state).catch(() => {}); };
  return (
    <div className="prp-ag">
      <div className="prs-r">{writer && <ProviderLogo provider={writer.provider} size={18} />}<b>{text.why || (text.at.kind === 'request' ? f.followUpNote : f.agentOffers)}</b></div>
      {/* Kept, or with nothing left to answer, it reads as what is said, not as a field. */}
      {editing && gone === undefined ? <>
        {text.at.kind === 'request' && <label className="l">{f.titleLabel}<input value={title} maxLength={500} onChange={e => { setTyped(e.target.value); write(body); }} /></label>}
        <label className="l">{label}<textarea rows={3} className="prp-area" value={body} onChange={e => write(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing && body.trim()) { e.preventDefault(); set('kept'); } }} /></label>
      </> : <>
        {text.at.kind === 'request' && <div className="l">{f.titleLabel}<p>{title}</p></div>}
        <div className="l">{label}<p>{body}</p></div>
      </>}
      {gone ? <small className="bad">{gone}</small> : text.note && editing && <small className="bad">{f.sortAgain[text.note]}</small>}
      {stopped && <small className="bad">{text.state === 'unsure' ? f.unsure : f.notSent(text.error ?? '')}</small>}
      {error !== null && <small className="bad" role="alert">{f.textNotKept(review.reason(error))}</small>}
      <div className="prs-r">
        {/* Perhaps already on the forge: it can be put aside, not changed. */}
        {gone || text.state === 'unsure' ? null : editing ? <button type="button" className="prs-btn" disabled={!body.trim() || review.locked} onClick={() => set('kept')}>{f.keep}</button>
          : <>{!stopped && <span className="ok">{f.kept}</span>}<button type="button" className="prs-btn q end" disabled={text.state === 'sending' || review.locked} onClick={() => set('proposed')}>{f.edit}</button></>}
        {(editing || gone || text.state === 'unsure') && <button type="button" className="prs-btn q" disabled={review.locked} onClick={() => set('dropped')}>{f.drop}</button>}
      </div>
    </div>
  );
}
