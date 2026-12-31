import { useEffect, useRef, type JSX } from 'react';
import { useI18n } from '../i18n/lang';
import { useWriting, type LineText, type Review } from './review';

/** The user's comment on a line (docs/mockups/mr-pr/index.html, « Ton commentaire »): written there and kept as it is typed, then in the
 *  review with « Garder », where « Modifier » takes it back. */
export function LineComment({ text, review, gone, focus }: { text: LineText; review: Review; /** Its line is no longer there. */ gone: boolean; /** Just asked for: the field takes the keyboard. */ focus: boolean }): JSX.Element {
  const { t } = useI18n();
  const f = t.forge;
  const { body, write, flush, error } = useWriting(text, (b, state, id) => review.save({ ...(id !== undefined ? { id } : {}), at: text.at, body: b, state, headSha: review.headSha }), () => 'proposed');
  const field = useRef<HTMLTextAreaElement>(null);
  const editing = text.state === 'proposed';
  useEffect(() => { if (focus) field.current?.focus(); }, [focus, editing]);
  const set = (state: 'proposed' | 'kept' | 'dropped') => { flush(state).catch(() => {}); };
  const foot = <>
    {gone && <small className="bad">{f.lineGone}</small>}
    {(text.state === 'failed' || text.state === 'unsure') && <small className="bad">{text.state === 'unsure' ? f.unsure : f.notSent(text.error ?? '')}</small>}
    {error !== null && <small className="bad" role="alert">{f.textNotKept(review.reason(error))}</small>}
  </>;
  if (!editing) return (
    <div className="prp-mine">
      <div className="prs-r"><b>{f.inReview}</b>{/* Perhaps already on the forge: it can be put aside, not changed. */}
        <button type="button" className="prs-btn q" disabled={review.locked || text.state === 'sending'} onClick={() => set(text.state === 'unsure' ? 'dropped' : 'proposed')}>{text.state === 'unsure' ? f.drop : f.edit}</button></div>
      <div className="txt">{text.body}</div>{foot}
    </div>
  );
  return (
    <div className="prp-mine">
      <div className="prs-r"><b>{f.yourComment}</b></div>
      <textarea ref={field} rows={4} className="prp-area" aria-label={f.commentText} value={body} onChange={e => write(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing && body.trim()) { e.preventDefault(); set('kept'); } }} />
      {foot}
      <div className="prs-r"><button type="button" className="prs-btn" disabled={!body.trim() || gone} onClick={() => set('kept')}>{f.keep}</button><button type="button" className="prs-btn q" onClick={() => set('dropped')}>{f.drop}</button></div>
    </div>
  );
}
