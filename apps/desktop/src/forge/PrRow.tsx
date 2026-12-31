import type { JSX, MouseEvent } from 'react';
import type { Mandate, PrSection } from '@ledge/protocol';
import { useI18n } from '../i18n/lang';
import { agoText, approvalsOf, Avatar, PIPE_TONE, pipeEnd, StageBars } from './bits';
import { firstName, personName } from './names';
import { deskFact, factAction, factText, factTone, type PrGesture } from './factText';
import type { ShownPr } from './useForge';

export interface PrRowProps {
  pr: ShownPr; section: PrSection; now: number;
  /** The agent whose session is on its branch. */
  agent: string | null;
  /** How many of its agent's texts wait to be sorted. */
  texts?: number;
  /** The last agent it was handed to. */
  mandate?: Mandate | null;
  current: boolean;
  /** The gestures this request allows now. */
  can: ReadonlySet<PrGesture>;
  /** That agent waits for the user's answer. */ waits?: boolean;
  /** Its shortcut is running. */
  busy: boolean;
  onOpen(right: boolean): void;
  onGesture(g: PrGesture): void;
  /** « Masquer », when this request can be hidden. */
  onHide?(): void;
}

/** One request of the table (docs/mockups/mr-pr/index.html): what it is, who approved it (or who wrote it), its last comment, its
 *  pipeline and its state. A click anywhere opens it, except on its shortcut. */
export function PrRow({ pr, section, now, agent, waits, texts = 0, mandate, current, can, busy, onOpen, onGesture, onHide }: PrRowProps): JSX.Element {
  const { t } = useI18n();
  const f = t.forge;
  const ago = (iso: string) => agoText(t, iso, now);
  const fact = deskFact(pr, { mandate, texts, waits }), tone = factTone(fact), action = factAction(fact, section, can);
  const { by: approved, given, met, text: approvals } = approvalsOf(pr, t);
  const name = (login: string) => (login === pr.me ? f.you : personName(login));

  const approval = () => {
    const people = [...new Set([...approved, ...(pr.reviewers ?? [])])].slice(0, 4);
    return <>
      {people.length > 0 && <span className="prs-r wrap">{people.map(n => <Avatar key={n} login={n} me={pr.me} approved={approved.includes(n)} />)}</span>}
      <small className={given > 0 && met ? 'ok' : undefined}>{approvals}{pr.reviewers?.length === 0 && !given ? f.andNoReviewer : ''}</small>
    </>;
  };
  const writer = () => <>
    {pr.author && <span className="prs-r"><Avatar login={pr.author} me={pr.me} /><span>{name(pr.author)}</span></span>}
    <small>{approved.length ? f.approvedBy(approved.map(n => (n === pr.me ? f.byYou : firstName(n))).join(', ')) : given ? f.approved : f.noApprovalYet}</small>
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
  const ended = pipeEnd(pr);
  return (
    <div className={`prs-tr${current ? ' on' : ''}${pr.stale ? ' stale' : ''}`} role="row" data-pr={pr.id} onClick={open}>
      <div role="cell" className="ttl">
        <b><button type="button" title={f.rowTip} aria-current={current || undefined} onClick={e => { e.stopPropagation(); open(e); }}>{pr.title}</button></b>
        <small><span className="mono">{pr.ref}</span> · {pr.repo}{section === 'mine' && pr.author && pr.me && pr.author !== pr.me ? ` · ${f.from(firstName(pr.author))}` : ''}{agent ? ` · ${agent}` : ''} · {ago(pr.updatedAt)}</small>
      </div>
      <div role="cell" className="appr">{section === 'mine' ? approval() : writer()}</div>
      <div role="cell" className="com">{talk()}</div>
      <div role="cell" className="pipe">
        {!!pr.stages?.length && <StageBars stages={pr.stages} />}
        <small><b className={PIPE_TONE[pr.pipeline]}>{f.pipeState[pr.pipeline]}</b>{ended ? `, ${ago(ended)}` : ''}</small>
      </div>
      <div role="cell" className="go">
        <span className={tone}>{factText(fact, t, pr.target, pr.me)}</span>
        {action ? <button type="button" className="prs-btn" disabled={busy} onClick={own(() => onGesture(action))}>{fact.kind === 'texts' ? f.sortTexts : f.gesture[action]}</button>
          : onHide && <button type="button" className="prs-mute" onClick={own(onHide)}>{f.hide}</button>}
      </div>
    </div>
  );
}
