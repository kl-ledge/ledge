import { useEffect, useLayoutEffect, useRef, useState, type JSX, type KeyboardEvent } from 'react';
import { LEDGE_GIVER, openDecision, taskClosed, type RoleTarget, type Task } from '@ledge/protocol';
import type { DaemonClient, PeerView } from '@ledge/fleet';
import { Icon, ICONS } from '@ledge/ui/ui/icons';
import { useI18n } from '../i18n/lang';
import { cls } from '../shell/cls';
import { ReportDecision } from '../report/ReportDecision';
import type { TasksApi } from './useTasksApi';
import { NoteDecision } from './NoteDecision';
import { DecisionAnswer } from './DecisionAnswer';
import { sayWhos } from '../session/remote';
import { clock, copyNews, expiredLog, seenText, sinceText } from './news';
import '../styles/rtabs.css';

export { clock };

/** Where the local daemon stands for these lists, which only come from its state: before its first state, gone, or there. */
export type ListState = 'connecting' | 'offline' | 'ready';

/** What a task is to the filters: waiting to be taken (or for the user's answer), under way, or closed whatever its end. */
type Stage = 'open' | 'taken' | 'closed';
const STAGES: readonly Stage[] = ['open', 'taken', 'closed'];
const stageOf = (x: Task): Stage => taskClosed(x) ? 'closed' : x.state === 'taken' ? 'taken' : 'open';
type GiverFilter = 'all' | 'ledge' | 'sessions' | 'decisions';
/** What the list shows: each stage on or off, and whose tasks. */
export type TaskFilters = Readonly<Record<Stage, boolean>> & { readonly giver: GiverFilter };
/** The finished ones are left out: they soon outnumber the others by far. */
export const DEFAULT_FILTERS: TaskFilters = { open: true, taken: true, closed: false, giver: 'all' };
/** Who a task comes from: Ledge, a session for another, or a session asking the user (a decision, owner Ledge). */
const giverOf = (x: Task): Exclude<GiverFilter, 'all'> => x.owner === LEDGE_GIVER ? 'decisions' : x.giver === LEDGE_GIVER ? 'ledge' : 'sessions';
/** A row's mark: a decision awaited from the user, then done, refused or dropped, else under way or waiting. */
const markOf = (x: Task): ['asked' | 'done' | 'bad' | 'taken' | 'open', string] =>
  openDecision(x) ? ['asked', '?'] : x.state === 'done' ? ['done', '✓'] : x.state === 'refused' || x.state === 'dropped' ? ['bad', '!'] : x.state === 'taken' ? ['taken', '●'] : ['open', '○'];

/** The tasks the view lists and counts: all but a routine's request, which Routines answers (its buttons are routine.cmd, not
 *  task.cmd's « Répondre », and the daemon titles it in French only). */
export const shownTasks = (tasks: readonly Task[]): Task[] => tasks.filter(x => !x.routine);
/** The Tasks icon's amber badge (#40 D7): the decisions waiting for the user, an agent's report (D5) among them. */
export const tasksBadge = (tasks: readonly Task[]): number => shownTasks(tasks).filter(openDecision).length;

/** « Connexion… » before the local daemon's first state: in place of the list, no skeleton. */
export function Connecting(): JSX.Element {
  const { t } = useI18n();
  return <div className="rt-empty" role="status"><span className="rt-spin" aria-hidden="true" />{t.tasks.connecting}</div>;
}
/** The local daemon is gone: the last list stays, dimmed, under this banner. */
export function OfflineBanner(): JSX.Element {
  const { t } = useI18n();
  return <div className="rt-banner" role="status"><span className="rt-dot" aria-hidden="true" />{t.tasks.offline}</div>;
}

/** What the report card (issue #9) needs to answer an agent's report from its detail (#40 D5). */
export interface ReportHandlers { client: DaemonClient; desktop: string | null; onEdit(task: string): void; onCreated(n: number, url: string | undefined): void; onOpenUrl(url: string): void }

/**
 * The list and a task's detail (docs/mockups/ledge-ide-tasks-history.html; its filters, docs/mockups/filtre-taches): a filter by
 * state and one by giver, the latest first; a click opens the task in place of the list, « ‹ Tâches » (and Escape) brings the list back at the same place
 * with its filters. An agent's report (#40 D5) is a decision whose detail is its report card.
 */
export function TasksPane({ api, task, filters, onFilters, state, onShow, onRole, report, peer }: {
  api: TasksApi; task: string | null;
  /** Held by the app, so that they last while another view is shown. */
  filters: TaskFilters; onFilters(f: TaskFilters): void; state: ListState; onShow(id: string | null): void; /** Where a proposal about a role is answered: its page. */ onRole?(target: RoleTarget): void; report?: ReportHandlers;
  /** The local daemon's links to other machines (#81): whether a task given to one has news. */
  peer?: PeerView | null;
}): JSX.Element {
  const { t } = useI18n();
  const tasks = shownTasks(api.tasks);
  const c = t.tasks;
  const [answering, setAnswering] = useState<string | null>(null);
  // The list's scroll, kept while a detail replaces it, and given back on the way back.
  const listRef = useRef<HTMLDivElement>(null);
  const statesRef = useRef<HTMLDivElement>(null);
  const scroll = useRef(0);
  const detail = task ? tasks.find(x => x.id === task) : undefined;
  useLayoutEffect(() => { if (!detail && listRef.current) listRef.current.scrollTop = scroll.current; }, [detail]);
  useEffect(() => { setAnswering(null); }, [task]);
  // The detail takes the focus on its way in (the row clicked is gone with the list): Escape brings the list back.
  const backRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (detail) backRef.current?.focus({ preventScroll: true }); }, [detail?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const offline = state === 'offline';
  if (state === 'connecting') return <Connecting />;

  // « de Nova (PC) à VM-test »: a giver or an owner on another machine carries it (#81).
  const from = (x: Task) => sayWhos(c.from, [x.giverName, x.owner === LEDGE_GIVER ? c.you : x.ownerName]);
  if (detail) {
    const asked = openDecision(detail);
    const r = detail.report;
    const news = copyNews(detail, peer);
    // The giver's copy of an open task given to another machine: when its owner's machine last told its state (#81).
    const seenAt = detail.ownerMachine && !taskClosed(detail) && detail.seenAt ? detail.seenAt : null;
    return (
      <section className="rt-detail" aria-label={detail.title}>
        {offline && <OfflineBanner />}
        <button ref={backRef} type="button" className="rt-back" onClick={() => onShow(null)}>‹ {c.back}</button>
        <h3><code>{detail.id}</code> · {detail.title}</h3>
        <span className="rt-meta">{asked ? t.decision.asks(detail.giverName) : <>{from(detail)} · {t.tasks.state[detail.state]}{seenAt && <> · {c.seenAt(seenText(seenAt, t))}</>}</>}</span>
        {news && (
          <div className={cls('set-well rt-news', news.lost ? 'bad' : 'warn')}>
            <Icon d={ICONS.warning.d} size={14} />
            <span>{(news.lost ? c.lostWell : c.noNewsWell)(news.machine, sinceText(news.seenAt, t))}</span>
          </div>
        )}
        {detail.text && !r && <div className="rt-txt">{detail.text}</div>}
        {detail.result && <div><b>{detail.state === 'done' ? c.result : c.reason} :</b> {detail.result}</div>}
        {asked && r && report && <ReportDecision task={{ ...detail, report: r }} {...report} />}
        {asked && !r && detail.brain && <NoteDecision task={{ ...detail, brain: detail.brain }} api={api} />}
        {asked && detail.role && onRole && <button type="button" className="rt-btn pri" disabled={offline} onClick={() => onRole(detail.role!.target)}>{c.seeRole}</button>}
        {asked && !r && !detail.brain && !detail.role && (answering === detail.id && !offline
          ? <DecisionAnswer task={detail} api={api} onClose={() => setAnswering(null)} />
          : <button type="button" className="rt-btn pri" disabled={offline} onClick={() => setAnswering(detail.id)}>{t.decision.answer}</button>)}
        <h4>{c.log}</h4>
        <ul className="rt-log">{detail.log.map((l, i) => {
          const expired = expiredLog(detail, l);
          return <li key={i} className={cls(expired !== null && 'warn')}><small>{clock(l.at)}</small>{l.by} : {expired !== null ? c.expiredLog(expired) : l.what}</li>;
        })}</ul>
      </section>
    );
  }

  const given = tasks.filter(x => filters.giver === 'all' || filters.giver === giverOf(x));
  const count = { open: 0, taken: 0, closed: 0 };
  for (const x of given) count[stageOf(x)]++;
  const list = given.filter(x => filters[stageOf(x)]).reverse();
  /** The buttons that leave with their click hand the focus to a filter, so that the keyboard goes on from there. */
  const change = (f: TaskFilters, to: Stage) => { onFilters(f); statesRef.current?.querySelector<HTMLElement>(`[data-stage=${to}]`)?.focus({ preventScroll: true }); };
  const showClosed = () => change({ ...filters, closed: true }, 'closed');
  /** Why the list is empty, and the way out. */
  const nothing = () => {
    if (filters.open && filters.taken && !filters.closed && count.closed > 0) return <>{c.noneLive}<button type="button" className="rt-btn" onClick={showClosed}>{c.seeClosed(count.closed)}</button></>;
    return <>{STAGES.some(k => filters[k]) ? c.noneFiltered : c.allHidden}<button type="button" className="rt-btn" onClick={() => change(DEFAULT_FILTERS, 'open')}>{c.resetFilters}</button></>;
  };
  const open = (id: string) => { scroll.current = listRef.current?.scrollTop ?? 0; onShow(id); };
  return (
    <div className="rt-pane" aria-label={c.back}>
      {offline && <OfflineBanner />}
      <div ref={statesRef} className="rt-states" role="group" aria-label={c.filters}>
        {STAGES.map(k => <button key={k} type="button" data-stage={k} aria-pressed={filters[k]} onClick={() => onFilters({ ...filters, [k]: !filters[k] })}>{c.stage[k]} <span>{count[k]}</span></button>)}
      </div>
      <label className="rt-giver">{c.giver}
        <select value={filters.giver} onChange={e => onFilters({ ...filters, giver: e.target.value as GiverFilter })}>
          <option value="all">{c.anyGiver}</option><option value="ledge">{c.ledge}</option><option value="sessions">{c.sessions}</option><option value="decisions">{c.decisions}</option>
        </select>
      </label>
      {tasks.length === 0 ? <div className="rt-empty">{c.none}</div>
        : list.length === 0 ? <div className="rt-empty">{nothing()}</div>
          : (
            <div ref={listRef} className={cls('rt-list', offline && 'dim')}>
              {list.map(x => {
                const [k, m] = markOf(x);
                const news = copyNews(x, peer);
                return (
                  <button key={x.id} type="button" className="rt-trow" data-task={x.id} onClick={() => { if (x.role && onRole && openDecision(x)) onRole(x.role.target); else open(x.id); }}>
                    <span className={`mk ${k}`} aria-hidden="true">{m}</span>
                    <b>{x.title}</b>
                    {/* Who gives to whom and the state, apart, so the line wraps rather than cuts them (#81: names carry their machine now). */}
                    <small className="rt-tline"><span className="rt-twho"><code>{x.id}</code> · {x.report && k === 'asked' ? x.giverName : from(x)}</span>
                      {' '}<span className="rt-tstate">· {x.report && k === 'asked' ? <span className="rt-pill">{t.report.pill}</span> : k === 'asked' ? c.yourAnswer : t.tasks.state[x.state]}</span></small>
                    {news && <small className={cls('rt-news', news.lost && 'lost')}>{news.lost && `${c.lost} · `}{c.noNews(news.machine, sinceText(news.seenAt, t))}</small>}
                  </button>
                );
              })}
            </div>
          )}
      {list.length > 0 && !filters.closed && count.closed > 0 && <div className="rt-hidden"><span>{c.closedHidden(count.closed)}</span><button type="button" onClick={showClosed}>{c.showClosed}</button></div>}
    </div>
  );
}

/**
 * « Tâches » as a view of the activity bar (#40 D3, docs/mockups/ledge-remove-chat-d1-d3-d6.html, cards 5 and 6): the title and
 * the open tasks counted, then TasksPane. Escape on a task's detail brings the list back.
 */
export function TasksView({ api, task, filters, onFilters, state, onShow, onRole, report, peer }: Parameters<typeof TasksPane>[0]): JSX.Element {
  const { t } = useI18n();
  const open = shownTasks(api.tasks).filter(x => !taskClosed(x)).length;
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.nativeEvent.isComposing || !task) return;
    e.preventDefault(); e.stopPropagation(); onShow(null);
  };
  return (
    <aside className="ide-tasks" aria-label={t.tasks.back} onKeyDown={onKey}>
      <div className="ide-tasks-h"><span>{t.tasks.back}</span><small>{t.ide.tasksOpen(open)}</small></div>
      <div className="ide-tasks-b">
        <TasksPane api={api} task={task} filters={filters} onFilters={onFilters} state={state} onShow={onShow} {...(onRole ? { onRole } : {})} {...(report ? { report } : {})} peer={peer ?? null} />
      </div>
    </aside>
  );
}
