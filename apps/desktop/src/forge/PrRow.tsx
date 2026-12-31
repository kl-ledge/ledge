import type { JSX, MouseEvent } from 'react';
import { prFact, type PipeStatus, type PrSection } from '@ledge/protocol';
import { useI18n } from '../i18n/lang';
import { factAction, factText, factTone, type PrGesture } from './factText';
import type { ShownPr } from './useForge';

/** A login as a name: « lea.martin » reads « Lea Martin ». */
export const personName = (login: string): string => login.split(/[ .]/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase() + w.slice(1)).join(' ') || login;

/** A person's round mark with their initials, ticked once they approved. */
export function Avatar({ login, me, approved = false }: { login: string; me?: string; approved?: boolean }): JSX.Element {
  const { t } = useI18n();
  const mine = login === me;
  return <span className={`prs-av${approved ? ' y' : ''}`} title={mine ? t.forge.you : personName(login)}>{mine ? t.forge.you : personName(login).split(' ').map(w => [...w][0]).join('')}</span>;
}

/** The pipeline's stages as small bars, the same everywhere. */
export const StageBars = ({ stages }: { stages: readonly PipeStatus[] }): JSX.Element =>
  <span className="prs-stg" aria-hidden="true">{stages.map((s, i) => <i key={i} className={s} />)}</span>;

const PIPE_TONE: Record<PipeStatus, string> = { ok: 'ok', fail: 'bad', run: 'info', wait: 'info', skip: 'mut', none: 'mut' };

export interface PrRowProps {
  pr: ShownPr; section: PrSection; now: number;
  /** The agent whose session is on its branch. */
  agent: string | null;
  current: boolean;
  /** The gestures this request allows now. */
  can: ReadonlySet<PrGesture>;
  /** Its shortcut is running. */
  busy: boolean;
  onOpen(right: boolean): void;
  onGesture(g: PrGesture): void;
  /** « Masquer », when this request can be hidden. */
  onHide?(): void;
}

/** One request of the table (docs/mockups/mr-pr/index.html): what it is, who approved it (or who wrote it), its last comment, its
 *  pipeline and its state. A click anywhere opens it, except on its shortcut. */
export function PrRow({ pr, section, now, agent, current, can, busy, onOpen, onGesture, onHide }: PrRowProps): JSX.Element {
  const { t } = useI18n();
  const f = t.forge;
  const ago = (iso: string) => f.ago(Math.max(1, Math.floor((now - Date.parse(iso)) / 60_000)));
  const fact = prFact(pr), tone = factTone(fact), action = factAction(fact, section, can);
  const approved = pr.approvedBy ?? [], given = Math.max(approved.length, pr.approvals.given);
  const required = fact.kind === 'approvals' ? fact.required : pr.approvals.required;
  const name = (login: string) => (login === pr.me ? f.you : personName(login));

  const approval = () => {
    const people = [...new Set([...approved, ...(pr.reviewers ?? [])])].slice(0, 4);
    const text = required ? f.ofRequired(given, required) : given ? f.approved : required === 0 || pr.mergeable ? f.notRequired : f.noApproval;
    return <>
      {people.length > 0 && <span className="prs-r wrap">{people.map(n => <Avatar key={n} login={n} me={pr.me} approved={approved.includes(n)} />)}</span>}
      <small className={given > 0 && given >= (required ?? 0) ? 'ok' : undefined}>{text}{pr.reviewers?.length === 0 && !given ? f.andNoReviewer : ''}</small>
    </>;
  };
  const writer = () => <>
    {pr.author && <span className="prs-r"><Avatar login={pr.author} me={pr.me} /><span>{name(pr.author)}</span></span>}
    <small>{approved.length ? f.approvedBy(approved.map(n => (n === pr.me ? f.byYou : personName(n).split(' ')[0]!)).join(', ')) : given ? f.approved : f.noApprovalYet}</small>
  </>;
  const talk = () => {
    const last = pr.lastComment;
    if (!last && !pr.comments && !pr.openThreads) return <span className="mut">{pr.comments === 0 ? f.noComments : f.nothingOpen}</span>;
    return <>
      {last && <><span className="prs-r"><b>{name(last.author)}</b><small>{ago(last.at)}</small></span><small className="two">{last.text}</small></>}
      <small>{pr.openThreads ? f.fact.threads(pr.openThreads) : pr.comments ? f.commentsClosed(pr.comments) : f.nothingOpen}</small>
    </>;
  };

  const open = (e: MouseEvent) => onOpen(e.ctrlKey || e.metaKey);
  const own = (fn: () => void) => (e: MouseEvent) => { e.stopPropagation(); fn(); };
  return (
    <div className={`prs-tr${current ? ' on' : ''}${pr.stale ? ' stale' : ''}`} role="row" data-pr={pr.id} onClick={open}>
      <div role="cell" className="ttl">
        <b><button type="button" title={f.rowTip} aria-current={current || undefined} onClick={e => { e.stopPropagation(); open(e); }}>{pr.title}</button></b>
        <small><span className="mono">{pr.ref}</span> · {pr.repo}{section === 'mine' && pr.author && pr.me && pr.author !== pr.me ? ` · ${f.from(personName(pr.author).split(' ')[0]!)}` : ''}{agent ? ` · ${agent}` : ''} · {ago(pr.updatedAt)}</small>
      </div>
      <div role="cell" className="appr">{section === 'mine' ? approval() : writer()}</div>
      <div role="cell" className="com">{talk()}</div>
      <div role="cell" className="pipe">
        {!!pr.stages?.length && <StageBars stages={pr.stages} />}
        <small><b className={PIPE_TONE[pr.pipeline]}>{f.pipeState[pr.pipeline]}</b>{pr.pipelineEndedAt ? `, ${ago(pr.pipelineEndedAt)}` : ''}</small>
      </div>
      <div role="cell" className="go">
        <span className={tone}>{factText(fact, t, pr.target)}</span>
        {action ? <button type="button" className="prs-btn" disabled={busy} onClick={own(() => onGesture(action))}>{f.gesture[action]}</button>
          : onHide && <button type="button" className="prs-mute" onClick={own(onHide)}>{f.hide}</button>}
      </div>
    </div>
  );
}
