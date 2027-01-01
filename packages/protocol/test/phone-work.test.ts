import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { parseBoardCards, PhoneClientMessageSchema, PhoneServerMessageSchema } from '../src/index.js';

// Between agents and missions on the phone (docs/contracts/mobile-rework-contract.md, §1, §3, §4).

const AT = '2027-01-01T09:00:00.000Z';
const op = randomUUID();
const takes = (m: unknown) => PhoneClientMessageSchema.safeParse(m).success;
const reads = (m: unknown) => PhoneServerMessageSchema.parse(m);

describe('what the phone asks', () => {
  it('takes the reads and the operations of the contract', () => {
    for (const m of [
      { type: 'pairs.watch' }, { type: 'pair.show', rid: 'r1', a: 's1', b: 's2' },
      { type: 'missions.watch' }, { type: 'mission.show', rid: 'r1', id: 'qitem-1' },
      { type: 'mission.request', op, id: 'req-00000001', text: 'Tidy the shop' },
      { type: 'mission.note', op, card: 'qitem-1', mode: 'say_now', to: 'dev-back@shop', text: 'Go on', noteId: 'note-00000001' },
      { type: 'mission.note', op, card: 'qitem-1', mode: 'relaunch', text: 'Again', noteId: 'note-00000001' }
    ]) expect(takes(m), m.type).toBe(true);
  });

  it('refuses a key it does not know, an empty text, a long rid, a seat that reads as an option and another mode', () => {
    expect(takes({ type: 'pairs.watch', all: true })).toBe(false);
    expect(takes({ type: 'missions.watch', all: true })).toBe(false);
    expect(takes({ type: 'pair.show', rid: 'x'.repeat(65), a: 's1', b: 's2' })).toBe(false);
    expect(takes({ type: 'pair.show', rid: '', a: 's1', b: 's2' })).toBe(false);
    expect(takes({ type: 'mission.request', op, id: 'req-00000001', text: '   ' })).toBe(false);
    expect(takes({ type: 'mission.request', op, id: '../x', text: 'go' })).toBe(false);
    const note = { type: 'mission.note', op, card: 'qitem-1', mode: 'say_now', text: 'x', noteId: 'note-00000001' };
    expect(takes({ ...note, to: '--all@shop' })).toBe(false);
    expect(takes({ ...note, mode: 'comment' })).toBe(false);
  });
});

describe('what the PC answers', () => {
  it('reads what a newer PC adds: an unknown key is dropped, an unknown word is a neutral one', () => {
    expect(reads({ type: 'pairs.state', day: '2027-01-01', links: [{ a: 's1', b: 's2', n: 0, at: AT, open: 2, later: 1 }], later: 1 }))
      .toEqual({ type: 'pairs.state', day: '2027-01-01', links: [{ a: 's1', b: 's2', n: 0, at: AT, open: 2 }] });
    expect(reads({ type: 'pair.detail', rid: 'r1', messages: [], tasks: [], error: 'later' })).toMatchObject({ error: 'unavailable' });
    expect(reads({ type: 'missions.board', openrig: 'later', cards: [], missions: [] })).toMatchObject({ openrig: 'unreachable' });
    expect(reads({ type: 'mission.detail', rid: 'r1', id: 'q', thread: [{ at: AT, by: 'x', text: 'y', kind: 'later' }], tasks: [], reports: [], seats: [], proofs: [] }))
      .toMatchObject({ thread: [{ kind: 'note' }] });
    expect(reads({ type: 'mission.done', op, ok: false, error: 'a_newer_word' })).toMatchObject({ error: 'a_newer_word' });
  });

  it('keeps the cards it understands', () => {
    const good = { id: 'q1', column: 'running', kind: 'working', since: AT, title: 'Tidy', asks: [], updates: 0 };
    const m = reads({ type: 'missions.board', openrig: 'ok', cards: [good, { id: 'q2', column: 'later' }], missions: [] });
    expect(m.type === 'missions.board' && parseBoardCards(m.cards).map(c => c.id)).toEqual(['q1']);
  });

  it('announces the reads in the snapshot, and a session\'s question beside it', () => {
    const daemon = { version: '1.0.0', name: 'pc', pairs: true, missions: true };
    const session = { id: 's1', name: 'Bo', tool: 'claude', project: 'shop', title: 't', state: 'idle', helpers: [], startedAt: AT, lastActivityAt: AT, unread: false, asks: { text: 'Shall I go on?' } };
    const caps = { freeTextAnswer: true };
    const m = reads({ type: 'snapshot', protocol: 1, sessions: [session], capabilities: { claude: caps, codex: caps, cursor: caps, agy: caps, omp: caps }, daemon });
    expect(m).toMatchObject({ daemon: { pairs: true, missions: true }, sessions: [{ asks: { text: 'Shall I go on?' } }] });
  });
});
