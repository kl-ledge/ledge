import { CONTEXT_NEAR, type PhoneSession } from '@ledge/protocol';
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { parseReply } from '@ledge/ui/reply/parse';
import { copy } from '../copy';
import { projectName } from '../model/sessions';
import { headline } from '../model/requests';
import { composerState, messagesOf, shellCommand, TAKEN_WINDOW, threadItems, type ThreadItem } from '../model/thread';
import { cardMode } from '../model/cards';
import { outcomeFor } from '../model/requestOutcome';
import type { InboxItem } from '../model/requests';
import { useMockups, useSessionMockups } from '../mockups/context';
import { useHeadRoom } from '../chat/headRoom';
import { MockupsButton, SessionMockupCards } from '../mockups/Tiles';
import { MeText } from '../ui/PastedText';
import { askedInWords, waitsForYou } from '../agents/standing';
import { Actions, Live } from '../chat/Actions';
import { ChatHead } from '../chat/ChatHead';
import { factsOf } from '../chat/facts';
import { useThreadScroll } from '../chat/useThreadScroll';
import { ChatCardView, CommandChip, MessageBubble } from '../chat/Cards';
import { SessionCard } from './cards/SessionCard';
import { usePlatform } from './device';
import { modelOff, SessionMore } from './SessionMore';
import { href, type Route } from '../router';
import { loadDraft, onDraft, markCleared, saveDraft, takeFocus, wasCleared } from '../state/drafts';
import { isLive, lostForGood } from '../state/operations';
import { useMobile, type MobileStore } from '../state/store';
import { useNow } from '../useNow';
import { footLimit, indicators, tokenCount } from '../model/usage';
import { useWide } from '../ui/layout';
import { physicalKeyboard } from '../ui/MessageField';
import { windowLabel } from '../ui/Limits';
import { BackLink, LinkStatus, linkView } from '../ui/Header';
import { Notice } from '../ui/Notice';
import { TaskFoot, askedBy, type Sent } from './TaskFoot';
import { ReplyView } from '../ui/ReplyView';
import { RigItem } from '../ui/RigThread';
import { TaskCard } from '../ui/TaskCard';
import { PhoneThumbs } from '../ui/PhoneThumbs';
import { useAttachments } from '../ui/useAttachments';
import { startedHere } from './launchStarted';
import { Reply, replyFailure, replyProblem } from './Reply';
import { AdoptFoot, AdoptToast, adoptShown } from './SessionAdopt';
import { ChangeSheet, SessionModelNote, available as modelSwitchable } from './SessionModel';
import { EndErrorNotice, EndFooter, EndSheet } from './SessionClose';
import { closeHeld, endingOf, lastEndOp, resumeHeld } from '../model/sessionEnd';
import { buttonClass, iconButtonClass } from '../ui/Button';
import { Icon } from '../ui/icons';
import { ShellCard } from '../ui/ShellCard';

function AgentReply({ text }: { text: string }) {
  const doc = useMemo(() => parseReply(text), [text]);
  return <ReplyView doc={doc} />;
}

const Cut = ({ align }: { align: 'start' | 'end' }) => <div className={`text-meta text-muted ${align === 'end' ? 'text-right' : ''}`}>{copy.thread.cut}</div>;

/** The request waiting, as its card at the thread's foot (§3, Q19): decided here, « Toujours » where the agent offers it. */
function ThreadRequest({ store, item, onReconnect, keys }: { store: MobileStore; item: InboxItem; onReconnect?: (() => void) | undefined; keys: boolean }) {
  const state = useMobile(store);
  const platform = usePlatform();
  const session = state.sessions.get(item.sessionId);
  return (
    <SessionCard
      store={store} item={item} session={session} inThread keys={keys}
      mode={cardMode(item, state.capabilities?.[item.tool], session?.readOnly === true)}
      outcome={outcomeFor(item, [...state.sessions.values()], state.ops)} fresh={state.fresh} ghost={false}
      changed={false} onReread={() => {}} canConfirm={state.device?.confirm === true && platform} enroll={platform && state.device?.confirm !== true}
      onGone={() => {}} onCheck={onReconnect}
    />
  );
}

/** `inPanel`: in the Atelier's panel, a request opens there, to be decided without leaving the Atelier. */
function Bubble({ item, store, storage, inPanel = false, onReconnect, keys = false, of, sessions }: { item: ThreadItem; /** The session whose thread this is. */ of: PhoneSession; sessions: ReadonlyMap<string, PhoneSession>; store: MobileStore; storage?: Storage | undefined; inPanel?: boolean; onReconnect?: (() => void) | undefined; /** A wide screen: Y / N decide the request at the foot. */ keys?: boolean }) {
  switch (item.kind) {
    case 'tools': return <Actions tools={item.tools} />;
    case 'time': return <div className="text-center font-mono text-meta text-muted">{item.label}</div>;
    case 'rig-message': case 'rig-task': case 'rig-notice': case 'rig-fold': case 'rig-unreadable': case 'rig-raw': return <RigItem e={item} storage={storage} store={store} />;
    case 'me': {
      // The PC's prompt carries refs; this phone's own instruction knows the ones it stored.
      const refs = item.images ?? (item.attachments ?? []).flatMap(id => store.knownImage(id) ?? []);
      return (
      <div className="flex flex-col items-end gap-1">
        {item.text && (item.command ? <CommandChip text={item.text.trim()} /> : <MeText text={item.text} />)}
        <PhoneThumbs store={store} refs={refs} align="end" />
        {item.cut && <Cut align="end" />}
        {item.delivery && (
          <div role={item.delivery === 'sending' ? 'status' : undefined} className={`text-meta ${item.delivery === 'uncertain' ? 'text-attention' : item.delivery === 'sending' ? 'text-muted' : 'text-ok'}`}>
            {item.delivery === 'sending' ? copy.thread.delivery.sending : item.delivery === 'uncertain' ? copy.thread.delivery.uncertain : item.fresh ? copy.thread.delivery.takenNow : copy.thread.delivery.taken}
          </div>
        )}
      </div>
      );
    }
    case 'agent': return (
      <div className="flex flex-col gap-1">
        <article aria-label={copy.thread.agentLabel} className="say">
          <AgentReply text={item.text} />
        </article>
        {item.cut && <Cut align="start" />}
      </div>
    );
    case 'card': return <ChatCardView card={item.card} at={item.at} cut={item.cut} of={of} store={store} />;
    case 'sent': return <MessageBubble face={{ from: of.name, to: copy.chat.to(item.to), text: item.text }} at={item.at} cut={item.cut} note={item.failed ? copy.chat.notDelivered : item.waits ? (item.waits.machine ? copy.chat.held(item.waits.machine) : copy.chat.sending) : undefined} noteTone={item.failed || item.waits?.machine ? 'attention' : 'muted'} sessions={sessions} />;
    case 'task': return <TaskCard task={item.task} cut={item.cut} />;
    case 'shell': return <ShellCard item={item} />;
    case 'capture': {
      const first = item.images[0];
      return (
        <div className="flex flex-col items-start gap-1">
          {item.label && <div className="text-meta text-muted"><span aria-hidden>✓</span> <span>{item.label}</span>{first && <> <span className="font-mono">{first.width}×{first.height}</span></>}</div>}
          <PhoneThumbs store={store} refs={item.images} align="start" />
        </div>
      );
    }
    case 'event': return <div className="text-center text-meta text-muted">{item.label}</div>;
    case 'awaiting': return !inPanel ? <ThreadRequest store={store} item={item.item} onReconnect={onReconnect} keys={keys} /> : (
      <Notice title={inPanel ? copy.atelier.awaiting : copy.thread.awaiting} tone={item.item.kind === 'question' ? 'warning' : 'approval'}>
        <p className="[overflow-wrap:anywhere]">{headline(item.item)}</p>
        <a href={href(inPanel ? { name: 'atelier', sessionId: item.item.sessionId, requestKey: item.item.key } : { name: 'request', sessionId: item.item.sessionId, key: item.item.key })} className={buttonClass({ block: true, className: 'mt-3' })}>
          {copy.thread.examine}
          <Icon name="arrowRight" />
        </a>
      </Notice>
    );
  }
}

/**
 * One agent's thread: what was said and decided, and a way to give an instruction while the agent is free.
 * Open, the session is watched (the PC pushes its new items) and marked read up to the last item shown.
 */
/** A thread opened in the Atelier's panel (docs/mockups/ledge-ipad-atelier.html, choice A): no « Retour », but « Plein écran » and ×. */
export interface ThreadPanel {
  onClose(): void;
  /** The screen the panel showed before this thread (a mission): « Retour » leads there. */ back?: Route;
  /** A request is decided in the thread, as on its own screen, not on the Atelier's. */ inline?: boolean;
}

/** The panel's own buttons: « Plein écran » leads to the thread's screen, × closes the panel. */
function PanelButtons({ sessionId, panel, full = true }: { sessionId: string; panel: ThreadPanel; /** False: « Plein écran » is in « Plus d'actions ». */ full?: boolean }) {
  return (
    <>
      {full && <a data-spare="0" href={href({ name: 'thread', sessionId })} aria-label={copy.atelier.fullScreen} title={copy.atelier.fullScreen} className={iconButtonClass({ variant: 'outline' })}><Icon name="external" /></a>}
      <button type="button" onClick={panel.onClose} aria-label={copy.atelier.closePanel} title={copy.atelier.closeTitle} className={iconButtonClass({})}><Icon name="close" /></button>
    </>
  );
}

export function Thread({ store, sessionId, storage, onReconnect, panel }: { store: MobileStore; sessionId: string; storage?: Storage; onReconnect?: () => void; panel?: ThreadPanel }) {
  const state = useMobile(store);
  const now = useNow();
  const wide = useWide();
  const session = state.sessions.get(sessionId);
  const thread = state.threads.get(sessionId);
  const { fresh, ops } = state;
  const [draft, setDraft] = useState(() => loadDraft(sessionId, storage));
  useEffect(() => onDraft((id, t) => { if (id === sessionId) setDraft(t); }), [sessionId]);
  // « Répondre » on an OpenRig message brought the person here: the composer takes the focus, after its prefix.
  const [focusOnOpen] = useState(() => takeFocus(sessionId));
  const [refused, setRefused] = useState(false);
  // What this session put to Ledge and still waits on the person (#40 D2): it takes the composer's place, one at a time.
  const asked = state.daemon?.taskAnswer ? askedBy(state.tasks.values(), sessionId) : [];
  const [answered, setAnswered] = useState<Sent | null>(null);
  // Chips are not persisted: only the draft text is.
  const images = useAttachments(store);
  // What a send took out of the field, by op id: it comes back if the PC does not take the reply.
  const takenAtSend = useRef(new Map<string, ReturnType<typeof images.clear>>());
  useEffect(() => {
    for (const [op, taken] of takenAtSend.current) {
      const phase = ops[op]?.phase;
      if (phase === 'applied') takenAtSend.current.delete(op);
      else if (phase === 'rejected' || phase === 'failed' || phase === 'uncertain') { takenAtSend.current.delete(op); images.putBack(taken); }
    }
  });
  const changeDraft = (t: string) => { setDraft(t); saveDraft(sessionId, t, storage); setRefused(false); };
  // The close or resume sheet; once it sent its operation, the footer that follows it takes the focus.
  const [sheet, setSheet] = useState<'close' | 'resume' | null>(null);
  // « Plus d'actions » (§5), and « Modèle et effort » opened from it or from the foot.
  const [more, setMore] = useState(false);
  const [model, setModel] = useState(false);
  const [sent, setSent] = useState(false);
  // The close or resume whose error was put away: by the next gesture, or by the session changing state.
  const [cleared, setCleared] = useState<string | null>(null);
  const endOp = lastEndOp(sessionId, ops)?.op ?? null;
  const stateNow = useRef(session?.state);
  useEffect(() => {
    if (stateNow.current !== session?.state && stateNow.current !== undefined) setCleared(endOp);
    stateNow.current = session?.state;
  }, [session?.state, endOp]);

  // The thread is asked once on open; the store asks it again after every reconnection.
  useEffect(() => {
    store.openThread(sessionId);
    return () => store.watch(null);
  }, [store, sessionId]);
  // The PC forgets what a phone watched when the link drops: watched again once the state is fresh.
  useEffect(() => { if (fresh) store.watch(sessionId); }, [store, sessionId, fresh]);

  // The thread's last item, once the PC sent it: it clears the unread mark.
  const latest = thread?.status === 'ready' ? thread.items.at(-1)?.at : undefined;
  useEffect(() => { if (latest) store.read(sessionId, latest); }, [store, sessionId, latest]);

  const last = messagesOf(sessionId, ops).at(-1);
  // The draft goes only when the terminal took it, and only once.
  useEffect(() => {
    if (last?.phase !== 'applied' || wasCleared(last.op, storage)) return;
    markCleared(last.op, storage);
    if (draft.trim() === last.message.text) changeDraft('');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [last?.phase, last?.op]);

  // Once the agent shows it is busy after an instruction, that instruction no longer holds the composer shut.
  const [reacted, setReacted] = useState('');
  const sessionState = session?.state;
  useEffect(() => { if (last?.phase === 'applied' && sessionState && sessionState !== 'idle') setReacted(last.op); }, [sessionState, last?.phase, last?.op]);

  const gone = thread?.status === 'gone';
  const items = session && !gone ? threadItems(thread?.items ?? [], session, ops, now, thread?.cut ?? [], state.sessions, state.device?.id ?? null) : [];
  const live = !!session && fresh && session.state === 'working' && !session.pending;
  const mockups = useSessionMockups(session), desk = useMockups();
  // In a tablet's narrow panel, what does not fit beside the agent's state is in « Plus d'actions ».
  const head = useRef<HTMLElement>(null), spared = useHeadRoom(head, !!panel && wide, mockups.length > 0 ? 2 : 1);
  // The mockups it wrote show under its last words while it waits for an answer, above its question.
  const showAt = session && mockups.length > 0 && waitsForYou(session, asked[0]) ? items.filter(i => i.kind === 'agent').at(-1)?.key : undefined;
  const scroll = useThreadScroll({ sessionId, items, ready: thread?.status === 'ready', version: thread?.items, live, extra: showAt ? 'mockups' : '' });
  // Written from a mockup over the chat, a message shows here too.
  const lastOp = useRef(last?.op);
  useLayoutEffect(() => {
    if (last && last.op !== lastOp.current) scroll.toFoot();
    lastOp.current = last?.op;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [last?.op]);

  if (!session || gone) {
    const waiting = !gone && !fresh && state.syncedAt === null;
    return (
      <>
        <header className="flex-none border-b border-line pt-2 pb-3">
          <div className="flex items-center gap-2.5">
            {(!panel || panel.back) && <BackLink fallback={panel?.back ?? { name: 'sessions' }} label={panel ? copy.nav.back : copy.thread.back} />}
            <span className="min-w-0 flex-1 truncate">{copy.thread.title}</span>
            <LinkStatus link={linkView(state)} />
            {panel && <button type="button" onClick={panel.onClose} aria-label={copy.atelier.closePanel} title={copy.atelier.closeTitle} className={iconButtonClass({})}><Icon name="close" /></button>}
          </div>
        </header>
        <main className="min-h-0 flex-1 pt-7 text-body text-muted" role="status">{waiting ? copy.thread.loading : copy.thread.unknown}</main>
        {/* What it put to the person outlives it: it is answered here all the same. */}
        {(asked.length > 0 || answered !== null) && <TaskFoot store={store} asker={asked[0]?.giverName ?? copy.thread.title} tasks={asked} sent={answered} onSent={setAnswered} />}
      </>
    );
  }

  // One whose outcome will never come (the PC restarted since, or it is too old) keeps its notice, not the field.
  const lost = fresh && last !== undefined && lostForGood(last, state.daemon?.boot ?? null, now);
  const open = last !== undefined && isLive(last.phase) && !lost;
  const takenNow = last?.phase === 'applied' && reacted !== last.op && session.state === 'idle' && !session.pending && now - Date.parse(last.at) < TAKEN_WINDOW;
  const composer = composerState(session, fresh ? 'ready' : 'pc_offline', open || takenNow);
  const placeholder = composer.enabled && askedInWords(session) ? copy.chat.answerTo(session.name) : composer.placeholder;
  const failed = last && (last.phase === 'rejected' || last.phase === 'failed' || last.phase === 'uncertain')
    && (last.phase === 'uncertain' || draft.trim() === last.message.text) ? replyFailure(last) : null;
  const error = refused && !failed ? { title: copy.thread.composer.failTitle, body: copy.thread.composer.lost } : failed;
  // A dialog waits: images would not be taken with an answer.
  const dialog = !!session.pending || session.state === 'waiting_input' || session.state === 'waiting_permission';
  const send = () => {
    const text = draft.trim();
    // A shell command goes alone: the images attached before it stay in the field for the next instruction (design-ux, row 1ebb69ac).
    const command = draft.startsWith('!') && shellCommand(session.tool, text) !== null;
    const held = !command && ((!text && images.items.length === 0) || !images.ready || (images.items.length > 0 && dialog));
    if (held || !composer.enabled || replyProblem(draft)) return;
    setCleared(endOp);
    const ids = command ? [] : images.ids();
    const taken = command ? [] : images.clear();
    scroll.follow();
    const sent = store.reply(sessionId, text, ids.length ? { attachments: ids } : {});
    if (!sent && taken.length) images.putBack(taken);
    else if (sent && taken.length) takenAtSend.current.set(sent, taken);
    setRefused(!sent);
  };
  const ready = thread?.status === 'ready';
  const boot = state.daemon?.boot ?? null;
  const ending = endingOf(session, ops, now, { fresh, boot });
  // A close under way, or one whose outcome is unknown and that goes again by itself once the link is back: a second is refused.
  const shut = closeHeld(session, ops, boot, now);
  // What the PC can do from a phone, for a session Ledge launched: an older PC shows neither Close nor Resume.
  const closable = !!state.daemon?.sessionClose && !session.readOnly;
  // « Rattacher à Ledge » (docs/mockups/ledge-rattacher.html s10): its card takes the foot of a read-only session, and of one whose adoption failed.
  const adoptFoot = adoptShown(!!state.daemon?.adopt, session, state.adoptFailures[sessionId]);
  const endError = ending.kind === 'open' && ending.error && ending.error.op !== cleared ? ending.error : null;
  const openSheet = (mode: 'close' | 'resume') => { setCleared(endOp); setSent(false); setSheet(mode); };
  // An OMP seat launched by OpenRig has no thread Ledge reads: in the panel, its terminal instead (as on Desktop).
  const omp = !!panel && session.tool === 'omp';
  const threshold = state.device?.contextNear ?? CONTEXT_NEAR;
  const { context } = indicators(session, now, threshold);
  const startedIn = startedHere(sessionId, storage);

  return (
    <>
      <ChatHead
        ref={head} session={session} decision={asked[0]} now={now} fresh={fresh}
        back={panel?.back ? <BackLink fallback={panel.back} label={copy.nav.back} /> : panel ? <span className="w-2.5 tablet:hidden" /> : <BackLink fallback={{ name: 'sessions' }} label={copy.thread.back} />}
        actions={<>
          {spared < 2 && <MockupsButton session={session} items={mockups} />}
          {panel && <PanelButtons sessionId={sessionId} panel={panel} full={spared < 1} />}
          <button type="button" data-more="" aria-haspopup="dialog" aria-label={copy.sessions.moreOf(session.name)} title={copy.sessions.more} onClick={() => setMore(true)} className={iconButtonClass({ className: more ? 'bg-raised text-fg' : 'text-muted' })}>
            <Icon name="more" />
          </button>
        </>}
      />
      {omp ? (
        <main className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
          <h2 className="text-heading">{copy.atelier.ompNoThread}</h2>
          <p className="max-w-[320px] text-body text-muted">{copy.atelier.ompBody}</p>
          <a href={href({ name: 'terminal', sessionId })} className={buttonClass({ variant: 'primary' })}><Icon name="terminal" />{copy.atelier.ompTerminal}</a>
        </main>
      ) : <>
      <main ref={scroll.main} onScroll={scroll.onScroll} onClickCapture={scroll.onClick} onFocusCapture={scroll.onFocus} aria-label={copy.thread.log(session.name)} className="talk bleed">
        {thread?.more && <p className="text-center text-meta text-muted">{copy.thread.more}</p>}
        {/* A session this phone launched starts with where it sits (m2-sessions.html §9, design-ux Q77). */}
        {!thread?.more && startedIn !== null && <p className="flex items-center gap-2 text-meta text-muted before:h-px before:flex-1 before:bg-line before:content-[''] after:h-px after:flex-1 after:bg-line after:content-['']">{copy.launch.started(session.name, startedIn)}</p>}
        {!ready && items.length === 0 && <p className="text-center text-meta text-muted" role="status">{fresh ? copy.thread.loading : copy.thread.unavailable}</p>}
        {ready && items.length === 0 && <p className="text-center text-meta text-muted">{copy.thread.empty}</p>}
        {items.map(it => <Fragment key={it.key}><div data-item={it.key} className="talk-item"><Bubble item={it} store={store} storage={storage} inPanel={!!panel && !panel.inline} onReconnect={onReconnect} keys={wide && !panel} of={session} sessions={state.sessions} /></div>{it.key === showAt && <div data-item="mockups" className="talk-item"><SessionMockupCards session={session} items={mockups} /></div>}</Fragment>)}
        {live && <Live session={session} />}
      </main>
      {scroll.below && (
        <div className="relative h-0">
          <button type="button" onClick={scroll.toFoot} className="tap absolute bottom-3 left-1/2 inline-flex h-9 -translate-x-1/2 items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 text-small font-medium text-fg shadow-sm">
            <Icon name="down" className="size-4" />{copy.sessions.requestBelow}
          </button>
        </div>
      )}
      {context?.near && ending.kind === 'open' && <p role="status" className="flex-none pb-1.5 text-center text-meta text-attention">{copy.chat.full(context.pct)}</p>}
      {/* A decision still waits once the session ended: its foot stays, above « Session terminée » (design-ux, 19:43Z). */}
      {ending.kind !== 'open' && (asked.length > 0 || answered !== null) && <TaskFoot store={store} asker={session.name} tasks={asked} sent={answered} onSent={setAnswered} />}
      {adoptFoot
        ? <AdoptFoot store={store} session={session} onResume={() => openSheet('resume')} />
        : ending.kind === 'open' && (asked.length > 0 || answered !== null)
        ? <TaskFoot store={store} asker={session.name} tasks={asked} sent={answered} onSent={setAnswered} />
        : ending.kind === 'open'
        ? <Reply name={session.name} tool={session.tool} focusAtEnd={focusOnOpen} composer={wide && physicalKeyboard() ? { ...composer, placeholder: `${placeholder} · ${copy.sessions.keysHint}` } : { ...composer, placeholder }} draft={draft} onDraft={changeDraft} onSend={send} fresh={fresh} taken={takenNow} checking={last?.phase === 'uncertain' && fresh && !lost} error={error} onReconnect={onReconnect} images={images} dialog={dialog}
          {...(state.daemon?.commands && session.tool === 'claude' && !session.readOnly ? { slash: { tool: copy.tools[session.tool], listing: state.commands[sessionId], ask: () => store.requestCommands(sessionId) } } : {})}
          alert={endError && <EndErrorNotice error={endError} fresh={fresh} onRetry={() => openSheet('close')} onReconnect={onReconnect} />}
          note={<SessionModelNote store={store} session={session} />} />
        : <EndFooter key={ending.kind} ending={ending.kind === 'ended' && ending.error?.op === cleared ? { ...ending, error: null } : ending} name={session.name} canResume={closable} resumeHeld={resumeHeld(session, ops, boot, now)} readOnly={!!session.readOnly} fresh={fresh} focus={sent} onResume={() => openSheet('resume')} onReconnect={onReconnect} />}
      <AdoptToast store={store} />
      </>}
      {more && <SessionMore store={store} session={session} closable={closable && !omp} closing={shut} onClose={() => setMore(false)}
        who="" facts={factsOf(session, { now, threshold, usage: state.usage, usageAlert: state.usageAlert, fresh, projects: state.projects })}
        lead={[
          ...(spared > 0 ? [{ icon: 'external' as const, label: copy.atelier.fullScreen, onClick: () => { scroll.keep(); location.hash = href({ name: 'thread', sessionId }); } }] : []),
          ...(spared > 1 && desk ? [{ icon: 'mockup' as const, label: `${copy.mockups.title}, ${mockups.length}`, onClick: () => { setMore(false); desk.layers.open({ kind: 'library', sessionId }); } }] : []),
          ...(omp ? [] : [{ icon: 'terminal' as const, label: copy.thread.terminal(session.name), onClick: () => { scroll.keep(); location.hash = href({ name: 'terminal', sessionId }); } }])
        ]}
        onModel={() => { setMore(false); setModel(true); }} onCloseSession={() => { setMore(false); openSheet('close'); }} />}
      {model && modelSwitchable(state.daemon, session) && <ChangeSheet store={store} session={session} onClose={() => setModel(false)} />}
      {sheet && <EndSheet store={store} session={session} mode={sheet} onClose={() => setSheet(null)} onSent={() => { setSent(true); setSheet(null); }} onReconnect={onReconnect} />}
    </>
  );
}

/** « Fil · Terminal » in a session's head (§3): the two views of one session, each its own screen. */
export function ViewToggle({ sessionId, current, onLeave }: { sessionId: string; current: 'thread' | 'terminal'; /** Before going to the other view: it keeps this one's place. */ onLeave?: () => void }) {
  const V = copy.sessions.view;
  // 12 px on a phone (Q84 A): with « Thread », wider than « Fil », 14 left an ended session's English date 4 px short.
  const tab = 'grid h-11 place-items-center px-3 tablet:px-3.5 text-small font-medium text-muted aria-[current=page]:bg-raised aria-[current=page]:text-fg';
  return (
    <nav aria-label={V.label} className="flex flex-none overflow-hidden rounded-lg border border-input">
      <a href={href({ name: 'thread', sessionId })} onClick={current === 'thread' ? undefined : onLeave} aria-current={current === 'thread' ? 'page' : undefined} className={tab}>{V.thread}</a>
      <a href={href({ name: 'terminal', sessionId })} onClick={current === 'terminal' ? undefined : onLeave} aria-current={current === 'terminal' ? 'page' : undefined} className={tab}>{V.terminal}</a>
    </nav>
  );
}

/**
 * The session's foot (§3, §4): its model (a tap opens « Modèle et effort » when the phone can change it), its context in percent,
 * amber past « Contexte max », its branch, or its folder without Git. What is not known is not there.
 */
export function SessionFoot({ store, session, wide, threshold, onModel }: { store: MobileStore; session: PhoneSession; wide: boolean; threshold: number; onModel: () => void }) {
  const { daemon, fresh, usage, usageAlert, projects } = useMobile(store);
  const now = useNow();
  const i = indicators(session, now, threshold);
  const S = copy.sessions;
  const can = modelOff(daemon, session) === null;
  // A tablet on its side adds what the PC knows to the foot (Q27; upright, the phone's foot, Q92): the context in tokens, the project, the tool's limit on the right.
  const limit = wide ? footLimit(session.tool, usage, usageAlert, now, fresh) : null;
  return (
    <footer aria-label={S.foot(session.name)} className="bleed flex h-10 flex-none items-center gap-2.5 border-t border-line bg-sidebar px-3 text-small whitespace-nowrap text-muted">
      {i.model && (can
        ? <button type="button" disabled={!fresh} aria-haspopup="dialog" aria-label={copy.model.chip(i.model)} onClick={onModel} className="inline-flex h-8 items-center gap-1 text-fg disabled:opacity-60">{i.model}<Icon name="down" className="size-3.5" /></button>
        : <span className="text-fg">{i.model}</span>)}
      {i.context && (
        <span role="img" aria-label={S.contextLabel(i.context.pct)} className={`inline-flex items-center gap-1.5 ${i.context.near ? 'text-attention' : ''}`}>
          <span className="relative block h-1 w-8 overflow-hidden rounded-sm bg-raised"><span className="absolute inset-y-0 left-0 bg-current" style={{ width: `${i.context.pct}%` }} /></span>
          {i.context.pct} %
        </span>
      )}
      {wide && session.context && <span>· {tokenCount(session.context.used)} / {tokenCount(session.context.window)}</span>}
      {(i.model || i.context) && <span className="h-3 w-px flex-none bg-line" />}
      {session.branch
        ? <span className={`min-w-0 truncate font-mono text-meta ${wide ? '' : 'flex-1'}`}>{session.branch}</span>
        : <span aria-label={S.folder(session.project)} className={`inline-flex min-w-0 items-center gap-1 ${wide ? '' : 'flex-1'}`}><Icon name="folder" className="size-3.5" /><span className="truncate">{session.project}</span></span>}
      {wide && session.branch && <span className="min-w-0 truncate">{projectName(session, projects)}</span>}
      {wide && <span className="flex-1" />}
      {limit && (
        <span className="flex-none">
          {copy.limits.harnessShort[limit.harness] ?? limit.harness} {windowLabel(limit.window)}{' '}
          <b className={`font-semibold ${limit.tone === 'red' ? 'text-approval' : limit.tone === 'amber' ? 'text-attention' : 'text-fg'}`}>{limit.window.pct} %</b>
        </span>
      )}
    </footer>
  );
}
