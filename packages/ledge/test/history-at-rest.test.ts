import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SessionEvent, ThreadItem } from '@ledge/protocol';
import { History, REST_AFTER_MS } from '../src/daemon/history.js';

const T0 = Date.parse('2027-01-01T10:00:00.000Z');
const at = (s: number) => new Date(T0 + s * 1000).toISOString();
const ev = (name: SessionEvent['name'], extra: Partial<SessionEvent> = {}, s = 0): SessionEvent => ({ name, at: at(s), source: 'hook', ...extra });
const prompt = (n: number, text: string): ThreadItem => ({ kind: 'prompt', id: `prompt-${n}`, at: at(n), turn: n, text });
/** The threads held in memory: what this is about, and what nothing else shows. */
const held = (h: History) => [...(h as unknown as { threads: Map<string, unknown> }).threads.keys()].sort();

let dir: string;
let archived: Set<string>;
const open = () => new History({ dir, atRest: id => archived.has(id) });
const file = (id: string) => join(dir, `${id}.jsonl`);
const journal = (id: string, ...items: ThreadItem[]) => writeFileSync(file(id), items.map(i => JSON.stringify(i) + '\n').join(''));
/** The time a thread at rest stays, then its last writes. */
const wait = async (h: History) => { await vi.advanceTimersByTimeAsync(REST_AFTER_MS); await h.flush(); await vi.advanceTimersByTimeAsync(0); };

beforeEach(() => {
  dir = join(mkdtempSync(join(tmpdir(), 'ledge-')), 'history'); mkdirSync(dir);
  archived = new Set(['old']);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});
afterEach(() => { vi.useRealTimers(); });

describe('threads of archived sessions', () => {
  it('stay on disk at load, and are read when asked for, then let go again', async () => {
    journal('old', prompt(1, 'ancien')); journal('live', prompt(1, 'en cours'));
    const h = open(); await h.load();
    expect(held(h)).toEqual(['live']);
    expect(h.ids().sort()).toEqual(['live', 'old']);
    expect(h.items('old')).toMatchObject([{ text: 'ancien' }]);
    expect(held(h)).toEqual(['live', 'old']);
    await wait(h);
    expect(held(h)).toEqual(['live']);
    expect(h.items('old')).toMatchObject([{ text: 'ancien' }]);
  });

  it('are gone through only if their journal changed since the date asked', async () => {
    journal('old', prompt(1, 'ancien')); journal('older', prompt(1, 'plus ancien')); journal('live', prompt(1, 'en cours'));
    archived.add('older'); utimesSync(file('older'), T0 / 1000 - 86_400, T0 / 1000 - 86_400); utimesSync(file('old'), T0 / 1000, T0 / 1000);
    const h = open(); await h.load();
    expect(Object.fromEntries([...h.since(T0)].map(([id, items]) => [id, items.length]))).toEqual({ live: 1, old: 1 });
    expect(held(h)).toEqual(['live', 'old']);
  });

  it('leave memory once the session is archived, with all that was written', async () => {
    const h = open(); await h.load();
    h.record('s', ev('UserPromptSubmit', { text: 'Bonjour' }));
    h.rest('s'); await wait(h);
    expect(held(h)).toEqual(['s']); // not archived
    archived.add('s'); h.rest('s');
    h.record('s', ev('Stop', { text: 'Fini' }, 1));
    await wait(h);
    expect(held(h)).toEqual([]);
    expect(h.items('s').map(i => i.kind)).toEqual(['prompt', 'reply']);
  });

  it('stay in memory when the session is restored before they go, and go on with their turns when it is after', async () => {
    journal('old', prompt(1, 'un'), prompt(2, 'deux'));
    const h = open(); await h.load();
    h.items('old'); archived.delete('old'); await wait(h);
    expect(held(h)).toEqual(['old']);
    archived.add('old'); h.rest('old'); await wait(h);
    expect(held(h)).toEqual([]);
    archived.delete('old');
    h.record('old', ev('UserPromptSubmit', { text: 'trois' }, 3)); await h.flush();
    expect(h.items('old').map(i => i.id)).toEqual(['prompt-1', 'prompt-2', 'prompt-3']);
    expect(readFileSync(file('old'), 'utf8').trim().split('\n')).toHaveLength(3);
  });

  it('are compacted at their first read, a send the restart lost failed; one sent since is not', async () => {
    const sent: ThreadItem = { kind: 'sent', id: 'm1', at: at(1), turn: 1, to: 'Pim', text: 'salut', status: 'sending', via: 'ledge' };
    journal('old', prompt(1, 'avant'), prompt(1, 'après'), sent);
    const h = open(); await h.load();
    expect(h.items('old')).toMatchObject([{ text: 'après' }, { id: 'm1', status: 'failed' }]);
    await h.flush();
    expect(readFileSync(file('old'), 'utf8').trim().split('\n')).toHaveLength(2);
    h.recordSent('old', { rid: 'm2', at: at(2), to: 'Pim', text: 'encore' });
    await wait(h);
    expect(held(h)).toEqual([]);
    expect(h.items('old').at(-1)).toMatchObject({ id: 'm2', status: 'sending' });
  });

  it('go on with their turns when the first thing after a restart is an event', async () => {
    journal('old', prompt(1, 'un'), prompt(2, 'deux'));
    const h = open(); await h.load();
    archived.delete('old');
    h.record('old', ev('UserPromptSubmit', { text: 'trois' }, 3));
    expect(h.items('old').map(i => i.id)).toEqual(['prompt-1', 'prompt-2', 'prompt-3']);
  });

  it('stay in memory when their journal could not be written', async () => {
    const h = open(); await h.load();
    mkdirSync(file('s')); // a folder in the journal's place: every write fails
    h.record('s', ev('UserPromptSubmit', { text: 'Bonjour' }));
    archived.add('s'); h.rest('s'); await wait(h);
    expect(h.items('s')).toMatchObject([{ text: 'Bonjour' }]);
    expect(held(h)).toEqual(['s']);
  });

  it('read as empty while their journal cannot be read, and again once it can', async () => {
    journal('old', prompt(1, 'ancien'));
    const h = open(); await h.load();
    const text = readFileSync(file('old'), 'utf8'); rmSync(file('old'));
    expect(h.items('old')).toEqual([]);
    appendFileSync(file('old'), text);
    expect(h.items('old')).toMatchObject([{ text: 'ancien' }]);
  });

  it('are forgotten for good when the session is deleted', async () => {
    journal('old', prompt(1, 'ancien'));
    const h = open(); await h.load();
    h.forget('old'); await h.flush();
    expect(h.ids()).toEqual([]); expect(h.items('old')).toEqual([]);
    expect(() => readFileSync(file('old'))).toThrow();
  });
});
