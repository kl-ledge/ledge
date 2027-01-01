import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { BoardCard, HumanAsk } from '@ledge/protocol';
import { clock } from '../clock';
import { copy } from '../copy';
import { pillOf } from '../model/cards';
import { ageLabel } from '../model/requests';
import { href } from '../router';
import { COLUMNS, isLate, seatShown, toneOf, type Column, type ShownCard } from './model';

const M = copy.missions;

/** « 3 min », « 2 h »; under a minute, « à l'instant ». */
export const since = (iso: string, now: number): string => (now - Date.parse(iso) < 60_000 ? copy.home.now : ageLabel(iso, now));

/** What a card's first line says it is: what the person last did about it, until its agent goes on. */
export const labelOf = (c: ShownCard): string => (c.settled ? copy.asks.already : c.sent ? M.sent[c.sent.what] : M.kinds[c.kind]);

/** What a card says under its title: what it waits for, what it does, what it gave. */
export function factOf(c: ShownCard, now: number): string {
  if (c.settled) return '';
  const who = c.holder ? seatShown(c.holder.seat) : '';
  if (c.sent) return M.resuming(seatShown(c.sent.seat));
  if (c.denied) return M.deniedFact(c.denied.text);
  switch (c.kind) {
    case 'stalled': return who ? M.silent(who) : M.nobody;
    case 'unclaimed': return !who ? M.nobody : isLate(c, now) ? M.late(who, ageLabel(c.since, now)) : M.notStarted(who);
    case 'working': return c.fact ?? c.holder?.step ?? '';
    case 'delivered': case 'denied': case 'canceled': return c.fact ?? '';
    default: {
      const w = c.waitsOn;
      if (!w) return c.fact ?? '';
      if (w.kind === 'wake' && w.at) return [w.text, M.wakeAt(clock(w.at))].filter(Boolean).join(' · ');
      return w.kind === 'row' && w.text ? M.waitsFor(w.text) : w.text || c.fact || '';
    }
  }
}

/** A mission's card: what it is and since when, its title, then one fact. The whole card opens it. */
function MissionCard({ card, now, selected, stale }: { card: BoardCard; now: number; selected: boolean; stale: boolean }) {
  const fact = factOf(card, now);
  return (
    <a href={href({ name: 'mission', id: card.id })} className={`or-card ${stale ? 'opacity-60' : ''}`} data-tone={toneOf(card, now)} data-card={card.id} aria-current={selected || undefined}>
      <span className="or-state"><b>{labelOf(card)}</b><span>{since(card.sent?.at ?? card.since, now)}</span></span>
      <span className="line-clamp-3 text-lead leading-[1.4375rem] font-semibold [overflow-wrap:anywhere]">{card.title}</span>
      {fact && (
        <span className="line-clamp-3 text-body text-muted [overflow-wrap:anywhere]">
          {card.kind === 'delivered' && <em className="font-semibold text-ok not-italic">{M.result} </em>}{fact}
        </span>
      )}
      {card.updates > 0 && <span className="text-small font-semibold text-info">{M.news(card.updates)}</span>}
      {card.partial && <span className="text-small text-muted">{M.cut}</span>}
    </a>
  );
}

/** What kind of ask it is, in the board's words. */
export const askKind = (a: HumanAsk): string =>
  a.kind === 'update' ? M.ask.update : a.questions.some(q => q.id === 'permission') ? M.ask.permission : a.goalId ? M.ask.team_choice : pillOf(a) === 'parked' ? M.ask.parked : M.ask.question;

/** An open ask that no mission carries: it opens alone, with its answers. */
function LooseCard({ ask, now, selected, stale }: { ask: HumanAsk; now: number; selected: boolean; stale: boolean }) {
  return (
    <a href={href({ name: 'ask', id: ask.id })} className={`or-card ${stale ? 'opacity-60' : ''}`} data-tone="mine" data-ask={ask.id} aria-current={selected || undefined}>
      <span className="or-state"><b>{askKind(ask)}</b><span>{since(ask.createdAt, now)}</span></span>
      <span className="line-clamp-3 text-lead leading-[1.4375rem] font-semibold [overflow-wrap:anywhere]">{ask.summary}</span>
      <span className="text-body text-muted">{[seatShown(ask.from.seat), ask.from.rig].filter(Boolean).join(' · ')}</span>
    </a>
  );
}

export interface BoardProps {
  columns: Record<Column, BoardCard[]>; loose: readonly HumanAsk[]; now: number;
  /** The last known board, dimmed. */ stale: boolean;
  /** What is open beside it: a mission, an ask. */ selected: string | null;
}
const countOf = (p: BoardProps, c: Column) => p.columns[c].length + (c === 'mine' ? p.loose.length : 0);

function Cards({ column, ...p }: BoardProps & { column: Column }): ReactNode {
  if (!countOf(p, column)) return <p className="px-1 py-6 text-body text-muted">{M.empty}</p>;
  return (
    <div className="or-list">
      {column === 'mine' && p.loose.filter(a => a.kind !== 'update').map(a => <LooseCard key={a.id} ask={a} now={p.now} selected={p.selected === a.id} stale={p.stale} />)}
      {p.columns[column].map(c => <MissionCard key={c.id} card={c} now={p.now} selected={p.selected === c.id} stale={p.stale} />)}
      {column === 'mine' && p.loose.filter(a => a.kind === 'update').map(a => <LooseCard key={a.id} ask={a} now={p.now} selected={p.selected === a.id} stale={p.stale} />)}
    </div>
  );
}

/** A list of tabs the arrows move in: only the chosen one is in the Tab order. */
export function tabKeys(move: (by: number) => void) {
  return (e: KeyboardEvent) => {
    const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (by) { e.preventDefault(); move(by); }
  };
}

/** The column the phone last looked at: coming back from a mission finds it again. */
let lastColumn: Column = 'mine';
export const forgetColumn = (): void => { lastColumn = 'mine'; };

/** The phone's board: the four columns as tabs with their counts, then the cards of one. */
export function PhoneBoard(p: BoardProps) {
  const [column, setColumn] = useState<Column>(lastColumn);
  const tabs = useRef<HTMLDivElement>(null);
  const choose = (c: Column) => { lastColumn = c; setColumn(c); };
  const move = (by: number) => {
    const next = COLUMNS[(COLUMNS.indexOf(column) + by + COLUMNS.length) % COLUMNS.length]!;
    choose(next);
    tabs.current?.querySelector<HTMLElement>(`[data-column="${next}"]`)?.focus();
  };
  return (
    <>
      <div className="or-cols-box"><div ref={tabs} role="tablist" aria-label={M.columnsLabel} className="or-cols" onKeyDown={tabKeys(move)}>
        {COLUMNS.map(c => (
          <button key={c} type="button" role="tab" id={`col-${c}`} data-column={c} aria-selected={c === column} aria-controls="or-column" tabIndex={c === column ? 0 : -1}
            aria-label={M.columnLabel(M.columns[c], countOf(p, c))} onClick={() => choose(c)}><b>{countOf(p, c)}</b>{M.columns[c]}</button>
        ))}
      </div></div>
      <div role="tabpanel" id="or-column" aria-labelledby={`col-${column}`}><Cards column={column} {...p} /></div>
    </>
  );
}

/** The tablet's board: the four columns at once, each scrolling by itself. */
export function WideBoard(p: BoardProps) {
  return (
    <div className="or-board">
      {COLUMNS.map(c => (
        <section key={c} aria-label={M.columnLabel(M.columns[c], countOf(p, c))} data-column={c}>
          <h2 data-tone={c}><i aria-hidden="true" />{M.columns[c]}<small>{countOf(p, c)}</small></h2>
          <Cards column={c} {...p} />
        </section>
      ))}
    </div>
  );
}
