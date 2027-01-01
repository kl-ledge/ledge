import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { askImageName, withoutImagePaths, type BoardCard, type HumanAnswer, type HumanAsk, type PhoneSession } from '@ledge/protocol';
import { clock } from '../clock';
import { copy } from '../copy';
import { askEndOf } from '../model/cards';
import { href, type Route } from '../router';
import { useDeviceCheck, type CheckProblem } from '../screens/cards/check';
import { isApple, usePlatform } from '../screens/device';
import { useMobile, wholeAsks, type MobileStore } from '../state/store';
import { QuestionMockups } from '../mockups/Tiles';
import { iconButtonClass } from '../ui/Button';
import { Icon } from '../ui/icons';
import { PhoneThumbs } from '../ui/PhoneThumbs';
import { kitButtonClass } from '../ui/kit/Controls';
import { askKind, factOf, labelOf, since } from './Board';
import { cardAsks, offerOf, openQuestions, partialOf, seatShown, settledAs, toneOf, type ShownCard } from './model';

const N = copy.missions.need;
/** A question that takes the place of another takes no answer this long: a double tap never answers it unread. */
export const QUIET_MS = 700;

/** False for a moment after what is asked changed under the finger; true from the start for the first one. */
function useSettled(key: string): boolean {
  const last = useRef(key), until = useRef(0);
  const [, again] = useState(0);
  if (key !== last.current) { last.current = key; until.current = performance.now() + QUIET_MS; }
  useEffect(() => {
    const left = until.current - performance.now();
    if (left <= 0) return;
    const t = setTimeout(() => again(n => n + 1), left + 20);
    return () => clearTimeout(t);
  }, [key]);
  return performance.now() >= until.current;
}

const Hint = ({ children, error = false }: { children: ReactNode; error?: boolean }) => <p role={error ? 'alert' : undefined} className={`mt-2.5 text-small [overflow-wrap:anywhere] ${error ? 'text-danger-fg' : 'text-muted'}`}>{children}</p>;
const Code = ({ children }: { children: string }) => <pre tabIndex={0} className="mt-2.5 max-h-[220px] overflow-auto rounded-control bg-well px-3.5 py-3 font-mono text-meta whitespace-pre-wrap [overflow-wrap:anywhere]">{children}</pre>;
/** A link that reads as a button, over the whole width. */
const Wide = ({ to, children }: { to: Route; children: ReactNode }) => <a href={href(to)} className={kitButtonClass({ className: 'mt-3 min-h-12 w-full' })}>{children}</a>;

/** One ask of the mission: its first question without an answer, its choices, the person's own words. Every answer but « Vu » is signed by the device. */
function Ask({ store, ask, card, kind, now, nav, settled, partialNow }: { store: MobileStore; ask: HumanAsk; /** Its mission's. */ card: string; kind: string; now: number; nav: ReactNode; /** It may be answered: it did not just take the place of another. */ settled: boolean; /** Whether its command is more than what is shown (`partialOf`), at this very moment. */ partialNow: () => boolean }) {
  const state = useMobile(store);
  const platform = usePlatform();
  const check = useDeviceCheck(store);
  const field = useId();
  const end = askEndOf(ask.id, state.ops);
  const left = openQuestions(ask, state.ops);
  const q = left[0];
  const index = q ? ask.questions.indexOf(q) : 0;
  const offer = offerOf(ask, q, partialNow());
  const [text, setText] = useState('');
  const [writing, setWriting] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<CheckProblem | 'notSent' | null>(null);
  const last = useRef<{ key: string; answer: HumanAnswer } | null>(null);
  const who = seatShown(ask.from.seat);

  const seen = ask.kind === 'update';
  const signs = state.device?.confirm === true && platform;
  const sending = busy !== null || end.kind === 'sending';
  const open = state.fresh && !sending && (signs || seen);
  const may = (answer: HumanAnswer) => store.mayAnswer(ask.id, answer, partialNow);
  /** What did not go, or may have, is no longer offered: what is offered now takes its place. */
  const outdated = (end.kind === 'uncertain' || end.kind === 'failed') && !may(end.answer);
  const go = async (key: string, answer: HumanAnswer) => {
    if (!may(answer)) return;
    setBusy(key); setProblem(null); last.current = { key, answer };
    let assertion;
    if (answer.kind !== 'seen') {
      const signed = await check({ purpose: 'rig', qitem: ask.id, answer });
      if (typeof signed === 'string') { setBusy(null); setProblem(signed); return; }
      assertion = signed;
    }
    const op = store.answerAsk(ask.id, answer, { partial: partialNow, ...(assertion ? { assertion } : {}) });
    setBusy(null);
    if (op === null && may(answer)) setProblem('notSent');
  };
  const spin = (key: string) => (busy === key || (end.kind === 'sending' && last.current?.key === key) ? <span aria-hidden="true" className="inline-block size-4 flex-none animate-spin rounded-full border-2 border-current border-r-transparent" /> : null);
  /** An answer that may have gone is replayed as itself when the PC never spoke of it, so it counts once. */
  const again = () => { if (end.kind === 'uncertain' && store.resendAsk(ask.id, partialNow)) return; if (end.kind === 'uncertain' || end.kind === 'failed') void go(last.current?.key ?? 'again', end.answer); };

  const A = copy.asks;
  const body = ask.bodyTruncated && ask.body === ask.summary ? '' : withoutImagePaths(ask.body, ask.images).trim();
  const more = !offer.action && !!body && body !== ask.summary && body !== q?.question;
  const whole = more || ask.bodyTruncated || !!ask.detail || !!ask.evidenceRef;
  const free = offer.words && (!offer.choices.length || writing);
  const words = text.trim();
  const refused = end.kind === 'refused' ? (end.reason === 'assertion_expired' ? copy.confirm.expired : end.reason === 'unavailable' ? A.notSent(A.unreachable) : copy.confirm.failed) : null;
  const wrong = problem === 'cancelled' ? copy.confirm.cancelled : problem === 'prepareFailed' ? copy.confirm.prepareFailed : problem === 'failed' ? copy.confirm.failed : problem === 'notSent' ? copy.decide.failed : refused;
  const title = ask.questions.length > 1 ? N.count(kind, index + 1, ask.questions.length) : kind;

  return (
    <>
      {nav}
      <div className="or-state"><b>{title}</b><span>{since(ask.createdAt, now)}</span></div>
      <p data-question="" tabIndex={-1} className="mt-1.5 text-lead outline-none [overflow-wrap:anywhere]">{q && !offer.action ? q.question : ask.summary}</p>
      {more && <p className="mt-1.5 line-clamp-4 text-body whitespace-pre-line text-muted [overflow-wrap:anywhere]">{body}</p>}
      {offer.action && <Code>{offer.action}</Code>}
      {offer.note && <Hint>{offer.note === 'written' ? N.written(who) : N[offer.note]}</Hint>}
      {ask.keptSince && <Hint>{N.maybe(clock(ask.keptSince))}</Hint>}
      {whole && <a href={href({ name: 'ask', id: ask.id })} className="-mb-1 inline-flex min-h-11 items-center text-small font-semibold underline underline-offset-4">{N.whole}</a>}
      <QuestionMockups card={card} evidenceKey={ask.evidenceKey} seat={ask.from.seat} />
      {ask.images && <div className="mt-2.5"><PhoneThumbs store={store} refs={ask.images} names={ask.images.map(askImageName)} limit={4} max={150} /></div>}
      {outdated && end.kind === 'uncertain' && <Hint error>{copy.decide.uncertain}</Hint>}
      {(end.kind === 'uncertain' || end.kind === 'failed') && !outdated ? (
        <>
          <Hint error>{end.kind === 'uncertain' ? A.uncertain : A.notSent(end.error === 'openrig_stopped' ? A.stopped : end.error === 'unreachable' ? A.unreachable : end.message ?? end.error)}</Hint>
          <button type="button" disabled={!state.fresh || busy !== null} onClick={again} className={kitButtonClass({ className: 'mt-3 min-h-12 w-full' })}>{A.retry}</button>
        </>
      ) : seen ? (
        <button type="button" disabled={!open} onClick={() => { void go('seen', { kind: 'seen' }); }} className={kitButtonClass({ className: 'mt-3 min-h-12 w-full' })}>{spin('seen')}{A.seen}</button>
      ) : (
        <>
          <div className="mt-3 flex flex-col gap-2 empty:hidden">
            {q && offer.choices.map((c, i) => (
              <button key={c.id} type="button" className="or-opt" disabled={!open || !settled} onClick={() => { void go(c.id, { kind: 'choice', questionId: q.id, optionId: c.id }); }}>
                {spin(c.id) ?? (!c.as && <i aria-hidden="true">{String.fromCharCode(65 + (i % 26))}</i>)}
                <span className="min-w-0">{c.as === 'allow' ? N.allowOnce : c.as === 'refuse' ? N.refuse : c.label}</span>
                {c.recommended && <em>{N.recommended}</em>}
              </button>
            ))}
          </div>
          {offer.words && !free && <button type="button" disabled={!open} onClick={() => setWriting(true)} className="min-h-11 text-small font-semibold underline underline-offset-4 disabled:opacity-50">{A.answerOther}</button>}
          {free && (
            <div className="mt-2 flex flex-col gap-2">
              <label htmlFor={field} className="text-small text-muted">{N.answer}</label>
              <textarea id={field} rows={2} className="or-field" value={text} disabled={sending} placeholder={ask.kind === 'parked' ? A.placeholderParked(who) : A.placeholder} onChange={e => setText(e.target.value)} />
              {left.length > 1 && <span className="text-small text-muted">{A.settlesAll}</span>}
              <button type="button" disabled={!open || !settled || !words} onClick={() => { void go('words', ask.kind === 'parked' ? { kind: 'resolve', text: words } : { kind: 'words', text: words }); }} className={kitButtonClass({ variant: 'primary', className: 'min-h-12 w-full' })}>
                {spin('words') ?? <Icon name="face" className="size-[18px]" />}{isApple() ? A.sendCheck : A.sendDevice}
              </button>
            </div>
          )}
          {wrong ? <Hint error>{wrong}</Hint>
            : !signs ? <Hint>{A.needsDevice}{platform && state.device?.confirm !== true && <> <a href={href({ name: 'connection', section: 'link' })} className="inline-flex min-h-11 items-center font-semibold text-fg underline underline-offset-4">{copy.enroll.link}</a></>}</Hint>
            : busy !== null ? <Hint>{copy.confirm.asking}</Hint>
            : (offer.choices.length > 0 || free) && <Hint>{isApple() ? A.confirmHint : A.confirmHintDevice}</Hint>}
        </>
      )}
    </>
  );
}

/**
 * What a mission needs from the person, at its top: its questions one at a time, the oldest ask first; an action auto mode refused, or
 * a permission its session shows, settled in that session; else where the mission stands.
 */
export function Need({ store, card, now, sessionOf, sessionRoute }: {
  store: MobileStore; card: ShownCard; now: number; sessionOf: (seat: string, sessions?: ReadonlyMap<string, PhoneSession>) => PhoneSession | undefined; sessionRoute: (sessionId: string) => Route;
}) {
  const state = useMobile(store);
  const asks = card.column === 'mine' ? cardAsks(card, state.asks ?? []) : [];
  const [chosen, setChosen] = useState<string | null>(null);
  /** What became of the ask that was here. */
  const [said, setSaid] = useState<string | null>(null);
  const shown = asks.find(a => a.id === chosen) ?? asks[0];
  const at = shown ? asks.indexOf(shown) : 0;
  const settled = useSettled(shown ? `${shown.id}:${openQuestions(shown, state.ops)[0]?.id ?? ''}` : '');
  const whole = wholeAsks(state);
  // Once an ask is answered the next one takes its place: say where the answer went, or that someone else gave one.
  const before = useRef<HumanAsk | undefined>(undefined);
  useEffect(() => {
    const was = before.current;
    if (!was || was.id === shown?.id) { before.current = shown ?? was; return; }
    const listed = !!state.asks?.some(a => a.id === was.id);
    const as = settledAs(was.id, state.ops) ?? (listed || !whole ? null : 'already');
    // Not in a list that may miss some: nothing is known of it yet, a whole list will tell.
    if (!as && !listed && !shown) return;
    before.current = shown;
    if (as) { setSaid(as === 'sent' ? N.sentTo(seatShown(was.from.seat)) : copy.asks.already); setChosen(null); }
  }, [shown?.id, whole]);
  // The button pressed goes with its question: the focus moves on to the next one, or to where the mission stands. Words being typed
  // elsewhere keep it.
  const box = useRef<HTMLElement>(null);
  const asked = shown ? `${shown.id}:${openQuestions(shown, state.ops)[0]?.id ?? ''}` : '';
  const askedBefore = useRef(asked), inside = useRef(false);
  useEffect(() => {
    if (askedBefore.current === asked) return;
    askedBefore.current = asked;
    const now = document.activeElement;
    if (!inside.current || (now && now !== document.body && !box.current?.contains(now))) return;
    (box.current?.querySelector<HTMLElement>('[data-question]') ?? box.current)?.focus({ preventScroll: true });
  }, [asked]);
  const holder = card.holder?.seat;
  const session = holder ? sessionOf(holder) : undefined;
  const who = holder ? seatShown(holder) : '';
  const open = session && <Wide to={sessionRoute(session.id)}>{N.openSession(who)}</Wide>;

  const body = (() => {
    if (shown) {
      const go = (by: number) => setChosen(asks[(at + by + asks.length) % asks.length]!.id);
      const nav = asks.length > 1 && (
        <div className="-mt-1.5 mb-1 flex items-center gap-1 text-small text-muted">
          <span className="flex-1">{N.many(at + 1, asks.length)}</span>
          <button type="button" aria-label={N.prev} title={N.prev} onClick={() => go(-1)} className={iconButtonClass()}><Icon name="back" className="size-5" /></button>
          <button type="button" aria-label={N.next} title={N.next} onClick={() => go(1)} className={iconButtonClass()}><Icon name="chevron" className="size-5" /></button>
        </div>
      );
      return <Ask key={shown.id} store={store} ask={shown} card={card.id} kind={askKind(shown)} now={now} nav={<>{said && <p className="mb-1.5 text-small text-ok">{said}</p>}{nav}</>} settled={settled} partialNow={() => partialOf(sessionOf(shown.from.seat, store.getState().sessions))} />;
    }
    const head = <div className="or-state"><b>{labelOf(card)}</b><span>{since(card.sent?.at ?? card.since, now)}</span></div>;
    if (card.denied && !card.sent) {
      return (
        <>
          {head}
          <p className="mt-1.5 text-lead">{N.denied}</p>
          <Code>{card.denied.tool ? `${card.denied.tool} · ${card.denied.text}` : card.denied.text}</Code>
          {card.denied.reason && <Hint>{N.reason(card.denied.reason)}</Hint>}
          <Hint>{N.noAsk(who)}</Hint>
          {open ?? <Hint>{N.writeBelow(who)}</Hint>}
        </>
      );
    }
    // Its ask is on its way, or just left the list: nothing says it is answered elsewhere.
    if (card.column === 'mine' && card.asks.length && !card.sent) return <>{head}<p role="status" className="mt-1.5 text-lead [overflow-wrap:anywhere]">{said ?? (whole || !state.asksChannel ? N.loading : factOf(card, now) || card.title)}</p></>;
    // What the card waits for is asked elsewhere: on its agent's screen.
    const elsewhere = card.column === 'mine' && !card.sent;
    return <>{head}<p className="mt-1.5 text-lead [overflow-wrap:anywhere]">{factOf(card, now) || card.title}</p>{elsewhere && open && <><Hint>{N.inSession}</Hint>{open}</>}</>;
  })();
  return <section ref={box} tabIndex={-1} onFocus={() => { inside.current = true; }} onBlur={e => { if (e.relatedTarget) inside.current = false; }} className="or-need outline-none" data-tone={toneOf(card, now)} aria-label={labelOf(card)}>{body}<span className="sr-only" aria-live="polite">{said ?? ''}</span></section>;
}
