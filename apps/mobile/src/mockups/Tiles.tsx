import { useEffect, type ReactNode } from 'react';
import type { HumanAsk, PhoneMockup, PhoneMockupsOf, PhoneSession } from '@ledge/protocol';
import { copy, locale } from '../copy';
import { useMissions, type MissionsStore } from '../state/missions';
import { Icon } from '../ui/icons';
import { useListing, useMissionsStore, useMockups, useThumb } from './context';

/** The most cards an agent's last message shows: the button on top leads to the others. */
const CARDS_MAX = 12;
const seatName = (seat: string): string => seat.split('@')[0] || seat;
/** Who gives a mockup; for one of the project, whose author is unknown, its date. */
export function byline(m: PhoneMockup, agent?: string): string {
  const C = copy.mockups;
  const who = m.source === 'session' ? agent : m.source === 'evidence' ? [...new Set((m.givers?.map(g => g.by) ?? (m.by ? [m.by] : [])).map(seatName))].join(', ') : undefined;
  return who ? C.by(who) : m.at ? C.on(new Date(m.at).toLocaleDateString(locale, { day: 'numeric', month: 'long' })) : '';
}

/** A mockup's picture, or a plain page for one that has none. */
function Thumb({ item }: { item: PhoneMockup }) {
  const { ref, url } = useThumb(item);
  return <span ref={ref} className="mk-thumb" aria-hidden="true">{url ? <img src={url} alt="" draggable={false} /> : <Icon name="mockup" className="size-7" />}</span>;
}

/** One mockup to open. One no longer on the PC says so and opens nothing. */
export function Tile({ item, sub, onOpen }: { item: PhoneMockup; sub?: string; onOpen(): void }) {
  const under = item.missing ? copy.mockups.missing : sub;
  return (
    <button type="button" className="mk-tile" disabled={item.missing} onClick={onOpen}>
      <Thumb item={item} />
      <b className={item.missing ? 'line-through' : undefined}>{item.title}</b>
      {under && <small>{under}</small>}
    </button>
  );
}

/** Opens the reader on `items`, those that can open. */
function useReader(of: PhoneMockupsOf, sessionId?: string) {
  const m = useMockups();
  return (items: readonly PhoneMockup[], item: PhoneMockup) => {
    const there = items.filter(i => !i.missing);
    m?.layers.open({ kind: 'reader', of, items: there, index: Math.max(0, there.indexOf(item)), ...(sessionId ? { sessionId } : {}) });
  };
}

export function Grid({ of, items, sessionId, agent }: { of: PhoneMockupsOf; items: readonly PhoneMockup[]; sessionId?: string; agent?: string }) {
  const open = useReader(of, sessionId);
  return <div className="mk-grid">{items.map(i => <Tile key={i.key} item={i} sub={byline(i, agent)} onOpen={() => open(items, i)} />)}</div>;
}

function Strip({ of, items, sessionId, wide = false, bylines = false }: { of: PhoneMockupsOf; items: readonly PhoneMockup[]; sessionId?: string; wide?: boolean; bylines?: boolean }) {
  const open = useReader(of, sessionId);
  return (
    <div className="mk-strip" role="group" aria-label={copy.mockups.title} data-wide={wide || undefined}>
      {items.map(i => <Tile key={i.key} item={i} {...(bylines ? { sub: byline(i) } : {})} onOpen={() => open(items, i)} />)}
    </div>
  );
}

/** « Maquettes » in an agent's head, with how many it wrote; nothing while it wrote none. `items`: from `useSessionMockups`. */
export function MockupsButton({ session, items }: { session: PhoneSession; items: readonly PhoneMockup[] }) {
  const m = useMockups();
  const n = items.length;
  if (!m || n === 0) return null;
  return (
    <button type="button" data-spare="1" className="mk-button" aria-haspopup="dialog" aria-label={`${copy.mockups.title}, ${n}`} title={copy.mockups.title} onClick={() => m.layers.open({ kind: 'library', sessionId: session.id })}>
      <Icon name="mockup" className="size-[19px]" />{n}
    </button>
  );
}

/** The mockups an agent wrote, as cards after its last message while it waits for the person. */
export function SessionMockupCards({ session, items }: { session: PhoneSession; items: readonly PhoneMockup[] }) {
  return <Strip of={{ session: session.id }} items={items.slice(0, CARDS_MAX)} sessionId={session.id} />;
}

/** The mockups of a mission (« Livrables »). `empty`: what says there is none. */
export function MissionMockups({ card, empty = null }: { card: string; empty?: ReactNode }) {
  const of = { card };
  const l = useListing(of);
  if (!l) return empty;
  if (l.items.length === 0) return l.status === 'loading' ? <p role="status" className="text-body text-muted">{copy.mockups.loading}</p> : l.status === 'failed' ? <ListFailed of={of} /> : empty;
  return <Grid of={of} items={l.items} />;
}

/** A mission's mockups, listed again when `beat` changes; undefined until known, or on a PC that does not say. */
export const useMissionMockups = (card: string | null, beat?: unknown): PhoneMockup[] | undefined => { const l = useListing(card ? { card } : null, beat); return l && (l.status === 'ready' || l.items.length > 0) ? l.items : undefined; };

/** Whether a row's evidence is one of these mockups: it is shown as such, not once more as a file. */
export const isMockupProof = (items: readonly PhoneMockup[], evidenceKey: string | undefined): boolean =>
  evidenceKey !== undefined && items.some(i => i.ref === evidenceKey || !!i.givers?.some(g => g.ref === evidenceKey));

/** The mockups a mission's question is about: those its own seat gives as the question's evidence, several when it gave several. */
export const mockupsOfQuestion = (items: readonly PhoneMockup[], q: { evidenceKey?: string | undefined; seat: string }): PhoneMockup[] =>
  (q.evidenceKey === undefined ? [] : items.filter(i => (i.givers ?? [{ by: i.by, ref: i.ref }]).some(g => g.ref === q.evidenceKey && g.by === q.seat)));

/** They show above the question's answers; nothing when it names none. */
export function QuestionMockups({ card, evidenceKey, seat }: { card: string; evidenceKey?: string | undefined; seat: string }) {
  const of = { card };
  const l = useListing(evidenceKey ? of : null);
  const items = mockupsOfQuestion(l?.items ?? [], { evidenceKey, seat });
  return items.length === 0 ? null : <Strip of={of} items={items} wide bylines={items.length > 1} />;
}

/** The same for a question shown alone, once the board says which mission asks it; nothing while none does. */
export function AskMockups({ ask }: { ask: HumanAsk }) {
  const missions = useMissionsStore();
  return missions && ask.evidenceKey ? <OfMission missions={missions} ask={ask} /> : null;
}
function OfMission({ missions, ask }: { missions: MissionsStore; ask: HumanAsk }) {
  const { board } = useMissions(missions);
  // Opened from a notification, nothing else may have asked for the board yet.
  useEffect(() => missions.follow(), [missions]);
  const card = board?.cards.find(c => c.asks.includes(ask.id));
  return card ? <QuestionMockups card={card.id} evidenceKey={ask.evidenceKey} seat={ask.from.seat} /> : null;
}

/** A list that did not come, and how to ask for it again. */
export function ListFailed({ of }: { of: PhoneMockupsOf }) {
  const m = useMockups();
  const offline = m?.desk.listing(of)?.why === 'offline';
  return (
    <div role="alert" className="flex flex-col items-start gap-3 text-body text-muted">
      <p>{offline ? copy.mockups.listOffline : copy.mockups.listFailed}</p>
      {!offline && <button type="button" className="mk-retry" onClick={() => void m?.desk.load(of, { again: true })}>{copy.mockups.retry}</button>}
    </div>
  );
}
