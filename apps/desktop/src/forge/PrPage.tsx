import { useCallback, useEffect, useMemo, useRef, useState, type JSX, type ReactNode } from 'react';
import type { Fleet, FleetPullRequest } from '@ledge/fleet';
import { sectionOf, type ForgeAction, type Mandate, type PrDetail, type PrText, type PrThread, type PrVerdict } from '@ledge/protocol';
import { useI18n } from '../i18n/lang';
import type { Provider } from '../workspace/sessionTab';
import { agoText, pipeEnd, Avatar, Counts } from './bits';
import { AskReviewer, type AskForReview, type FindReviewers } from './AskReviewer';
import { deskFact, factText } from './factText';
import { AgentCard } from './AgentCard';
import { ProviderLogo } from '../ide/ProviderLogo';
import { providerOf } from '../workspace/sessionTab';
import { MergeConfirm } from './MergeConfirm';
import { firstName, personName } from './names';
import { PipeDot } from './PipeDot';
import { PrChanges, type DiffTarget } from './PrChanges';
import { PrCommits } from './PrCommits';
import { PrPipelineTab } from './PrPipelineTab';
import { PrRail } from './PrRail';
import { agentTexts, anchorOf, canGo, generalText, isOwn, lineTexts, reviewState, type LineText, type Review, type SaveText } from './review';
import { ReviewPanel, type Publishing } from './ReviewPanel';
import { PrThreadTab, type TalkContext } from './PrThreadTab';
import { canMerge, firstTab, mergeConditions, ticketOf, type MachineReach, type PrTab } from './states';
import '../styles/forge.css';

/** The agent on the request's branch: its session or seat. */
/** `id`: its session's, when it can be told from another. */
export interface PrAgent { id?: string; name: string; provider: Provider; /** It waits for the user's answer. */ waits?: boolean }

export interface PrPageProps {
  pr: FleetPullRequest & { stale?: boolean };
  /** The forge no longer lists it (deleted, or no longer the user's): it is shown as last read. */
  gone?: boolean;
  /** Its machine: whether it can be acted on, its name, when its requests were last read. */
  reach?: MachineReach; machine?: string; readAt?: number | null;
  fleet: Pick<Fleet, 'prDetail' | 'prAct'> & Partial<Pick<Fleet, 'prFile'>>;
  agent: PrAgent | null;
  /** The other requests known, for those of the same ticket, and how to open one. */
  others?: readonly FleetPullRequest[]; onOpenPr?(pr: FleetPullRequest): void;
  /** Sends `text` to the agent (a message to the session, a `rig send` to a seat); false when it was refused. */
  onAskAgent(text: string): boolean;
  /** The last agent it was handed to, how to hand it over (`threadId`: that thread only), and how to give up the merge that waits; absent
   *  when the local daemon cannot. */
  mandate?: Mandate | null; onDelegate?(kind: 'fix' | 'review', threadId: string | undefined, detail: PrDetail): void; onCancelMerge?(): Promise<void>;
  /** Its agent's tab, to the right. */
  onOpenAgent(): void;
  /** The system browser. */
  onOpenUrl(url: string): void;
  notify(text: string): void;
  /** The files marked « Vu », with the print each was seen at, and how to mark one; absent when the local daemon keeps none. */
  seen?: Readonly<Record<string, string>>; onSeen?(path: string, print: string | null): Promise<void>;
  /** The user's texts on it, and how to keep one; absent when the local daemon keeps none (an older one): nothing is then offered to
   *  review with. */
  texts?: readonly PrText[]; onText?: SaveText;
  /** Who a session that wrote a text is, when it is still known. */
  writer?(by: string): PrAgent | null;
  /** Who can be asked to review it, and how; absent when its daemon cannot. */
  reviewers?: { find: FindReviewers; ask: AskForReview; reason(e: unknown): string } | null;
  /** « Fusionner… » was pressed in the table: the confirmation opens, if the request can still be merged. Taken at once, so that
   *  it serves only one time. */
  askMerge?: boolean; onMergeTaken?(): void;
  now?(): number;
}

type Failure = { code?: string; message?: string };
const hm = (ms: number): string => new Date(ms).toTimeString().slice(0, 5);
/** The texts being written, by request then by field: they outlive the tab, so that closing it or changing tab loses nothing. */
const DRAFTS = new Map<string, Record<string, string>>();
const NO_PRS: readonly FleetPullRequest[] = [], NO_KEPT: readonly PrText[] = [];
/** Offered by an agent, and untouched by the user. */
const offeredAsIs = (x: PrText): boolean => !isOwn(x) && x.state === 'proposed';

/** A request in a tab (docs/mockups/mr-pr/index.html): its head, a banner with its one fact and what can be done now, then its thread, its
 *  changes, its pipeline and its commits, with what sums it up on the right. The detail is asked of the machine that read the
 *  request, again when it changes. */
export function PrPage({ pr, gone = false, fleet, agent, others = NO_PRS, onOpenPr = () => {}, onAskAgent, mandate = null, onDelegate, onCancelMerge, onOpenAgent, onOpenUrl, notify, reach = 'ok', machine = pr.machineId, readAt = null, askMerge = false, onMergeTaken, seen, onSeen, texts, onText, writer = () => null, reviewers = null, now = Date.now }: PrPageProps): JSX.Element {
  const { t } = useI18n();
  const f = t.forge, at = now();
  // Its machine down, offline, or the request as last read: every action off, its reason in the tip; « Ouvrir sur … » stays.
  const offline = !!pr.stale || reach === 'offline' || reach === 'daemonDown', down = offline || gone;
  const why = offline ? f.machineOffline(machine) : gone ? f.gone(f.host[pr.forge]) : undefined;
  const reason = (e: Failure) => (e?.code === 'busy' ? f.busy : e?.code === 'offline' ? f.machineOffline(machine) : e?.message || '');
  const [tab, setTab] = useState<PrTab>(() => firstTab(pr));
  const [detail, setDetail] = useState<PrDetail | null>(null);
  const [unread, setUnread] = useState<string | null>(null);
  const [merge, setMerge] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>(() => DRAFTS.get(pr.id) ?? {});
  const [failures, setFailures] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  /** The line « Voir dans le diff » goes to: asked once, a file chosen later by hand is not brought back to it. */
  const [target, setTarget] = useState<DiffTarget>();
  const [n, setN] = useState(0);
  const [asking, setAsking] = useState(false);
  const [verdict, setVerdict] = useState<PrVerdict>('comment');
  const [publishing, setPublishing] = useState<Publishing>({ s: 'idle' });
  /** The head the user has read: what a review is about. A push changes the page, not this, until they looked at it. */
  const [lastRead, setRead] = useState<string | null>(null);
  /** The forge refused a publication for a push this page has not shown yet. */
  const [behind, setBehind] = useState(false);
  const reload = useCallback(() => setN(x => x + 1), []);

  // The detail, again when the request moves (a push, a pipeline, a comment). A failed read keeps what was read before.
  useEffect(() => {
    if (gone) return;
    let live = true;
    fleet.prDetail(pr.id, pr.machineId).then(d => { if (live) { setDetail(d); setUnread(null); setRead(r => r ?? d.pr.headSha); } }, (e: Failure) => { if (live) setUnread(reason(e)); });
    return () => { live = false; };
  }, [fleet, gone, pr.id, pr.machineId, pr.updatedAt, pr.headSha, pr.pipeline, n]); // eslint-disable-line react-hooks/exhaustive-deps
  const readLog = useCallback((jobId: string) => fleet.prDetail(pr.id, pr.machineId, { log: jobId }).then(d => d.log?.text), [fleet, pr.id, pr.machineId, pr.headSha, pr.pipelineEndedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const setDraft = (key: string, text: string) => {
    const next = { ...DRAFTS.get(pr.id), [key]: text };
    if (!text) delete next[key];
    if (Object.keys(next).length) DRAFTS.set(pr.id, next); else DRAFTS.delete(pr.id);
    setDrafts(next);
  };
  /** An action, once at a time by `key`; its failure where the user looks: under its field for a text (kept), else a toast. */
  const act = (key: string, action: ForgeAction) => {
    if (pending.has(key)) return;
    setPending(p => new Set(p).add(key));
    setFailures(({ [key]: _, ...rest }) => rest);
    const text = 'body' in action ? action.body : null;
    fleet.prAct(pr.id, pr.machineId, action).then(r => {
      // What was typed meanwhile stays.
      if (text !== null && DRAFTS.get(pr.id)?.[key]?.trim() === text) setDraft(key, '');
      if (action.kind === 'rerun' && r.command) notify(r.command);
      reload();
    }, (e: Failure) => {
      const r = reason(e);
      if (text !== null) setFailures(x => ({ ...x, [key]: r }));
      else notify(action.kind === 'resolve' ? f.resolveFailed(r) : f.rerunFailed(r));
    }).finally(() => setPending(p => { const x = new Set(p); x.delete(key); return x; }));
  };
  const rerun = () => act('rerun', { kind: 'rerun' });
  const ctx: TalkContext = {
    now: at, me: pr.me, down, why, draft: k => drafts[k] ?? '', setDraft, failed: k => failures[k], pending: k => pending.has(k),
    onReply: (x, body) => act(`r:${x.id}`, { kind: 'reply', threadId: x.id, body }), onResolve: x => act(`d:${x.id}`, { kind: 'resolve', threadId: x.id }), onComment: body => act('c', { kind: 'comment', body })
  };

  const threads = detail?.threads ?? [], open = threads.filter(x => x.resolvable && !x.resolved);
  // The desk goes with the connection to the local daemon: while it is cut, what was written stays on screen.
  const held = useRef<{ texts: readonly PrText[]; save: SaveText }>(undefined);
  if (texts && onText) held.current = { texts, save: onText };
  const kept = held.current?.texts ?? NO_KEPT;
  // The threads are counted on what the page shows once it is read: the banner and the « Fil » tab never disagree.
  const section = sectionOf(pr), offers = agentTexts(kept), fact = deskFact(detail ? { ...pr, openThreads: open.length } : pr, { mandate, texts: offers.length, waits: !!agent?.waits && agent.id === mandate?.session }), ended = pr.state === 'merged' || pr.state === 'closed';
  const conditions = useMemo(() => (detail ? mergeConditions(pr, detail) : []), [pr, detail]);
  const ready = detail !== null && !ended && section !== 'review' && canMerge(conditions);
  const asked = useRef(false);
  useEffect(() => {
    if (askMerge) { asked.current = true; onMergeTaken?.(); }
    if (!detail || !asked.current) return;
    asked.current = false;
    setMerge(ready);
  }, [askMerge, onMergeTaken, detail, ready]);
  const nobody = !pr.approvedBy?.length && !pr.approvals.given && detail !== null && !(pr.reviewers?.length || detail.reviewers.length);

  // On one's own request it is the agent that pushes: the page follows, unless the user has comments of their own on the lines.
  const follows = section !== 'review' && !lineTexts(kept).some(isOwn), read = follows ? detail?.pr.headSha ?? null : lastRead;
  const general = useRef<Review['general']['current']>(null);
  const heads = useRef(new Map<string, PrDetail['files']>());
  if (detail) heads.current.set(detail.pr.headSha, detail.files);
  // An agent's text not sorted yet follows its line on this page only: saved, it would be the user's, and the agent could not correct it.
  const placed = useMemo(() => (!detail || read !== detail.pr.headSha ? kept : kept.map(x => {
    if (!offeredAsIs(x) || x.at.kind !== 'line' || x.headSha === read) return x;
    const to = anchorOf(x as LineText, detail.files, heads.current.get(x.headSha));
    return to ? { ...x, at: to.at, ...(to.sure ? { headSha: read } : {}) } : x;
  })), [kept, detail, read]);
  const review: Review | undefined = held.current && detail ? { pr: pr.id, save: held.current.save, texts: placed, headSha: read ?? detail.pr.headSha, locked: publishing.s === 'sending', general, open: !!detail.verdicts?.length, reason: e => reason(e as Failure) } : undefined;
  const moved = !follows && (behind || (read !== null && detail !== null && read !== detail.pr.headSha)), offered = detail?.verdicts ?? [], approved = pr.me !== undefined && !!pr.approvedBy?.includes(pr.me);
  // A head the user has now in front of them: the comments written on an older one follow their line, and those whose line cannot be
  // found again are to look at once more, never sent as they are.
  const anchored = useRef(new Set<string>());
  useEffect(() => {
    if (!review || !detail || moved || read !== detail.pr.headSha) return;
    for (const x of lineTexts(review.texts)) {
      const key = `${x.id}:${read}`;
      if (x.headSha === read || anchored.current.has(key) || x.state === 'sending' || x.state === 'unsure' || offeredAsIs(x)) continue;
      anchored.current.add(key);
      const to = anchorOf(x, detail.files, heads.current.get(x.headSha)), at = to?.at ?? x.at, state = to?.sure && x.state !== 'proposed' ? 'kept' : 'proposed';
      // Not sure of its line, it keeps the head it was written on: that is what asks the user to look.
      if (to?.sure || at.line !== x.at.line || x.state !== 'proposed') review.save({ id: x.id, at, body: x.body, state, headSha: to?.sure ? read : x.headSha }).catch(() => anchored.current.delete(key));
    }
  });
  /** Sends the texts named with the verdict, on the head that was read. */
  const sending = useRef(false);
  const publish = (as: PrVerdict, ids: string[]) => {
    // Two clicks in a row see the same page: only this tells the second one.
    if (sending.current || !read) return;
    sending.current = true;
    setPublishing({ s: 'sending' });
    fleet.prAct(pr.id, pr.machineId, { kind: 'publish', verdict: as, texts: ids, headSha: read }).then(() => {
      setPublishing({ s: 'idle' }); setVerdict('comment');
      notify(as === 'approve' ? f.approvedToast : f.published);
      reload();
    }, (e: Failure) => {
      if (e?.code === 'stale') { setPublishing({ s: 'idle' }); setBehind(true); reload(); return; }
      const r = reason(e);
      setPublishing(e?.code === 'verdict_failed' ? { s: 'verdict', reason: r } : { s: 'failed', reason: r });
      if (tab !== 'changes') notify(f.approveFailed(r));
      reload();
    }).finally(() => { sending.current = false; });
  };
  /** Sends what was kept of an agent's texts on one's own request, on the head this page shows. */
  const going = detail ? offers.filter(x => canGo(x, detail)) : [];
  const sendKept = () => {
    if (sending.current || !detail || !going.length) return;
    sending.current = true;
    setPublishing({ s: 'sending' });
    fleet.prAct(pr.id, pr.machineId, { kind: 'publish', verdict: 'comment', texts: going.map(x => x.id), headSha: detail.pr.headSha }).then(() => notify(f.sentToast), (e: Failure) => notify(e?.code === 'stale' ? f.fileMoved : f.notSent(reason(e))))
      .finally(() => { sending.current = false; setPublishing({ s: 'idle' }); reload(); });
  };
  const seeMoved = () => { setBehind(false); setRead(null); setPublishing({ s: 'idle' }); setTarget(undefined); setTab('changes'); reload(); };
  const approve = () => {
    const now = reviewState(detail!, review!.texts);
    // What is already written is looked at first: approving from here never sends it unseen, nor leaves it behind in silence.
    if (now.lines.length || now.general) { setVerdict('approve'); setTab('changes'); } else publish('approve', []);
  };
  const where = (x: PrThread) => (x.file && x.line !== undefined ? `${x.file.split('/').pop()}:${x.line}` : null);
  const askFix = () => { if (onAskAgent(f.fixText(pr.ref, pr.failed?.job ?? detail?.jobs.find(j => j.status === 'fail')?.name ?? 'pipeline'))) onOpenAgent(); };
  const sendAll = () => { if (onAskAgent(f.notesText(pr.ref, open.map(x => f.note(x.comments[0]!.author, where(x), x.comments[0]!.body))))) onOpenAgent(); };

  const wroteOn = useRef<string>(undefined);
  const [cancelling, setCancelling] = useState(false);
  const cancelMerge = () => {
    setCancelling(true);
    onCancelMerge!().then(() => notify(f.mergeCancelled), (e: Failure) => notify(f.mergeNotCancelled(reason(e)))).finally(() => setCancelling(false));
  };
  const working = fact.kind === 'working' || fact.kind === 'waits';
  // Only the user's own request, and not a fork's, is given to correct; one agent at a time.
  const canFix = !!onDelegate && section === 'mine' && !ended && !working && detail !== null && !detail.fork;
  const canAsk = !!reviewers && section === 'mine' && !ended;
  const banner = () => {
    const pipeEnded = pipeEnd(pr);
    const pipe = pr.pipeline === 'none' ? f.noCi : f.pipeNow(f.pipeState[pr.pipeline].toLowerCase(), pipeEnded ? agoText(t, pipeEnded, at) : null);
    let title = factText(fact, t, pr.target, pr.me), note = `${pipe}.`;
    if (fact.kind === 'merged') { title = f.mergedInto(pr.target); note = detail?.afterMerge && detail.afterMerge !== 'none' ? `${f.afterMerge(pr.target, f.pipeState[detail.afterMerge].toLowerCase())}.` : ''; }
    else if (fact.kind === 'closed') note = '';
    else if (fact.kind === 'ready') {
      if (nobody) title = f.readyUnread;
      note = `${pr.conflict === false ? f.noConflictAfter(pipe) : `${pipe}.`}${pr.approvals.required || pr.approvals.given ? '' : ` ${f.noApprovalAsked}`}`;
    } else if (fact.kind === 'failed' && fact.infra === 'runner') note = f.notTheCode;
    const sorting = fact.kind === 'texts';
    if (sorting) note = section === 'review' ? f.unseenReview(firstName(pr.author ?? detail?.author ?? '?')) : `${f.keptOf(going.length, offers.length)}. ${f.unseen}`;
    if (working) note = fact.kind === 'waits' ? '' : f.workNote;
    if (fact.kind === 'planned') note = f.plannedNote;
    if (!sorting && !ended && mandate?.state === 'stopped' && mandate.mergeAfter?.state === 'waiting') note = f.mergeHeld(mandate.name ?? f.deleg.fresh);
    const canApprove = !sorting && !working && section === 'review' && !ended && !approved && !!review && offered.includes('approve');
    if (canApprove && detail?.sinceMe) note = `${note} ${f.filesSince(detail.sinceMe.files.length)}`;
    if (canApprove && moved) note = f.fileMoved;
    const idle = !sorting && !working && fact.kind !== 'planned';
    const canReview = !!onDelegate && section === 'review' && !ended && !approved && idle && detail !== null;
    const toFix = canFix && idle && (fact.kind === 'conflict' || (fact.kind === 'failed' && !fact.infra) || open.length > 0);
    // Without a daemon that hands requests over, and for one only a session follows, the branch's agent is told in its own session.
    const toAgent = toFix ? { label: f.deleg.title, run: () => onDelegate!('fix', undefined, detail!) } : agent && !ended && idle && (section === 'followed' || (section === 'mine' && !onDelegate)) ? (fact.kind === 'failed' && !fact.infra ? { label: f.askFix(agent.name), run: askFix } : open.length ? { label: f.sendAll(agent.name), run: sendAll } : null) : null;
    return (
      <div className="prp-now">
        <div>{fact.kind === 'working' ? <span className="prs-r"><span className="prp-spin" aria-hidden="true" /><b>{title}</b></span> : <b>{title}</b>}{note && <small>{note}</small>}</div>
        {fact.kind === 'failed' && section !== 'review' && <button type="button" className="prs-btn l" disabled={down || pending.has('rerun')} title={why} onClick={rerun}>{f.rerun}</button>}
        {fact.kind === 'waits' && <button type="button" className="prs-btn l pri" onClick={onOpenAgent}>{f.gesture.open}</button>}
        {toAgent && <button type="button" className="prs-btn l pri" disabled={down} title={why} onClick={toAgent.run}>{toAgent.label}</button>}
        {canReview && <button type="button" className="prs-btn l" disabled={down} title={why} onClick={() => onDelegate!('review', undefined, detail!)}>{detail!.sinceMe ? f.deleg.check : f.gesture.review}</button>}
        {fact.kind === 'planned' && onCancelMerge && <button type="button" className="prs-btn l" disabled={cancelling} onClick={cancelMerge}>{f.cancelMerge}</button>}
        {canApprove && (moved ? <button type="button" className="prs-btn l pri" onClick={seeMoved}>{f.seeMoved}</button>
          : <button type="button" className="prs-btn l pri" disabled={down || read === null || publishing.s === 'sending'} title={why} onClick={approve}>{publishing.s === 'sending' ? f.publishing : f.verdict.approve}</button>)}
        {canAsk && fact.kind === 'approvals' && fact.noReviewer && <button type="button" className={`prs-btn l${toAgent ? '' : ' pri'}`} disabled={down} title={why} onClick={() => setAsking(true)}>{f.gesture.reviewer}</button>}
        {sorting && section !== 'review' && <button type="button" className="prs-btn l pri" disabled={down || !going.length || publishing.s === 'sending'} title={why} onClick={sendKept}>{publishing.s === 'sending' ? f.sending : f.sendTexts(going.length)}</button>}
        {canAsk && ready && idle && <button type="button" className="prs-btn l" disabled={down} title={why} onClick={() => setAsking(true)}>{f.askReview}</button>}
        {ready && idle && <button type="button" className={`prs-btn l${toAgent ? '' : ' pri'}`} disabled={down} title={why} onClick={() => setMerge(true)}>{f.gesture.merge}</button>}
      </div>
    );
  };

  const sorting = review && { review, writer }, byWho = mandate?.tool && providerOf(mandate.tool);
  const talk: TalkContext = { ...ctx, offers, sorting, ...(mandate?.checks ? { checked: { list: mandate.checks, provider: byWho } } : {}), ...(canFix ? { onDelegate: x => onDelegate!('fix', x.id, detail!) } : {}) };
  const summary = mandate?.kind === 'review' && mandate.state === 'done' ? mandate.summary : undefined;
  const brief = summary ? (goTo: (path: string) => void) => <div className="prp-sum prp-brief"><b>{f.brief}</b><p>{summary}</p>
    {detail?.files.some(x => x.path === mandate!.startWith) && <div className="prs-r">{byWho && <ProviderLogo provider={byWho} size={14} />}<small>{f.startWith} <button type="button" className="lk" onClick={() => goTo(mandate!.startWith!)}>{mandate!.startWith!.split('/').pop()}</button></small></div>}</div> : undefined;
  const files = detail?.files ?? [], ticket = ticketOf(pr);
  const tabs: [PrTab, ReactNode][] = [
    ['thread', <>{f.tab.thread}{open.length > 0 && <span className="prp-count">{open.length}</span>}</>],
    ['changes', detail ? <>{f.fileCount(files.length)}<Counts file={{ added: files.reduce((s, x) => s + x.added, 0), removed: files.reduce((s, x) => s + x.removed, 0) }} /></> : f.tab.changes],
    ['pipeline', <>{f.pipeline}{pr.pipeline !== 'none' && <PipeDot status={pr.pipeline} />}</>],
    ['commits', <>{f.commits}{detail && <span className="mut">{detail.commits.length}</span>}</>]
  ];
  // Always there on a request to review; on another, once something is written. A general message emptied here keeps its field, to be
  // written again: it is gone at the next opening, or once sent.
  const message = review ? generalText(review.texts) : undefined;
  if (message) wroteOn.current = pr.id;
  const emptied = wroteOn.current === pr.id && review?.texts.filter(x => isOwn(x) && x.at.kind === 'general').at(-1)?.state === 'dropped';
  const panel = review && detail && (section === 'review' ? offered.length > 0 || lineTexts(review.texts).length > 0 : lineTexts(review.texts).length > 0 || message !== undefined || emptied)
    ? <ReviewPanel detail={detail} review={review} verdict={verdict} onVerdict={setVerdict} publishing={publishing} onPublish={ids => publish(offered.includes(verdict) ? verdict : offered[0]!, ids)} moved={moved} onSeeMoved={seeMoved}
      offers={section === 'review' ? offers.filter(x => x.at.kind !== 'line') : []} sorting={sorting} approved={approved} down={down || read === null} why={why} onGo={setTarget} /> : undefined;
  const side = section === 'review' && mandate ? <><AgentCard agent={agent} mandate={mandate} kind={f.prKind[pr.forge]} host={f.host[pr.forge]} onOpen={onOpenAgent} />{panel}</> : panel;
  const canWrite = !!review && offered.length > 0 && !ended && !moved;
  const body = (d: PrDetail) => (tab === 'changes' ? <PrChanges detail={d} ctx={talk} at={target} review={review} canWrite={canWrite} writer={writer} brief={brief} panel={side} seen={seen} onReload={reload} reason={e => reason(e as Failure)}
      onSeen={onSeen && ((path, print) => { onSeen(path, print).catch((e: Failure) => notify(f.notKept(reason(e)))); })}
      readFile={path => (fleet.prFile ? fleet.prFile(pr.id, pr.machineId, path, d.pr.headSha) : Promise.reject({ code: 'outdated' }))} />
    : tab === 'pipeline' ? <PrPipelineTab pr={pr} detail={d} now={at} down={down} why={why} busy={pending.has('rerun')} onRerun={rerun} readLog={readLog} />
    : tab === 'commits' ? <PrCommits detail={d} now={at} host={f.host[pr.forge]} onOpenUrl={onOpenUrl} />
    : <PrThreadTab detail={d} onGeneral={section !== 'review'} ctx={talk} onSeeInDiff={x => { setTarget({ file: x.file!, line: x.line, code: x.code }); setTab('changes'); }} />);
  return (
      <div className="prp">
        {asking && reviewers && <AskReviewer pr={pr} {...reviewers} onClose={() => setAsking(false)} />}
        <div className="prp-dh">
          {offline && <div className="fg-banner off" role="status"><span className="fg-dot" aria-hidden="true" /><span>{(reach === 'daemonDown' ? f.daemonDown : f.offline)(machine, readAt === null ? '' : hm(readAt))}</span></div>}
          {gone && !offline && <div className="fg-banner off" role="status"><span className="fg-dot" aria-hidden="true" /><span>{f.gone(f.host[pr.forge])}</span></div>}
          {unread !== null && <div className="fg-banner" role="alert"><span className="fg-dot wait" aria-hidden="true" /><span>{f.notRead(unread)}</span><button type="button" className="prs-btn" onClick={reload}>{f.retry}</button></div>}
          <div className="prp-meta"><span className="mono">{pr.ref}</span><span>{pr.repo}</span>{ticket && <span className="prp-tk">{ticket}</span>}{pr.state === 'draft' && <span>{f.fact.draft}</span>}
            <button type="button" className="prs-btn q" onClick={() => onOpenUrl(pr.url)}>{f.openOn(f.host[pr.forge])}</button></div>
          <h1>{pr.title}</h1>
          <div className="prp-meta">{(pr.author ?? detail?.author) && <span className="prs-r"><Avatar login={(pr.author ?? detail?.author)!} me={pr.me} />{f.openedBy(pr.createdAt ? agoText(t, pr.createdAt, at) : null, pr.author === pr.me && pr.me ? f.byYou : personName((pr.author ?? detail?.author)!))}</span>}
            <span className="mono">{pr.branch} → {pr.target}</span></div>
          {merge && detail && !ended ? <MergeConfirm pr={pr} fleet={fleet} command={detail.mergeCommand} machine={machine} notify={notify} blocked={!ready || down} unread={nobody} why={why}
            onDone={() => { setMerge(false); reload(); }} onReload={() => { setMerge(false); reload(); }} onCancel={() => setMerge(false)} /> : banner()}
          <div className="prp-tl" role="tablist" aria-label={pr.ref}>{tabs.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => { setTarget(undefined); setTab(k); }}>{label}</button>)}</div>
        </div>
        <div className="prp-scroll" key={tab} data-keep-scroll>
          {!detail ? unread === null && !gone && <p className="prp-empty" role="status">{f.loading}</p>
            : tab === 'changes' ? body(detail)
            : <div className="prp-gr"><div className="prp-main">{body(detail)}</div>
              <PrRail pr={pr} detail={detail} conditions={conditions} agent={agent} mandate={mandate} {...(onCancelMerge && !ended && fact.kind !== 'planned' ? { onCancelMerge: cancelling ? null : cancelMerge } : {})} others={others} now={at} onPipeline={() => setTab('pipeline')} onOpenAgent={onOpenAgent} onOpenPr={onOpenPr} {...(canAsk && !down ? { onAsk: () => setAsking(true) } : {})} /></div>}
        </div>
      </div>
  );
}
