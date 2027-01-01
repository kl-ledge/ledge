// Between agents and missions on the phone (docs/contracts/mobile-rework-contract.md, §3 and §4): what the daemon already gives Desktop
// (the day's links, the tasks, the threads, the Missions board and its gestures), made to fit a phone's frame and without a path of this PC.
import { randomUUID } from 'node:crypto';
import {
  isArchived, LINKS_MAX, parseBoardCards, PHONE_PAIR_ITEMS_MAX, taskClosed, UNTYPABLE, THREAD_TEXT_MAX, CARD_LINE_MAX, CARD_REPORT_MAX, CARD_TEXT_MAX,
  type BoardCard, type ClientMessage, type OpenRigBoardChanged, type OpenRigCardDetail, type OpenRigNote, type OpenRigNoted, type PhoneClientMessage, type PhoneMissionDetail, type PhoneMissionDone, type PhoneMissionsBoard,
  type PhonePairDetail, type PhonePairLink, type PhonePairMessage, type PhonePairsState, type PhonePairTask, type PhoneServerMessage, type ServerMessage, type Session, type SessionLink, type Task, type ThreadItem
} from '@ledge/protocol';
import type { Outcome, PhoneOperation } from './operations.js';
import { evidenceKey } from './mockups.js';
import { withoutPlaces } from './places.js';
import { clip, pickSet } from './project.js';

/** The room of one message, under `PLAIN_MAX` (655,360 bytes). */
const WORK_BYTES = 600_000;
/** No text is cut shorter than this to make a message fit: past it, the oldest entries go. */
const TEXT_MIN = 300;
/** The most entries of a mission's list, before its size is looked at. */
const ENTRIES_MAX = 500;
/** What is read of a text at most: four times the longest one the phone gets (a report's). */
const SAID_MAX = 4 * CARD_REPORT_MAX;
/** An agent's or a person's name. */
const NAME_MAX = 80;
/** What a card waits on, and the command its agent was refused. */
const WAITS_MAX = 1000, DENIED_MAX = 4000;
/** The changes of a pair's messages and tasks come in bursts: the links are told at most this often. */
const PAIRS_MS = 1000;
/** How long a read of OpenRig waits for the daemon, whose own reads give up first. */
const MISSIONS_WAIT_MS = 30_000;
/** A phone gets at most one board in this time: a busy team changes it all the time, and each is the whole of it. */
const BOARD_MS = 3000;
/** How many notes are remembered by their id, for one sent twice. */
const NOTES_MAX = 200;

/** The message with the longest texts, then the most entries, that fits: `make` is called with less room until it does. */
function fitting<T>(make: (text: number, entries: number) => T, text: number, entries: number): T {
  for (let t = text, n = entries; ; ) {
    const m = make(t, n);
    if (n === 0 || Buffer.byteLength(JSON.stringify(m), 'utf8') <= WORK_BYTES) return m;
    if (t > TEXT_MIN) t = Math.max(TEXT_MIN, t >> 1); else n >>= 1;
  }
}

/** Texts already rid of their paths, kept while one message is made to fit: each try cuts the same ones shorter. */
type Said = Map<string, string>;

/** Cuts texts with an ellipsis, and remembers that it did. No path is looked for far past what any message carries of a text. */
function cutter(said: Said) {
  const c = { cut: false, of(text: string, max: number): string {
    let plain = said.get(text);
    if (plain === undefined) said.set(text, plain = withoutPlaces(clip(text, SAID_MAX).text));
    if (plain.length <= max && text.length <= SAID_MAX) return plain;
    c.cut = true;
    return `${clip(plain, max - 1).text}…`;
  } };
  return c;
}
type Cutter = ReturnType<typeof cutter>;

// ── Between agents ──

/** Who holds an agent's seat now: itself, or the one that relieved it. */
type Heirs = ReadonlyMap<string, string>;
const heir = (heirs: Heirs, id: string): string => heirs.get(id) ?? id;

/** The links the phone shows: the day's messages and the open tasks, between agents it `knows`. */
export function phonePairs(o: { day: string; links: readonly SessionLink[]; tasks: readonly Task[]; heirs: Heirs; knows: (id: string) => boolean }): PhonePairsState {
  const pairs = new Map<string, PhonePairLink>();
  for (const { a, b, n, at } of o.links) if (o.knows(a) && o.knows(b)) pairs.set(`${a}\n${b}`, { a, b, n, at, open: 0 });
  for (const t of o.tasks) {
    const x = heir(o.heirs, t.giver), y = heir(o.heirs, t.owner);
    if (taskClosed(t) || x === y || !o.knows(x) || !o.knows(y)) continue;
    const [a, b] = x < y ? [x, y] : [y, x], key = `${a}\n${b}`, had = pairs.get(key);
    if (!had) pairs.set(key, { a, b, n: 0, at: t.updatedAt, open: 1 });
    else { had.open++; if (had.n === 0 && t.updatedAt > had.at) had.at = t.updatedAt; }
  }
  // The latest stay when there are too many; the order then depends on the pairs alone, so that the same links are the same message.
  const latest = [...pairs.values()].sort((p, q) => q.at.localeCompare(p.at));
  return fitting((_text, n) => ({ type: 'pairs.state' as const, day: o.day, ...(latest.length > n ? { partial: true as const } : {}), links: latest.slice(0, n).sort((p, q) => p.a.localeCompare(q.a) || p.b.localeCompare(q.b)) }), 0, LINKS_MAX);
}

/** A message of the agent itself. Desktop's conversation of a pair leaves out a helper's, and OpenRig's, which its links do count. */
const own = (i: Extract<ThreadItem, { kind: 'sent' | 'received' }>): boolean => i.helperId === undefined && !i.rig;

/** What two agents wrote to each other, each message once although both threads have it, those of the sessions they relieved included. */
function pairMessages(a: string, b: string, sessions: readonly string[], heirs: Heirs, thread: (id: string) => readonly ThreadItem[] | undefined): PhonePairMessage[] {
  const out: PhonePairMessage[] = [], seats = new Set([a, b]);
  /** The items the sent ones already stand for, as `<session>/<item>`. */
  const told = new Set<string>();
  const mine = sessions.filter(id => seats.has(heir(heirs, id)));
  const between = (id: string, peer: string | undefined): peer is string => peer !== undefined && seats.has(heir(heirs, peer)) && heir(heirs, peer) !== heir(heirs, id);
  for (const id of mine) for (const i of thread(id) ?? []) {
    if (i.kind !== 'sent' || !own(i) || !between(id, i.peer)) continue;
    told.add(`${id}/${i.id}`);
    if (i.received !== undefined) told.add(`${i.peer}/${i.received}`);
    // One that never arrived was not said.
    if (i.status !== 'failed') out.push({ id: `${id}/${i.id}`, from: heir(heirs, id), to: heir(heirs, i.peer), at: i.at, ...(i.summary ? { summary: i.summary } : {}), text: i.text });
  }
  for (const id of mine) for (const i of thread(id) ?? []) {
    if (i.kind !== 'received' || !own(i) || !between(id, i.peer) || told.has(`${id}/${i.id}`) || (i.sent !== undefined && told.has(`${i.peer}/${i.sent}`))) continue;
    out.push({ id: `${id}/${i.id}`, from: heir(heirs, i.peer), to: heir(heirs, id), at: i.at, text: i.text });
  }
  return out.sort((x, y) => y.at.localeCompare(x.at));
}

/** The answer to `pair.show` for two agents the phone knows. */
export function phonePair(rid: string, a: string, b: string, o: { sessions: readonly string[]; tasks: readonly Task[]; heirs: Heirs; thread: (id: string) => readonly ThreadItem[] | undefined }): PhonePairDetail {
  const messages = pairMessages(a, b, o.sessions, o.heirs, o.thread);
  const tasks = o.tasks.filter(t => { const x = heir(o.heirs, t.giver), y = heir(o.heirs, t.owner); return (x === a && y === b) || (x === b && y === a); })
    .sort((x, y) => Number(taskClosed(x)) - Number(taskClosed(y)) || y.updatedAt.localeCompare(x.updatedAt));
  const said: Said = new Map();
  return fitting((text, n) => {
    const shownMessages = messages.slice(0, n).map((m): PhonePairMessage => {
      const c = cutter(said);
      const words = { ...(m.summary !== undefined ? { summary: c.of(m.summary, TEXT_MIN) } : {}), text: c.of(m.text, text) };
      return { id: m.id, from: m.from, to: m.to, at: m.at, ...words, ...(c.cut ? { cut: true as const } : {}) };
    });
    const shownTasks = tasks.slice(0, n).map((t): PhonePairTask => {
      const c = cutter(said);
      const names = { giver: c.of(t.giverName, NAME_MAX), owner: c.of(t.ownerName, NAME_MAX) };
      const log = t.log.slice(-n).map(e => ({ at: e.at, ...(e.op ? { op: e.op } : {}), by: c.of(e.by, NAME_MAX) }));
      if (log.length < t.log.length) c.cut = true;
      const words = { title: c.of(t.title, TEXT_MIN), ...(t.text !== undefined ? { text: c.of(t.text, text) } : {}), ...(t.result !== undefined ? { result: c.of(t.result, text) } : {}) };
      return {
        id: t.id, giver: heir(o.heirs, t.giver), giverName: names.giver, owner: heir(o.heirs, t.owner), ownerName: names.owner, state: t.state, ...words,
        at: t.at, updatedAt: t.updatedAt, log, ...(c.cut ? { cut: true as const } : {})
      };
    });
    const more = shownMessages.length < messages.length || shownTasks.length < tasks.length;
    return { type: 'pair.detail' as const, rid, messages: shownMessages, tasks: shownTasks, ...(more ? { more: true as const } : {}) };
  }, THREAD_TEXT_MAX, PHONE_PAIR_ITEMS_MAX);
}

// ── Missions ──

/** Desktop's board for the phone: never the gate, the refusals before the last one, nor a path. */
export function phoneBoard(b: Omit<OpenRigBoardChanged, 'type' | 'requestId' | 'machineId'>): PhoneMissionsBoard {
  // The board lists what waits on the person first and « Livré » last, so what goes to make room is what ended.
  const cards = parseBoardCards(b.cards), said: Said = new Map();
  return fitting((text, n) => {
    const c = cutter(said);
    /** A card whose words were cut is `partial`, as one the daemon read in part. */
    const card = (x: BoardCard): BoardCard => { const c = cutter(said), shown = words(x, c); return c.cut ? { ...shown, partial: true } : shown; };
    const words = (x: BoardCard, c: Cutter): BoardCard => ({
      id: x.id, column: x.column, kind: x.kind, since: x.since, title: c.of(x.title, CARD_LINE_MAX), asks: x.asks, updates: x.updates,
      ...pickSet(x, ['mission', 'holder', 'stalledSince', 'partial', 'loose', 'lead', 'row', 'sent', 'stamp', 'mockups', 'issue']),
      ...(x.waitsOn ? { waitsOn: { ...x.waitsOn, text: c.of(x.waitsOn.text, Math.min(text, WAITS_MAX)) } } : {}),
      ...(x.fact !== undefined ? { fact: c.of(x.fact, CARD_LINE_MAX) } : {}),
      ...(x.denied ? { denied: { tool: x.denied.tool, text: c.of(x.denied.text, text), ...(x.denied.reason !== undefined ? { reason: c.of(x.denied.reason, Math.min(text, WAITS_MAX)) } : {}), at: x.denied.at } } : {}),
      ...(x.news ? { news: { ...x.news, title: c.of(x.news.title, CARD_LINE_MAX) } } : {})
    });
    const missions = b.missions.slice(0, n).map(m => ({ id: m.id, title: c.of(m.title, CARD_LINE_MAX) }));
    return {
      type: 'missions.board' as const, openrig: b.openrig, cards: cards.slice(0, n).map(card), missions,
      ...(b.coordinator ? { coordinator: b.coordinator } : {}), ...(b.partial || n < cards.length || n < b.missions.length || c.cut ? { partial: true } : {}), ...(b.readAt !== undefined ? { readAt: b.readAt } : {})
    };
  }, DENIED_MAX, Math.max(cards.length, b.missions.length));
}

/** A card's detail for the phone. What is cut or left out makes it `partial`, as on Desktop. */
export function phoneMission(rid: string, d: Omit<OpenRigCardDetail, 'type' | 'requestId' | 'machineId'>, seats: PhoneMissionDetail['seats']): PhoneMissionDetail {
  const said: Said = new Map();
  return fitting((text, n) => {
    const c = cutter(said);
    const line = (t: string) => c.of(t, CARD_LINE_MAX), settled = (x: { permission?: 'allowed' | 'refused' | undefined; action?: string | undefined }) => ({ ...pickSet(x, ['permission']), ...(x.action !== undefined ? { action: line(x.action) } : {}) });
    const first = <T>(all: readonly T[]): T[] => { if (all.length > n) c.cut = true; return all.slice(0, n); };
    /** The newest of a list whose oldest come first. */
    const newest = <T>(all: readonly T[]): T[] => { if (all.length > n) c.cut = true; return n ? all.slice(-n) : []; };
    const out = {
      type: 'mission.detail' as const, rid, id: d.id,
      thread: newest(d.thread).map(e => ({ at: e.at, by: e.by, text: c.of(e.text, text), kind: e.kind, ...pickSet(e, ['to']), ...settled(e) })),
      tasks: first(d.tasks ?? []).map(t => ({ id: t.id, title: line(t.title), seat: t.seat, state: t.state, at: t.at, ...pickSet(t, ['kind', 'loose']), ...(t.text !== undefined ? { text: line(t.text) } : {}) })),
      ...(d.request ? { request: {
        at: d.request.at, text: c.of(d.request.text, text), followups: newest(d.request.followups).map(f => ({ at: f.at, text: c.of(f.text, text) })),
        answers: newest(d.request.answers).map(x => ({ at: x.at, question: c.of(x.question, text), text: c.of(x.text, text), ...settled(x) }))
      } } : {}),
      // A report is what the person opens the card to read: it keeps four times the room of a line of the thread.
      reports: first(d.reports ?? []).map(r => { const own = cutter(said), words = own.of(r.text, text * 4); if (own.cut) c.cut = true;
        return { id: r.id, at: r.at, by: r.by, title: line(r.title), text: words, ...(r.cut || own.cut ? { cut: true as const } : {}), ...pickSet(r, ['unseen']) }; }),
      seats: first(seats), proofs: first(d.proofs).map(p => ({ kind: p.kind, label: line(p.label), ref: c.of(p.ref, WAITS_MAX), ...pickSet(p, ['state']),
        // Of the evidence as its row gives it: once its places are taken out or its end cut, it names nothing any more.
        ...(p.kind === 'evidence' ? { evidenceKey: evidenceKey(p.ref) } : {}) }))
    };
    const error = d.error ?? (c.cut ? 'partial' : undefined);
    return { ...out, ...(error !== undefined ? { error } : {}) };
  }, CARD_TEXT_MAX, ENTRIES_MAX);
}

/** The agents of a card, who has it first, then its lead, those of its tasks and those its rows went through. A person is none. */
export function missionSeats(card: BoardCard | undefined, d: Pick<OpenRigCardDetail, 'tasks' | 'history'>, sessions: readonly Session[]): PhoneMissionDetail['seats'] {
  const named = new Set([card?.holder?.seat, card?.lead, ...(d.tasks ?? []).map(t => t.seat), ...d.history.flatMap(h => [h.to, h.from])].filter((s): s is string => !!s && !s.endsWith('@external')));
  return [...named].map(seat => {
    const [session] = sessions.filter(s => s.rig?.seat === seat && !isArchived(s))
      .sort((x, y) => Number(x.state === 'exited') - Number(y.state === 'exited') || y.startedAt.localeCompare(x.startedAt));
    return { seat, ...(session ? { session: session.id } : {}) };
  });
}

// ── The gateway's part ──

/** What a device follows of this file: the last `pairs.state` and `missions.board` it was sent, '' before the first. */
export interface WorkFollower { pairs?: string; missions?: string }

type WorkRead = Extract<PhoneClientMessage, { type: 'pairs.watch' | 'pair.show' | 'missions.watch' | 'mission.show' }>;
export type WorkOperation = Extract<PhoneOperation, { type: 'mission.request' | 'mission.note' }>;

/** The daemon's side of a phone's pairs and missions, given to the gateway: each absent when the daemon has none. */
export interface WorkDeps {
  /** The day's links and who holds each relieved session's seat, both as Desktop gets them; each change comes by `forward` (`links`). */
  pairs?: { links(): Extract<ServerMessage, { type: 'links' }>; heirs(): Heirs };
  /** The daemon answers Desktop's `openrig.board`, `openrig.card` and `openrig.request` on `dispatch`. `detail`: a card's, read without
   *  marking its news seen; `note`: Desktop's `openrig.note`, kept to these seats, the one the daemon finds by itself included. */
  missions?: {
    detail(id: string): Promise<Pick<OpenRigCardDetail, 'tasks' | 'history' | 'error'>>;
    note(m: OpenRigNote, seats: readonly string[]): Promise<Pick<OpenRigNoted, 'ok' | 'error'>>;
  };
}

/** How an operation ended, with the daemon's word for it. */
type End = Pick<Outcome, 'status' | 'reason'> & { error?: string };

export function createPhoneWork(o: WorkDeps & {
  followers: ReadonlyMap<string, WorkFollower>; follower(deviceId: string): WorkFollower; push(deviceId: string, m: PhoneServerMessage, key?: string): void;
  sessions(): Session[]; live(id: string): Session | undefined; tasks(): Task[]; thread(id: string): ThreadItem[] | undefined;
  dispatch(msg: ClientMessage, reply: (m: ServerMessage) => void): Promise<void>; log(line: string): void;
  localAnswer<T extends ServerMessage['type']>(type: T, make: (requestId: string) => ClientMessage, wait: number | null): Promise<Extract<ServerMessage, { type: T }> | undefined>;
}) {
  let timer: NodeJS.Timeout | undefined, stopped = false;
  /** The cards of the last board OpenRig gave; undefined before the first. */
  let cards: BoardCard[] | undefined;
  /** The last board made for a phone. */
  let latest: PhoneMissionsBoard | undefined;
  /** Each device whose last board is less than `BOARD_MS` old, and the one it is owed then; `anew`: even if it has the same. */
  const turns = new Map<string, { timer: NodeJS.Timeout; due?: PhoneMissionsBoard; anew?: boolean }>();
  /** The notes said, by device and the phone's own id: what each was, and how it ended. */
  const notes = new Map<string, { what: string; end: Promise<End> }>();
  /** The devices whose own `missions.watch` still waits for its answer, by request. */
  const asked = new Map<string, string>();

  const pairsNow = (): PhonePairsState => { const { day, links } = o.pairs!.links(); return phonePairs({ day, links, tasks: o.tasks(), heirs: o.pairs!.heirs(), knows: id => o.live(id) !== undefined }); };
  const tellPairs = (to?: string) => {
    const m = pairsNow(), text = JSON.stringify(m);
    for (const [deviceId, f] of o.followers) if (f.pairs !== undefined && (deviceId === to || f.pairs !== text)) { f.pairs = text; o.push(deviceId, m, 'pairs.state'); }
  };

  const sendBoard = (deviceId: string, m: PhoneMissionsBoard, anew: boolean) => {
    const f = o.followers.get(deviceId), turn = turns.get(deviceId);
    if (stopped || f?.missions === undefined) return;
    // The latest board replaces the one that waits; an answer owed stays owed.
    if (turn) { turn.due = m; turn.anew ||= anew; return; }
    // When it was read is no change: the daemon reads the board four times a minute, and a phone pays for each message.
    const { readAt: _at, ...rest } = m, text = JSON.stringify(rest);
    if (!anew && f.missions === text) return;
    f.missions = text;
    o.push(deviceId, m, 'missions.board');
    const timer = setTimeout(() => {
      const owed = turns.get(deviceId);
      turns.delete(deviceId);
      if (owed?.due) sendBoard(deviceId, owed.due, owed.anew === true);
    }, BOARD_MS);
    timer.unref?.();
    turns.set(deviceId, { timer });
  };
  /** One function for every `openrig.board`: the daemon keeps its askers by it, and tells it each later change. */
  const onBoard = (m: ServerMessage) => {
    if (stopped || m.type !== 'openrig.boardChanged') return;
    const to = m.requestId !== undefined ? asked.get(m.requestId) : undefined;
    if (m.requestId !== undefined) asked.delete(m.requestId);
    // A board OpenRig did not give says nothing of its cards.
    if (m.openrig === 'ok') cards = parseBoardCards(m.cards);
    latest = phoneBoard(m);
    for (const deviceId of o.followers.keys()) sendBoard(deviceId, latest, deviceId === to);
  };
  const readBoard = async (requestId: string) => {
    let late: NodeJS.Timeout | undefined;
    try { await Promise.race([o.dispatch({ type: 'openrig.board', requestId }, onBoard), new Promise<void>(r => { late = setTimeout(r, MISSIONS_WAIT_MS); })]); }
    finally { clearTimeout(late); }
  };
  const watchBoard = async (deviceId: string) => {
    const requestId = randomUUID();
    asked.set(requestId, deviceId);
    try { await readBoard(requestId); }
    finally { if (asked.delete(requestId)) sendBoard(deviceId, { type: 'missions.board', openrig: 'unreachable', cards: [], missions: [] }, true); }
  };
  const showMission = async (deviceId: string, rid: string, id: string) => {
    const d = await o.localAnswer('openrig.cardDetail', requestId => ({ type: 'openrig.card', requestId, id }), MISSIONS_WAIT_MS)
      ?? { id, thread: [], proofs: [], history: [], error: 'unreachable' };
    o.push(deviceId, phoneMission(rid, d, missionSeats(cards?.find(c => c.id === id), d, o.sessions())));
  };

  const refused = (reason: 'untypable' | 'not_found' | 'conflict' | 'unavailable'): End => ({ status: 'rejected', reason, error: reason });
  const ended = (r: { ok: boolean; error?: string | undefined } | undefined): End => ({ status: r?.ok ? 'applied' : 'failed', ...(r?.error !== undefined ? { error: r.error } : {}) });

  /** The person's words about a card: only one of the last board, and only to an agent of that card, as this PC reads them now. */
  const sayNote = async (msg: Extract<WorkOperation, { type: 'mission.note' }>, text: string): Promise<End> => {
    const broke = (what: string) => (e: unknown) => { o.log(`phone mission.note: ${what} failed (${e instanceof Error ? e.name : 'error'})`); return undefined; };
    if (!cards) await readBoard(randomUUID()).catch(broke('the board'));
    if (!cards) return { status: 'failed', error: 'unreachable' };
    const card = cards.find(c => c.id === msg.card);
    if (!card) return refused('not_found');
    const d = await o.missions!.detail(card.id).catch(broke('the card'));
    if (!d || (d.error !== undefined && d.error !== 'partial')) return { status: 'failed', error: 'unreachable' };
    const seats = missionSeats(card, d, []).map(s => s.seat);
    if (msg.to !== undefined && !seats.includes(msg.to)) return refused('not_found');
    const note: OpenRigNote = { type: 'openrig.note', requestId: randomUUID(), qitemId: card.id, mode: msg.mode, text, ...(msg.to !== undefined ? { to: msg.to } : {}), ...(msg.mode === 'relaunch' ? { relaunchId: msg.noteId } : {}) };
    // Broken on its way, it may have gone.
    return ended(await o.missions!.note(note, seats).catch(broke('the note')) ?? { ok: false, error: 'uncertain' });
  };

  /** Words said now, once for each id of the phone's: sent again after a lost answer, they get the first one's end. */
  const once = async (deviceId: string, msg: Extract<WorkOperation, { type: 'mission.note' }>, text: string): Promise<End> => {
    const key = `${deviceId}/${msg.noteId}`, what = JSON.stringify([msg.card, msg.to ?? null, text]), before = notes.get(key);
    if (before) return before.what === what ? before.end : refused('conflict');
    const end = sayNote(msg, text);
    notes.set(key, { what, end });
    if (notes.size > NOTES_MAX) notes.delete(notes.keys().next().value!);
    // What did not go may be said again; what may have gone is not, under this id.
    const forget = () => { if (notes.get(key)?.end === end) notes.delete(key); };
    end.then(e => { if (e.status !== 'applied' && e.error !== 'uncertain') forget(); }, forget);
    return end;
  };
  const act = async (deviceId: string, msg: WorkOperation): Promise<End> => {
    if (!o.missions) return refused('unavailable');
    // Lines and tabs are words; every other control character, and what hides or turns text round, is not.
    const text = msg.text.replace(/\r\n/g, '\n');
    if (UNTYPABLE.test(text.replace(/[\n\t]/g, ''))) return refused('untypable');
    if (msg.type === 'mission.request') {
      // As Desktop's form is filled when the person only writes: the coordinator asks before it starts a team.
      return ended(await o.localAnswer('openrig.requested', requestId => ({ type: 'openrig.request', requestId, id: msg.id, text, mission: null, target: { kind: 'coordinator' }, urgency: 'routine', askBeforeTeam: true }), null));
    }
    return msg.mode === 'say_now' ? once(deviceId, msg, text) : sayNote(msg, text);
  };

  return {
    flags: { ...(o.pairs ? { pairs: true as const } : {}), ...(o.missions ? { missions: true as const } : {}) },
    read(deviceId: string, msg: WorkRead): void {
      const refused = msg.type === 'pairs.watch' || msg.type === 'pair.show' ? !o.pairs : !o.missions;
      if (refused) return o.push(deviceId, { type: 'error', code: 'invalid', request: msg.type });
      const failed = (e: unknown) => o.log(`phone ${msg.type} failed (${e instanceof Error ? e.name : 'error'})`);
      switch (msg.type) {
        case 'pairs.watch': o.follower(deviceId).pairs ??= ''; return tellPairs(deviceId);
        case 'pair.show': {
          const heirs = o.pairs!.heirs(), a = heir(heirs, msg.a), b = heir(heirs, msg.b);
          if (a === b || !o.live(a) || !o.live(b)) return o.push(deviceId, { type: 'pair.detail', rid: msg.rid, messages: [], tasks: [], error: 'unknown_session' });
          return o.push(deviceId, phonePair(msg.rid, a, b, { sessions: o.sessions().map(s => s.id), tasks: o.tasks(), heirs, thread: o.thread }));
        }
        case 'missions.watch': o.follower(deviceId).missions ??= ''; void watchBoard(deviceId).catch(failed); return;
        case 'mission.show': void showMission(deviceId, msg.rid, msg.id).catch(failed); return;
      }
    },
    /** A request to the coordinator, or words about a card. No passkey: what it may write, and to whom, is limited here. Its end is kept
     *  for a replay. */
    async run(deviceId: string, msg: WorkOperation): Promise<Outcome> {
      const { error, ...end } = await act(deviceId, msg);
      const detail: PhoneMissionDone = { type: 'mission.done', op: msg.op, ok: end.status === 'applied', ...(error !== undefined ? { error } : {}) };
      if (end.status === 'applied') o.log(`phone: device ${deviceId} ${msg.type === 'mission.request' ? 'gave the coordinator a request' : 'wrote about a mission'}`);
      o.push(deviceId, detail);
      return { ...end, detail };
    },
    /** A device whose queue was cut: it has what it follows again. */
    again(deviceId: string): void {
      const f = o.followers.get(deviceId);
      if (f?.pairs !== undefined) { f.pairs = ''; tellPairs(deviceId); }
      if (f?.missions !== undefined && latest) sendBoard(deviceId, latest, true);
    },
    /** What the daemon broadcast may change the links: they are counted again soon, once for a burst. */
    forward(m: ServerMessage): void {
      if (!o.pairs || timer || !(m.type === 'links' || m.type === 'task.updated' || m.type === 'session.updated' || m.type === 'session.removed')) return;
      if (![...o.followers.values()].some(f => f.pairs !== undefined)) return;
      timer = setTimeout(() => {
        timer = undefined;
        try { tellPairs(); } catch (e) { o.log(`phone pairs failed (${e instanceof Error ? e.name : 'error'})`); }
      }, PAIRS_MS);
      timer.unref?.();
    },
    stop(): void { stopped = true; clearTimeout(timer); for (const t of turns.values()) clearTimeout(t.timer); turns.clear(); }
  };
}
