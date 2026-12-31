import { useEffect, useLayoutEffect, useRef, useState, type JSX } from 'react';
import { useI18n } from '../i18n/lang';
import { ProviderLogo } from '../ide/ProviderLogo';
import type { PrAgent } from './PrPage';
import { generalText, isOwn, toGeneral, useWriting, type LineText, type Review } from './review';

/** The comment being typed, and where in it: a push can move it to another line of the page, and the keyboard follows. */
let typing: { id: string; from: number; to: number } | null = null;

/** The user's comment on a line (docs/mockups/mr-pr/index.html, « Ton commentaire »): written there and kept as it is typed, then in the
 *  review with « Garder », where « Modifier » takes it back. An agent's looks the same, with its
 *  logo, how much it matters and why. */
export function LineComment({ text, review, gone, focus, left = false, writer = null }: { /** Whose it is, when an agent offers it and is still known. */ writer?: PrAgent | null; text: LineText; review: Review; /** Its line is no longer there. */ gone: boolean; /** Just asked for: the field takes the keyboard. */ focus: boolean; /** Its file is no longer in the request: it can only be put aside, or taken into the general message. */ left?: boolean }): JSX.Element {
  const { t } = useI18n();
  const f = t.forge;
  const { body, write, flush, error } = useWriting(`${review.pr}:${text.id}`, text, (b, state, id) => review.save({ ...(id !== undefined ? { id } : {}), at: text.at, body: b, state, headSha: review.headSha }), () => 'proposed');
  const field = useRef<HTMLTextAreaElement>(null);
  const editing = text.state === 'proposed', own = isOwn(text);
  const [moving, setMoving] = useState(false), [refused, setRefused] = useState<unknown>(null);
  /** « Modifier » was pressed here: the field takes the keyboard. */
  const edited = useRef(false), box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (focus || edited.current) field.current?.focus(); edited.current = false; }, [focus, editing]);
  useLayoutEffect(() => {
    if (typing?.id !== text.id || !field.current) return;
    const { from, to } = typing;
    field.current.focus({ preventScroll: true });
    field.current.setSelectionRange(from, to);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const place = (e: { currentTarget: HTMLTextAreaElement }) => { typing = { id: text.id, from: e.currentTarget.selectionStart, to: e.currentTarget.selectionEnd }; };
  const set = (state: 'proposed' | 'kept' | 'dropped') => {
    edited.current = state === 'proposed';
    // Done with it, the keyboard goes back to the line's « + ».
    const code = box.current?.closest('.prp-code'), inside = !!box.current?.contains(document.activeElement);
    flush(state).then(() => { if (state !== 'proposed' && inside) { typing = null; code?.querySelector<HTMLElement>(`[data-plus="${text.at.line}"]`)?.focus(); } }, () => {});
  };
  const foot = <>
    {!gone && editing && (text.headSha !== review.headSha || text.note === 'moved') && <small className="bad">{f.checkLine}</small>}
    {gone ? <small className="bad">{own ? f.lineGone : f.sortAgain.moved}</small> : text.note === 'answered' && editing && <small className="bad">{f.sortAgain.answered}</small>}
    {(text.state === 'failed' || text.state === 'unsure') && <small className="bad">{text.state === 'unsure' ? f.unsure : f.notSent(text.error ?? '')}</small>}
    {error !== null && <small className="bad" role="alert">{f.textNotKept(review.reason(error))}</small>}
  </>;
  if (left) {
    const general = generalText(review.texts), stuck = general?.state === 'unsure' || general?.state === 'sending';
    return (
      <div className="prp-mine" ref={box}>
        <div className="prs-r">{writer && <ProviderLogo provider={writer.provider} size={18} />}<b>{own ? f.yourComment : f.agentOffers}</b></div>
        <div className="txt">{body}</div>
        <small className="bad">{text.state === 'unsure' ? f.unsure : f.fileGone}</small>
        {(error ?? refused) !== null && <small className="bad" role="alert">{f.textNotKept(review.reason(error ?? refused))}</small>}
        <div className="prs-r">
          {review.open && text.state !== 'unsure' && body.trim() && <button type="button" className="prs-btn" disabled={review.locked || stuck || moving} onClick={() => {
            setMoving(true); setRefused(null);
            toGeneral(review, text, body).catch(setRefused).finally(() => setMoving(false));
          }}>{f.toGeneral}</button>}
          <button type="button" className="prs-btn q" disabled={review.locked || moving} onClick={() => set('dropped')}>{f.drop}</button>
        </div>
      </div>
    );
  }
  if (!editing) return (
    <div className="prp-mine" ref={box}>
      <div className="prs-r"><b>{f.inReview}</b>{/* Perhaps already on the forge: it can be put aside, not changed. */}
        <button type="button" className="prs-btn q" disabled={review.locked || text.state === 'sending'} onClick={() => set(text.state === 'unsure' ? 'dropped' : 'proposed')}>{text.state === 'unsure' ? f.drop : f.edit}</button></div>
      <div className="txt">{text.body}</div>{foot}
    </div>
  );
  return (
    <div className={`prp-mine${own ? '' : ' ag'}`} ref={box}>
      <div className="prs-r">{writer && <ProviderLogo provider={writer.provider} size={18} />}<b>{own ? f.yourComment : f.agentOffers}</b>{text.level && <span className="mut">{f.level[text.level]}</span>}</div>
      <textarea ref={field} rows={4} className="prp-area" aria-label={f.commentText} value={body} onChange={e => { place(e); write(e.target.value); }}
        onFocus={place} onSelect={place} onBlur={() => { typing = null; }}
        onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing && body.trim()) { e.preventDefault(); set('kept'); } }} />
      {text.why && <small>{text.why}</small>}{foot}
      <div className="prs-r"><button type="button" className="prs-btn" disabled={!body.trim() || gone} onClick={() => set('kept')}>{f.keep}</button><button type="button" className="prs-btn q" onClick={() => set('dropped')}>{f.drop}</button></div>
    </div>
  );
}
