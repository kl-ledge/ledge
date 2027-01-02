import { useLayoutEffect, useRef, useState } from 'react';
import type { PhoneSession } from '@ledge/protocol';
import { copy } from '../../copy';
import { alwaysLabel, alwaysScope, type CardMode } from '../../model/cards';
import { consequenceFor } from '../../model/consequence';
import { checkFreeAnswer, OTHER_MAX } from '../../model/freeAnswer';
import type { Outcome } from '../../model/requestOutcome';
import { ageLabel, headline, isFreeRow, type InboxItem } from '../../model/requests';
import { clock } from '../../clock';
import { href } from '../../router';
import type { MobileStore } from '../../state/store';
import { Icon } from '../../ui/icons';
import { Card } from '../../ui/kit/Box';
import { kitButtonClass, RequestCode } from '../../ui/kit/Controls';
import { useKeptFocus } from '../../ui/remount';
import { Dot, Pill, RuntimeTag } from '../../ui/kit/marks';
import { isApple } from '../device';
import { useDeviceCheck, type CheckProblem } from './check';
import { Leaving, Receipt } from './Receipt';
import { useShortcuts } from '../../ui/keys';
import { useWideSide } from '../../ui/layout';

/** What was tapped last on this card: the button that turns while it goes, and what « Réessayer » sends again. */
type Sent = { kind: 'decide'; decision: 'accept' | 'deny' | 'always' } | { kind: 'reply'; text: string; label: string };

/** Longer than this, or on more lines, a command or a question is clamped to three lines with « Tout lire » (§11). */
const LONG = 150;
/** How an agent marks the option it would pick, at the end of its label. */
const ADVISED = /\s*\((?:recommended|recommandée?)\)\s*$/i;
const isLong = (t: string) => t.length > LONG || t.split('\n').length > 3;

export const Spin = () => <svg className="size-4 flex-none motion-safe:animate-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-6.22-8.56" /></svg>;

const ReadAll = ({ href: to }: { href: string }) => <a href={to} className="tap -mt-1 self-start text-small font-medium underline-offset-2 hover:underline">{copy.cards.readAll}</a>;

/** What is asked, at most three lines of it; « Tout lire » only when some of it is out of sight, which the screen's width decides. */
function AskText({ href: to, text, long, className }: { href: string; text: string; long: boolean; className: string }) {
  const box = useRef<HTMLAnchorElement>(null);
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setCut(el.scrollHeight > el.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text, long]);
  return (
    <>
      <a ref={box} href={to} className={`block [overflow-wrap:anywhere] ${className} ${long ? 'line-clamp-3' : ''}`}>{text}</a>
      {long && cut && <ReadAll href={to} />}
    </>
  );
}

/** The free answer begun under each session's request, of the last request only. */
interface Typed { key: string; open: boolean; text: string }
const begun = new WeakMap<MobileStore, Map<string, Typed>>();
function typedUnder(store: MobileStore, item: InboxItem): Typed {
  let of = begun.get(store);
  if (!of) begun.set(store, of = new Map());
  let it = of.get(item.sessionId);
  if (it?.key !== item.key) of.set(item.sessionId, it = { key: item.key, open: false, text: '' });
  return it;
}

export interface SessionCardProps {
  store: MobileStore;
  item: InboxItem;
  session: PhoneSession | undefined;
  mode: CardMode;
  outcome: Outcome;
  /** The PC's state now: offline, the card is read, nothing is sent. */
  fresh: boolean;
  /** Gone from the PC's list: only its receipt can show. */
  ghost: boolean;
  /** The request was replaced while on screen (same session, other content): read again before deciding (§6). */
  changed: boolean;
  onReread: () => void;
  /** This device can sign the PC's challenge (a passkey here, and the PC asks it); `enroll`: it could, once protected. */
  canConfirm: boolean;
  enroll: boolean;
  /** The receipt left (5 s), or there is nothing to show. */
  onGone: () => void;
  onCheck?: (() => void) | undefined;
  /** The one opened beside the list (a wide screen). */
  selected?: boolean;
  /** At the foot of its session's thread (m2-sessions.html §3): the head says what is asked, not who asks. */
  inThread?: boolean;
  /** A wide screen's thread (m2-sessions.html §10): Y allows, N refuses, and the head says so in the age's place. */
  keys?: boolean;
}

/**
 * A session's request as a card (m1-a-toi.html §1, §3 to §6, §11): who asks and where, what is asked, the answers
 * that decide it here, then, once decided, a one-line receipt in its place. A tap on its head or its text opens it in full.
 */
export function SessionCard(p: SessionCardProps) {
  const { store, item, mode, outcome, fresh, ghost, changed, canConfirm, enroll, onGone, selected = false, inThread = false, keys = false } = p;
  const [sent, setSent] = useState<Sent | null>(null);
  const [refused, setRefused] = useState(false);
  // What is typed under this request outlives its card, built anew when the layout changes.
  const typed = typedUnder(store, item);
  const [otherOpen, setOtherOpen] = useState(typed.open || (mode.kind === 'question' && mode.options.length === 0 && mode.other));
  const [draft, setDraft] = useState(typed.text);
  typed.open = otherOpen; typed.text = draft;
  const freeField = useRef<HTMLInputElement>(null);
  useKeptFocus(freeField, `free ${item.sessionId} ${item.key} ${otherOpen}`);
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState<CheckProblem | null>(null);
  const check = useDeviceCheck(store);
  // In a tablet's thread on its side the three answers share one line (m2-sessions.html §10); on a phone, and upright (t-tablette.html
  // §2, Q92), « Toujours » goes under them (§3).
  const side = useWideSide();
  const oneRow = inThread && side;
  const R = copy.cards.receipt;
  const bot = item.botName;
  const kindWord = copy.cards.pill[item.kind];
  const open = href({ name: 'request', sessionId: item.sessionId, key: item.key });
  // Y / N, while the card shows its two buttons enabled (set below, once the card knows it).
  const shortcut = useRef<((key: string) => boolean) | null>(null);
  const keyed = keys && mode.kind === 'permission';
  useShortcuts(keyed, k => shortcut.current?.(k) ?? false);
  // A receipt in the card's place takes no key.
  shortcut.current = null;

  // ── What it became ──
  if (outcome.kind === 'applied') {
    const thread = { label: R.thread, href: href({ name: 'thread', sessionId: item.sessionId }) };
    const r = outcome.answer !== undefined
      ? <Receipt tone="ok" title={R.answered(outcome.answer.length > 40 ? `${outcome.answer.slice(0, 40)}…` : outcome.answer, bot)} />
      : outcome.decision === 'deny'
        ? <Receipt tone="denied" title={R.denied(bot)} body={R.deniedBody} action={thread} />
        : <Receipt tone="ok" title={R.allowed(bot)} body={R.allowedBody} action={thread} />;
    typed.open = false; typed.text = '';
    return <Leaving onGone={onGone}>{r}</Leaving>;
  }
  if (outcome.kind === 'uncertain') {
    return <Receipt tone="warn" title={copy.decide.uncertain} body={R.uncertainBody} {...(p.onCheck ? { action: { label: R.check, onClick: p.onCheck } } : {})} />;
  }
  if (outcome.kind === 'handledElsewhere' || (ghost && outcome.kind === 'idle')) {
    // Offline, nothing is said handled: the last known state only lost it.
    if (!fresh) { onGoneSoon(onGone); return null; }
    const last = p.session?.lastAnswer;
    const recorded = last && last.key === item.key;
    const where = !recorded ? null : last.by.kind === 'pc' ? copy.thread.event.fromPc : last.by.id === store.getState().device?.id ? copy.thread.event.fromHere : copy.thread.event.fromDevice(last.by.name);
    const typed = draft.trim() !== '';
    const body = !recorded ? R.gone(bot, typed) : last.decision ? R.decidedAt(bot, last.decision, clock(last.at)) : R.answeredAt(bot, clock(last.at), typed);
    return <Leaving onGone={onGone}><Receipt tone="gone" title={where ? copy.gone.titleOn(where) : copy.gone.titleElsewhere} body={body} /></Leaving>;
  }
  // ── The card ──
  const sending = outcome.kind === 'sending';
  const live = fresh && !changed && !sending && !checking;
  // The request this card shows, named in every answer: a newer one that took its place on the PC is never decided by this tap.
  const expect = { key: item.key, kind: item.kind, text: item.text };
  const send = (s: Sent) => {
    // « Toujours » and a high-impact accept never go without the device's check, sent again neither.
    if (s.kind === 'decide' && (s.decision === 'always' || (s.decision === 'accept' && mode.kind === 'high'))) { void confirm(s.decision); return; }
    setSent(s); setProblem(null);
    const op = s.kind === 'decide' ? store.decide(item.sessionId, s.decision, { expect }) : store.reply(item.sessionId, s.text, { expect });
    setRefused(op === null);
  };
  const confirm = async (decision: 'accept' | 'always') => {
    if (!fresh || changed || sending || checking) return;
    setSent({ kind: 'decide', decision });
    setChecking(true); setProblem(null);
    const signed = await check({ purpose: 'decide', id: item.sessionId, expect });
    setChecking(false);
    if (typeof signed === 'string') { setProblem(signed); return; }
    // The gesture took a while: only the request it was signed for may be decided with it.
    if (store.getState().sessions.get(item.sessionId)?.pending?.key !== item.key) return;
    setRefused(store.decide(item.sessionId, decision, { assertion: signed, expect }) === null);
  };
  const problemText = problem === 'cancelled' ? copy.confirm.cancelled : problem === 'prepareFailed' ? copy.confirm.prepareFailed : problem === 'failed' ? copy.confirm.failed : null;
  // Once `send` and `confirm` are there: « Réessayer » calls them.
  const failed = refused || outcome.kind === 'failed' || (outcome.kind === 'rejected' && !['not_taken', 'stale', 'confirm_required', 'assertion_expired', 'assertion_invalid', 'free_text', 'invalid', 'untypable', 'read_only', 'no_prompt', 'nothing_to_decide'].includes(outcome.reason));
  if (failed && !ghost) {
    const again = sent;
    return <Receipt tone="fail" title={copy.decide.failed} body={problemText ?? R.what(bot, kindWord)}
      action={again && fresh ? { label: R.retry, onClick: () => { setRefused(false); send(again); } } : { label: copy.cards.examine, href: open }} />;
  }
  if (ghost) { onGoneSoon(onGone); return null; }

  shortcut.current = keyed && live ? k => {
    const key = k.toLowerCase();
    if (key === 'y') { send({ kind: 'decide', decision: 'accept' }); return true; }
    if (key === 'n') { send({ kind: 'decide', decision: 'deny' }); return true; }
    return false;
  } : null;
  const turning = (s: Sent) => sending && sent !== null && JSON.stringify(sent) === JSON.stringify(s);
  const free = checkFreeAnswer(draft);
  const sendFree = () => { if (live && free.problem === null) send({ kind: 'reply', text: free.text, label: free.text }); };

  const rejectedWhy = outcome.kind === 'rejected'
    ? outcome.reason === 'not_taken' ? copy.decide.notTaken
      : outcome.reason === 'free_text' ? copy.decide.otherUnsupported
        : outcome.reason === 'invalid' ? (item.kind === 'question' ? copy.decide.otherInvalid : copy.decide.failed)
          : outcome.reason === 'untypable' ? copy.question.untypable
            : outcome.reason === 'read_only' ? copy.decide.readOnly
              : outcome.reason === 'no_prompt' || outcome.reason === 'nothing_to_decide' ? copy.decide.noPrompt
                : outcome.reason === 'assertion_expired' ? copy.confirm.expired
                  : outcome.reason === 'assertion_invalid' ? copy.confirm.failed
                    : null
    : null;
  const high = mode.kind === 'high';
  const consequence = high ? consequenceFor(item) : null;
  const text = item.kind === 'permission' ? (item.body ?? item.text) : headline(item);
  const where = [item.repo, item.branch].filter(Boolean).join(' · ');
  const btn = (variant: 'primary' | 'outline' = 'outline', extra = '') => kitButtonClass({ variant, className: `min-w-0 ${inThread ? 'h-auto min-h-12 rounded-[13px] py-2 whitespace-normal' : ''} ${extra}` });

  const head = inThread ? (
    <a href={open} className="-m-1 flex min-w-0 items-center gap-[7px] rounded-md p-1 active:bg-raised">
      <Dot state={item.kind === 'question' ? 'ask' : item.kind === 'permission' ? 'perm' : 'work'} />
      <b className="ask-kind min-w-0 font-semibold">{item.kind === 'permission' ? copy.cards.line.permission : kindWord}</b>
      <span className="flex-1" />
      <span className="font-mono text-small whitespace-nowrap text-muted">{keyed ? copy.cards.keys : ageLabel(item.since, Date.now())}</span>
      {high && <Pill tone="risk">{copy.risk.badge}</Pill>}
    </a>
  ) : (
    <a href={open} className="-m-1 flex min-w-0 items-center gap-[7px] rounded-md p-1 active:bg-raised">
      <RuntimeTag tool={item.tool} />
      <b className="font-semibold whitespace-nowrap">{bot}</b>
      {where && <span className="min-w-0 truncate text-small text-muted">{where}</span>}
      <span className="flex-1" />
      <span className="font-mono text-small whitespace-nowrap text-muted">{ageLabel(item.since, Date.now())}</span>
      {high ? <Pill tone="risk">{copy.risk.badge}</Pill> : <Pill tone={item.kind === 'question' ? 'ask' : item.kind === 'permission' ? 'perm' : 'plain'}>{kindWord}</Pill>}
    </a>
  );
  const long = isLong(text);
  const body = item.kind === 'permission'
    ? <a href={open} className="block"><RequestCode>{long ? text.split('\n').slice(0, 3).join('\n').slice(0, LONG) + '…' : text}</RequestCode></a>
    : <AskText href={open} text={text} long={long} className={`${inThread ? 'ask-text' : 'text-body'} ${item.kind === 'question' ? '' : 'font-semibold'}`} />;

  const hint = (t: string, err = false) => <p className={`text-small [overflow-wrap:anywhere] ${err ? 'text-destructive' : 'text-muted'}`} role={err ? 'alert' : undefined}>{t}</p>;

  const protect = enroll && <a href={href({ name: 'connection', section: 'link' })} className="self-start text-small font-medium underline underline-offset-2">{copy.enroll.link}</a>;
  // « Toujours » gives rights beyond this request: the device's check whatever its risk, as a high-impact accept.
  const always = mode.kind === 'permission' && mode.always;
  const turningAlways = (checking && sent?.kind === 'decide' && sent.decision === 'always') || turning({ kind: 'decide', decision: 'always' });
  const alwaysButton = (className: string) => always && (
    <button type="button" disabled={!live || !canConfirm} onClick={() => { void confirm('always'); }} className={className}>{turningAlways ? <Spin /> : <Icon name="face" className="size-[18px]" />}{alwaysLabel(alwaysScope(item))}</button>
  );
  const alwaysCheck = always && (canConfirm ? hint(checking ? copy.confirm.askingNote : copy.confirm.note) : <>{hint(copy.confirm.refused.confirm_required ?? '')}{protect}</>);

  const controls = (() => {
    switch (mode.kind) {
      case 'examine':
        return <a href={open} className={kitButtonClass({ size: 'sm', className: 'self-start' })}>{copy.cards.examine}<Icon name="chevron" className="size-4" /></a>;
      case 'readOnly':
        return hint(copy.decide.readOnly);
      case 'answerOnPc':
        return hint(copy.decide.answerOnPc);
      case 'permission':
        return oneRow ? (
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={!live} onClick={() => send({ kind: 'decide', decision: 'accept' })} className={btn('primary', 'min-w-[140px]')}>{turning({ kind: 'decide', decision: 'accept' }) && <Spin />}{copy.cards.allow}</button>
            <button type="button" disabled={!live} onClick={() => send({ kind: 'decide', decision: 'deny' })} className={btn('outline', 'min-w-[120px]')}>{turning({ kind: 'decide', decision: 'deny' }) && <Spin />}{copy.cards.deny}</button>
            {alwaysButton(kitButtonClass({ variant: 'ghost' }))}
            {alwaysCheck && <div className="flex basis-full flex-col gap-1.5">{alwaysCheck}</div>}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" disabled={!live} onClick={() => send({ kind: 'decide', decision: 'accept' })} className={btn('primary')}>{turning({ kind: 'decide', decision: 'accept' }) && <Spin />}{copy.cards.allow}</button>
              <button type="button" disabled={!live} onClick={() => send({ kind: 'decide', decision: 'deny' })} className={btn()}>{turning({ kind: 'decide', decision: 'deny' }) && <Spin />}{copy.cards.deny}</button>
            </div>
            {alwaysButton(kitButtonClass({ variant: 'ghost', className: '-mt-1 self-stretch' }))}
            {alwaysCheck}
          </>
        );
      case 'high':
        return canConfirm ? (
          <>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" disabled={!live} onClick={() => { void confirm('accept'); }} className={btn('primary')}>
                {checking || turning({ kind: 'decide', decision: 'accept' }) ? <Spin /> : <Icon name="face" className="size-[18px]" />}
                <span className="truncate">{checking ? copy.confirm.checking : isApple() ? copy.confirm.goApple : copy.confirm.go}</span>
              </button>
              <button type="button" disabled={!live} onClick={() => send({ kind: 'decide', decision: 'deny' })} className={btn()}>{turning({ kind: 'decide', decision: 'deny' }) && <Spin />}{copy.cards.deny}</button>
            </div>
            {checking && hint(copy.confirm.askingNote)}
          </>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" disabled className={btn()}>{copy.decide.onPc}</button>
              <button type="button" disabled={!live} onClick={() => send({ kind: 'decide', decision: 'deny' })} className={btn()}>{turning({ kind: 'decide', decision: 'deny' }) && <Spin />}{copy.cards.deny}</button>
            </div>
            {hint(copy.decide.onPcHint)}
            {protect}
          </>
        );
      case 'question': {
        const fieldId = `free-${item.sessionId}`;
        const showProblem = free.problem !== null && free.problem !== 'empty';
        return (
          <>
            {mode.options.length > 0 && inThread && (
              <div className="opts">
                {mode.options.map((o, i) => {
                  if (isFreeRow(o)) return null;
                  const s: Sent = { kind: 'reply', text: String(i + 1), label: o };
                  const label = o.replace(ADVISED, '');
                  return (
                    <button key={`${i}:${o}`} type="button" disabled={!live} onClick={() => send(s)} className="opt">
                      <span className="opt-n" aria-hidden="true">{turning(s) ? <Spin /> : i + 1}</span>
                      <span className="opt-words"><b>{label}</b>{item.optionDetails?.[i] && <small>{item.optionDetails[i]}</small>}</span>
                      {label !== o && <span className="opt-tag">{copy.chat.advised}</span>}
                    </button>
                  );
                })}
              </div>
            )}
            {mode.options.length > 0 && !inThread && (
              <div className="flex flex-wrap gap-2">
                {mode.options.map((o, i) => {
                  if (isFreeRow(o)) return null;
                  const s: Sent = { kind: 'reply', text: String(i + 1), label: o };
                  return <button key={`${i}:${o}`} type="button" disabled={!live} onClick={() => send(s)} className={kitButtonClass({ className: 'h-auto min-h-11 max-w-full py-2 text-left whitespace-normal [overflow-wrap:anywhere]' })}>{turning(s) && <Spin />}{o}</button>;
                })}
              </div>
            )}
            {mode.other && !otherOpen && mode.options.length > 0 && (
              <button type="button" disabled={!live} onClick={() => setOtherOpen(true)} className="tap self-start text-small font-medium text-muted underline-offset-2 hover:underline disabled:opacity-45">{copy.cards.other}</button>
            )}
            {mode.other && otherOpen && (
              <div className="flex flex-col gap-1.5">
                <div className={`flex items-center gap-2 rounded-card border bg-surface pr-[5px] pl-3 focus-within:border-ring ${showProblem ? 'border-destructive' : 'border-input'}`}>
                  <label htmlFor={fieldId} className="sr-only">{copy.question.fieldLabel(bot)}</label>
                  <input
                    id={fieldId} ref={freeField} value={draft} onChange={e => setDraft(e.target.value)} placeholder={copy.question.placeholder} autoComplete="off" enterKeyHint="send"
                    aria-invalid={showProblem} disabled={!fresh || changed}
                    onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); sendFree(); } }}
                    className="h-11 min-w-0 flex-1 bg-transparent text-base text-fg outline-none placeholder:text-muted"
                  />
                  <button type="button" aria-label={copy.decide.send} title={copy.decide.send} disabled={!live || free.problem !== null} onClick={sendFree} className="tap grid size-9 flex-none place-items-center rounded-lg bg-primary text-primary-fg disabled:opacity-40">
                    {sent?.kind === 'reply' && sending && sent.text === free.text ? <Spin /> : <Icon name="send" className="size-[18px]" />}
                  </button>
                </div>
                {showProblem
                  ? hint(free.problem === 'long' ? copy.question.long(OTHER_MAX) : free.problem === 'digit' ? copy.question.digit : copy.question.untypable, true)
                  : hint(copy.cards.sendHint(bot))}
              </div>
            )}
            {!mode.other && mode.options.length > 0 && hint(copy.decide.otherUnsupported)}
          </>
        );
      }
    }
  })();

  const kindName = high ? copy.cards.kindName.permission : copy.cards.kindName[item.kind];
  return (
    <Card tone={item.kind === 'question' ? 'ask' : item.kind === 'permission' ? 'perm' : 'plain'} selected={selected} label={copy.cards.region(kindName, bot, item.repo)}>
      {head}
      {rejectedWhy && hint(rejectedWhy, true)}
      {changed && (
        <div role="status" className="flex items-start gap-2 rounded-md border border-attention/45 px-2.5 py-2 text-small">
          <Icon name="alert" className="mt-px size-4 text-attention" />{copy.decide.changed}
        </div>
      )}
      {body}
      {long && item.kind === 'permission' && <ReadAll href={open} />}
      {consequence && (
        <div className="flex items-start gap-2 rounded-md bg-destructive/10 px-2.5 py-2 text-small">
          <Icon name="alert" className="mt-px size-4 text-destructive" />
          <div className="flex flex-col"><b className="font-semibold">{consequence.title}</b><span className="text-muted">{consequence.body}</span></div>
        </div>
      )}
      {changed && <button type="button" onClick={p.onReread} className={kitButtonClass()}>{copy.decide.reread}</button>}
      {problemText && hint(problemText, true)}
      {controls}
      {sending && hint(copy.decide.sending)}
    </Card>
  );
}

/** A card with nothing to show lets its place go after this render. */
function onGoneSoon(onGone: () => void) { queueMicrotask(onGone); }
