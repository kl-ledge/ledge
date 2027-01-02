/* What a session put to the user, above the message field of its chat (docs/mockups/requests-in-chat): a line for each request put
   away, then the card of the one to answer, or what became of it when it was answered elsewhere. */
import '../styles/requests.css';
import { useEffect, useId, useMemo, useRef, type JSX, type ReactNode } from 'react';
import type { Session, Task } from '@ledge/protocol';
import { Button } from '@ledge/ui/ui/Button';
import { useI18n } from '../i18n/lang';
import { providerOf } from '../workspace/sessionTab';
import { cls } from '../shell/cls';
import { ProviderLogo } from '../ide/ProviderLogo';
import { NoteDecision } from '../tasks/NoteDecision';
import { readDecision } from '../tasks/options';
import { isQuestion } from '../tasks/requests';
import type { TasksApi } from '../tasks/useTasksApi';
import { ReportDecision, type ReportHandlers } from '../report/ReportDecision';
import type { Requests } from './useRequests';

export function RequestCards({ session, requests: r, api, report, fieldless = false }: {
  session: Session; requests: Requests; api: TasksApi; report: ReportHandlers | undefined;
  /** No message field under the cards: an answer that was not sent is read in its card. */
  fieldless?: boolean;
}): JSX.Element | null {
  const { t } = useI18n();
  const c = t.decision;
  const box = useRef<HTMLDivElement>(null);
  // Folding or unfolding with the keyboard keeps the focus on that request: the button pressed is gone.
  const aim = useRef<string | null>(null);
  useEffect(() => {
    if (aim.current === null) return;
    const el = box.current?.querySelector<HTMLElement>(`[data-request="${CSS.escape(aim.current)}"]`);
    aim.current = null;
    (el?.matches('button') ? el : el?.querySelector<HTMLElement>('h2'))?.focus({ preventScroll: true });
  });
  // Answered from the card: the keyboard goes on to the next one, else to the message field, not back to the top of the page.
  const inside = useRef(false), area = useRef<HTMLElement | null>(null);
  const at = r.shown?.id ?? null;
  useEffect(() => {
    if (box.current) area.current = box.current.closest<HTMLElement>('.session-reply');
    const active = document.activeElement;
    if (!inside.current || (active && active !== document.body && active.isConnected)) return;
    inside.current = false;
    (area.current?.querySelector<HTMLElement>('.rq-card h2') ?? area.current?.querySelector<HTMLElement>('form textarea'))?.focus({ preventScroll: true });
  }, [at, r.gone]);
  if (r.lines.length === 0 && !r.shown && !r.gone) return null;
  const { shown, gone } = r;
  const goneTitle = gone?.ended ? c.gone.ended : c.gone.title;
  // Each kind of request puts it first in what scrolls, over its buttons, which stay in view.
  const lead = shown && <h2 tabIndex={-1}>{titleOf(shown, t)}</h2>;
  return (
    <div className="rq" ref={box} onFocus={() => { inside.current = true; }} onBlur={e => { if (e.relatedTarget) inside.current = box.current?.contains(e.relatedTarget as Node) ?? false; }}>
      {r.lines.length > 0 && <div className="rq-lines">{r.lines.map(x => (
        <button key={x.id} type="button" className="rq-line" data-request={x.id} onClick={() => { aim.current = x.id; r.unfold(x.id); }}>
          <i className="rq-dot" aria-hidden="true" /><b>{titleOf(x, t)}</b><u>{c.answer}</u>
        </button>
      ))}</div>}
      {gone ? (
        <section className="rq-card" aria-label={goneTitle}>
          <div className="rq-head"><strong role="status">{goneTitle}</strong></div>
          <div className="rq-body">
            <h2 tabIndex={-1}>{titleOf(gone.task, t)}</h2>
            <p className="rq-aside">{!gone.text ? c.gone.plain : !isQuestion(gone.task) ? c.gone.note : (gone.arrived ? c.gone.arrived : c.gone)[fieldless ? 'quote' : 'answer']}</p>
            {gone.text && (fieldless || !isQuestion(gone.task)) && <blockquote className="nd-quote">{gone.text}</blockquote>}
          </div>
          <div className="rq-acts"><Button variant="outline" size="sm" onClick={r.dismissGone}>{c.gone.close}</Button></div>
        </section>
      ) : shown && (
        <section key={shown.id} className="rq-card" data-request={shown.id} aria-label={headOf(shown, t)}>
          <div className="rq-head">
            <span aria-hidden="true" className="rq-logo"><ProviderLogo provider={providerOf(session.tool)} size={16} /></span>
            <span><strong>{shown.giverName}</strong> {wordsOf(shown, t)}</span>
            <span className="rq-right">
              {r.total > 1 && <span className="rq-of">{c.of(r.index, r.total)}</span>}
              <button type="button" className="rq-later" disabled={r.sending} onClick={() => { aim.current = shown.id; r.fold(shown.id); }}>{c.later}</button>
            </span>
          </div>
          {shown.report ? report && <ReportDecision task={{ ...shown, report: shown.report }} {...report} lead={lead} onStale={() => r.stale(shown)} />
            : shown.brain ? <NoteDecision task={{ ...shown, brain: shown.brain }} api={api} lead={lead} kept={r.kept(shown.id)} onKeep={text => r.keep(shown.id, text)} refused={(reason, text) => r.refused(shown, reason, text)} />
            : <Question task={shown} requests={r} lead={lead} />}
        </section>
      )}
    </div>
  );
}

type Words = ReturnType<typeof useI18n>['t'];
const wordsOf = (x: Task, t: Words): string => {
  const w = t.decision.head;
  if (x.report) return w.report;
  if (x.brain) return x.brain.kind === 'flag' ? w.flag : w.note;
  return readDecision(x.text).options.length > 0 ? w.question : w.free;
};
const headOf = (x: Task, t: Words): string => `${x.giverName} ${wordsOf(x, t)}`;
const titleOf = (x: Task, t: Words): string => {
  if (x.report) return x.report.title;
  if (!x.brain) return x.title;
  const w = t.decision.note.heading;
  return x.brain.kind === 'flag' ? w.flag(x.brain.note) : x.brain.create ? w.create(x.brain.note) : w.add(x.brain.note);
};

/** A question: its text, its choices when it offers some; without any, the message field is the answer. A choice reached by the
 *  keyboard comes into view whole (the browser alone brings its small round); nothing else moves the words, read from their first line. */
function Question({ task, requests: r, lead }: { task: Task; requests: Requests; lead: ReactNode }): JSX.Element {
  const { t } = useI18n();
  const c = t.decision;
  const d = useMemo(() => readDecision(task.text), [task.text]);
  const name = useId();
  const send = () => { if (r.pick !== null) r.send(d.options[r.pick]!); };
  const text = (s: string): ReactNode => s && <p className="rq-aside">{s}</p>;
  return <>
    <div className="rq-body">
      {lead}
      {text(d.before)}
      {text(d.after)}
      {d.options.length > 0 && (
        <div className="rq-options" role="radiogroup" aria-label={c.options}
          onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}>
          {d.options.map((o, i) => (
            <label key={i} className={cls('rq-option', r.pick === i && 'on')}>
              <input type="radio" name={name} checked={r.pick === i} disabled={r.sending} onChange={() => r.choose(i)}
                onKeyUp={e => { if (e.key === 'Tab' || e.key.startsWith('Arrow')) e.currentTarget.closest('label')?.scrollIntoView?.({ block: 'nearest' }); }} />
              <span>{o.charAt(0).toUpperCase() + o.slice(1)}</span>
              {d.recommended === i && <small>{c.recommended}</small>}
            </label>
          ))}
        </div>
      )}
    </div>
    {r.error && <p className="decision-error" role="alert">{r.error === 'silent' ? c.silent : c.failed(r.error.reason)}</p>}
    {d.options.length > 0 && <div className="rq-acts"><Button variant="primary" size="sm" disabled={r.pick === null || r.sending} onClick={send}>{r.sending ? c.sending : c.send}</Button></div>}
  </>;
}
