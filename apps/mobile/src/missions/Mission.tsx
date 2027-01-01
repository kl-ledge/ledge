import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { COORDINATOR_SEAT, type BoardCard, type CardTask, type PhoneMissionDetail, type PhoneSession } from '@ledge/protocol';
import { parseReply } from '@ledge/ui/reply/parse';
import { AgentRow } from '../agents/AgentRow';
import { decisionsOf } from '../agents/groups';
import { viewOf } from '../agents/standing';
import { clock } from '../clock';
import { copy, locale } from '../copy';
import { goBack, href, MISSION_TABS, replaceRoute, type MissionTab, type Route } from '../router';
import { LinkStrip } from '../shell/Shell';
import { useMissions, type MissionsStore } from '../state/missions';
import { useMobile, type MobileStore } from '../state/store';
import { iconButtonClass } from '../ui/Button';
import { BackLink } from '../ui/Header';
import { isMockupProof, MissionMockups, useMissionMockups } from '../mockups/Tiles';
import { Icon } from '../ui/icons';
import { ReplyView } from '../ui/ReplyView';
import { kitButtonClass } from '../ui/kit/Controls';
import { useWide } from '../ui/layout';
import { useNow } from '../useNow';
import { tabKeys } from './Board';
import { afterAnswers, cardMoved, newsOf, recipientsOf, seatLabels, seatShown, sessionOfAddress, taskGroups, type MissionEvent, type MissionReport } from './model';
import { Need } from './Need';
import { RelaunchBar, WriteBar } from './Write';

const D = copy.missions.detail;
type Tab = 'activity' | MissionTab;
const TABS: readonly Tab[] = ['activity', ...MISSION_TABS];
/** The latest news shown at once; the rest opens with a tap. */
const NEWS_MAX = 8;
/** The tasks that ended shown at once. */
const ENDED_MAX = 3;

/** A moment of a mission: its time today, its day before. */
function when(iso: string, now: number): string {
  const d = new Date(iso);
  return d.toDateString() === new Date(now).toDateString() ? clock(iso) : d.toLocaleDateString(locale, { day: 'numeric', month: 'short' });
}

/** A link to an agent's session: over the mission on a phone, in its panel on a tablet. */
export function useSessionRoute(id: string): (sessionId: string) => Route {
  const wide = useWide();
  return sessionId => (wide ? { name: 'mission', id, tab: 'agents', sessionId } : { name: 'thread', sessionId });
}

function Report({ report, unseen, now }: { report: MissionReport; unseen: boolean; now: number }) {
  const [open, setOpen] = useState(false);
  const doc = useMemo(() => (open ? parseReply(report.text) : null), [open, report.text]);
  return (
    <div className="or-event">
      <button type="button" aria-expanded={open} aria-label={D.report(report.title)} onClick={() => setOpen(!open)} className="flex min-h-11 w-full items-start gap-2 text-left">
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2 text-body"><b className="font-semibold">{seatShown(report.by)}</b>{unseen && <em className="text-small font-semibold text-info not-italic">{D.unseen}</em>}<span className="ml-auto text-small text-muted">{when(report.at, now)}</span></span>
          <span className="block">{report.title}</span>
        </span>
        <Icon name="chevron" className={`mt-0.5 size-5 flex-none text-muted ${open ? 'rotate-90' : ''}`} />
      </button>
      {doc && <div className="pt-1 text-body"><ReplyView doc={doc} />{report.cut && <p role="note" className="mt-2 text-small text-attention">{D.reportCut}</p>}</div>}
    </div>
  );
}

function eventText(e: MissionEvent): string {
  const E = copy.missions.events;
  switch (e.kind) {
    case 'handoff': return e.to ? E.gave(e.text, seatShown(e.to)) : E.handed(e.text);
    case 'ask': return E.asks(e.text);
    case 'answer': return e.permission === 'allowed' ? E.allowed : e.permission === 'refused' ? E.refused : E.answered(e.text);
    case 'note': return e.to ? E.wrote(seatShown(e.to), e.text) : e.text;
  }
}
/** The person's own address reads « Toi ». */
const byName = (by: string): string => (by === 'ledge@external' ? D.you : seatShown(by));

function Activity({ card, data, unseen, now }: { card: BoardCard | undefined; data: PhoneMissionDetail; unseen: ReadonlySet<string>; now: number }) {
  const [all, setAll] = useState(false);
  const news = newsOf(data);
  const doing = data.tasks.filter(t => t.state === 'running');
  const r = data.request;
  const line = (who: string, what: string, key: string) => <p key={key} className="flex gap-2.5 text-base leading-[1.4375rem]"><i aria-hidden="true" className="mt-[7px] size-[9px] flex-none rounded-full bg-ok" /><span className="min-w-0 [overflow-wrap:anywhere]"><b className="block font-semibold">{who}</b>{what}</span></p>;
  return (
    <>
      {card?.column === 'running' && (doing.length > 0 || card.holder) && (
        <><h3>{D.now}</h3>{doing.length ? doing.map(t => line(seatShown(t.seat), t.text || t.title, t.id)) : line(seatShown(card.holder!.seat), card.holder!.step ?? card.fact ?? card.title, 'holder')}</>
      )}
      <h3>{D.news}</h3>
      {news.length === 0 && <p className="text-body text-muted">{D.noNews}</p>}
      {(all ? news : news.slice(0, NEWS_MAX)).map((n, i) => n.kind === 'report'
        ? <Report key={`r${n.report.id}`} report={n.report} unseen={unseen.has(n.report.id)} now={now} />
        : <div key={`e${n.at}${i}`} className="or-event"><span className="flex items-baseline gap-2 text-body"><b className="font-semibold">{byName(n.event.by)}</b><span className="ml-auto text-small text-muted">{when(n.at, now)}</span></span><span className="whitespace-pre-line">{eventText(n.event)}</span>{n.event.action && <code className="mt-1 block text-meta text-muted [overflow-wrap:anywhere]">{n.event.action}</code>}</div>)}
      {!all && news.length > NEWS_MAX && <button type="button" onClick={() => setAll(true)} className="min-h-11 self-start text-body font-semibold text-muted">{D.allNews(news.length)}</button>}
      <h3>{D.request}</h3>
      {!r ? <p className="text-body text-muted">{D.noRequest}</p> : <p className="text-base whitespace-pre-line [overflow-wrap:anywhere]">{r.text}</p>}
      {!!r?.followups.length && <><h3>{D.followups}</h3>{r.followups.map(f => <p key={f.at} className="text-base whitespace-pre-line [overflow-wrap:anywhere]"><span className="block text-small text-muted">{when(f.at, now)}</span>{f.text}</p>)}</>}
      {r?.answers.map(a => <p key={`${a.at}${a.question}`} className="text-base [overflow-wrap:anywhere]"><span className="block text-small text-muted">{D.yourAnswer(when(a.at, now))}</span><span className="block text-muted">{a.question}</span>{a.permission === 'allowed' ? copy.missions.events.allowed : a.permission === 'refused' ? copy.missions.events.refused : a.text}</p>)}
    </>
  );
}

function Task({ task, session, route, now }: { task: CardTask; session: PhoneSession | undefined; route: (id: string) => Route; now: number }) {
  const T = copy.missions.tasks;
  const [open, setOpen] = useState(false);
  const tone = task.state === 'mine' ? 'text-primary' : task.state === 'running' ? 'text-ok' : 'text-muted';
  return (
    <div className="border-b border-line">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-14 w-full flex-col gap-1 py-3 text-left">
        <span className={`text-base leading-[1.4375rem] font-semibold [overflow-wrap:anywhere] ${open ? '' : 'line-clamp-2'}`}>{task.title}</span>
        <span className="flex w-full flex-wrap gap-x-2 text-small text-muted"><em className={`font-semibold not-italic ${tone}`}>{T.state[task.state]}</em>{seatShown(task.seat)}<span className="ml-auto">{when(task.at, now)}</span></span>
      </button>
      {open && (
        <div className="flex flex-col gap-3 pb-3.5">
          <p className={`text-base whitespace-pre-line [overflow-wrap:anywhere] ${task.text ? '' : 'text-muted'}`}>{task.text || T.noText}</p>
          {session && <a href={href(route(session.id))} className={kitButtonClass({ className: 'min-h-11 self-start' })}>{copy.missions.agents.open(seatShown(task.seat))}</a>}
        </div>
      )}
    </div>
  );
}

function Tasks({ tasks, sessionOf, route, now }: { tasks: readonly CardTask[]; sessionOf: (seat: string) => PhoneSession | undefined; route: (id: string) => Route; now: number }) {
  const T = copy.missions.tasks;
  const [all, setAll] = useState(false);
  const { open, ended } = taskGroups(tasks);
  if (!tasks.length) return <p className="text-body text-muted">{T.empty}</p>;
  const rows = (list: readonly CardTask[]) => list.map(t => <Task key={t.id} task={t} session={sessionOf(t.seat)} route={route} now={now} />);
  return (
    <>
      {open.map(g => <section key={g.state} aria-label={T.groups[g.state]}><h3>{T.groups[g.state]}</h3>{rows(g.tasks)}</section>)}
      {ended.length > 0 && (
        <section aria-label={T.groups.ended}><h3>{T.groups.ended}</h3>{rows(all ? ended : ended.slice(0, ENDED_MAX))}
          {!all && ended.length > ENDED_MAX && <button type="button" onClick={() => setAll(true)} className="flex min-h-12 items-center gap-2 text-body font-semibold text-muted">{T.more(ended.length)}<Icon name="chevron" className="size-4" /></button>}
        </section>
      )}
    </>
  );
}

function Agents({ store, seats, sessionOf, route, now }: { store: MobileStore; seats: PhoneMissionDetail['seats']; sessionOf: (seat: string) => PhoneSession | undefined; route: (id: string) => Route; now: number }) {
  const state = useMobile(store);
  const decisions = decisionsOf(state.daemon?.taskAnswer ? state.tasks.values() : []);
  const label = seatLabels(seats.map(s => s.seat));
  if (!seats.length) return <p className="text-body text-muted">{copy.missions.agents.empty}</p>;
  return (
    <div className="edge">
      {seats.map(({ seat }) => {
        const s = sessionOf(seat);
        return s
          ? <AgentRow key={seat} session={s} view={viewOf(s, now, decisions.get(s.id))} now={now} href={href(route(s.id))} stale={!state.fresh} />
          : <SeatWithout key={seat} name={label(seat)} words={copy.missions.agents.noSession} />;
      })}
    </div>
  );
}
/** An agent OpenRig names but whose session this PC does not show: nothing to open. */
export function SeatWithout({ name, words }: { name: string; words: string }) {
  return (
    <div className="flex items-center gap-[13px] px-5 py-3 text-muted">
      <span aria-hidden="true" className="grid size-[42px] flex-none place-items-center rounded-full border-2 border-dashed border-input"><Icon name="ledge" className="size-5" /></span>
      <span className="min-w-0"><b className="block truncate text-lead font-semibold text-fg">{name}</b><span className="block text-body">{words}</span></span>
    </div>
  );
}

const isWeb = (ref: string) => /^https:\/\//.test(ref);
/** Mockups this phone cannot open: how many, and where they are. */
const Away = ({ n }: { n: number }) => <><b className="block font-semibold">{copy.missions.outs.mockups(n)}</b><span className="text-body text-muted">{copy.missions.outs.mockupsWhere}</span></>;

function Deliverables({ card, proofs, mockups }: { card: string; /** Without the mockups among them. */ proofs: PhoneMissionDetail['proofs']; mockups: number }) {
  const O = copy.missions.outs;
  if (!proofs.length && !mockups) return <p className="text-body text-muted">{O.empty}</p>;
  return (
    <ul className="flex flex-col">
      {mockups > 0 && <li className="pb-4"><MissionMockups card={card} empty={<Away n={mockups} />} /></li>}
      {proofs.map(p => {
        const text = <><span className="flex items-baseline gap-2 text-small text-muted">{O.kind[p.kind] ?? p.kind}{p.state && <span className={`ml-auto font-semibold ${p.state === 'failed' ? 'text-danger-fg' : p.state === 'passed' || p.state === 'merged' ? 'text-ok' : ''}`}>{O.state[p.state] ?? p.state}</span>}</span><b className="block font-semibold">{p.label}</b>{p.ref !== p.label && <span className="block text-small text-muted">{p.ref}</span>}</>;
        return <li key={`${p.kind}${p.ref}`} className="or-event mt-3">{isWeb(p.ref) ? <a href={p.ref} target="_blank" rel="noreferrer" className="block min-h-11">{text}</a> : text}</li>;
      })}
    </ul>
  );
}

/**
 * A mission (mockup of 2027-01-01): what it needs from the person, then its activity, its tasks, its agents and what it gave; under
 * them, words to one of its agents, or a new request once it is delivered. It is read again each time its card says more.
 */
export function Mission({ id, tab = 'activity', missions, store }: { id: string; tab?: Tab; missions: MissionsStore; store: MobileStore }) {
  const state = useMobile(store);
  const m = useMissions(missions);
  const now = useNow();
  const wide = useWide();
  const route = useSessionRoute(id);
  const raw = m.board?.cards.find(c => c.id === id);
  const card = raw && afterAnswers(raw, state.asks ?? [], state.ops);
  const read = m.details[id];
  const data = read?.data;
  const live = state.fresh && !!state.daemon?.missions;

  // A phone may open a mission without passing by the board (a reload, a link): its card comes from there.
  useEffect(() => { missions.follow(); }, [missions]);
  useEffect(() => { if (live) missions.show(id); }, [id, live, missions]);
  const was = useRef(raw);
  useEffect(() => {
    if (live && raw && was.current?.id === raw.id && cardMoved(was.current, raw)) missions.show(id);
    if (raw) was.current = raw;
  }, [raw]);
  // Reading the detail marks its news seen: what was new on opening stays so while it is open.
  const unseen = useRef(new Set<string>());
  for (const r of data?.reports ?? []) if (r.unseen) unseen.current.add(r.id);

  const named = new Map(data?.seats.map(s => [s.seat, s.session]));
  const sessionOf = (seat: string, sessions: ReadonlyMap<string, PhoneSession> = state.sessions): PhoneSession | undefined => {
    const sid = named.get(seat), known = sid ? sessions.get(sid) : undefined;
    // The detail may still name the session that ended before its seat started again.
    return known && known.state !== 'exited' ? known : sessionOfAddress(sessions.values(), seat) ?? known;
  };
  const tasks = data?.tasks ?? [];
  const title = card?.title ?? m.board?.missions.find(x => x.id === id)?.title ?? data?.request?.text.split('\n')[0] ?? D.label;
  // Its mockups are among its rows' evidence: once listed, each counts and shows once.
  const proofs = data?.proofs ?? [];
  const drawn = useMissionMockups((card?.mockups ?? 0) > 0 || proofs.some(p => p.evidenceKey) ? id : null, `${card?.mockups} ${proofs.length}`);
  const files = drawn ? proofs.filter(p => !isMockupProof(drawn, p.evidenceKey)) : proofs;
  const mockups = drawn?.length || (card?.mockups ?? 0);
  const counts: Record<Tab, number> = { activity: 0, tasks: tasks.length, agents: data?.seats.length ?? 0, deliverables: files.length + mockups };
  // On a phone the mission takes the screen: the focus comes with it, on its title. A tablet's panel takes it itself.
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (!wide) heading.current?.focus({ preventScroll: true }); }, []);
  const bar = useRef<HTMLDivElement>(null);
  const choose = (t: Tab) => replaceRoute({ name: 'mission', id, ...(t === 'activity' ? {} : { tab: t }) });
  const move = (by: number) => {
    const next = TABS[(TABS.indexOf(tab) + by + TABS.length) % TABS.length]!;
    choose(next);
    bar.current?.querySelector<HTMLElement>(`[data-tab="${next}"]`)?.focus();
  };

  const error = read?.error;
  // A whole board that no longer has it says so at once; without one, the PC's refusal to read it does.
  const gone = !card && m.live && ((m.board?.openrig === 'ok' && !m.board.partial) || (!!error && error !== 'unavailable' && error !== 'offline'));
  const trouble = gone ? null : error === 'offline' ? D.offline : error === 'unavailable' ? D.unavailable : error ? D.unknown : null;
  const content = ((): ReactNode => {
    if (!data) return trouble || gone ? null : <p role="status" className="text-body text-muted">{live ? D.loading : D.offline}</p>;
    switch (tab) {
      case 'activity': return <Activity card={card} data={data} unseen={unseen.current} now={now} />;
      case 'tasks': return <Tasks tasks={tasks} sessionOf={sessionOf} route={route} now={now} />;
      case 'agents': return <Agents store={store} seats={data.seats} sessionOf={sessionOf} route={route} now={now} />;
      case 'deliverables': return <Deliverables card={id} proofs={files} mockups={mockups} />;
    }
  })();
  const lead = card?.lead && card.lead !== COORDINATOR_SEAT ? D.lead(seatShown(card.lead)) : null;

  return (
    <>
      <header className="flex flex-none items-center gap-2.5 pt-2.5 pb-2">
        {!wide && <BackLink fallback={{ name: 'rigs' }} label={D.back} />}
        <div className="min-w-0 flex-1"><h1 ref={heading} tabIndex={-1} className="line-clamp-2 outline-none text-title leading-[1.4375rem] font-semibold [overflow-wrap:anywhere]">{title}</h1>{lead && <p className="truncate text-small text-muted">{lead}</p>}</div>
        {wide && <button type="button" onClick={() => goBack({ name: 'rigs' })} aria-label={D.close} title={D.close} className={iconButtonClass()}><Icon name="close" /></button>}
      </header>
      <div className="or-mission bleed"><div>
      <main className="bleed min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-5 pt-0.5 pb-6">
        {!wide && <div className="mb-3 empty:hidden"><LinkStrip /></div>}
        {gone && <p role="alert" className="or-need text-body">{D.gone}</p>}
        {card && <Need store={store} card={card} now={now} sessionOf={sessionOf} sessionRoute={route} />}
        {card?.partial && <p className="mt-2 text-small text-muted">{copy.missions.cut}</p>}
        <div ref={bar} role="tablist" aria-label={D.tabsLabel} className="or-tabs" onKeyDown={tabKeys(move)}>
          {TABS.map(t => <button key={t} type="button" role="tab" id={`mission-${t}`} data-tab={t} aria-selected={t === tab} aria-controls="mission-panel" tabIndex={t === tab ? 0 : -1} onClick={() => choose(t)}>{D.tabs[t]}{counts[t] > 0 && ` ${counts[t]}`}</button>)}
        </div>
        <div role="tabpanel" id="mission-panel" aria-labelledby={`mission-${tab}`} className="or-body flex flex-col gap-2.5 pt-4">
          {trouble && <div role="alert" className="flex flex-wrap items-center gap-x-3 text-body text-muted"><span>{trouble}</span>{live && <button type="button" onClick={() => missions.show(id)} className="min-h-11 font-semibold text-fg underline underline-offset-4">{D.retry}</button>}</div>}
          {data?.error === 'partial' && <p role="note" className="text-small text-attention">{D.partial}</p>}
          {content}
        </div>
      </main>
      {card && (card.column === 'delivered'
        ? <RelaunchBar key={id} missions={missions} card={card} live={live} />
        : <WriteBar key={id} missions={missions} card={card} live={live} recipients={recipientsOf(card, data?.seats ?? [], tasks, state.asks ?? [], sessionOf)} />)}
      </div></div>
    </>
  );
}
