// The phone's pairs and missions over a real server (docs/contracts/mobile-rework-contract.md): what the server gives the gateway.
import { afterEach, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DEFAULT_DEVICE_PREFS, PhoneServerMessageSchema, type GateStatus, type PhoneServerMessage, type Session } from '@ledge/protocol';
import { DayLinks } from '../src/daemon/dayLinks.js';
import { History } from '../src/daemon/history.js';
import type { BoardRead, BoardService } from '../src/daemon/openrigBoard.js';
import type { GateService } from '../src/daemon/openrigGate.js';
import type { HumanChannelService } from '../src/daemon/openrigHuman.js';
import { startServer } from '../src/daemon/server.js';
import { Store } from '../src/daemon/store.js';
import type { MobileService } from '../src/mobile/service.js';
import type { Tmux } from '../src/tmux.js';
import { RUNNING } from './openrig-fixtures.js';
import { until } from './helpers.js';

const now = new Date().toISOString();
const session = (id: string, x: Partial<Session> = {}): Session => ({ id, name: id, tool: 'claude', cwd: '/w', project: 'w', title: id, tmuxSession: null, state: 'idle', helpers: [], startedAt: now, lastActivityAt: now, source: 'hook_only', ...x });
const tmux = {
  async newSession() {}, async sendText() {}, async sendKeys() {}, async capture() { return ''; }, async hasSession() { return false; }, async listSessions() { return []; },
  async setOption() {}, async killSession() {}, attachArgs: (n: string) => ['attach', n]
} as unknown as Tmux;

let close: (() => Promise<void>) | undefined;
afterEach(async () => { await close?.(); close = undefined; });

it('a phone reads the links and the missions of the server, and its words reach OpenRig as Desktop\'s do', async () => {
  const got: PhoneServerMessage[] = [], bad: string[] = [], acts: unknown[] = [];
  /** How each card's detail was read: with `seenBefore` when it is opened. */
  const details: unknown[] = [];
  /** The gateway is not the only one that listens to the phones. */
  const ears = new Set<(deviceId: string, text: string) => void>();
  const say = (m: unknown) => { for (const hear of ears) hear('dev1', JSON.stringify(m)); };
  const mobile = {
    state: () => ({ enabled: true, relayUrl: 'https://relay.test', account: null, signin: null, signinError: null, link: { state: 'online' }, devices: [{ id: 'dev1', label: 'Pixel', approvedAt: now, online: true }], pairings: [] }),
    onChange: () => () => {}, onMessage: (fn: (deviceId: string, text: string) => void) => { ears.add(fn); return () => { ears.delete(fn); }; }, onRecovery: () => () => {}, handle: async () => {},
    send: async (_d: string, text: string) => { const m = PhoneServerMessageSchema.safeParse(JSON.parse(text)); if (!m.success) { bad.push(m.error.message); return true; } got.push(m.data); return true; },
    revoke: async () => {}, rename() {}, deviceInfo: () => ({ label: 'Pixel', kind: 'phone' }), credential: () => null, setCredential() {}, pushOf: () => null, setPush() {},
    prefsOf: () => DEFAULT_DEVICE_PREFS, setPrefs() {}, relayPushKey: () => 'K1', sendPush: async () => ({ result: 'sent' as const }), pcKey: () => 'pc', stop: async () => {}
  } as unknown as MobileService;
  let cards: BoardRead['cards'] = [{ id: 'q1', column: 'running', kind: 'working', since: now, title: 'Cart', asks: [], updates: 0, holder: { seat: 'dev@shop' } }];
  const board = {
    read: async (): Promise<BoardRead> => ({ openrig: 'ok', missions: [], cards, readAt: new Date().toISOString() }),
    detail: async (id: string, o?: unknown) => { details.push(o); return { id, thread: [], proofs: [], history: [], tasks: [], reports: [] }; },
    asked: () => new Set(), stalledNow: () => [], newsOf: () => undefined, lastRow: () => undefined, sent() {}, sentTo() {}, standing: () => [], missed: () => false, cardOf: () => undefined, missionOf: () => undefined
  } as unknown as BoardService;
  const ready: GateStatus = { state: 'ready', isDefault: true, appAnswers: true };
  const gate = { status: async () => ready, journal: async () => [], follow() {}, stop() {}, close() {}, onChange: () => () => {} } as unknown as GateService;
  const human = { list: async () => ({ channel: { state: 'ready', person: null, slack: false }, asks: [] }), answer: async () => ({ ok: true }), onEvent: () => () => {}, start() {}, stop() {} } as unknown as HumanChannelService;
  const requests = { request: async (m: unknown) => { acts.push(m); return { ok: true, qitemId: 'q9' }; }, note: async (m: unknown, seats: unknown) => { acts.push([m, seats]); return { ok: true }; }, unblock: async () => ({ ok: true }), attach: async () => ({ ok: true }) };
  const dir = mkdtempSync(join(tmpdir(), 'ledge-work-'));
  const store = new Store(), history = new History({ dir: join(dir, 'history') }), dayLinks = new DayLinks({ file: join(dir, 'links.json') });
  await dayLinks.load(() => []);
  store.upsert(session('heir', { relieves: { id: 'old', name: 'old', at: now } }));
  store.upsert(session('old', { state: 'exited', archivedAt: now, handover: { state: 'done', at: now, to: 'heir' } as Session['handover'] }));
  store.upsert(session('pim', { rig: { name: 'shop', seat: 'dev@shop' } as Session['rig'] }));
  history.recordSent('old', { rid: 'm1', at: now, to: 'pim', peer: 'pim', text: 'The cart is done' });
  for (const i of history.items('old')) dayLinks.note('old', i);
  const srv = await startServer({
    store, history, dayLinks, tmux, port: 0, mobile, board, gate, human, requests, boardPollMs: 20,
    openrig: { async state() { return RUNNING; }, runBoundCodex: async () => undefined, closed: async () => ({ rows: [] }), routing: async () => ({ entries: [] }) } as never, goals: { async list() { return { goals: [] }; } } as never
  } as Parameters<typeof startServer>[0]);
  close = async () => { dayLinks.stop(); await srv.close(); };
  const last = <T extends PhoneServerMessage['type']>(type: T) => got.filter((m): m is Extract<PhoneServerMessage, { type: T }> => m.type === type).at(-1);

  say({ type: 'snapshot.request' });
  await until(() => last('snapshot') !== undefined);
  expect(last('snapshot')!.daemon).toMatchObject({ pairs: true, missions: true });

  say({ type: 'pairs.watch' });
  await until(() => last('pairs.state') !== undefined);
  expect(last('pairs.state')!.links).toEqual([{ a: 'heir', b: 'pim', n: 1, at: now, open: 0 }]);
  say({ type: 'pair.show', rid: 'r1', a: 'heir', b: 'pim' });
  await until(() => last('pair.detail') !== undefined);
  expect(last('pair.detail')!.messages).toEqual([expect.objectContaining({ from: 'heir', to: 'pim', text: 'The cart is done' })]);

  say({ type: 'missions.watch' });
  await until(() => last('missions.board') !== undefined);
  say({ type: 'mission.show', rid: 'r2', id: 'q1' });
  await until(() => last('mission.detail') !== undefined);
  expect(last('mission.detail')).toMatchObject({ rid: 'r2', seats: [{ seat: 'dev@shop', session: 'pim' }] });
  // A later change reaches the phone from the daemon's own poll.
  cards = [...cards, { ...cards[0]!, id: 'q2' }];
  await until(() => last('missions.board')!.cards.length === 2);

  say({ type: 'mission.request', op: randomUUID(), id: 'req-00000001', text: 'Tidy' });
  await until(() => last('mission.done') !== undefined);
  expect(acts).toEqual([expect.objectContaining({ type: 'openrig.request', id: 'req-00000001', text: 'Tidy' })]);
  // Words about a card go with the only seats they may reach, and reading them marks nothing seen.
  const opened = details.length;
  say({ type: 'mission.note', op: randomUUID(), card: 'q1', mode: 'say_now', text: 'Go on', noteId: 'note-00000001' });
  await until(() => acts.length === 2);
  expect(acts[1]).toEqual([expect.objectContaining({ type: 'openrig.note', qitemId: 'q1', text: 'Go on' }), ['dev@shop']]);
  expect(details.slice(opened)).toEqual([undefined]);
  expect(bad).toEqual([]);
});
