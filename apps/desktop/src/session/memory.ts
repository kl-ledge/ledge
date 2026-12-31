/** What a session page leaves behind when it closes, kept by the shell in memory (never stored): it survives
 *  navigation, not a restart. `scroll` null = at the end of the thread; `seen` = the last item shown. */
export interface Memo { draft: string; scroll: number | null; seen: string | null }
export interface SessionMemory {
  get(key: string): Memo;
  set(key: string, patch: Partial<Memo>): void;
  /** Calls back when that key's memo changed (an equal value changes nothing); returns what stops it. */
  subscribe(key: string, fn: () => void): () => void;
}

/** A session's key, or `${id}#${helper}` for one of its subagents. */
export const memoKey = (id: string, helper?: string): string => (helper === undefined ? id : `${id}#${helper}`);

const EMPTY: Memo = { draft: '', scroll: null, seen: null };

export function createSessionMemory(): SessionMemory {
  const memos = new Map<string, Memo>();
  const readers = new Map<string, Set<() => void>>();
  return {
    get: key => memos.get(key) ?? EMPTY,
    set(key, patch) {
      const was = memos.get(key) ?? EMPTY, now = { ...was, ...patch };
      if (now.draft === was.draft && now.scroll === was.scroll && now.seen === was.seen) return;
      memos.set(key, now);
      for (const fn of [...(readers.get(key) ?? [])]) fn();
    },
    subscribe(key, fn) {
      const all = readers.get(key) ?? new Set();
      readers.set(key, all.add(fn));
      return () => { all.delete(fn); if (all.size === 0 && readers.get(key) === all) readers.delete(key); };
    }
  };
}
