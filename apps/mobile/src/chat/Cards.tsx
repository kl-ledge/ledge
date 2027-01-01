import { useId, useMemo, useRef, useState } from 'react';
import type { PhoneSession } from '@ledge/protocol';
import { CARD_ICONS, faceOf, plainOf, type BubbleFace, type CardFace, type CardIcon, type LineFace, type Rich } from '@ledge/ui/thread/cardFace';
import type { ChatCard } from '@ledge/ui/thread/cards';
import { clock } from '../clock';
import { copy, lang } from '../copy';
import { useMobile, type MobileStore } from '../state/store';
import { Icon } from '../ui/icons';
import { HarnessLogo } from '../ui/Limits';
import { inline } from '../ui/ReplyView';
import { FoldButton, LongText, useFold } from './LongText';
import { openHref } from './opens';

/*
 * The three shapes of what is not plain talk (docs/mockups/chat-cards, « Téléphone »): someone talks in a bubble, a decision or some
 * work handed over is a card, an automatic event is a line. What each says comes from `faceOf`, shared with Desktop: nothing here
 * knows one case from another.
 */

type Of = Pick<PhoneSession, 'id' | 'name'>;

const Glyph = ({ name }: { name: CardIcon }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={CARD_ICONS[name]} /></svg>
);
const Words = ({ rich }: { rich: Rich }) => <>{rich.map((p, i) => (typeof p === 'string' ? p : <b key={i}>{p.b}</b>))}</>;
const Time = ({ at }: { at: string }) => <time dateTime={at} className="card-time">{clock(at)}</time>;
const Cut = () => <p className="card-cut">{copy.thread.cut}</p>;

/** Who writes, by its tool's logo when the phone knows that session. */
function Who({ name, to, sessions }: { name: string; to?: string | undefined; sessions: ReadonlyMap<string, PhoneSession> }) {
  const tool = [...sessions.values()].find(s => s.name === name)?.tool;
  return (
    <div className="bubble-who">
      <span className="bubble-logo" aria-hidden="true">{tool && tool !== 'omp' ? <HarnessLogo harness={tool} size={13} /> : <Glyph name="bot" />}</span>
      <b>{name}</b>{to && <span>{to}</span>}
    </div>
  );
}

/** Someone's message. `note`: what became of it, when it did not arrive. */
export function MessageBubble({ face, at, cut, note, noteTone = 'attention', sessions }: {
  face: Pick<BubbleFace, 'from' | 'to' | 'text'>; at: string; cut?: boolean | undefined; note?: string | undefined; noteTone?: 'attention' | 'muted'; sessions: ReadonlyMap<string, PhoneSession>;
}) {
  const mine = face.from === undefined;
  return (
    <article aria-label={mine ? copy.chat.yours(face.to) : copy.chat.message(face.from!, face.to)} data-side={mine ? 'me' : 'agent'} className="bubble">
      {face.from !== undefined ? <Who name={face.from} to={face.to} sessions={sessions} /> : face.to && <div className="bubble-who"><span>{face.to}</span></div>}
      <div className="bubble-text"><LongText text={face.text} /></div>
      <div className="bubble-foot"><Time at={at} />{note && <span className={noteTone === 'attention' ? 'text-attention' : ''}>{note}</span>}{cut && <Cut />}</div>
    </article>
  );
}

/** A slash command the person typed. */
export const CommandChip = ({ text }: { text: string }) => <div role="group" aria-label={copy.chat.command(text)} className="command"><code>{text}</code></div>;

function DecisionCard({ face, at, cut, of, store }: { face: CardFace; at: string; cut: boolean; of: Of; store: MobileStore }) {
  const state = useMobile(store);
  const box = useRef<HTMLElement>(null);
  const [open, toggle] = useFold(box);
  const title = useId();
  const to = face.opens && openHref(face.opens.target, state, of);
  const task = face.fold?.task !== undefined ? state.tasks.get(face.fold.task) : undefined;
  // A result Ledge cut when it typed it is read whole from the task, when this phone holds that task.
  const whole = face.fold?.text ?? (task?.cut ? undefined : task?.result);
  const shortened = cut || (face.fold?.task !== undefined && whole === undefined);
  const body = open && whole !== undefined ? whole : face.body;
  return (
    <article ref={box} aria-labelledby={title} data-tone={face.tone} className="chat-card">
      <span className="chat-card-icon"><Glyph name={face.icon} /></span>
      <div id={title} className="min-w-0"><p className="chat-card-head"><Words rich={face.head} /></p><p className="chat-card-title">{face.title}</p></div>
      <span className="chat-card-end"><Time at={at} />{to && <a href={to} aria-label={`${face.opens!.label} : ${face.title}`} className="chat-card-open"><Icon name="chevron" className="size-4" /></a>}</span>
      {/* Under the title, as wide as the card: the time keeps only the first line. */}
      <div className="chat-card-rest">
        {body && (whole !== undefined
          ? <div className={`chat-card-body long-text ${face.quiet ? 'text-muted' : ''}`}>{inline(body)}</div>
          : <div className={`chat-card-body ${face.quiet ? 'text-muted' : ''}`}><LongText text={body} /></div>)}
        {face.chips && <ul className="chat-card-chips">{face.chips.map(c => <li key={c}>{c}</li>)}</ul>}
        {face.fold && whole !== undefined && <FoldButton open={open} onToggle={toggle} more={face.fold.label} />}
        {shortened && <Cut />}
      </div>
    </article>
  );
}

function EventLine({ face, at, cut, of, store }: { face: LineFace; at: string; cut: boolean; of: Of; store: MobileStore }) {
  const state = useMobile(store);
  const [open, setOpen] = useState(false);
  const to = face.opens && openHref(face.opens.target, state, of);
  const more = !!face.detail?.length;
  const head = <>
    <span className="event-icon"><Glyph name={face.icon} /></span>
    <span className="event-words"><Words rich={face.head} />{face.second && <span className="event-second">{face.second}</span>}</span>
    <Time at={at} />
    {(more || to) && <Icon name="chevron" className="event-chevron size-4" />}
  </>;
  return (
    <div data-tone={face.tone} className="event">
      {more ? <button type="button" aria-expanded={open} onClick={() => setOpen(o => !o)} className="event-head">{head}</button>
        : to ? <a href={to} aria-label={`${plainOf(face.head)}, ${face.opens!.label}`} className="event-head">{head}</a>
        : <div className="event-head">{head}</div>}
      {more && open && (
        <div className="event-detail">
          {face.detail!.map((d, i) => (d.code ? <code key={i}>{d.text}</code> : <div key={i}><LongText text={d.text} /></div>))}
          {to && <a href={to} className="event-open">{face.opens!.label}<Icon name="chevron" className="size-4" /></a>}
        </div>
      )}
      {cut && <Cut />}
    </div>
  );
}

/** One card of the thread, in its shape. `of`: the session whose thread this is. */
export function ChatCardView({ card, at, cut = false, of, store }: { card: ChatCard; at: string; cut?: boolean | undefined; of: Of; store: MobileStore }) {
  const { sessions } = useMobile(store);
  const face = useMemo(() => faceOf(card, lang, of.name), [card, lang, of.name]);
  if (face.shape === 'card') return <DecisionCard face={face} at={at} cut={cut} of={of} store={store} />;
  if (face.shape === 'line') return <EventLine face={face} at={at} cut={cut} of={of} store={store} />;
  if (face.type === 'command') return <CommandChip text={face.text} />;
  return <MessageBubble face={face} at={at} cut={cut || (card.shape === 'bubble' && card.type === 'message' && card.cut)} sessions={sessions} />;
}
