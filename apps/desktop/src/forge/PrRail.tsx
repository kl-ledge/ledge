import type { JSX, ReactNode } from 'react';
import type { FleetPullRequest } from '@ledge/fleet';
import { prFact, sectionOf, type Mandate, type PrDetail } from '@ledge/protocol';
import { useI18n } from '../i18n/lang';
import { AgentCard } from './AgentCard';
import { agoText, pipeEnd, approvalsOf, Avatar, PIPE_TONE, StageBars } from './bits';
import { personName } from './names';
import { factText } from './factText';
import type { PrAgent } from './PrPage';
import { opinionsOf, sameTicket, ticketOf, type MergeCondition } from './states';

/** The page's right column: approvals and opinions, the pipeline, the branch's agent, the requests of the same ticket, and what a merge needs. */
export function PrRail({ pr, detail, conditions, agent, mandate, others, now, onPipeline, onOpenAgent, onOpenPr, onAsk, onCancelMerge }: {
  pr: FleetPullRequest; detail: PrDetail; conditions: readonly MergeCondition[]; agent: PrAgent | null; mandate: Mandate | null; others: readonly FleetPullRequest[]; now: number;
  /** See `AgentCard`. */ onCancelMerge?: (() => void) | null;
  onPipeline(): void; onOpenAgent(): void; onOpenPr(pr: FleetPullRequest): void;
  /** Asks someone to review it. */
  onAsk?(): void;
}): JSX.Element {
  const { t } = useI18n();
  const f = t.forge, name = (login: string) => (login === pr.me ? f.you : personName(login));
  const approvals = approvalsOf(pr, t), open = pr.state !== 'merged' && pr.state !== 'closed', review = sectionOf(pr) === 'review';
  const people = [...new Set([...approvals.by, ...detail.reviewers.map(r => r.name)])];
  const opinions = opinionsOf(detail.threads.flatMap(x => x.comments)), related = sameTicket(pr, others).slice(0, 6);
  const said = (login: string) => {
    const s = approvals.by.includes(login) ? 'approved' : detail.reviewers.find(r => r.name === login)?.state ?? 'pending';
    return <small className={s === 'changes' ? 'bad' : undefined}>{f.reviewer[s]}</small>;
  };
  const text = (c: MergeCondition): string => {
    if (c.ok) return f.met[c.key];
    switch (c.key) {
      case 'approvals': return f.lacking.approvals(c.missing);
      case 'pipeline': return f.lacking.pipeline(f.pipeState[c.state].toLowerCase());
      case 'conflict': return f.fact.conflict(pr.target);
      case 'changes_requested': return f.fact.changes(c.who.map(x => (x === pr.me ? f.byYou : name(x))).join(', '));
      case 'blocked': return c.reason ? factText({ kind: 'blocked', reason: c.reason }, t, pr.target) : f.lacking.forge(f.host[pr.forge]);
      case 'raw': return c.code;
      default: return f.lacking[c.key];
    }
  };
  const ended = pipeEnd(pr);
  const card = (title: ReactNode, body: ReactNode) => <section className="prp-cd"><h2 className="prp-h">{title}</h2><div className="prp-in">{body}</div></section>;
  return (
    <aside className="prp-rail">
      {card(<>{f.col.approval} <span className={approvals.given > 0 && approvals.met ? 'ok' : undefined}>{approvals.text}</span>{onAsk && <button type="button" className="prs-btn q" onClick={onAsk}>{people.length ? f.addReviewer : f.chooseReviewer}</button>}</>, <>
        {people.length ? people.map(n => <div key={n} className="prp-rw"><Avatar login={n} me={pr.me} approved={approvals.by.includes(n)} /><span>{name(n)}</span>{said(n)}</div>) : <small>{f.noReviewer}</small>}
        {opinions.length > 0 && <div className="prp-op"><small>{f.opinions}</small>{opinions.map(o => <div key={o.author} className="prp-rw"><Avatar login={o.author} me={pr.me} /><span>{name(o.author)}</span><small>{f.opinion[o.opinion]}</small></div>)}</div>}
      </>)}
      {card(<>{f.pipeline} <span className={PIPE_TONE[pr.pipeline]}>{f.pipeState[pr.pipeline]}</span>{detail.jobs.length > 0 && <button type="button" className="prs-btn q" onClick={onPipeline}>{f.pipeDetail}</button>}</>,
        pr.pipeline === 'none' && !detail.jobs.length ? <small>{f.noPipeline}</small> : <>{!!pr.stages?.length && <StageBars stages={pr.stages} />}{ended ? <small>{f.ended(agoText(t, ended, now))}</small> : !pr.stages?.length && <small>{f.pipeState[pr.pipeline]}</small>}</>)}
      {(!review || mandate) && <AgentCard agent={agent} mandate={mandate} kind={f.prKind[pr.forge]} host={f.host[pr.forge]} onOpen={onOpenAgent} onCancelMerge={onCancelMerge} />}
      {related.length > 0 && card(<>{f.sameTicket} <span className="prp-tk">{ticketOf(pr)}</span></>, related.map(r => {
        const fact = prFact(r);
        return <button key={r.id} type="button" className="prp-lnk" onClick={() => onOpenPr(r)}><span>{r.title}</span><small>{r.repo} {r.ref} · <span className={fact.kind === 'merged' ? 'ok' : undefined}>{factText(fact, t, r.target, r.me)}</span></small></button>;
      }))}
      {!review && open && card(f.toMerge, <div role="list" aria-label={f.toMerge}>{conditions.map((c, i) => <div key={i} role="listitem" className="prp-rw s"><span className={c.ok ? 'ok' : 'bad'}>{c.ok ? '✓' : '✕'}</span>{text(c)}</div>)}</div>)}
    </aside>
  );
}
