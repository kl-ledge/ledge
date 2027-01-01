// Who talks with whom on the paired PC, and what two agents said to each other (docs/contracts/mobile-rework-contract.md §3). Beside the
// store rather than in it, as the rigs are: the reads and the subscription live and end with the link, and nothing of them is kept.
import { useSyncExternalStore } from 'react';
import type { PhoneClientMessage, PhonePairDetail, PhonePairLink, PhoneServerMessage } from '@ledge/protocol';
import type { PhoneLink } from '../link/link';
import type { MobileStore } from './store';

/** A read unanswered this long cannot be had: the PC's own answer comes at once. */
export const READ_MS = 15_000;
/** An open pair is read again this often: a task taken, or its words changed, moves no count. */
const AGAIN_MS = 30_000;

export type PairData = Pick<PhonePairDetail, 'messages' | 'tasks' | 'more'>;
/** A pair as last read. `loading`: asked, not answered yet; `data` may be there from before, and stays beside an `error`. */
export interface PairRead { data?: PairData; error?: NonNullable<PhonePairDetail['error']>; loading: boolean }
export interface PairsState {
  /** The day's links; null before the PC's first answer, and with a PC that sends none. */
  links: readonly PhonePairLink[] | null;
  /** The oldest links are left out. */
  partial: boolean;
  /** Each pair opened since the page loaded, by `pairKey`. */
  details: Readonly<Record<string, PairRead>>;
}
const EMPTY: PairsState = { links: null, partial: false, details: {} };

/** A pair's name, whoever comes first. */
export const pairKey = (x: string, y: string): string => (x < y ? `${x}|${y}` : `${y}|${x}`);

export interface PairsStore {
  getState(): PairsState;
  subscribe(fn: () => void): () => void;
  /** Follows the links from now on, on this link and the next ones. */
  watch(): void;
  /** Reads what two agents said, and keeps it fresh until the returned function is called. */
  open(x: string, y: string): () => void;
  /** Asks again after a failure. */
  retry(x: string, y: string): void;
  close(): void;
}

export function createPairs(link: PhoneLink, store: MobileStore): PairsStore {
  let state = EMPTY;
  const listeners = new Set<() => void>();
  const set = (patch: Partial<PairsState>) => { state = { ...state, ...patch }; for (const f of [...listeners]) f(); };
  let wanted = false, asked = false, closed = false, count = 0;
  /** The pairs on screen, each with how many show it and the timer of its next read. */
  const shown = new Map<string, { a: string; b: string; by: number; again?: ReturnType<typeof setTimeout> }>();
  /** The last question of each pair: an answer to an older one is ignored. */
  const asks = new Map<string, { rid: string; timer: ReturnType<typeof setTimeout> }>();

  const can = () => !closed && link.state() === 'ready' && store.getState().fresh && !!store.getState().daemon?.pairs;
  const send = (m: PhoneClientMessage) => { void link.send(m).catch(() => undefined); };
  const detail = (key: string, read: PairRead) => set({ details: { ...state.details, [key]: read } });

  function follow() {
    if (!wanted || asked || !can()) return;
    asked = true;
    send({ type: 'pairs.watch' });
  }
  function settle(key: string) { clearTimeout(asks.get(key)?.timer); asks.delete(key); }
  function read(key: string) {
    const pair = shown.get(key);
    if (!pair || !can()) return;
    settle(key);
    clearTimeout(pair.again);
    const rid = `pair-${++count}`, { error: _, ...had } = state.details[key] ?? { loading: true };
    asks.set(key, { rid, timer: setTimeout(() => { settle(key); detail(key, { ...state.details[key], loading: false, error: 'unavailable' }); }, READ_MS) });
    pair.again = setTimeout(() => read(key), AGAIN_MS);
    detail(key, { ...had, loading: true });
    send({ type: 'pair.show', rid, a: pair.a, b: pair.b });
  }
  const readAll = () => { for (const key of shown.keys()) read(key); };

  function onMessage(m: PhoneServerMessage) {
    if (m.type === 'snapshot') {
      // A PC back to a version that knows no links: what the other one said of them holds no more.
      if (!m.daemon.pairs) { for (const key of [...asks.keys()]) settle(key); if (state !== EMPTY) { state = EMPTY; set({}); } return; }
      follow(); readAll();
      return;
    }
    if (m.type === 'pairs.state') {
      const before = new Map((state.links ?? []).map(l => [pairKey(l.a, l.b), l]));
      const first = state.links === null;
      set({ links: m.links, partial: !!m.partial });
      const now = new Map(m.links.map(l => [pairKey(l.a, l.b), l]));
      if (!first) for (const key of shown.keys()) if (JSON.stringify(before.get(key)) !== JSON.stringify(now.get(key))) read(key);
      return;
    }
    if (m.type !== 'pair.detail') return;
    const key = [...asks].find(([, a]) => a.rid === m.rid)?.[0];
    if (key === undefined) return;
    settle(key);
    detail(key, m.error ? { ...state.details[key], loading: false, error: m.error } : { loading: false, data: { messages: m.messages, tasks: m.tasks, ...(m.more ? { more: true } : {}) } });
  }

  let wasReady = link.state() === 'ready';
  const offState = link.subscribe(() => {
    const at = link.state();
    if (at === 'unpaired' || at === 'pairing' || at === 'signed_out') { asked = false; if (state !== EMPTY) { state = EMPTY; set({}); } }
    const ready = at === 'ready';
    if (ready === wasReady) return;
    wasReady = ready;
    // What was asked on the link that fell is not answered any more; its snapshot starts the next one.
    asked = false;
    for (const key of [...asks.keys()]) { settle(key); const d = state.details[key]; if (d) detail(key, { ...d, loading: false }); }
  });
  const offMessage = link.onMessage(onMessage);

  return {
    getState: () => state,
    subscribe(fn) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    watch() { wanted = true; follow(); },
    open(x, y) {
      const key = pairKey(x, y), had = shown.get(key), [a, b] = x < y ? [x, y] : [y, x];
      const pair = had ?? { a, b, by: 0 };
      pair.by++;
      shown.set(key, pair);
      if (!had) read(key);
      let over = false;
      return () => {
        if (over) return;
        over = true;
        if (--pair.by > 0) return;
        clearTimeout(pair.again);
        settle(key);
        shown.delete(key);
      };
    },
    retry(x, y) { read(pairKey(x, y)); },
    close() {
      closed = true;
      offState(); offMessage();
      for (const key of [...asks.keys()]) settle(key);
      for (const p of shown.values()) clearTimeout(p.again);
      shown.clear();
      listeners.clear();
    }
  };
}

const none = () => () => {};
/** The links and the pairs read, as the screen shows them; nothing before the store exists. */
export const usePairs = (pairs: PairsStore | null): PairsState => useSyncExternalStore(pairs?.subscribe ?? none, pairs?.getState ?? (() => EMPTY), () => EMPTY);
