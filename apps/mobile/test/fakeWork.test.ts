import { describe, expect, it } from 'vitest';
import { parseBoardCards, PhoneServerMessageSchema } from '@ledge/protocol';
import { answerWork, fakeWork, WORK_SESSIONS } from './fakeWork';

const OP = '11111111-1111-4111-8111-111111111111';

describe('the fake PC between agents and for the missions', () => {
  it('answers each message with one the phone reads whole', () => {
    const w = fakeWork();
    const link = w.pairs.links[0]!, asked = [
      { type: 'pairs.watch' }, { type: 'pair.show', rid: 'r', a: link.a, b: link.b }, { type: 'pair.show', rid: 'r', a: 'x', b: 'y' }, { type: 'missions.watch' },
      ...parseBoardCards(w.board.cards).map(c => ({ type: 'mission.show' as const, rid: 'r', id: c.id })),
      { type: 'mission.request', op: OP, id: 'request-1', text: 'Tidy' }, { type: 'mission.note', op: OP, card: 'card-cart', mode: 'say_now', text: 'Stop', noteId: 'note-0001' }
    ] as const;
    for (const m of asked) {
      const said = answerWork(w, m)!;
      expect(said.length, m.type).toBeGreaterThan(0);
      for (const s of said) expect(PhoneServerMessageSchema.parse(s)).toEqual(s);
    }
    // A card the phone would not understand is dropped in silence: none is.
    expect(parseBoardCards(w.board.cards)).toHaveLength(w.board.cards.length);
    expect(w.acts.map(a => a.type)).toEqual(['mission.request', 'mission.note']);
  });

  it('holds together: each link has its detail, each card its own, and each seat a session of the PC', () => {
    const w = fakeWork(), ids = new Set(WORK_SESSIONS.map(s => s.id));
    for (const l of w.pairs.links) {
      expect(l.a < l.b && ids.has(l.a) && ids.has(l.b)).toBe(true);
      const d = w.details[`${l.a}|${l.b}`]!;
      expect(d.tasks.filter(t => t.state === 'open' || t.state === 'taken')).toHaveLength(l.open);
    }
    for (const c of parseBoardCards(w.board.cards)) for (const s of w.missions[c.id]!.seats) if (s.session) expect(ids.has(s.session)).toBe(true);
  });

  it('leaves the other messages to the rest of the fake PC', () => {
    expect(answerWork(fakeWork(), { type: 'snapshot.request' })).toBeNull();
  });
});
