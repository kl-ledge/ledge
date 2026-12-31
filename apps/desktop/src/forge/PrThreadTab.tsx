import { useMemo, type JSX, type ReactNode } from 'react';
import type { PrComment, Mandate, PrDetail, PrText, PrThread } from '@ledge/protocol';
import { useI18n } from '../i18n/lang';
import { agoText, Avatar, DiffLine, LongText } from './bits';
import { ProviderLogo } from '../ide/ProviderLogo';
import type { Provider } from '../workspace/sessionTab';
import { AgentText, type Sorting } from './AgentText';
import { firstName, personName } from './names';
import { excerpt } from './diffModel';
import { opinionOf } from './states';

/** What a thread needs of the page: the texts being written, what failed, and the gestures. */
export interface TalkContext {
  now: number; me?: string;
  /** Its machine cannot act now, and why. */
  down: boolean; why?: string;
  draft(key: string): string; setDraft(key: string, text: string): void;
  /** Why a text was not posted, by its key; it is kept. */
  failed(key: string): string | undefined;
  /** This text or this thread is on its way. */
  pending(key: string): boolean;
  onReply(thread: PrThread, body: string): void;
  onResolve(thread: PrThread): void;
  onComment(body: string): void;
  /** The texts an agent offers on the request, and what sorting them needs. */
  offers?: readonly PrText[]; sorting?: Sorting;
  /** What the agent that has the request found of earlier threads: said here, never sent. */
  checked?: { list: NonNullable<Mandate['checks']>; provider?: Provider };
  /** Hands one thread to an agent. */
  onDelegate?(thread: PrThread): void;
}
/** The answers offered to a thread. */
const offersOn = (x: PrThread, ctx: TalkContext): readonly PrText[] => (ctx.sorting && ctx.offers?.filter(y => y.at.kind === 'reply' && y.at.threadId === x.id)) || [];

/** A comment or a reply not posted: the reason under its field, the text kept, « Réessayer ». */
function NotPosted({ reason, onRetry }: { reason: string; onRetry(): void }): JSX.Element {
  const { t } = useI18n();
  return <div className="fg-ferr" role="alert"><span>{t.forge.notPosted(reason)}</span><button type="button" className="prs-btn" onClick={onRetry}>{t.forge.retry}</button></div>;
}

function Note({ comment, ctx, extra }: { comment: PrComment; ctx: TalkContext; extra?: ReactNode }): JSX.Element {
  const { t } = useI18n();
  return (
    <div className="prp-nt">
      <div className="prs-r wrap"><Avatar login={comment.author} me={ctx.me} /><b>{comment.author === ctx.me ? t.forge.you : personName(comment.author)}</b><small>{agoText(t, comment.at, ctx.now)}</small>{extra}</div>
      <LongText text={comment.body} />
    </div>
  );
}

/** A discussion: on a line, its place and the lines around it with « Voir dans le diff » (not when it already sits in the diff);
 *  then what was said, and the answer. */
export function Thread({ thread, ctx, patch, inDiff = false, onSeeInDiff }: { thread: PrThread; ctx: TalkContext; patch?: string; inDiff?: boolean; onSeeInDiff?(): void }): JSX.Element {
  const { t } = useI18n();
  const f = t.forge, key = `r:${thread.id}`, text = ctx.draft(key), failure = ctx.failed(key), busy = ctx.pending(key);
  const around = useMemo(() => (patch && thread.line !== undefined && !inDiff ? excerpt(patch, thread.line, thread.code) : null), [patch, thread.line, thread.code, inDiff]);
  const open = thread.resolvable && !thread.resolved;
  /** Whom an answer goes to: the last one who spoke, the user aside. */
  const to = thread.comments.filter(c => c.author !== ctx.me).at(-1)?.author;
  const send = () => { const body = text.trim(); if (body && !busy && !ctx.down) ctx.onReply(thread, body); };
  const offers = offersOn(thread, ctx);
  return (
    <article className="prp-th">
      {thread.file && !inDiff && <>
        <div className="prp-src"><span>{thread.line !== undefined && (around || !patch) ? f.fileLine(thread.file, thread.line) : thread.file}</span>
          {onSeeInDiff && <button type="button" className="prs-btn q" onClick={onSeeInDiff}>{f.seeInDiff}</button>}</div>
        {around ? <div className="prp-code">{around.rows.map((r, i) => <DiffLine key={i} row={r} hit={i === around.hit} />)}</div>
          : thread.code && <div className="prp-code"><DiffLine row={{ kind: thread.code[0] === '+' ? 'add' : thread.code[0] === '-' ? 'del' : 'same', text: thread.code.slice(1) }} /></div>}
      </>}
      {thread.comments.map((c, i) => <Note key={c.id} comment={c} ctx={ctx} extra={i > 0 ? undefined : thread.resolved ? <span className="ok">{f.resolved}</span> : open ? <small>{f.openThread}</small>
        : opinionOf(c.body) === 'for' ? <span className="ok">{f.opinionFor}</span> : undefined} />)}
      {ctx.checked?.list.filter(x => x.threadId === thread.id).map((x, i) => <div key={i} className="prp-ag"><div className="prs-r">{ctx.checked!.provider && <ProviderLogo provider={ctx.checked!.provider} size={18} />}<b>{f.agentCheck}</b><span className={x.ok ? 'ok' : 'bad'}>{x.ok ? f.handled : f.notHandled}</span></div><LongText text={x.body} /></div>)}
      {offers.map(x => <AgentText key={x.id} text={x} sorting={ctx.sorting!} label={f.replyOffer(to ? firstName(to) : null)} />)}
      {open && !offers.length && <div className="prp-answer">
        <input className={failure !== undefined ? 'bad' : undefined} aria-label={f.reply} placeholder={to ? f.replyTo(firstName(to)) : f.reply} value={text} readOnly={ctx.down} title={ctx.why}
          onChange={e => ctx.setDraft(key, e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
        {ctx.onDelegate && <button type="button" className="prs-btn l" disabled={ctx.down} title={ctx.why} onClick={() => ctx.onDelegate!(thread)}>{f.gesture.delegate}</button>}
        <button type="button" className="prs-btn l" disabled={ctx.down || ctx.pending(`d:${thread.id}`)} title={ctx.why} onClick={() => ctx.onResolve(thread)}>{f.resolve}</button>
        {failure !== undefined && <NotPosted reason={failure} onRetry={send} />}
      </div>}
    </article>
  );
}

/** « Fil »: the open threads, the description, the general comments, the resolved threads folded, then a new comment. */
export function PrThreadTab({ detail, ctx, onSeeInDiff, onGeneral = false }: { /** The general comments offered are sorted here, not in « Ta review ». */ onGeneral?: boolean; detail: PrDetail; ctx: TalkContext; onSeeInDiff(thread: PrThread): void }): JSX.Element {
  const { t } = useI18n();
  const f = t.forge;
  const open = detail.threads.filter(x => x.resolvable && !x.resolved), done = detail.threads.filter(x => x.resolved), general = detail.threads.filter(x => !x.resolvable && !x.resolved);
  const patch = (x: PrThread) => detail.files.find(p => p.path === x.file)?.patch;
  const thread = (x: PrThread) => <Thread key={x.id} thread={x} ctx={ctx} patch={patch(x)} {...(x.file && detail.files.some(p => p.path === x.file) ? { onSeeInDiff: () => onSeeInDiff(x) } : {})} />;
  const failure = ctx.failed('c'), offers = (ctx.sorting && ctx.offers) || [];
  // An answer to what is not a thread of its own here, or is no longer there, is not lost: it is sorted on its own.
  const loose = offers.filter(x => { const at = x.at; return at.kind === 'reply' && !detail.threads.some(y => y.id === at.threadId && (y.resolvable || y.resolved)); });
  const alone = (x: PrText, label: string, gone?: string) => <article key={x.id} className="prp-th"><AgentText text={x} sorting={ctx.sorting!} label={label} gone={gone} /></article>;
  const suites = offers.filter(x => x.at.kind === 'request'), said = onGeneral ? offers.filter(x => x.at.kind === 'general') : [];
  const send = () => { const body = ctx.draft('c').trim(); if (body && !ctx.pending('c') && !ctx.down) ctx.onComment(body); };
  return <>
    {open.length > 0 && <><h2 className="prp-h bare">{f.openThreads} <span>{open.length}</span></h2>{open.map(thread)}</>}
    {loose.map(x => { const at = x.at, to = at.kind === 'reply' ? detail.threads.find(y => y.id === at.threadId) : undefined; return alone(x, f.replyOffer(to?.comments[0] ? firstName(to.comments[0].author) : null), to ? undefined : f.threadGone); })}
    {said.map(x => alone(x, f.generalOffer))}
    {suites.length > 0 && <><h2 className="prp-h bare">{f.followUpTitle}</h2>{suites.map(x => alone(x, f.descriptionOffer))}</>}
    <section className="prp-cd"><h2 className="prp-h">{f.description}</h2><div className="prp-in">{detail.description.trim() ? <LongText text={detail.description} max={700} /> : <small>{f.noDescription}</small>}</div></section>
    {general.length > 0 && <><h2 className="prp-h bare">{f.generalComments} <span>{general.length}</span></h2>
      <div className="prp-th">{general.flatMap(x => x.comments).map(c => <Note key={c.id} comment={c} ctx={ctx} extra={opinionOf(c.body) === 'for' ? <span className="ok">{f.opinionFor}</span> : undefined} />)}</div></>}
    {done.length > 0 && <details className="prp-done" open={done.some(x => offersOn(x, ctx).length > 0) || undefined}><summary>{f.resolvedThreads(done.length)}</summary><div>{done.map(thread)}</div></details>}
    <div className="prp-new">
      <textarea rows={1} className={`prp-area${failure !== undefined ? ' bad' : ''}`} aria-label={f.commentLabel} placeholder={f.addComment} value={ctx.draft('c')} readOnly={ctx.down} title={ctx.why}
        onChange={e => ctx.setDraft('c', e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
      <button type="button" className="prs-btn l" disabled={ctx.down || ctx.pending('c') || !ctx.draft('c').trim()} title={ctx.why} onClick={send}>{f.comment}</button>
      {failure !== undefined && <NotPosted reason={failure} onRetry={send} />}
    </div>
  </>;
}
