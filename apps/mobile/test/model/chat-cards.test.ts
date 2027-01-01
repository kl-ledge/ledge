import { describe, expect, it } from 'vitest';
import type { PhoneSession, ThreadItem } from '@ledge/protocol';
import { AT, notice, prompt, TEXT, wrapped } from '@ledge/ui/test/chatCards';
import { threadItems } from '../../src/model/thread';
import type { Op } from '../../src/state/operations';
import { session } from './fixtures';

const s = session('a', { name: 'Kai' });
const read = (items: ThreadItem[], cut: string[] = [], ops: Record<string, Op> = {}, sessions = new Map<string, PhoneSession>()) => threadItems(items, s, ops, Date.parse(AT), cut, sessions);
const sent = (extra: Partial<Extract<ThreadItem, { kind: 'sent' }>> = {}): ThreadItem => ({ kind: 'sent', id: 's1', at: AT, turn: 1, to: 'Bix', text: 'Relis la branche.', status: 'delivered', ...extra });

describe('what is not plain talk, read as Desktop reads it (@ledge/ui/thread/cards)', () => {
  it('a message, a decision and an event each take their shape', () => {
    const out = read([prompt(TEXT.message, { id: 'p1' }), prompt(TEXT.taskDone, { id: 'p2' }), prompt(wrapped(TEXT.routineRun), { id: 'p3' })]);
    expect(out.map(i => i.kind === 'card' ? [i.key, i.card.shape, i.card.type] : i.kind)).toEqual([['p1', 'bubble', 'message'], ['p2', 'card', 'taskDone'], ['p3', 'line', 'routineRun']]);
  });

  it('what the phone dropped until now shows: a received message and a notice', () => {
    const out = read([{ kind: 'received', id: 'r1', at: AT, turn: 1, from: 'Nova', text: 'C’est prêt.' }, notice(TEXT.undelivered.replace(/<[^>]+>/g, ''), { id: 'n1', status: 'refused', notice: 'delivery', name: 'Vera' })]);
    expect(out.map(i => i.kind === 'card' && i.card.type)).toEqual(['message', 'undelivered']);
  });

  it('the person’s words stay theirs, whatever they quote', () => {
    expect(read([prompt(TEXT.taskDone, { typed: 'person' })])).toMatchObject([{ kind: 'me' }]);
    expect(read([prompt(TEXT.jobDone, { typed: 'person' })])).toMatchObject([{ kind: 'me' }]);
  });

  it('several frames in one prompt are as many cards, each with its own key', () => {
    const out = read([prompt(`${TEXT.taskIn}\n${TEXT.taskRefused}`, { id: 'p' })]);
    expect(out.map(i => i.key)).toEqual(['p', 'p:1']);
  });

  it('commands that ended well in a row are one line; the agent’s words or its actions between two keep them apart', () => {
    const job = (id: string) => prompt(TEXT.jobDone, { id });
    const tool: ThreadItem = { kind: 'tool', id: 't', at: AT, turn: 1, tool: 'Bash', label: 'ls', status: 'success', files: [] };
    expect(read([job('1'), job('2'), job('3')])).toMatchObject([{ key: '1', kind: 'card', card: { type: 'jobs', names: ['Compte les photos', 'Compte les photos', 'Compte les photos'] } }]);
    expect(read([job('1'), tool, job('2')]).map(i => i.kind === 'card' ? i.card.type : i.kind)).toEqual(['job', 'tools', 'job']);
    expect(read([job('1'), prompt(TEXT.jobFailed, { id: '2' }), job('3')]).map(i => i.kind === 'card' && i.card.type)).toEqual(['job', 'job', 'job']);
  });

  it('a text the PC shortened says so on its card', () => {
    expect(read([prompt(TEXT.message, { id: 'p1' })], ['p1'])).toMatchObject([{ kind: 'card', cut: true }]);
  });

  it('a slash command stays the person’s, marked as one, on its way or taken', () => {
    const OP = '11111111-1111-4111-8111-111111111111';
    const op: Op = { op: OP, message: { type: 'session.reply', op: OP, id: 'a', text: '/compact', expect: null }, phase: 'sending', at: AT };
    expect(read([prompt('/compact')])).toMatchObject([{ kind: 'me', text: '/compact', command: true }]);
    expect(read([], [], { [OP]: op })).toMatchObject([{ kind: 'me', command: true, delivery: 'sending' }]);
    expect(read([prompt('/compact')], [], { [OP]: { ...op, phase: 'applied' } })).toMatchObject([{ kind: 'me', command: true, delivery: 'taken' }]);
    expect(read([prompt('/home/me est plein')])[0]).not.toHaveProperty('command');
  });

  it('what the agent wrote to another shows, named as the phone knows it, and says when it did not arrive', () => {
    expect(read([sent()])).toEqual([{ key: 's1', kind: 'sent', to: 'Bix', text: 'Relis la branche.', at: AT }]);
    expect(read([sent({ to: 'uds:/x.sock', peer: 'b', status: 'failed' })], [], {}, new Map([['b', session('b', { name: 'Bix' })]]))).toMatchObject([{ to: 'Bix', failed: true }]);
    expect(read([sent({ to: 'PC:Bix', peer: 'b', status: 'sending', held: { machine: 'PC', why: 'down' } })], [], {}, new Map([['b', session('b', { name: 'Bix' })]]))).toMatchObject([{ to: 'Bix (PC)', waits: { machine: 'PC' } }]);
    expect(read([sent({ helperId: 'h' })])).toEqual([]);
  });

  it('the images that came with a message stay under it, and are not the person’s', () => {
    const images = [{ id: 'a'.repeat(64), mime: 'image/png' as const, width: 40, height: 30, bytes: 10, preview: false }];
    const out = read([prompt(TEXT.message, { id: 'p1', images })]);
    expect(out.map(i => i.kind)).toEqual(['card', 'capture']);
    expect(out[1]).toMatchObject({ key: 'p1:images', images });
  });

  it('an item is read once, however often the thread renders; read again once the PC shortens it or sends it anew', () => {
    const items = [prompt(TEXT.message, { id: 'p1' })];
    const card = (list: ThreadItem[], cut: string[] = []) => { const [i] = read(list, cut); return i!.kind === 'card' ? i!.card : null; };
    const first = card(items);
    expect(first).not.toBeNull();
    expect(card([...items])).toBe(first);
    expect(card(items, ['p1'])).not.toBe(first);
    expect(card([{ ...items[0]! }])).not.toBe(first);
  });

  it('a change of mode is the quiet line Desktop has, not a card, whether the PC sends its mode or is too old to', () => {
    expect(read([notice('Mode passé à Auto', { id: 'n9', mode: { to: 'auto' } })])).toMatchObject([{ kind: 'event', label: 'Mode passé à Auto' }]);
    expect(read([notice('Mode passé à Auto', { id: 'mode-2027-01-01' })])).toMatchObject([{ kind: 'event', label: 'Mode passé à Auto' }]);
  });
});
