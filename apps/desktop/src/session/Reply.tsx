import { useCallback, useEffect, useLayoutEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ClipboardEvent, type JSX, type KeyboardEvent, type MutableRefObject, type ReactNode } from 'react';
import { isBusy, type DaemonClient } from '@ledge/fleet';
import { ModeFailed } from './ModeChip';
import { useSlashCommands } from '@ledge/fleet/slashCommands';
import { completed, draftCommand, matchCommands, slashQuery } from '@ledge/ui/slash/match';
import { alwaysScope, asideQuestion, isArchived, NOTE_MAX, offers, offersAutoMode, type Helper, type Session } from '@ledge/protocol';
import { Button } from '@ledge/ui/ui/Button';
import { Icon, ICONS } from '@ledge/ui/ui/icons';
import { Kbd } from '@ledge/ui/ui/Kbd';
import type { Decisions } from '../fleet/decisions';
import { AttachmentChips } from '@ledge/ui/images';
import { useAttachments } from '../images/useAttachments';
import { useI18n } from '../i18n/lang';
import { machineOf, toolName } from '../nav/agents';
import type { ScreenKeyHandler } from '../nav/screenKeys';
import type { NavAction } from '../nav/state';
import { cls } from '../shell/cls';
import { SHELL_ICONS } from '../shell/icons';
import { SessionBot } from '../shell/SessionBot';
import { isNative } from '../term/mode';
import type { SessionMemory } from './memory';
import { SessionModel } from './SessionModel';
import { SlashMenu, slashOptionId } from './SlashMenu';
import { isFreeRow, PendingCard, sortOf, type PendingActions } from './PendingCard';
import { ListenRow, MicButton } from '../voice/MicButton';
import { DictationNotice } from '../voice/DictationNotice';
import { DictationTail } from '../voice/DictationTail';
import { useDictation } from '../voice/useDictation';
import { openMicPrivacy } from '../tauri/bridge';
import { askAside, useAsking, useTakesAsides } from './asides';
import type { Answering } from './useRequests';
import { AdoptNote, useAdoptNoteShown } from './AdoptNote';

export interface ReplyProps {
  /** The parent on a subagent's page. */
  session: Session; helper: Helper | null;
  /** Who asks: the agent, or the subagent the request comes from. */
  asker: string;
  /** « depuis 12 min » for the request. */
  since: string;
  decisions: Decisions; memory: SessionMemory; memoKey: string;
  notify(text: string): void; dispatch(a: NavAction): void;
  /** Arrived from the List's « Répondre »: the field takes the focus once. */
  focusOnArrival: boolean;
  /** The page's screen keys hand R, Y / N and 1…9 to this. */
  keys: MutableRefObject<ScreenKeyHandler | null>;
  /** The pinned plan's « Lire le plan ». */
  onReadPlan(): void;
  /** An MCP server's form or link: « Ouvrir le terminal » shows the session's Terminal view (none where it is stopped). */
  onTerminal?: () => void;
  /** For the model chip (#58 lot 2); left out, no chip. */
  client?: DaemonClient;
  /** The model chip in the field (default); an IDE tab says the model in its bottom bar instead. */
  modelChip?: boolean;
  /** In an IDE tab (mockup agentView() `.cbox`): the field alone in its box, the mockup's placeholder, no send button (Enter
   *  sends) and no hint row but for one that says why the field is shut or what Enter will not do. */
  ide?: boolean;
  /** In a popup, which Escape closes: the field lets Escape go to it (a list open here takes it first) and never stops the agent with it. */
  compact?: boolean;
  /** In an IDE tab: the session bar's content, drawn in the field's bottom row (#41) beside the voice and the round button. */
  bar?: ReactNode;
  /** Active subagents tray docked above the reply field (docs/mockups/ledge-subagents-dock.html, Variant A). */
  dock?: ReactNode;
  /** What the session put to the user (RequestCards), just above the field; null when there is nothing. */
  request?: ReactNode;
  /** The question the field answers: its text goes there as it is, never to the agent as a message. */
  answering?: Answering | null;
  /** Told whether the field is in use without a word in it (images, a dictation), its own alone to know: a question that comes then leaves it alone. */
  writing?: { current: boolean };
}

/** What an interrupt gave back, once a field took it: a session open in a tab and in a popup has two, and one draft. */
const takenBack = new WeakSet<object>();
/** The field that asked for the stop, by session: the images come back to it, as they are each field's own. */
const askedBack = new Map<string, object>();

/** The reply area under the thread (session.tsx `replyArea`): the active subagents dock, the pinned request, then the field, or a note saying why
 *  there is none (offline, read only, a subagent's page). The draft lives in the shell's memory, written at each keystroke. */
export function Reply({ session, helper, asker, since, decisions, memory, memoKey, notify, dispatch, focusOnArrival, keys, onReadPlan, onTerminal, client, modelChip = true, ide = false, compact = false, bar, dock, request, answering: wanted = null, writing }: ReplyProps): JSX.Element {
  const { t } = useI18n();
  const tp = t.session.pending;
  const tr = t.session.reply;
  const offline = session.offline === true;
  const readOnly = session.source === 'hook_only';
  // « Rattacher à Ledge »: a read-only session's note, which stays after a failed resume made it an ended Ledge session.
  const adoptNote = useAdoptNoteShown(session);
  // Offline, no request; on a subagent's page, only the one it asks (its parent's own is not its business).
  const p = offline ? undefined : session.pending;
  const pending = p && (helper ? p.helperId === helper.id : true) ? p : undefined;
  const sort = pending ? sortOf(pending) : null;
  const canAct = !offline && !readOnly && !helper;
  const busy = decisions.busy(session.id);
  // A dictation stays with the text it began in: when the field is asked for something else, it ends first (below).
  const [dictating, setDictating] = useState(false);
  const last = useRef(wanted);
  if (!dictating) last.current = wanted;
  const asked = last.current;
  const answering = canAct && (!pending || dictating) ? asked : null;
  /** Where this field's text is kept: the question's it answers, else the session's ordinary message. */
  const key = answering?.field ?? memoKey;

  // Read from the memory itself: the same session may have another field open (a tab and the Atelier's popup).
  const draft = useSyncExternalStore(useCallback(fn => memory.subscribe(key, fn), [memory, key]), () => memory.get(key).draft);
  const setDraft = (v: string) => memory.set(key, { draft: v });
  const me = useRef({}).current;
  const input = useRef<HTMLTextAreaElement>(null);
  // Images pasted or dropped on the field: stored on the daemon as they come, sent by id with the reply.
  const images = useAttachments(client, { put: { id: session.id } }, key);
  const withImages = images.items.length > 0;
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; if (askedBack.get(session.id) === me) askedBack.delete(session.id); }; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Once, on arrival; the cursor at the end of the draft (a reply prefixed from another thread goes on under its prefix).
  useEffect(() => { const el = input.current; if (focusOnArrival && el) { el.focus(); const n = el.value.length; el.setSelectionRange?.(n, n); } }, []);

  // What an interrupt that takes back OMP's queue returns: the instructions that were waiting, back in the draft (never re-sent).
  useEffect(() => client?.onMessage(m => {
    if (m.type !== 'session.queue.restored' || m.id !== session.id || !mounted.current || takenBack.has(m)) return;
    const asker = askedBack.get(session.id);
    if (asker !== undefined && asker !== me) return;
    takenBack.add(m);
    askedBack.delete(session.id);
    // The images come back as chips, to be sent again with the text.
    const entries = m.entries ?? m.texts.map(text => ({ text, attachments: undefined }));
    const ids = entries.flatMap(e => e.attachments ?? []);
    if (ids.length || m.imagesDropped) images.restore(ids, m.imagesDropped, memoKey);
    const back = m.texts.join('\n\n'); if (!back) return;
    const cur = memory.get(memoKey).draft;
    memory.set(memoKey, { draft: cur ? `${cur}\n\n${back}` : back });
  }), [client, session.id, memoKey]);

  const text = draft.trim();
  // « /btw … » (#41): an aside, on a Claude Code session whose daemon takes them, with no request open (the field is then a note).
  const takesAsides = useTakesAsides(client, session);
  const btw = ide && takesAsides && canAct && !pending && !answering && /^\/btw(\s|$)/.test(text);
  // « !… » (docs/mockups/ledge-shell-mode.html): the harness's own shell mode, on Claude Code and Codex, with no request open.
  // The text goes as typed; the harness runs it without the model and keeps its output in the agent's context.
  const shell = ide && (session.tool === 'claude' || session.tool === 'codex') && canAct && !pending && !answering && draft.startsWith('!');
  // While an aside of the session is answered, its daemon takes no other text: send waits (stopping does not).
  const asking = useAsking(session.id);
  // The « / » list (lot 1: Claude Code), only where the field sends an instruction: no request waiting, the session drivable.
  const slashTool = session.tool === 'claude' && canAct && !pending && !answering;
  const query = slashTool ? slashQuery(draft) : null;
  const [dismissed, setDismissed] = useState<string | null>(null);
  // Two fields may show one draft (a tab and the Atelier's popup): the list opens where the keyboard is.
  const [inField, setInField] = useState(false);
  const slashOpen = query !== null && dismissed !== draft && inField;
  const slash = useSlashCommands(client, session.id, slashOpen);
  const matches = useMemo(() => (query !== null && slash.status === 'ready' ? matchCommands(slash.commands, query) : []), [query, slash]);
  const pickable = matches.map((m, i) => (m.command.blocked ? -1 : i)).filter(i => i >= 0);
  const [selectedRaw, setSelected] = useState(0);
  const selected = pickable.includes(selectedRaw) ? selectedRaw : pickable[0] ?? -1;
  useEffect(() => { setSelected(0); }, [query]);
  const listId = useId();
  const listShown = slashOpen && slash.status === 'ready' && !slash.error && matches.length > 0;
  /** The draft becomes `/name `, the list closes, the field keeps the focus for the arguments. */
  const pick = (i: number) => {
    const m = matches[i]; if (!m || m.command.blocked) return;
    setDraft(completed(m.command)); input.current?.focus();
  };
  // Once completed: the arguments it takes, faint after it, and what Enter will do (or why a bare one will not go).
  const chosen = slashTool && slash.status === 'ready' ? draftCommand(draft, slash.commands) : undefined;
  const ghost = chosen?.argumentHint && draft === completed(chosen) ? chosen.argumentHint : null;
  const bare = chosen?.bare === 'panel' && /^\/\S+\s*$/.test(draft);
  // A permission, a diff or a plan takes the text as a refusal's note: only where the harness carries one, at most NOTE_MAX.
  const isNote = sort === 'approval' || sort === 'plan';
  const noteless = isNote && !offers(session.tool, pending!.kind, 'note', pending!);
  const tooLong = isNote && text.length > NOTE_MAX;
  // A question with options on a harness without free answers (the daemon refuses free text there): the digits only.
  const optionsOnly = sort === 'question' && (pending!.options?.length ?? 0) > 0 && session.tool !== 'claude';
  // OMP's `ask`: its card answers every question at once; the field would answer one blind. An MCP server's form or link is
  // answered in the terminal, which the card opens: typed from here, the text would fill its fields.
  const askCard = sort === 'question' && (!!pending?.questions || !!pending?.mcp);
  const shut = noteless || optionsOnly || askCard;
  // OMP is driven over its protocol: what is typed while it works is queued for the turn's end, or redirects the turn now, and
  // « Interrompre » is its own command (spec 2026-10-20 §3.2).
  const native = isNative(session) && !offline;
  const working = native && session.state === 'working' && !pending && !answering;
  const stoppable = native && (session.state === 'working' || session.state === 'waiting_input' || session.state === 'waiting_permission');
  // Any other harness at work is interrupted from the round button (in an IDE tab), as the session bar did it.
  const interruptible = !native && !offline && !readOnly && !isArchived(session) && session.state === 'working';
  // « Arrêter » asked: said in the field until OMP's work stops, then once as a toast (mockup omp-sessions, Interrompre A).
  const [stopping, setStopping] = useState(false);
  useEffect(() => {
    if (!stopping || stoppable) return;
    setStopping(false);
    notify(tr.stopped(session.name));
  }, [stopping, stoppable]);
  /** Stops OMP and takes back what waited in its queue, into the draft (abort_and_restore_queue): nothing is left stranded there. */
  const stop = () => {
    if (!client || !stoppable || stopping) return;
    setStopping(true);
    askedBack.set(session.id, me);
    client.send({ type: 'session.interrupt', id: session.id, restoreQueue: true });
  };

  /** A refused send gives its text back, if nothing was written since (the memory holds the draft even once the page closed). */
  const restore = (back: string) => {
    if (memory.get(key).draft !== '') return;
    setDraft(back);
  };
  /** The images go with a reply, never with a decision's note, and not while a dialog waits (the daemon would refuse them).
   *  A shell command never takes them and goes alone: they stay as chips for the next instruction, and do not hold it back. */
  const imagesOk = shell || (images.ready && !(withImages && pending));
  /** Sends the text and the ready images (none with a shell command); a refusal gives both back (the chips too). */
  const sendReply = (steerNow: boolean) => {
    const attachments = shell ? [] : images.ids();
    const taken = !shell && images.items.length ? images.clear() : [];
    const back = (t: string) => { restore(t); if (taken.length) images.putBack(taken); };
    if (decisions.reply(session, text, back, { ...(steerNow ? { steer: true } : {}), attachments })) { setDraft(''); return true; }
    if (taken.length) images.putBack(taken);
    return false;
  };
  const steer = () => {
    if ((!text && !withImages) || !canAct || shut || !working || !imagesOk) return;
    sendReply(true);
  };
  const submit = () => {
    // An answer goes to Ledge, not to the agent: it does not wait for an aside. Images would be left behind, so it waits for them.
    if (answering) { if (text && !withImages && !answering.sending && !answering.closed) answering.send(text); return; }
    if (asking) return;
    if (btw) {
      const question = asideQuestion(text);
      // A bare « /btw » waits for its question.
      if (question && client) { askAside(client, session.id, question); setDraft(''); }
      return;
    }
    if ((!text && !withImages) || !canAct || shut || tooLong || !imagesOk) return;
    if (isNote) { if (decisions.decide(session, 'deny', text, restore)) setDraft(''); }
    else sendReply(false);
  };
  // Local dictation into the field (spec §5.2): the hold shortcut and the mic, only where the field carries the mic (an IDE
  // tab). A click on the mic starts at the field's caret, and the field takes the focus so the final text lands as one undo
  // step (spec §5.3).
  const voice = useDictation(input, { value: draft, setValue: setDraft, onSubmit: submit, disabled: shut || !ide });
  const focusFirst = (go: () => void) => () => { input.current?.focus(); go(); };
  const dictation = { ...voice, micClick: focusFirst(voice.micClick), micDown: focusFirst(voice.micDown) };
  // Every send of the form (the round button, Enter, « keep planning ») waits for the final text while this field dictates:
  // the partial's tail is never sent, and the field is not emptied under a dictation that goes on.
  const send = () => { if (!voice.submit()) submit(); };
  const listening = voice.state === 'listening';
  // After the dictation's own effects, so that the text it sends at its end still goes to the field it was said in.
  useEffect(() => { setDictating(listening); }, [listening]);
  const moved = dictating && wanted?.field !== asked?.field;
  useEffect(() => { if (moved) voice.finish(); }, [moved]); // eslint-disable-line react-hooks/exhaustive-deps
  const inUse = images.holds(memoKey) || (listening && !answering);
  useLayoutEffect(() => { if (!writing) return; writing.current = inUse; return () => { writing.current = false; }; }, [writing, inUse]);
  const tail = listening ? voice.tailAt : undefined;
  const openDictationSettings = () => dispatch({ type: 'settings', section: 'dictation' });
  // Acting on the notice puts it away; the next dictation of this field also does.
  const actOnNotice = (go: () => void) => () => { voice.dismiss(); go(); };
  // A plan goes back with what to revise; where the harness takes no note, a plain deny (the field is shut).
  const askRevision = (message: string) => {
    if (noteless) decisions.decide(session, 'deny');
    else { input.current?.focus(); notify(message); }
  };

  const actions: PendingActions | null = pending && canAct ? {
    busy,
    always: sort !== 'question' && offers(session.tool, pending.kind, 'always', pending),
    alwaysScope: alwaysScope(session.tool, pending),
    decide: d => { decisions.decide(session, d); },
    ...(sort === 'approval' && offersAutoMode(pending) ? { toAuto: () => { decisions.decide(session, 'accept', undefined, undefined, true); } } : {}),
    keepPlanning: () => { if (text && !noteless) send(); else askRevision(tp.revise); },
    choose: i => { decisions.reply(session, String(i + 1)); },
    ...(sort === 'question' && !shut ? { writeOwn: () => { input.current?.focus(); } } : {}),
    ...(pending.questions ? { answer: (answers: ReadonlyArray<{ id: string; selected: string[]; text?: string }>, cancel?: boolean) => { decisions.answer(session, answers, cancel); } } : {})
  } : null;

  // R, Y / N and 1…9 (never while typing: useKeys); none offline, read only or on a subagent's page.
  const onScreenKey: ScreenKeyHandler = e => {
    if (!canAct || e.key === 'Escape') return false;
    const k = e.key.toLowerCase();
    if (k === 'r') {
      if (!input.current || input.current.disabled) return false;
      input.current.focus();
      return true;
    }
    if (!pending) return false;
    const option = /^[1-9]$/.test(k) ? pending.options?.[Number(k) - 1] : undefined;
    const decides = ((sort === 'approval' || sort === 'plan') && (k === 'y' || k === 'n')) || (sort === 'question' && option !== undefined && !isFreeRow(option));
    if (!decides) return false;
    // A held key repeats: once the first press lands, the next request would take the repeats. Only a new press decides; the
    // repeats are taken all the same, or the IDE's global N would open « New session ».
    if (e.repeat) return true;
    if (sort === 'approval') { decisions.decide(session, k === 'y' ? 'accept' : 'deny'); return true; }
    if (sort === 'plan') {
      if (k === 'y') decisions.decide(session, 'accept'); else askRevision(tp.reviseKey);
      return true;
    }
    decisions.reply(session, k);
    return true;
  };
  useEffect(() => { keys.current = onScreenKey; });
  useEffect(() => () => { keys.current = null; }, [keys]);

  /** Pasted image files become chips; a text paste is left alone. */
  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = [...e.clipboardData.files].filter(f => f.type.startsWith('image/'));
    if (!client || files.length === 0) return;
    e.preventDefault(); images.add(files);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (voice.onKeyDown(e)) return;
    // The « / » list takes ↑↓, Tab and Enter while it shows commands, and Esc while it is open at all.
    if (slashOpen && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setDismissed(draft); return; }
    if (listShown && (e.key === 'ArrowDown' || e.key === 'ArrowUp') && pickable.length > 0) {
      e.preventDefault();
      const at = pickable.indexOf(selected), step = e.key === 'ArrowDown' ? 1 : -1;
      setSelected(pickable[(at + step + pickable.length) % pickable.length]!);
      return;
    }
    if (listShown && selected >= 0 && (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey))) { e.preventDefault(); pick(selected); return; }
    // While OMP works, Ctrl / ⌘ Enter redirects the turn now; Enter alone queues the text for the turn's end.
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && working && (text || withImages)) { e.preventDefault(); steer(); }
    else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); }
    // Escape stops OMP at work when nothing is typed; otherwise it leaves the field and keeps the draft (navigation never sees it).
    else if (e.key === 'Escape' && !compact) {
      e.preventDefault(); e.stopPropagation();
      if (stoppable && !text && client) stop(); else e.currentTarget.blur();
    }
  };

  const name = session.name;
  // #44 (docs/mockups/ledge-closed-reply.html, A): a shut field invites nothing; the hint under it says why, alone.
  const placeholder = answering ? (answering.options ? t.decision.other : t.decision.placeholder)(answering.asker) : shut ? '' : working ? tr.placeholder.queued(name) : sort === 'plan' ? tr.placeholder.plan : sort === 'approval' ? tr.placeholder.approval : sort === 'question' ? tr.placeholder.question(name)
    : session.state === 'exited' || (session.state === 'idle' && !isBusy(session)) ? tr.placeholder.done(name)
    : ide ? (session.rig ? t.ide.replyPlaceholderSeat(name) : t.ide.replyPlaceholder(name)) : tr.placeholder.idle(name);
  // In the IDE only the hints that give a reason (why the field is shut, why Enter will not send, what is under way) or say
  // what Enter does when it does not plainly send: a refusal's note, a plan's revision, a queued turn, a slash command.
  const reason = answering ? withImages || stopping : asking || (!btw && !!(stopping || (chosen && !pending) || bare || (withImages && pending) || askCard || optionsOnly || noteless || tooLong
    || (isNote && text) || (working && text)));
  const hint = answering && withImages ? t.decision.noImages : asking && !answering && !stopping ? tr.asideWait(name) : stopping ? tr.stopping
    : chosen?.blocked && !pending ? <span className="slash-warn">{t.session.slash.blocked[chosen.blocked]}</span>
    : bare ? <span className="slash-warn">{t.session.slash.bare(chosen!.name)}</span>
    : chosen && !pending ? <><Kbd>↵</Kbd> {t.session.slash.sends(name)}</>
    : withImages && pending ? t.images.dialog
    : working && text ? <><Kbd>↵</Kbd> {tr.whenQueued} · <Kbd>Ctrl ↵</Kbd> {tr.whenNow}</>
    : stoppable && client && !askCard ? <><Kbd>{tr.escKey}</Kbd> {tr.stopKey}</>
    : askCard ? tr.askCard : optionsOnly ? tr.optionsOnly : noteless ? tr.noNote : tooLong ? tr.tooLong(NOTE_MAX)
    : sort === 'approval' && text ? tr.denyHint : sort === 'plan' && text ? tr.planHint : <><Kbd>R</Kbd> {tr.write}</>;

  return (
    <div className={cls('reply-area session-reply', ide && 'ide-reply')}>
      {dock}
      {pending && <PendingCard pending={pending} asker={asker} since={since} actions={actions} relay={helper ? session.name : null} onReadPlan={onReadPlan} onTerminal={onTerminal} />}
      {request}
      {offline ? (
        <div className="reply-note offline">
          <Icon d={SHELL_ICONS.offline} size={15} />
          <span><strong>{tr.offline(machineOf(session))}</strong>{tr.offlineBody}</span>
          <Button variant="outline" size="sm" onClick={() => dispatch({ type: 'settings', section: 'machines' })}>{tr.seeMachine}</Button>
        </div>
      ) : adoptNote && client ? (
        <AdoptNote client={client} session={session} notify={notify} />
      ) : readOnly ? (
        <div className="reply-note"><span>{tr.readOnly}</span></div>
      ) : helper ? (
        <div className="reply-note">
          <SessionBot session={session} size={22} mark="logo" />
          <span>{tr.viaParent(helper.kind, session.name)}</span>
          <Button variant="outline" size="sm" onClick={() => dispatch({ type: 'open', id: session.id })}>{tr.openParent(session.name)}</Button>
        </div>
      ) : (
        <>
        {native && (session.queue?.length ?? 0) > 0 && (
          <div className="reply-queue" role="region" aria-label={tr.queueLabel}>
            <div className="reply-queue-head">
              <Icon d={SHELL_ICONS.clock} size={14} />
              <strong>{tr.queueTitle(session.queue!.length)}</strong><span className="muted">· {tr.queueOrder}</span>
              {client && <Button variant="ghost" size="sm" type="button" onClick={stop} title={tr.restoreTitle}>{tr.queueTakeBack}</Button>}
            </div>
            <ul>{session.queue!.map((q, i) => (
              <li key={i} title={q.text}><span className={cls('queue-tag', q.mode === 'steer' && 'now')}>{q.mode === 'steer' ? tr.queueNow : tr.queueLater}</span><span className="queue-text">{q.text}</span></li>
            ))}</ul>
          </div>
        )}
        {ide && voice.state === 'error' && <DictationNotice error={voice.error} onOpenWindowsSettings={actOnNotice(openMicPrivacy)} onOpenSettings={actOnNotice(openDictationSettings)} />}
        <form className={cls(pending && 'with-pending', (session.queue?.length ?? 0) > 0 && native && 'under-queue')} onSubmit={e => { e.preventDefault(); send(); }}
          onDragOver={client && !shut ? e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); } : undefined}
          onDrop={client && !shut ? e => { if (e.dataTransfer.files.length === 0) return; e.preventDefault(); images.add([...e.dataTransfer.files]); } : undefined}>
          {slashOpen && <SlashMenu id={listId} state={slash} query={query!} matches={matches} selected={selected} tool={toolName(session.tool)} name={name} onPick={pick} onHover={setSelected} />}
          {withImages && <div className="reply-chips"><AttachmentChips items={images.items} onRemove={images.remove} size={{ w: 72, h: 54 }} removeLabel={t.images.remove} lang={t.time.locale.startsWith('fr') ? 'fr' : 'en'} /></div>}
          <textarea ref={input} rows={1} data-keep-scroll className={tail ? 'cw-dictating' : undefined} aria-label={answering ? t.decision.field(answering.asker) : tr.label} placeholder={placeholder} value={draft} disabled={shut}
            maxLength={isNote ? NOTE_MAX : undefined} onChange={e => setDraft(e.target.value)} onKeyDown={onKeyDown} onPaste={onPaste} onFocus={() => { setInField(true); answering?.takeBack(); }} onBlur={() => setInField(false)}
            {...(slashTool ? { 'aria-autocomplete': 'list' as const, 'aria-expanded': listShown, ...(listShown ? { 'aria-controls': listId } : {}), ...(listShown && selected >= 0 ? { 'aria-activedescendant': slashOptionId(listId, selected) } : {}) } : {})} />
          {tail && <DictationTail field={input} value={draft} start={tail.start} end={tail.end} />}
          {ghost && !withImages && <div className="slash-ghost" aria-hidden="true"><span className="slash-ghost-typed">{draft}</span><span className="slash-ghost-hint">{ghost}</span></div>}
          {images.error && <span className="reply-hint reply-images-error" role="alert">{images.error}</span>}
          <ModeFailed session={session} />
          {client && modelChip && <SessionModel client={client} session={session} notify={notify} />}
          {(!ide || reason) && <span className="reply-hint">{hint}</span>}
          {ide ? (
            <div className={cls('cw-tools', btw && 'btw', shell && 'shell')}>
              {listening ? <ListenRow dictation={voice} />
                : btw ? <span className="cw-btw-note"><b>{t.session.thread.aside.tag}</b>{tr.btwNote(name)}</span>
                : shell ? <span className="cw-btw-note cw-shell-note"><b>{t.session.thread.shell.tag}</b>{tr.shellNote(name)}</span>
                : <span className="cw-bar-slot">{bar}</span>}
              <MicButton dictation={dictation} onOpenSettings={openDictationSettings} disabled={shut} />
              {answering && <Button variant={text ? 'primary' : 'outline'} size="sm" type="submit" className="cw-answer" disabled={!text || withImages || answering.sending || answering.closed}>{answering.sending ? t.decision.sending : t.decision.answer}</Button>}
              {/* One round button: it sends what is typed; with nothing typed it stops the agent at work (OMP: its own stop, which
                  gives its queue back, also while it waits). */}
              {!text && !withImages && client && ((stoppable && !askCard) || interruptible)
                ? <button type="button" className="cw-send stop" disabled={stopping} onClick={stoppable ? stop : () => client.send({ type: 'session.interrupt', id: session.id })}
                    aria-label={stoppable ? (stopping ? tr.stopping : tr.stop(name)) : tr.interruptName(name)} title={stoppable ? tr.stopTitle : tr.interruptName(name)}>
                    {stopping ? <span className="reply-stop-spin" aria-hidden="true" /> : <i aria-hidden="true" />}</button>
                : answering ? null : <button type="submit" className="cw-send" disabled={asking || (btw ? !asideQuestion(text) : (!text && !withImages) || shut || tooLong || busy || !imagesOk)}
                    aria-label={btw ? tr.askAside : shell ? tr.runShell : sort === 'approval' ? tr.denyWith : working ? tr.queue : tr.send} title={asking ? tr.asideWait(name) : btw ? tr.askAside : shell ? tr.runShell : undefined}><Icon d={ICONS.send.d} size={15} /></button>}
            </div>
          ) : answering ? <Button variant={text ? 'primary' : 'outline'} size="sm" type="submit" disabled={!text || withImages || answering.sending || answering.closed}>{answering.sending ? t.decision.sending : t.decision.answer}</Button>
            : stoppable && client && !text && !askCard
            ? <Button variant="primary" size="icon" type="button" className="reply-stop" onClick={stop} disabled={stopping} aria-label={stopping ? tr.stopping : tr.stop(session.name)} title={tr.stopTitle}
                style={{ width: 32, height: 32 }}>{stopping ? <span className="reply-stop-spin" aria-hidden="true" /> : <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2" fill="currentColor" /></svg>}</Button>
            : <Button variant="primary" size="icon" type="submit" aria-label={sort === 'approval' ? tr.denyWith : working ? tr.queue : tr.send}
                disabled={(!text && !withImages) || shut || tooLong || busy || !imagesOk} style={{ width: 32, height: 32 }}><Icon d={ICONS.send.d} /></Button>}
        </form>
        </>
      )}
    </div>
  );
}
