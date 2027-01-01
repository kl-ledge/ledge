import {
  COORDINATOR_SEAT, exactAction, runnerRequest, SHELL, type BoardCard, type CardTask, type HumanAnswer, type HumanAsk, type PhoneMissionDetail, type PhoneSession
} from '@ledge/protocol';
import type { Op } from '../state/operations';
import { answerLabel, askEndOf } from '../model/cards';

/*
 * What the missions screens draw from the PC's board (docs/contracts/mobile-rework-contract.md, §4), by the same rules as Desktop's
 * (apps/desktop/src/ide/openrig/missions/model.ts).
 */

export type Column = BoardCard['column'];
export const COLUMNS = ['mine', 'waiting', 'running', 'delivered'] as const satisfies readonly Column[];
/** The person's own address on OpenRig's rows. */
const PERSON = 'ledge@external';

const URGENCY = { critical: 0, urgent: 1, routine: 2 } as const;
const KIND_RANK: Partial<Record<BoardCard['kind'], number>> = { permission: 0, question: 1, team_choice: 2 };
const ms = (iso: string): number => Date.parse(iso) || 0;

/** The board's four columns: « À toi » by urgency, then by kind, then the oldest; the delivered ones, the latest first. */
export function boardColumns(cards: readonly BoardCard[], asks: readonly HumanAsk[]): Record<Column, BoardCard[]> {
  const priority = new Map(asks.map(a => [a.id, URGENCY[a.priority]]));
  const urgency = (c: BoardCard) => Math.min(3, ...c.asks.map(id => priority.get(id) ?? 3));
  const of = (column: Column) => cards.filter(c => c.column === column);
  const oldest = (a: BoardCard, b: BoardCard) => ms(a.since) - ms(b.since);
  return {
    mine: of('mine').sort((a, b) => urgency(a) - urgency(b) || (KIND_RANK[a.kind] ?? 3) - (KIND_RANK[b.kind] ?? 3) || oldest(a, b)),
    waiting: of('waiting').sort(oldest), running: of('running').sort(oldest),
    delivered: of('delivered').sort((a, b) => oldest(b, a))
  };
}

/** The open asks no card of « À toi » carries: shown there by themselves, so that none is out of sight. */
export function looseAsks(asks: readonly HumanAsk[], cards: readonly BoardCard[]): HumanAsk[] {
  const carried = new Set(cards.filter(c => c.column === 'mine').flatMap(c => c.asks));
  return asks.filter(a => !carried.has(a.id)).sort((a, b) => URGENCY[a.priority] - URGENCY[b.priority] || ms(a.createdAt) - ms(b.createdAt));
}

/** What « À toi » counts, on its tab and in the badge: its cards, and the loose asks but a piece of news. */
export const mineCount = (cards: readonly BoardCard[], asks: readonly HumanAsk[]): number =>
  cards.filter(c => c.column === 'mine').length + looseAsks(asks, cards).filter(a => a.kind !== 'update').length;

/** How an ask this phone answered ended, when it did: `sent`, by this phone; `already`, by someone else before it. « Already » after an
 *  answer that may have gone is that very answer. The one rule for the board, its badge and the mission. */
export function settledAs(id: string, ops: Record<string, Op>): 'sent' | 'already' | null {
  const end = askEndOf(id, ops).kind;
  if (end !== 'sent' && end !== 'already') return null;
  const unsure = Object.values(ops).some(o => o.message.type === 'openrig.answer' && o.message.qitemId === id && (o.phase === 'uncertain' || o.rig?.error === 'uncertain'));
  return end === 'already' && !unsure ? 'already' : 'sent';
}

/** A card as the phone draws it. `settled`: what it waited for was settled by someone else, which the PC's next board will say. */
export type ShownCard = BoardCard & { settled?: true };
/** An answer this phone gave moves its card at once, before the PC's next board says so. */
export function afterAnswers(card: BoardCard, asks: readonly HumanAsk[], ops: Record<string, Op>): ShownCard {
  if (card.column !== 'mine' || !card.asks.length || card.denied) return card;
  const open = card.asks.filter(id => settledAs(id, ops) === null), sent = card.asks.filter(id => settledAs(id, ops) === 'sent');
  if (open.length === card.asks.length) return card;
  if (open.length) return { ...card, asks: open };
  if (!sent.length) return { ...card, column: 'waiting', asks: [], settled: true };
  const seat = asks.find(a => sent.includes(a.id))?.from.seat ?? card.holder?.seat ?? '';
  const op = Object.values(ops).filter(o => o.message.type === 'openrig.answer' && sent.includes(o.message.qitemId)).map(o => o.at).sort().at(-1);
  return { ...card, column: 'waiting', asks: [], sent: { at: op ?? card.since, seat, what: 'answered' } };
}

/** The card's own colour: what asks the person, what works, what is stopped. */
export type CardTone = 'mine' | 'running' | 'stuck' | 'waiting' | 'delivered';
export function toneOf(c: BoardCard, now: number): CardTone {
  if (c.column === 'mine') return 'mine';
  if (!c.sent && (c.kind === 'blocked' || c.kind === 'stalled' || isLate(c, now))) return 'stuck';
  return c.column;
}

/** How long a request may stay untaken before its card says since when. */
export const LATE_MS = 5 * 60_000;
export const isLate = (c: Pick<BoardCard, 'kind' | 'since' | 'sent' | 'lead' | 'holder'>, now: number): boolean =>
  c.kind === 'unclaimed' && !c.sent && !!c.lead && !!c.holder && now - ms(c.since) >= LATE_MS;

export const shortSeat = (seat: string): string => seat.split('@')[0] || seat;
const rigOfSeat = (seat: string): string => seat.split('@')[1] ?? '';
/** A seat as the phone names it: « Ledge » for the coordinator, else its short name. */
export const seatShown = (seat: string): string => (seat === COORDINATOR_SEAT ? 'Ledge' : shortSeat(seat));
/** The names of a choice of seats: short, whole where two rigs have a seat of the same name. */
export function seatLabels(seats: readonly string[]): (seat: string) => string {
  const seen = new Map<string, number>();
  for (const s of new Set(seats)) seen.set(seatShown(s), (seen.get(seatShown(s)) ?? 0) + 1);
  return seat => ((seen.get(seatShown(seat)) ?? 0) > 1 ? seat : seatShown(seat));
}
/** The phone's session in a seat (`dev-front@ledge-dev`): the one the PC names, else the one whose rig and role read the same. */
export function sessionOfAddress(sessions: Iterable<PhoneSession>, seat: string): PhoneSession | undefined {
  for (const s of sessions) if (s.rig && s.state !== 'exited' && s.rig.name === rigOfSeat(seat) && s.rig.role?.replace('.', '-') === shortSeat(seat)) return s;
  return undefined;
}

/**
 * Who the write bar may write to: every agent the card shows, the one who has it first, then its lead, then the others, but those
 * stopped on a permission, whose prompt would take the words (Desktop's rule).
 */
export function recipientsOf(card: BoardCard, seats: PhoneMissionDetail['seats'], tasks: readonly CardTask[], asks: readonly HumanAsk[], sessionOf: (seat: string) => PhoneSession | undefined): string[] {
  const all = [...new Set([card.holder?.seat, card.lead, ...tasks.map(t => t.seat), ...seats.map(s => s.seat)])].filter((s): s is string => !!s && s !== PERSON);
  const stuck = new Set([
    ...(card.kind === 'permission' && !card.denied && card.holder ? [card.holder.seat] : []),
    ...tasks.filter(t => t.state === 'mine' && t.kind === 'permission' && !(card.denied && t.seat === card.holder?.seat)).map(t => t.seat),
    ...asks.filter(a => card.asks.includes(a.id) && isPermissionAsk(a)).map(a => a.from.seat),
    ...all.filter(s => { const p = sessionOf(s)?.pending; return !!p && p.kind !== 'question'; })
  ]);
  return all.filter(s => !stuck.has(s));
}

/** What of a card its detail depends on: neither the news seen, nor what its agent does at this moment. */
const gist = ({ updates: _, holder, ...c }: BoardCard): string => JSON.stringify({ ...c, holder: holder?.seat });
/** Whether a pushed card says more than the one before, so that its open detail is read again. */
export const cardMoved = (was: BoardCard, now: BoardCard): boolean => now.updates > was.updates || gist(was) !== gist(now);

// ── What an ask offers ──

type Option = HumanAsk['questions'][number]['options'][number];
/** An option that would let the agent go on without asking again: never offered from a mission. */
const ALWAYS = /always|toujours|remember|permanent|don.?t ask/i;
const ALLOW = /^(?:allow|yes|oui|approve|accept|proceed|once)(?:[-_ ]once)?$/i, DENY = /^(?:deny|refuse|reject|no|non)(?:[-_ ]once)?$/i;
const reads = (o: Option, as: RegExp): boolean => as.test(o.id) || as.test(o.label);
const isAlways = (o: Option): boolean => reads(o, ALWAYS);

/** OpenRig says an ask is a permission by its question's id. */
const PERMISSION_QUESTION = 'permission';
export const isPermissionAsk = (ask: HumanAsk): boolean => ask.questions.some(q => q.id === PERMISSION_QUESTION);

export interface Choice { id: string; label: string | null; as?: 'allow' | 'refuse'; recommended: boolean }
export interface Offer {
  /** The command or the change, as OpenRig quotes it. */ action?: string;
  /** What cannot be read whole is not to be allowed here: `unknown`, the action is missing, cut or masked; `runner`, its agent only
   *  described it; `written`, the agent's own words and choices. */ note?: 'unknown' | 'runner' | 'written';
  choices: Choice[];
  /** The person may answer in their own words. */ words: boolean;
}

/** Whether the seat's own session says that a command is more than its text. OpenRig's queue quotes the text alone; the hook of the agent
 *  that asks knows, and a PC that does not say counts as a yes. The two texts are not compared: one may come cut or masked. */
export const partialOf = (session: PhoneSession | undefined): boolean => {
  const p = session?.pending;
  return !!p && p.source === 'hook' && p.tool === SHELL && !p.whole;
};

/** The body without the action it quotes, which its own block shows. */
export const withoutAction = (body: string): string => body.replace(/\*\*The exact action:\*\*\s*\n(`{3,}|~{3,})[^\n]*\n[\s\S]*?\n\1(?:\n+|$)/, '').trim();

/** What an ask offers for its question `q`: a permission, once or refused and never for good; a question, its choices as written.
 *  `partial`: what is known of the action is not all of it (`partialOf`), so nothing of it is to be allowed here. */
export function offerOf(ask: HumanAsk, q: HumanAsk['questions'][number] | undefined, partial: boolean): Offer {
  if (!isPermissionAsk(ask)) return { choices: (q?.options ?? []).map(o => ({ id: o.id, label: o.label, recommended: o.recommended })), words: true };
  const safe = (q?.options ?? []).filter(o => !isAlways(o));
  const pick = (as: 'allow' | 'refuse', re: RegExp): Choice[] => { const o = safe.find(x => reads(x, re)); return o ? [{ id: o.id, label: null, as, recommended: false }] : []; };
  const runner = runnerRequest(ask);
  if (runner !== null) return { action: runner, note: 'runner', choices: pick('refuse', DENY), words: false };
  const action = exactAction(ask);
  if (action?.whole && !partial) return { action: action.text, choices: [...pick('allow', ALLOW), ...pick('refuse', DENY)], words: false };
  if (!action && !partial && !ask.bodyTruncated && safe.length) return { note: 'written', choices: safe.map(o => ({ id: o.id, label: o.label, recommended: false })), words: false };
  return { ...(action ? { action: action.text } : {}), note: 'unknown', choices: [], words: false };
}

/** Whether `answer` is one the ask offers as things stand now: what the button offered when it was pressed may no longer be. `ask`: its last
 *  version known; without one, a permission's answer cannot be checked, and does not go. */
export function stillOffered(ask: HumanAsk | undefined, answer: HumanAnswer, partial: boolean): boolean {
  if (answer.kind === 'seen') return true;
  if (!ask) return !(answer.kind === 'choice' && answer.questionId === PERMISSION_QUESTION);
  if (!isPermissionAsk(ask)) return true;
  return answer.kind === 'choice' && offerOf(ask, ask.questions.find(q => q.id === answer.questionId), partial).choices.some(c => c.id === answer.optionId);
}

/** The questions of an ask still without an answer, those this phone just gave left out. */
export function openQuestions(ask: HumanAsk, ops: Record<string, Op>): HumanAsk['questions'] {
  const given = new Set(Object.values(ops).flatMap(o => (o.message.type === 'openrig.answer' && o.message.qitemId === ask.id && o.message.answer.kind === 'choice' && o.rig?.ok && o.rig.outcome === 'recorded' ? [o.message.answer.questionId] : [])));
  return ask.questions.filter(q => answerLabel(ask, q.id) === null && !given.has(q.id));
}

/** The asks of a card the person still has to settle, the oldest first. */
export const cardAsks = (card: BoardCard, asks: readonly HumanAsk[]): HumanAsk[] =>
  asks.filter(a => card.asks.includes(a.id)).sort((a, b) => ms(a.createdAt) - ms(b.createdAt));

/** The sessions whose permission the board already counts, in « À toi »: they are not counted a second time beside the agents. */
export function countedSessions(cards: readonly BoardCard[], asks: readonly HumanAsk[], sessions: ReadonlyMap<string, PhoneSession>): Set<string> {
  const seats = new Set([
    ...cards.filter(c => c.column === 'mine' && c.kind === 'permission' && !c.denied && c.holder).map(c => c.holder!.seat),
    ...asks.filter(isPermissionAsk).map(a => a.from.seat)
  ]);
  const ids = [...seats].map(seat => sessionOfAddress(sessions.values(), seat)).filter(s => s?.pending && s.pending.kind !== 'question').map(s => s!.id);
  return new Set(ids);
}

// ── The detail ──

export type MissionEvent = PhoneMissionDetail['thread'][number];
export type MissionReport = PhoneMissionDetail['reports'][number];
/** « Nouvelles »: the reports and what was said, the latest first. A note that only repeats a report's title is left to the report. */
export function newsOf(d: Pick<PhoneMissionDetail, 'thread' | 'reports'>): ({ kind: 'report'; at: string; report: MissionReport } | { kind: 'event'; at: string; event: MissionEvent })[] {
  const titles = new Set(d.reports.map(r => `${r.by}|${r.title.trim()}`));
  return [
    ...d.reports.map(report => ({ kind: 'report' as const, at: report.at, report })),
    ...d.thread.filter(e => !(e.kind === 'note' && titles.has(`${e.by}|${e.text.trim()}`))).map(event => ({ kind: 'event' as const, at: event.at, event }))
  ].map((x, i) => [x, i] as const).sort((a, b) => ms(b[0].at) - ms(a[0].at) || b[1] - a[1]).map(([x]) => x);
}

const OPEN_TASKS = ['mine', 'running', 'waiting'] as const;
/** A mission's tasks: the open ones by what they wait for, then those that ended, the latest first. */
export function taskGroups(tasks: readonly CardTask[]): { open: { state: (typeof OPEN_TASKS)[number]; tasks: CardTask[] }[]; ended: CardTask[] } {
  return {
    open: OPEN_TASKS.map(state => ({ state, tasks: tasks.filter(t => t.state === state) })).filter(g => g.tasks.length > 0),
    ended: tasks.filter(t => t.state === 'done' || t.state === 'canceled').sort((a, b) => ms(b.at) - ms(a.at))
  };
}
