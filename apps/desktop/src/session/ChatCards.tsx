/* What arrives in a thread and is not plain talk, in the three shapes of docs/mockups/chat-cards: a decision or some work
   handed over is a card that opens what it is about, an automatic event a line with its detail folded, a message a bubble
   (MessageCard, or the person's own here). What each one says and looks like is @ledge/ui/thread/cardFace's. */
import { createContext, useContext, useId, useState, type JSX, type MouseEvent, type ReactNode } from 'react';
import { splitId, useTasks, type DaemonClient } from '@ledge/fleet';
import type { Session } from '@ledge/protocol';
import { ThreadMarkdown } from '@ledge/ui/documents/markdown';
import { CARD_ICONS, faceOf, plainOf, type CardFace, type CardFold, type CardIcon, type LineFace, type Rich } from '@ledge/ui/thread/cardFace';
import type { CardTarget, ChatCard } from '@ledge/ui/thread/cards';
import { useI18n } from '../i18n/lang';
import { cls } from '../shell/cls';

/** How the app opens what a card is about, from the thread of a session: null when it does not know it (a routine deleted
 *  since, a pull request no longer followed) or has nothing more to show than this thread (the session's own task), and the card
 *  then offers nothing. `label`: where a task's link leads, in the place of the card's own words. */
export type OpenCard = (target: CardTarget, session: Session) => { run(): void; label?: string } | null;
export const OpenCardContext = createContext<OpenCard>(() => null);

interface Env { client: DaemonClient; session: Session }

const Glyph = ({ name, size }: { name: CardIcon | 'right'; size: number }): JSX.Element => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={CARD_ICONS[name]} /></svg>
);
const Sentence = ({ parts }: { parts: Rich }): JSX.Element => <>{parts.map((p, i) => (typeof p === 'string' ? p : <b key={i}>{p.b}</b>))}</>;

function useOpen(env: Env, opens: { target: CardTarget; label: string } | undefined): { run(): void; label: string } | null {
  const open = useContext(OpenCardContext);
  const to = opens ? open(opens.target, env.session) : null;
  return to && { run: to.run, label: to.label ?? opens!.label };
}

/** The text a card's fold holds: its own, or a task's whole result once the daemon listed that task. */
function useFold(client: DaemonClient, session: Session, fold: CardFold | undefined): { label: string; text: string } | null {
  const tasks = useTasks(client);
  if (!fold) return null;
  // The tasks listed are the local daemon's: the same id on another machine is another task.
  const text = fold.text ?? ((splitId(session.id)?.machine ?? 'local') === 'local' ? tasks.find(t => t.id === fold.task)?.result : undefined);
  return text ? { label: fold.label, text } : null;
}

function DecisionFace({ face, env, at }: { face: CardFace; env: Env; at: string }): JSX.Element {
  const { t } = useI18n();
  const open = useOpen(env, face.opens);
  const fold = useFold(env.client, env.session, face.fold);
  const [more, setMore] = useState(false);
  const body = useId();
  const main = <>
    <span className="cc-icon"><Glyph name={face.icon} size={16} /></span>
    <span className="cc-what"><span className="cc-head"><Sentence parts={face.head} /></span><span className="cc-title">{face.title}</span></span>
    <span className="cc-right"><span className="cc-time">{at}</span>{open && <Glyph name="right" size={15} />}</span>
  </>;
  // The whole card opens, as its button does; its fold, a link, or words being selected do not.
  const click = (e: MouseEvent<HTMLElement>) => { if (open && !(e.target as HTMLElement).closest('button,a') && !window.getSelection()?.toString()) open.run(); };
  return (
    <div className={cls('cc-card', `cc-${face.tone}`, open && 'opens')} onClick={click}>
      {open ? <button type="button" className="cc-main" title={open.label} aria-label={`${plainOf(face.head)} ${face.title}. ${open.label}`} onClick={open.run}>{main}</button> : <div className="cc-main">{main}</div>}
      {(face.body || face.chips || fold) && (
        <div className="cc-rest">
          <div id={body}>
            {more && fold ? <div className="cc-body"><ThreadMarkdown text={fold.text} /></div>
              : face.body && (face.quiet ? <p className="cc-body quiet">{face.body}</p> : <div className="cc-body"><ThreadMarkdown text={face.body} /></div>)}
          </div>
          {face.chips && <ul className="cc-hours">{face.chips.map((h, i) => <li key={i}>{h}</li>)}</ul>}
          {fold && <button type="button" className="cc-more" aria-expanded={more} aria-controls={body} onClick={() => setMore(m => !m)}><Glyph name="right" size={13} />{more ? t.session.message.showLess : fold.label}</button>}
        </div>
      )}
    </div>
  );
}

function EventFace({ face, env, at, link }: { face: LineFace; env: Env; at: string; link?: ReactNode }): JSX.Element {
  const open = useOpen(env, face.opens?.target.kind === 'task' ? face.opens : undefined);
  const [more, setMore] = useState(false);
  const detail = useId();
  const foot = open ? <button type="button" className="cc-link" onClick={open.run}>{open.label}<Glyph name="right" size={12} /></button> : link;
  const folds = !!face.detail || !!foot;
  const main = <>
    <span className="cc-glyph"><Glyph name={face.icon} size={15} /></span>
    <span className="cc-said"><Sentence parts={face.head} />{face.second && <span className="cc-second">{face.second}</span>}</span>
    <span className="cc-time">{at}</span>
    {folds && <span className="cc-chev"><Glyph name="right" size={13} /></span>}
  </>;
  return (
    <div className={cls('cc-line', `cc-${face.tone}`)} role="note">
      {folds ? <button type="button" className="cc-row" aria-expanded={more} aria-controls={detail} onClick={() => setMore(m => !m)}>{main}</button> : <div className="cc-row">{main}</div>}
      {folds && (
        <div id={detail} className="cc-detail" hidden={!more}>
          {face.detail?.map((d, i) => (d.code ? <code key={i}>{d.text}</code> : <p key={i}>{d.text}</p>))}
          {foot}
        </div>
      )}
    </div>
  );
}

export interface ChatCardRowProps extends Env {
  card: ChatCard;
  /** Its time (HH:MM), or the exchange's mark. */
  at: string;
  /** The notice it was read from. */
  noticeId?: string;
  /** What a line adds under its detail: « Ouvrir Nova ». */
  link?: ReactNode;
}
/** A card or a line as a row of the thread, or what the person said to a group, or the command they typed. */
export function ChatCardRow({ card, at, noticeId, link, ...env }: ChatCardRowProps): JSX.Element {
  const { lang } = useI18n();
  const face = faceOf(card, lang, env.session.name);
  if (face.shape === 'bubble') {
    if (face.type === 'command') return <li className="cw-you cc-cmd prompt-block"><span className="cc-time">{at}</span><code>{face.text}</code></li>;
    return (
      <li className="cw-you cc-own prompt-row prompt-block">
        {face.to && <span className="cw-you-who">{face.to}</span>}
        <p className="cw-bubble">{face.text}</p>
        <span className="cw-time mono">{at}</span>
      </li>
    );
  }
  return (
    <li className={face.shape === 'card' ? 'cc-card-row' : 'cc-line-row'} {...(noticeId ? { 'data-notice': noticeId } : {})}>
      {face.shape === 'card' ? <DecisionFace face={face} env={env} at={at} /> : <EventFace face={face} env={env} at={at} link={link} />}
    </li>
  );
}
