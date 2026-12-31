import { useEffect, useId, useMemo, useRef, useState, type JSX, type ReactNode } from 'react';
import { closedPrs, openPrs, type FleetPullRequest } from '@ledge/fleet';
import { isActive, prKey, sectionOf, type PipeStatus, type PrSection, type Mandate } from '@ledge/protocol';
import { useI18n } from '../i18n/lang';
import type { PrGesture } from './factText';
import { PIPE_TONE } from './bits';
import { AskReviewer, type AskForReview, type FindReviewers } from './AskReviewer';
import { PrRow } from './PrRow';
import { cliOf, loginCommand, matchesPr, NO_PRS_FILTER, type ForgeLine, type PrsFilter } from './states';
import type { ShownPr } from './useForge';
import '../styles/forge.css';

const hhmm = (v: number | string): string => { const d = new Date(v); return Number.isNaN(d.getTime()) ? '' : d.toTimeString().slice(0, 5); };
const NOTHING: ReadonlySet<PrGesture> = new Set();
const GESTURES: ReadonlySet<PrGesture> = new Set<PrGesture>(['open', 'rerun', 'merge']);
const WITH_REVIEWER: ReadonlySet<PrGesture> = new Set<PrGesture>([...GESTURES, 'reviewer']);
const SECTIONS: readonly PrSection[] = ['mine', 'review', 'followed'];

export interface PrsViewProps {
  /** The followed requests and the account's own, one row per request (useForge's `listed`). */
  prs: readonly ShownPr[];
  /** The filter, held by the caller so it outlives the view; without it, the view holds its own. */
  filter?: PrsFilter; onFilter?(f: PrsFilter): void;
  /** Now (ms). */
  now?(): number;
  /** What cannot be read, at the head; `noneReadable`: no forge at all can be; `reading`: the first read is not over. */
  lines?: readonly ForgeLine[]; noneReadable?: boolean; reading?: boolean;
  /** A machine's name as the user knows it (« WSL », « srv-build »), and a time of day. */
  machineLabel?(id: string): string; time?(ms: number | string): string;
  /** « Copier » a sign-in command: to the clipboard, told by a toast. */
  onCopy?(command: string): void;
  /** The agent working on its branch (its session's or seat's name), null when none is known. */
  agentOf(pr: FleetPullRequest): string | null;
  /** The agent it was handed to waits for the user's answer. */ waitsOf?(pr: FleetPullRequest): boolean;
  /** How many texts of its agent wait to be sorted. */
  textsOf?(pr: FleetPullRequest): number;
  /** The last agent it was handed to, and how to hand one over; absent when the local daemon cannot. */
  mandateOf?(pr: FleetPullRequest): Mandate | null; onDelegate?(pr: FleetPullRequest, kind: 'fix' | 'review'): void;
  /** The request in front of the focused group, lit in the table. */
  current: string | null;
  /** A click opens it in a tab; Ctrl+click, to the right. */
  onOpen(pr: FleetPullRequest, right: boolean): void;
  /** Whether its machine answers, so that a shortcut can act. */
  canAct?(pr: FleetPullRequest): boolean;
  /** « Relancer », the row waiting until it settles; « Fusionner… » opens the page on its confirmation. */
  onRerun?(pr: FleetPullRequest): Promise<void>; onMerge?(pr: FleetPullRequest): void;
  /** The target branch's pipeline on a merged request's commit, read when « Fusionnées récemment » is unfolded. */
  afterMerge?(pr: FleetPullRequest): Promise<PipeStatus | undefined>;
  /** The requests hidden, by `prKey`, at which `updatedAt`; `onHide` absent when no daemon keeps them. */
  hidden?: Readonly<Record<string, string>>; onHide?(pr: FleetPullRequest): void;
  /** « Choisir un relecteur »: who can be asked, and how; absent when the request's daemon cannot. */
  reviewers?(pr: FleetPullRequest): { find: FindReviewers; ask: AskForReview; reason(e: unknown): string } | null;
}

/** « MR et PR » (docs/mockups/mr-pr/index.html): where each open request stands, in a table by section (the account's own, those it
 *  reviews, those only a session follows), the most recently moved first; the merged ones of the last days, folded. « Actives » leaves
 *  out those that no longer move and those the user hid, and the last line says how many. */
export function PrsView({ prs, agentOf, waitsOf, textsOf, mandateOf, onDelegate, current, onOpen, lines = [], noneReadable = false, reading = false, machineLabel = id => id, time = hhmm, onCopy, filter: held, onFilter, now = Date.now,
  canAct = () => true, onRerun, onMerge, afterMerge, hidden = {}, onHide, reviewers }: PrsViewProps): JSX.Element {
  const { t } = useI18n();
  const f = t.forge;
  const id = useId();
  const [own, setOwn] = useState<PrsFilter>(NO_PRS_FILTER);
  const filter = held ?? own;
  const setFilter = (x: PrsFilter) => { setOwn(x); onFilter?.(x); };
  const [unfold, setUnfold] = useState(false);
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [asking, setAsking] = useState<ShownPr | null>(null);
  const people = asking && reviewers?.(asking);
  const at = now();
  const line = (l: ForgeLine, i: number) => {
    const m = machineLabel(l.machine);
    switch (l.kind) {
      case 'missing': return <div key={i} className="fg-line"><div className="h"><span className="fg-dot wait" aria-hidden="true" /><span>{f.missing(cliOf(l.forge), m, l.host, f.prKind[l.forge])}</span></div></div>;
      case 'unauthenticated': {
        const cmd = loginCommand(l.forge, l.host);
        return (
          <div key={i} className="fg-line"><div className="h"><span className="fg-dot wait" aria-hidden="true" /><span>{f.unauth(cliOf(l.forge), l.host, m)}</span></div>
            <div className="cmd"><code>{cmd}</code><button type="button" className="fg-btn sm" onClick={() => onCopy?.(cmd)}>{f.copy}</button></div></div>
        );
      }
      case 'error': return (
        <div key={i} className="fg-line err"><div className="h"><span className="fg-dot fail" aria-hidden="true" /><span>{f.error(f.host[l.forge], m, time(l.since))}{l.retryAt && ` ${f.retry_at(time(l.retryAt))}`}{l.readAt && ` ${f.lastRead(time(l.readAt))}`}</span></div>
          {l.message && <small>{l.message}</small>}</div>
      );
      case 'offline': case 'daemonDown': return <div key={i} className="fg-line off"><div className="h"><span className="fg-dot" aria-hidden="true" /><span>{(l.kind === 'offline' ? f.offline : f.daemonDown)(m, l.at === null ? '' : time(l.at))}</span></div></div>;
      case 'outdated': return <div key={i} className="fg-line off"><div className="h"><span className="fg-dot" aria-hidden="true" /><span>{f.outdated(m)}</span></div></div>;
    }
  };
  const open = useMemo(() => openPrs(prs), [prs]);
  const merged = closedPrs(prs, at).filter(p => p.state === 'merged');
  const active = (p: ShownPr) => isActive(p, at, hidden[prKey(p.url)]);
  const found = open.filter(p => matchesPr(p, filter));
  const live = found.filter(active);
  const shown = filter.show === 'all' ? found : live;
  const away = filter.show === 'all' ? [] : found.filter(p => !active(p));
  const unread = away.filter(p => sectionOf(p) === 'review' && p.state !== 'draft' && !(p.me !== undefined && p.approvedBy?.includes(p.me))).length;
  const recent = merged.filter(p => matchesPr(p, filter));
  // One at a time: each is several reads of its forge.
  const [after, setAfter] = useState<Readonly<Record<string, PipeStatus | null>>>({});
  const next = unfold && afterMerge ? recent.find(p => !p.stale && canAct(p) && !(p.id in after)) : undefined;
  const read = useRef(afterMerge); read.current = afterMerge;
  useEffect(() => {
    if (!next) return;
    let live = true;
    const keep = (s: PipeStatus | null) => { if (live) setAfter(a => ({ ...a, [next.id]: s })); };
    read.current!(next).then(s => keep(s ?? null), () => keep(null));
    return () => { live = false; };
  }, [next?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const repos = [...new Set([...open, ...merged].map(p => p.repo))].sort((a, b) => a.localeCompare(b));
  const counts = { active: live.length, all: found.length };

  const gesture = (p: ShownPr) => (g: PrGesture) => {
    if (g === 'merge') onMerge?.(p);
    else if (g === 'reviewer') setAsking(p);
    else if ((g === 'delegate' || g === 'review') && onDelegate) onDelegate(p, g === 'review' ? 'review' : 'fix');
    else if (g === 'rerun' && onRerun) {
      setBusy(b => new Set(b).add(p.id));
      void onRerun(p).finally(() => setBusy(b => { const n = new Set(b); n.delete(p.id); return n; }));
    } else onOpen(p, false);
  };
  const table = (section: PrSection): ReactNode => {
    const rows = shown.filter(p => sectionOf(p) === section);
    // Only a session's requests make the third section: without any, it is not there.
    if (section === 'followed' && !open.some(p => sectionOf(p) === 'followed')) return null;
    return (
      <section key={section} aria-labelledby={`${id}-${section}`}>
        <div className="prs-sec"><h2 id={`${id}-${section}`}>{f.section[section]}</h2><small>{rows.length}</small></div>
        {rows.length === 0 ? <small>{f.noneFiltered}</small> : (
          <div className="prs-tbl" role="table" aria-labelledby={`${id}-${section}`}>
            <div className="prs-hd" role="row">{[f.col.pr, section === 'mine' ? f.col.approval : f.col.author, f.col.comments, f.col.pipeline, f.col.state].map(c => <div key={c} role="columnheader">{c}</div>)}</div>
            {rows.map(p => {
              const can = !p.stale && canAct(p);
              return <PrRow key={p.id} pr={p} section={section} now={at} agent={agentOf(p)} waits={waitsOf?.(p)} texts={textsOf?.(p)} mandate={mandateOf?.(p)} current={current === p.id} can={!can ? NOTHING : new Set<PrGesture>([...(reviewers?.(p) ? WITH_REVIEWER : GESTURES), ...(onDelegate ? ['delegate', 'review'] as const : [])])} busy={busy.has(p.id)}
                onOpen={right => onOpen(p, right)} onGesture={gesture(p)} {...(onHide && active(p) ? { onHide: () => onHide(p) } : {})} />;
            })}
          </div>
        )}
      </section>
    );
  };
  return (
    <div className="prs" data-keep-scroll>
      {people && <AskReviewer key={asking.id} pr={asking} {...people} onClose={() => setAsking(null)} />}
      <div className="prs-pg">
        <h1>{f.view}</h1>
        {lines.length > 0 && <div className="fg-strip">{lines.map(line)}</div>}
        {!open.length && !merged.length ? (reading ? <p className="prs-empty" role="status">{f.loading}</p>
          : <p className="prs-empty"><b>{f.emptyTitle}</b><span>{noneReadable ? f.emptyUnread : f.emptyBody}</span></p>) : <>
          {/* Looking at the list keeps a preview tab a preview. */}
          <div className="prs-flt" data-look>
            <div className="seg" role="group" aria-label={f.filter}>
              {(['active', 'all'] as const).map(k => <button key={k} type="button" aria-pressed={filter.show === k} onClick={() => setFilter({ ...filter, show: k })}>{f.show[k]} <span>{counts[k]}</span></button>)}
            </div>
            <select aria-label={f.repo} value={filter.repo} onChange={e => setFilter({ ...filter, repo: e.target.value })}>
              <option value="">{f.allRepos}</option>
              {(filter.repo && !repos.includes(filter.repo) ? [filter.repo, ...repos] : repos).map(r => <option key={r}>{r}</option>)}
            </select>
            <input type="search" aria-label={f.search} placeholder={f.searchPh} value={filter.q} onChange={e => setFilter({ ...filter, q: e.target.value })}
              onKeyDown={e => { if (e.key === 'Escape' && filter.q) { e.stopPropagation(); setFilter({ ...filter, q: '' }); } }} />
          </div>
          {SECTIONS.map(table)}
          {away.length > 0 && <div className="prs-hid"><span>{f.hidden(away.length)}{unread > 0 && ` ${f.hiddenReview(unread, away.length)}`}</span>
            <button type="button" className="prs-lk" data-look onClick={() => setFilter({ ...filter, show: 'all' })}>{f.showAll}</button></div>}
          <section aria-labelledby={`${id}-merged`}>
            <div className="prs-sec"><h2 id={`${id}-merged`}>{f.recentlyMerged}</h2><small>{recent.length}</small>
              {recent.length > 0 && <button type="button" className="prs-lk" aria-expanded={unfold} onClick={() => setUnfold(u => !u)}>{unfold ? f.fold : f.unfold}</button>}</div>
            {unfold && recent.map(p => (
              <button key={p.id} type="button" className={`prs-done${p.stale ? ' stale' : ''}`} title={f.rowTip} onClick={e => onOpen(p, e.ctrlKey || e.metaKey)}>
                <b>{p.title}</b><span className="mono">{p.ref}</span><small>{p.repo}</small><small className="at">{f.ago(Math.max(1, Math.floor((at - Date.parse(p.updatedAt)) / 60_000)))}</small>
                <small className={`after ${after[p.id] ? PIPE_TONE[after[p.id]!] : ''}`}>{after[p.id] && after[p.id] !== 'none' && f.targetPipe(p.target, f.pipeState[after[p.id]!].toLowerCase())}</small>
              </button>
            ))}
          </section>
        </>}
      </div>
    </div>
  );
}
