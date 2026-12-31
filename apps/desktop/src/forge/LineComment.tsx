import { useEffect, useLayoutEffect, useRef, useState, type JSX } from 'react';
import { useI18n } from '../i18n/lang';
import { ProviderLogo } from '../ide/ProviderLogo';
import type { PrAgent } from './PrPage';
import { generalText, isOwn, isUnsaved, toGeneral, useWriting, type Draft, type LineText, type Review } from './review';

/** The comment being typed, and where in it: a push can move it to another line of the page, and the keyboard follows. */
let typing: { id: string; from: number; to: number } | null = null;

/** The user's comment on a line (docs/mockups/mr-pr/index.html, « Ton commentaire »): written there and kept as it is typed, then in the
 *  review with « Garder », where « Modifier » takes it back. An agent's looks the same, with its
 *  logo, how much it matters and why. */
export function LineComment({ text, review, gone, focus, left = false, writer = null, draft, onDraft }: { /** Whose it is, when an agent offers it and is still known. */ writer?: PrAgent | null; text: LineText; review: Review; /** It was just asked for: `text` stands for it until the daemon has it. */ draft?: Draft; /** The daemon gave the draft its id, or null: it was put aside. */ onDraft?(draft: Draft, id: string | null): void; /** Its line is no longer there. */ gone: boolean; /** Just asked for: the field takes the keyboard. */ focus: boolean; /** Its file is no longer in the request: it can only be put aside, or taken into the general message. */ left?: boolean }): JSX.Element {
  const { t } = useI18n();
  const f = t.forge;
  const name = draft?.key ?? text.id;
  const { body, write, flush, error } = useWriting(`${review.pr}:${name}`, text.id === draft?.key ? undefined : text, async (b, state, id) => {
    const known = id ?? draft?.id ?? await draft?.making?.catch(() => undefined);
    const saved = review.save({ ...(known !== undefined ? { id: known } : {}), at: text.at, body: b, state, headSha: review.headSha });
    if (!draft || known !== undefined) return saved;
    draft.making = saved;
    try { const given = await saved; onDraft?.(draft, given); return given; } finally { draft.making = undefined; }
  }, () => 'proposed');
  // Asked of the daemon as soon as the field is there, so that the review counts it and another window shows it.
  const asked = useRef(draft?.id !== undefined || draft === undefined);
  useEffect(() => { if (!asked.current) { asked.current = true; flush('proposed').catch(() => {}); } }, [flush]);
  const field = useRef<HTMLTextAreaElement>(null);
  // « Modifier » opens the field at once, before the daemon has taken the comment back: what is typed next must find it.
  const [taken, setTaken] = useState(() => (text.state === 'kept' || text.state === 'failed') && isUnsaved(`${review.pr}:${name}`));
  useEffect(() => { if (text.state === 'proposed') setTaken(false); }, [text.state]);
  const editing = text.state === 'proposed' || (taken && text.state !== 'sending' && text.state !== 'unsure'), own = isOwn(text);
  const [moving, setMoving] = useState(false), [refused, setRefused] = useState<unknown>(null);
  /** « Modifier » was pressed here: the field takes the keyboard. */
  const edited = useRef(false), box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = field.current;
    if (focus || edited.current) el?.focus();
    // At the end of the text: one goes on writing it.
    if (edited.current && el) el.setSelectionRange(el.value.length, el.value.length);
    edited.current = false;
  }, [focus, editing]);
  useLayoutEffect(() => {
    if (typing?.id !== name || !field.current) return;
    const { from, to } = typing;
    field.current.focus({ preventScroll: true });
    field.current.setSelectionRange(from, to);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  /** Done with the comment, the keyboard goes back to the line's « + », as soon as the field goes: the daemon's news may take it away before
   *  its answer comes. Someone who went elsewhere meanwhile stays there. */
  const leaving = useRef<HTMLElement | null>(null);
  const back = () => {
    const own = leaving.current, code = own ? lines.current : null, now = own?.ownerDocument.activeElement;
    leaving.current = null;
    if (!own || (now && now !== own.ownerDocument.body && !own.contains(now))) return;
    typing = null;
    code?.querySelector<HTMLElement>(`[data-plus="${line.current}"]`)?.focus();
  };
  const lines = useRef<Element | null>(null), line = useRef(text.at.line);
  useLayoutEffect(() => { lines.current = box.current?.closest('.prp-code') ?? null; line.current = text.at.line; });
  useLayoutEffect(() => { if (!editing) back(); }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => () => back(), []); // eslint-disable-line react-hooks/exhaustive-deps
  const place = (e: { currentTarget: HTMLTextAreaElement }) => { typing = { id: name, from: e.currentTarget.selectionStart, to: e.currentTarget.selectionEnd }; };
  const set = (state: 'proposed' | 'kept' | 'dropped') => {
    edited.current = state === 'proposed';
    if (state === 'proposed') setTaken(true);
    const own = box.current;
    leaving.current = state !== 'proposed' && own?.contains(own.ownerDocument.activeElement) ? own : null;
    flush(state).then(() => { if (state !== 'proposed') setTaken(false); if (draft && state === 'dropped') onDraft?.(draft, null); back(); }, () => { leaving.current = null; });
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
