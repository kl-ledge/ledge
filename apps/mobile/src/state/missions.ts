// OpenRig's missions on the paired PC (docs/contracts/mobile-rework-contract.md, §4), beside the store rather than in it: the board and
// the details live with the link; the last board is kept on this device, so that a wait or an offline start still shows it.
import { useSyncExternalStore } from 'react';
import {
  PhoneServerMessageSchema, parseBoardCards, type BoardCard, type PhoneClientMessage, type PhoneMissionDetail, type PhoneMissionsBoard, type PhoneServerMessage
} from '@ledge/protocol';
import type { PhoneLink } from '../link/link';
import { newOperationId, UNCERTAIN_MS } from './operations';
import { localStore } from './storage';
import type { MobileStore } from './store';

export type Board = Omit<PhoneMissionsBoard, 'type' | 'cards'> & { cards: BoardCard[] };
export interface DetailRead { data?: PhoneMissionDetail; loading: boolean; /** Why the last read showed nothing new. */ error?: string }

/**
 * What the person sent: `sending` until the PC says it has it, `received` while OpenRig takes it, then `done`, `failed` (`error`: the
 * PC's word), `unsent` (nothing left the phone) or `uncertain` (it may have arrived: the person looks before sending it again).
 */
export type ActPhase = 'sending' | 'received' | 'done' | 'failed' | 'unsent' | 'uncertain';
export interface Act {
  op: string;
  /** What it is about: a request, or a card's words to a seat (`actKey`). */ key: string;
  /** The phone's id of these words, the same when they go again. */ id: string;
  text: string; phase: ActPhase; error?: string; message?: string;
  /** Uncertain by the PC's own word: under the same id it would only say so again. */ told?: true;
}
export type NoteMode = 'say_now' | 'relaunch';
export const REQUEST_KEY = 'request';
export const noteKey = (card: string, mode: NoteMode, to?: string): string => `note:${card}:${mode}:${to ?? ''}`;

export interface MissionsState {
  /** The last board known; from this device's storage before the PC's first one. */
  board: Board | null;
  /** The board came on this link. */ live: boolean;
  loading: boolean;
  /** The PC did not answer in time. */ failed: boolean;
  details: Record<string, DetailRead>;
  /** The last thing sent, by what it is about. */ acts: Record<string, Act>;
}
export interface MissionsStore {
  getState(): MissionsState;
  subscribe(fn: () => void): () => void;
  /** Follows the board: asked once per link while the PC offers it. */ follow(): void;
  /** Asks again after a read that did not come. */ retry(): void;
  /** Reads a card's detail; its news is then seen. */ show(id: string): void;
  /** `again`: the person sends the same words a second time, knowing the first may have arrived. */
  request(text: string, again?: boolean): Promise<Act>;
  note(card: string, mode: NoteMode, text: string, to?: string, again?: boolean): Promise<Act>;
  /** Forgets how the last send about `key` ended. */ dismiss(key: string): void;
  close(): void;
}

export const MISSIONS_KEY = 'ledge.mobile.missions';
const IDS_KEY = 'ledge.mobile.missions.ids';
/** A read the PC never answers ends after this (it gives up itself after 30 s). */
export const READ_MS = 35_000;
/** The PC has the words but never said how they ended. */
export const ACT_MS = 60_000;
/** The operation ended in a failure whose reason did not follow. */
export const REASON_MS = 3_000;
const IDS_MAX = 30;

const isEnd = (p: ActPhase) => p !== 'sending' && p !== 'received';

function boardOf(m: PhoneMissionsBoard): Board {
  const { type: _, cards, ...rest } = m;
  return { ...rest, cards: parseBoardCards(cards) };
}
function loadBoard(storage?: Storage): Board | null {
  try {
    const raw = localStore(storage)?.getItem(MISSIONS_KEY);
    const m = raw ? PhoneServerMessageSchema.safeParse(JSON.parse(raw)) : null;
    return m?.success && m.data.type === 'missions.board' ? boardOf(m.data) : null;
  } catch { return null; }
}
/** The ids of the words that may have arrived, kept across a reload: sent again, the same words keep theirs, and make one row. */
type Ids = Record<string, { id: string; text: string }>;
function loadIds(storage?: Storage): Ids {
  try {
    const v = JSON.parse(localStore(storage)?.getItem(IDS_KEY) ?? '{}') as Record<string, { id?: unknown; text?: unknown }>;
    return Object.fromEntries(Object.entries(v).filter(([, x]) => typeof x?.id === 'string' && typeof x.text === 'string')) as Ids;
  } catch { return {}; }
}

export function createMissions(link: PhoneLink, store: MobileStore, storage?: Storage): MissionsStore {
  let state: MissionsState = { board: loadBoard(storage), live: false, loading: false, failed: false, details: {}, acts: {} };
  let ids = loadIds(storage);
  const listeners = new Set<() => void>();
  const set = (patch: Partial<MissionsState>) => { state = { ...state, ...patch }; for (const fn of [...listeners]) fn(); };
  const keep = (key: string, value: unknown) => { try { localStore(storage)?.setItem(key, JSON.stringify(value)); } catch { /* it lives on in memory */ } };
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const disarm = (key: string) => { clearTimeout(timers.get(key)); timers.delete(key); };
  const arm = (key: string, after: number, fn: () => void) => { disarm(key); timers.set(key, setTimeout(() => { timers.delete(key); fn(); }, after)); };
  const ends = new Map<string, (a: Act) => void>();
  /** The read awaited for each card: an answer to an older one is not shown. */
  const reads = new Map<string, string>();
  let closed = false, wanted = false, asked = false;

  const ready = () => !closed && link.state() === 'ready';
  const offered = () => store.getState().daemon?.missions === true;
  const send = (m: PhoneClientMessage) => link.send(m).catch(() => false);

  function ask() {
    if (asked || !ready() || !offered()) return;
    asked = true;
    set({ loading: true, failed: false });
    void send({ type: 'missions.watch' });
    arm('board', READ_MS, () => { asked = false; set({ loading: false, failed: true }); });
  }

  const actOf = (op: string) => Object.values(state.acts).find(a => a.op === op);
  function patchAct(op: string, patch: Partial<Act>) {
    const was = actOf(op);
    if (!was) return;
    const now = { ...was, ...patch };
    // Words that arrived, or an id the PC holds for other words: the next ones take a new id.
    if ((now.phase === 'done' || now.error === 'conflict') && ids[now.key]?.id === now.id) { const { [now.key]: _, ...rest } = ids; ids = rest; keep(IDS_KEY, ids); }
    set({ acts: { ...state.acts, [now.key]: now } });
    if (isEnd(now.phase)) { disarm(`op:${op}`); ends.get(op)?.(now); ends.delete(op); }
  }
  /** The PC's word for what went wrong; `uncertain` and no word at all say the same: look before sending again. */
  const failed = (op: string, error: string | undefined, message?: string) =>
    patchAct(op, error === 'uncertain' ? { phase: 'uncertain', told: true } : !error ? { phase: 'uncertain' } : { phase: 'failed', error, ...(message ? { message } : {}) });

  function onMessage(m: PhoneServerMessage) {
    switch (m.type) {
      case 'snapshot': if (wanted) ask(); return;
      case 'missions.board': {
        disarm('board');
        let board = boardOf(m);
        // OpenRig stopped or out of reach sends no card: the last ones stay, said to be the last known.
        if (!board.cards.length && state.board?.cards.length && (board.openrig === 'stopped' || board.openrig === 'unreachable')) board = { ...board, cards: state.board.cards, missions: state.board.missions };
        set({ board, live: true, loading: false, failed: false });
        keep(MISSIONS_KEY, { type: 'missions.board', ...board });
        return;
      }
      case 'mission.detail': {
        if (reads.get(m.id) !== m.rid) return;
        reads.delete(m.id); disarm(`read:${m.id}`);
        const was = state.details[m.id];
        // `partial` shows what it has; any other word says why nothing came, and what was shown stays.
        const none = m.error !== undefined && m.error !== 'partial';
        set({ details: { ...state.details, [m.id]: none ? { ...(was?.data ? { data: was.data } : {}), loading: false, error: m.error! } : { data: m, loading: false } } });
        return;
      }
      case 'operation.result': {
        const a = actOf(m.op);
        if (!a || a.phase === 'done' || a.phase === 'failed') return;
        if (m.status === 'received') { patchAct(m.op, { phase: 'received' }); arm(`op:${m.op}`, ACT_MS, () => patchAct(m.op, { phase: 'uncertain' })); }
        else if (m.status === 'applied') patchAct(m.op, { phase: 'done' });
        else if (m.reason || m.status === 'rejected') failed(m.op, m.reason ?? 'refused');
        // The reason comes with `mission.done`, before or after.
        else if (a.phase !== 'uncertain') arm(`op:${m.op}`, REASON_MS, () => patchAct(m.op, { phase: 'uncertain' }));
        return;
      }
      case 'mission.done': {
        const a = actOf(m.op);
        if (!a || a.phase === 'done') return;
        if (m.ok) patchAct(m.op, { phase: 'done' }); else failed(m.op, m.error ?? 'refused', m.message);
        return;
      }
      default:
    }
  }

  function forget() {
    try { localStore(storage)?.removeItem(MISSIONS_KEY); localStore(storage)?.removeItem(IDS_KEY); } catch { /* nothing kept */ }
    ids = {}; reads.clear();
    set({ board: null, live: false, loading: false, failed: false, details: {}, acts: {} });
  }
  let wasReady = ready();
  const offState = link.subscribe(() => {
    const at = link.state(), now = ready();
    if (at === 'unpaired' || at === 'pairing') forget();
    if (now === wasReady) return;
    wasReady = now;
    asked = false;
    if (now) return;
    for (const t of timers.values()) clearTimeout(t);
    timers.clear(); reads.clear();
    set({ live: false, loading: false, details: Object.fromEntries(Object.entries(state.details).map(([id, d]) => [id, d.loading ? { ...d, loading: false, error: 'offline' } : d])) });
    // What was under way may have arrived.
    for (const a of Object.values(state.acts)) if (!isEnd(a.phase)) patchAct(a.op, { phase: 'uncertain' });
  });
  const offMessage = link.onMessage(onMessage);

  async function act(key: string, text: string, again: boolean, build: (op: string, id: string) => PhoneClientMessage): Promise<Act> {
    const going = state.acts[key];
    if (going && !isEnd(going.phase)) return going;
    const op = newOperationId();
    // The same words keep their id, so OpenRig takes them once; other words, or the person's own second time (`again`), are another note.
    const id = ids[key]?.text === text && !again ? ids[key].id : crypto.randomUUID();
    const a: Act = { op, key, id, text, phase: 'sending' };
    if (!ready() || !offered()) { set({ acts: { ...state.acts, [key]: { ...a, phase: 'unsent' } } }); return { ...a, phase: 'unsent' }; }
    ids = Object.fromEntries([...Object.entries(ids).filter(([k]) => k !== key), [key, { id, text }] as const].slice(-IDS_MAX));
    keep(IDS_KEY, ids);
    set({ acts: { ...state.acts, [key]: a } });
    const end = new Promise<Act>(resolve => ends.set(op, resolve));
    arm(`op:${op}`, UNCERTAIN_MS, () => patchAct(op, { phase: 'uncertain' }));
    void send(build(op, id)).then(left => { const now = actOf(op)?.phase; if (!left && (now === 'sending' || now === 'uncertain')) patchAct(op, { phase: 'unsent' }); });
    return end;
  }

  return {
    getState: () => state,
    subscribe(fn) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    follow() { wanted = true; ask(); },
    retry() { asked = false; ask(); },
    show(id) {
      const was = state.details[id];
      if (!ready() || !offered()) { if (!was?.data) set({ details: { ...state.details, [id]: { loading: false, error: 'offline' } } }); return; }
      const rid = crypto.randomUUID();
      reads.set(id, rid);
      set({ details: { ...state.details, [id]: { ...(was?.data ? { data: was.data } : {}), loading: true } } });
      void send({ type: 'mission.show', rid, id });
      arm(`read:${id}`, READ_MS, () => { reads.delete(id); set({ details: { ...state.details, [id]: { ...state.details[id], loading: false, error: 'unavailable' } } }); });
    },
    request: (text, again = false) => act(REQUEST_KEY, text, again, (op, id) => ({ type: 'mission.request', op, id, text })),
    note: (card, mode, text, to, again = false) => act(noteKey(card, mode, to), text, again, (op, noteId) => ({ type: 'mission.note', op, card, mode, ...(to ? { to } : {}), text, noteId })),
    dismiss(key) { const a = state.acts[key]; if (a && isEnd(a.phase)) { const { [key]: _, ...rest } = state.acts; set({ acts: rest }); } },
    close() { closed = true; offState(); offMessage(); for (const t of timers.values()) clearTimeout(t); timers.clear(); }
  };
}

export const useMissions = (missions: MissionsStore): MissionsState => useSyncExternalStore(missions.subscribe, missions.getState, missions.getState);
