import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Session, SessionEvent } from '@ledge/protocol';
import { endedIn, readEnds, startBackgroundWatch } from '../src/daemon/backgroundEnds.js';
import { Store } from '../src/daemon/store.js';

const T0 = Date.parse('2026-12-29T16:00:00.000Z');
const at = (min: number) => new Date(T0 + min * 60_000).toISOString();
const note = (task: string, call: string) => `<task-notification>\n<task-id>${task}</task-id>\n<tool-use-id>${call}</tool-use-id>\n<status>completed</status>\n</task-notification>`;
// Shapes from real transcripts (Claude Code 2.1.358; the TaskStop, 2.1.326).
const queued = (min: number, task: string, call: string) => JSON.stringify({ type: 'queue-operation', operation: 'enqueue', timestamp: at(min), content: note(task, call) });
const midTurn = (min: number, task: string, call: string) => JSON.stringify({ type: 'attachment', attachment: { type: 'queued_command', prompt: note(task, call), commandMode: 'task-notification' }, timestamp: at(min) });
const prompted = (min: number, task: string, call: string) => JSON.stringify({ type: 'user', message: { role: 'user', content: note(task, call) }, timestamp: at(min) });
const stopped = (min: number, task: string) => JSON.stringify({ type: 'user', message: { role: 'user', content: [] }, toolUseResult: { message: `Successfully stopped task: ${task} (sleep 300)`, task_id: task, task_type: 'local_bash' }, timestamp: at(min) });
const talk = (min: number, text = 'Bonjour é') => JSON.stringify({ type: 'user', message: { role: 'user', content: text }, timestamp: at(min) });
const quoted = (min: number, task: string, call: string) => JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: note(task, call) }] }, toolUseResult: { stdout: note(task, call) }, timestamp: at(min) });

let dir: string, transcript: string, journalPath: string, watch: ReturnType<typeof startBackgroundWatch> | undefined;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'ledge-ends-')); process.env.LEDGE_HOME = dir; transcript = join(dir, 't.jsonl'); journalPath = join(dir, 'sessions.json'); });
afterEach(() => { watch?.stop(); watch = undefined; rmSync(dir, { recursive: true, force: true }); });
const write = (...lines: string[]) => writeFileSync(transcript, lines.map(l => `${l}\n`).join(''));
const add = (...lines: string[]) => appendFileSync(transcript, lines.map(l => `${l}\n`).join(''));

const base = (): Session => ({ id: 'a', name: 'Ada', tool: 'claude', cwd: '/w', project: 'w', title: 'Ada', tmuxSession: null, state: 'working', helpers: [], startedAt: at(0), lastActivityAt: at(0), source: 'launcher', transcriptPath: transcript });
const left = (n: number, min = n): SessionEvent => ({ name: 'PostToolUse', source: 'hook', at: at(min), tool: 'Bash', toolUseId: `toolu_${n}`, toolInput: { command: `script ${n}`, run_in_background: true }, backgroundTaskId: `b${n}` });
/** A daemon that heard commands 1 to `n` start and the turn end, then stopped; the store of the next one. */
async function restarted(n: number, extra: Partial<Session> = {}): Promise<Store> {
  const before = new Store({ journalPath });
  before.upsert({ ...base(), ...extra });
  for (let i = 1; i <= n; i++) before.apply('a', left(i));
  before.apply('a', { name: 'Stop', source: 'hook', at: at(n + 1) });
  await before.save();
  const after = new Store({ journalPath });
  await after.load();
  return after;
}
const running = (store: Store) => (store.get('a')!.background ?? []).map(c => [c.id, c.since]);
const settle = async (store: Store) => { watch = startBackgroundWatch({ store, intervalMs: 1_000_000 }); await watch.tick(); };
/** Ticks until `done`: the first one, at the start, may still be reading. */
const until = async (done: () => boolean) => { for (let i = 0; i < 300 && !done(); i++) { await watch!.tick(); await new Promise(r => setTimeout(r, 2)); } expect(done()).toBe(true); };

describe('a background command over while the daemon was stopped', () => {
  it.each([['queued', queued(10, 'b1', 'toolu_1')], ['given mid-turn', midTurn(10, 'b1', 'toolu_1')], ['given as a prompt', prompted(10, 'b1', 'toolu_1')], ['stopped by the agent', stopped(10, 'b1')]])(
    'leaves at the next start (%s); the one still running stays, with its date', async (_how, line) => {
      write(talk(0), talk(2));
      const store = await restarted(2);
      expect(running(store)).toHaveLength(2);
      add(line, talk(11));
      await settle(store);
      await until(() => running(store).length === 1);
      expect(running(store)).toEqual([['toolu_2', at(2)]]);
    });

  it('a long one stays, however old, when nothing says it is over: a quoted notification does not', async () => {
    write(talk(0), quoted(5, 'b1', 'toolu_1'), talk(6, `look: ${note('b1', 'toolu_1')}`), queued(7, 'b9', 'toolu_9'), talk(60 * 24 * 9));
    const store = await restarted(1);
    await settle(store);
    for (let i = 0; i < 5; i++) { await watch!.tick(); await new Promise(r => setTimeout(r, 5)); }
    expect(running(store)).toEqual([['toolu_1', at(1)]]);
  });

  it('without a readable transcript, one from the journal leaves after a few tries; one heard since stays', async () => {
    const store = await restarted(1);
    watch = startBackgroundWatch({ store, intervalMs: 1_000_000 });
    store.apply('a', left(2));
    await until(() => running(store).length === 1);
    for (let i = 0; i < 5; i++) await watch.tick();
    expect(running(store)).toEqual([['toolu_2', at(2)]]);
  });

  it('a transcript back in time is read: nothing left early', async () => {
    const store = await restarted(1);
    watch = startBackgroundWatch({ store, intervalMs: 1_000_000 });
    write(talk(0), talk(3));
    for (let i = 0; i < 6; i++) { await watch.tick(); await new Promise(r => setTimeout(r, 5)); }
    expect(running(store)).toEqual([['toolu_1', at(1)]]);
  });
});

it('a hook lost while the daemon runs: the end is read as the transcript grows', async () => {
  write(talk(0));
  const store = new Store({ journalPath });
  store.upsert(base());
  store.apply('a', left(1));
  await settle(store);
  await watch!.tick();
  add(talk(3));
  await watch!.tick();
  expect(running(store)).toHaveLength(1);
  add(queued(4, 'b1', 'toolu_1'));
  await until(() => running(store).length === 0);
  expect(store.get('a')).not.toHaveProperty('background');
});

describe('reading a transcript', () => {
  it('goes back to the date asked, over pieces and lines of more than a megabyte, and not past it', async () => {
    const big = 'é'.repeat(900_000);
    write(queued(0, 'old', 'toolu_old'), talk(1, big), talk(1, big), talk(2, big), queued(5, 'b1', 'toolu_1'), talk(6, big), talk(7, big), talk(8, 'fin'));
    expect((await readEnds(transcript, 0, T0 + 4 * 60_000)).ids).toEqual(['b1', 'toolu_1']);
    expect((await readEnds(transcript, 0, 0)).ids.sort()).toEqual(['b1', 'old', 'toolu_1', 'toolu_old']);
  });

  it('reads no more than its bound', async () => {
    write(queued(1, 'b1', 'toolu_1'), talk(2, 'x'.repeat(5000)), queued(3, 'b2', 'toolu_2'));
    expect((await readEnds(transcript, 0, 0, 2000)).ids).toEqual(['b2', 'toolu_2']);
  });

  it('then only what came since, a line half written left for the next time', async () => {
    write(queued(1, 'b1', 'toolu_1'));
    const first = await readEnds(transcript, 0, 0);
    expect(first.ids).toEqual(['b1', 'toolu_1']);
    const line = queued(2, 'b2', 'toolu_2');
    appendFileSync(transcript, line.slice(0, 80));
    const half = await readEnds(transcript, first.end, 0);
    expect(half).toEqual({ ids: [], end: first.end });
    appendFileSync(transcript, `${line.slice(80)}\n`);
    expect((await readEnds(transcript, half.end, 0)).ids).toEqual(['b2', 'toolu_2']);
    write(queued(3, 'b3', 'toolu_3'));
    expect((await readEnds(transcript, 100_000, 0)).ids).toEqual(['b3', 'toolu_3']);
  });

  it('a line that is not JSON says nothing', () => { expect(endedIn('{"content":"<task-notification>')).toEqual([]); });
});
