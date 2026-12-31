import { useMemo, useState, type JSX, type ReactNode } from 'react';
import type { FleetPullRequest } from '@ledge/fleet';
import { prFact, type PipeStatus, type PrFile } from '@ledge/protocol';
import { ThreadMarkdown } from '@ledge/ui/documents/markdown';
import type { Messages } from '../i18n/messages';
import { useI18n } from '../i18n/lang';
import { paint, type DiffRow } from './diffModel';
import { personName } from './names';

/** A person's round mark with their initials, ticked once they approved. */
export function Avatar({ login, me, approved = false }: { login: string; me?: string; approved?: boolean }): JSX.Element {
  const { t } = useI18n();
  const mine = login === me;
  return <span className={`prs-av${approved ? ' y' : ''}`} title={mine ? t.forge.you : personName(login)}>{mine ? t.forge.you : personName(login).split(' ').map(w => [...w][0]).join('')}</span>;
}

/** The pipeline's stages as small bars, the same everywhere. */
export const StageBars = ({ stages }: { stages: readonly PipeStatus[] }): JSX.Element =>
  <span className="prs-stg" aria-hidden="true">{stages.map((s, i) => <i key={i} className={s} />)}</span>;

/** The colour a pipeline's state is written in. */
export const PIPE_TONE: Record<PipeStatus, string> = { ok: 'ok', fail: 'bad', run: 'info', wait: 'info', skip: 'mut', none: 'mut' };

/** « il y a 2 h », never less than a minute. */
export const agoText = (t: Messages, iso: string, now: number): string => t.forge.ago(Math.max(1, Math.floor((now - Date.parse(iso)) / 60_000)));

/** When its pipeline ended; nothing while one runs or waits, whose forge may still give the end of the one before. */
export const pipeEnd = (pr: Pick<FleetPullRequest, 'pipeline' | 'pipelineEndedAt'>): string | undefined => (pr.pipeline === 'run' || pr.pipeline === 'wait' ? undefined : pr.pipelineEndedAt);

/** Its approvals: who gave one, how many, how many it needs (undefined when the forge does not tell), and all that in words. */
export function approvalsOf(pr: FleetPullRequest, t: Messages): { by: readonly string[]; given: number; required?: number; met: boolean; text: string } {
  const f = t.forge, fact = prFact(pr), by = pr.approvedBy ?? [], given = Math.max(by.length, pr.approvals.given);
  const required = fact.kind === 'approvals' ? fact.required : pr.approvals.required;
  return { by, given, ...(required !== undefined ? { required } : {}), met: given >= (required ?? 0),
    text: required ? f.ofRequired(given, required) : given ? f.approved : required === 0 || pr.mergeable ? f.notRequired : f.noApproval };
}

/** « +12 −3 ». */
export const Counts = ({ file }: { file: Pick<PrFile, 'added' | 'removed'> }): JSX.Element =>
  <span className="prp-pm">{file.added > 0 && <span className="ok">+{file.added}</span>}{file.added > 0 && file.removed > 0 && ' '}{file.removed > 0 && <span className="bad">−{file.removed}</span>}</span>;

/** A description or a comment, as Markdown; a long one is cut, with « Lire la suite ». The forges' hidden notes (HTML comments) stay hidden. */
export function LongText({ text, max = 520 }: { text: string; max?: number }): JSX.Element {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const shown = useMemo(() => text.replace(/<!--[\s\S]*?-->/g, '').trim(), [text]);
  const long = shown.length > max;
  return <>
    <div className={`prp-md${long && !open ? ' clamp' : ''}`}><ThreadMarkdown text={shown} /></div>
    {long && <button type="button" className="prs-lk prp-more" aria-expanded={open} onClick={() => setOpen(o => !o)}>{open ? t.forge.fold : t.forge.readMore}</button>}
  </>;
}

export const SIGN = { add: '+', del: '−', same: '', hunk: '' } as const;
/** A line of code with its words, strings and comments coloured. */
export const Painted = ({ text }: { text: string }): JSX.Element =>
  <span>{text ? paint(text).map((p, i) => (p.tone ? <span key={i} className={p.tone}>{p.text}</span> : p.text)) : ' '}</span>;
/** One line of a diff: its numbers before and after, its sign, its text; `add`, its « + ». */
export function DiffLine({ row, hit = false, add }: { row: DiffRow; hit?: boolean; add?: ReactNode }): JSX.Element {
  const { t } = useI18n();
  if (row.kind === 'hunk') return <div className="prp-ln hunk">{row.text || (row.new !== undefined ? t.forge.line(row.new) : ' ')}</div>;
  return <div className={`prp-ln ${row.kind}${hit ? ' hit' : ''}`}>{add}<i>{row.old}</i><i>{row.new}</i><span>{SIGN[row.kind]}</span><Painted text={row.text} /></div>;
}
