import { useEffect, useState, type JSX } from 'react';
import type { FleetPullRequest } from '@ledge/fleet';
import type { PipeStatus, PrDetail, PrJob } from '@ledge/protocol';
import { useI18n } from '../i18n/lang';
import { agoText, pipeEnd, PIPE_TONE } from './bits';

const MARK: Record<PipeStatus, string> = { ok: '✓', fail: '✕', run: '', wait: '·', skip: '·', none: '·' };
const Mark = ({ status }: { status: PipeStatus }): JSX.Element =>
  status === 'run' ? <span className="prp-spin" aria-hidden="true" /> : <span className={PIPE_TONE[status === 'wait' ? 'none' : status]} aria-hidden="true">{MARK[status]}</span>;
/** The lines of a log worth the eye. */
const LOUD = /failed|ERROR|Error:|FAIL|✕|×/, QUIET = /No files|WARNING/;

/** « Pipeline »: the jobs by stage, the failed one chosen (else the longest), and the end of the chosen one's log. */
export function PrPipelineTab({ pr, detail, now, down, why, busy, onRerun, readLog }: {
  pr: FleetPullRequest; detail: PrDetail; now: number; down: boolean; why?: string; busy: boolean; onRerun(): void;
  /** The end of a job's log. */
  readLog(jobId: string): Promise<string | undefined>;
}): JSX.Element {
  const { t } = useI18n();
  const f = t.forge, jobs = detail.jobs;
  const [chosen, setChosen] = useState<string | null>(null);
  const longest = jobs.reduce<PrJob | undefined>((a, j) => ((j.durationS ?? 0) > (a?.durationS ?? -1) ? j : a), undefined);
  const job = jobs.find(j => j.id === chosen) ?? jobs.find(j => j.status === 'fail') ?? longest;
  // A job no runner took has no log to read.
  const stuck = job?.status === 'fail' && pr.failed?.infra === 'runner' && pr.failed.job === job.name;
  const logOf = job && !stuck && (job.status === 'fail' || job.status === 'ok') ? job.id : null;
  const [log, setLog] = useState<{ id: string; text: string | null } | null>(null);
  useEffect(() => {
    if (!logOf) return;
    let live = true;
    readLog(logOf).then(text => { if (live) setLog({ id: logOf, text: text ?? null }); }, () => { if (live) setLog({ id: logOf, text: null }); });
    return () => { live = false; };
  }, [logOf, readLog]);

  if (!job) return <p className="prp-empty">{f.noPipeline}</p>;
  const stages = [...new Set(jobs.map(j => j.column))].sort((a, b) => a - b).map(c => jobs.filter(j => j.column === c));
  const ended = pipeEnd(pr);
  const text = log?.id === job.id ? log.text : undefined;
  return <>
    <div className="prs-r wrap prp-pipe-h"><h2 className="prp-h bare">{f.pipeline} <span className={PIPE_TONE[pr.pipeline]}>{f.pipeState[pr.pipeline]}</span></h2>
      {ended && <small>{agoText(t, ended, now)}</small>}
      {pr.pipeline === 'fail' && pr.state !== 'merged' && pr.state !== 'closed' && <button type="button" className="prs-btn" disabled={down || busy} title={why} onClick={onRerun}>{f.rerun}</button>}</div>
    <div className="prp-pipe">{stages.map(s => (
      <div key={s[0]!.column}><h3>{s[0]!.columnName}</h3>{s.map(j => (
        <button key={j.id} type="button" className={`prp-job${j.status === 'fail' ? ' bad' : ''}`} aria-pressed={j === job} title={`${j.name} : ${f.pipe[j.status]}`} onClick={() => setChosen(j.id)}>
          <Mark status={j.status} /><span className="mono">{j.name}</span><small>{j.durationS !== undefined && j.status !== 'run' && j.status !== 'wait' ? f.duration(j.durationS) : f.pipe[j.status]}</small>
        </button>
      ))}</div>
    ))}</div>
    <section aria-label={job.name}>
      <h2 className="prp-h bare">{job.name}</h2>
      {stuck ? <div className="prp-sum">{f.stuck(f.host[pr.forge])}</div>
        : job.status === 'run' || job.status === 'wait' ? <small>{f.pipeState[job.status]}</small>
        : job.status !== 'ok' && job.status !== 'fail' ? <small>{f.notRun}</small> : <>
          {job.status === 'ok' && job.durationS !== undefined && <small className="prp-logh">{f.jobOk(f.duration(job.durationS), job === longest && jobs.length > 1)}</small>}
          {text === undefined ? <small>{f.loading}</small> : !text ? <small>{f.noLog}</small> : <>
            <small className="prp-logh">{f.logEnd}</small>
            <div className="prp-log" data-keep-scroll>{text.split('\n').map((l, i) => <div key={i} className={LOUD.test(l) && !QUIET.test(l) ? 'e' : undefined}><i>{i + 1}</i><span>{l || ' '}</span></div>)}</div>
          </>}
        </>}
    </section>
  </>;
}
