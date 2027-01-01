// The mockups of the paired PC as the screens use them: the lists, the thumbs, and the one page open. A key names a file for one
// connection only, so nothing here trusts one from before the link fell: the list is asked again and the same mockup found in it.
import type { PhoneMockup, PhoneMockupsOf } from '@ledge/protocol';
import type { LinkState, PhoneLink } from '../link/link';
import { createMockups, MockupFailed, type MockupFailure, type MockupFile } from '../mockups/client';

export interface MockupListing {
  status: 'loading' | 'ready' | 'failed';
  /** The last ones known, even while it loads again or once it failed. */
  items: PhoneMockup[];
  /** The project's mockups left out, until `all`. */ more: number;
  why?: MockupFailure;
}

export interface MockupDesk {
  subscribe(fn: () => void): () => void;
  listing(of: PhoneMockupsOf): MockupListing | undefined;
  /** Asks for the list unless this connection already gave it. `again`: even then; `older`: even then, past that age (ms); `all`: with the ones left out. */
  load(of: PhoneMockupsOf, o?: { again?: boolean; older?: number; all?: boolean }): Promise<MockupListing>;
  /** Opens a mockup, one at a time: the one being opened before it is dropped. Rejects with a `MockupFailed`. */
  open(of: PhoneMockupsOf, item: PhoneMockup, o: { signal: AbortSignal; onProgress(got: number, of: number): void }): Promise<MockupFile>;
  /** Keeps a mockup's thumb wanted while it is on screen; the returned function lets it go. */
  want(item: PhoneMockup): () => void;
  /** Its thumb, once here; undefined while it comes, when it has none or when it failed. */
  thumb(item: PhoneMockup): string | undefined;
  close(): void;
}

/** The thumbs kept for the next time their mockup shows. */
export const THUMBS_KEPT = 60;
/** How long a thumb waits when the PC has too many files open for this phone. */
export const BUSY_MS = 1000;
/** The states after which the PC may be another one, whose mockups are others. */
export const otherPc = (s: LinkState): boolean => s === 'unpaired' || s === 'pairing' || s === 'signed_out';
export const mockupsKey = (of: PhoneMockupsOf): string => ('session' in of ? `s ${of.session}` : `c ${of.card}`);
/** Only a screenshot beside the page, or the picture itself, makes a thumb. */
export const hasThumb = (m: PhoneMockup): boolean => !m.missing && (m.kind === 'png' || !!m.shots?.length);

/** `m` in a newer list, whose keys are others: its name, its source and who gives it, then its title and its date between namesakes. */
export function sameMockup(items: readonly PhoneMockup[], m: PhoneMockup): PhoneMockup | undefined {
  const near = items.filter(i => i.name === m.name && i.source === m.source && i.by === m.by);
  return near.find(i => i.title === m.title && i.at === m.at) ?? near.find(i => i.title === m.title) ?? near[0];
}

export function createMockupDesk(link: Pick<PhoneLink, 'send' | 'state' | 'subscribe' | 'onMessage'>): MockupDesk {
  const client = createMockups(link);
  const listeners = new Set<() => void>();
  const emit = () => { for (const fn of listeners) fn(); };
  const lists = new Map<string, { shown: MockupListing; all: boolean; /** The one on its way, or this connection's. */ asked?: Promise<MockupListing> | undefined; /** When it came. */ at?: number }>();
  /** The keys this connection gave. */
  const keys = new Set<string>();
  let closed = false;

  // ── The thumbs: one at a time, and none while a page comes ──
  const thumbs = new Map<string, { url?: string; failed?: true; wanted: number }>();
  let resting: ReturnType<typeof setTimeout> | undefined;
  let fetching = false, opening: { stop: AbortController; done: Promise<unknown> } | null = null;
  const revoke = (url: string | undefined) => { if (url) URL.revokeObjectURL(url); };
  const trim = () => {
    const idle = [...thumbs].filter(([, t]) => t.wanted === 0 && t.url);
    for (const [key, t] of idle.slice(0, Math.max(0, idle.length - THUMBS_KEPT))) { revoke(t.url); thumbs.delete(key); }
  };
  const pump = () => {
    if (fetching || opening || resting || closed || link.state() !== 'ready') return;
    const next = [...thumbs].find(([key, t]) => t.wanted > 0 && !t.url && !t.failed && keys.has(key));
    if (!next) return;
    const [key, t] = next;
    fetching = true;
    client.open(key, 'thumb').then(f => {
      if (!closed && f.kind === 'png') { t.url = URL.createObjectURL(new Blob([f.bytes], { type: 'image/png' })); trim(); } else t.failed = true;
    }, (e: unknown) => {
      // Cut by the link, or too many files open: it is asked again. Anything else would fail the same way.
      const why = e instanceof MockupFailed ? e.reason : 'damaged';
      if (why === 'busy') resting = setTimeout(() => { resting = undefined; pump(); }, BUSY_MS);
      else if (why !== 'offline' && why !== 'cancelled') t.failed = true;
    }).finally(() => { fetching = false; if (!closed) { emit(); pump(); } });
  };

  const load: MockupDesk['load'] = (of, { again = false, older = Infinity, all = false } = {}) => {
    const id = mockupsKey(of);
    const had = lists.get(id);
    if (had?.asked && !again && (had.all || !all) && !(had.at !== undefined && Date.now() - had.at > older)) return had.asked;
    const entry: NonNullable<typeof had> = { shown: { status: 'loading', items: had?.shown.items ?? [], more: had?.shown.more ?? 0 }, all: all || !!had?.all };
    const ended = (shown: MockupListing) => { if (!closed && lists.get(id) === entry) { entry.shown = shown; emit(); pump(); } return shown; };
    lists.set(id, entry);
    entry.asked = client.list(of, { all: entry.all }).then(({ items, more }) => {
      for (const i of items) keys.add(i.key);
      entry.at = Date.now();
      return ended({ status: 'ready', items, more });
    }, (e: unknown) => {
      // A list that failed is asked again by whoever needs it next.
      entry.asked = undefined;
      return ended({ ...entry.shown, status: 'failed', why: e instanceof MockupFailed ? e.reason : 'damaged' });
    });
    emit();
    return entry.asked;
  };

  const offState = link.subscribe(() => {
    if (link.state() === 'ready') return;
    keys.clear();
    if (otherPc(link.state())) {
      opening?.stop.abort();
      for (const t of thumbs.values()) revoke(t.url);
      thumbs.clear(); lists.clear();
      emit();
      return;
    }
    // What ties a mockup to its question is this connection's too; its name and title stay to be shown.
    for (const l of lists.values()) { l.asked = undefined; l.shown = { ...l.shown, items: l.shown.items.map(({ ref: _r, givers, ...i }) => ({ ...i, ...(givers ? { givers: givers.map(g => ({ by: g.by, ref: '' })) } : {}) })) }; }
    for (const [key, t] of thumbs) if (t.wanted === 0) { revoke(t.url); thumbs.delete(key); }
    emit();
  });

  return {
    subscribe(fn) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    listing: of => lists.get(mockupsKey(of))?.shown,
    load,
    async open(of, item, { signal, onProgress }) {
      const before = opening;
      before?.stop.abort();
      const stop = new AbortController();
      const onAbort = () => stop.abort();
      signal.addEventListener('abort', onAbort);
      const run = (async () => {
        // The PC takes two open files per phone: the one before is given back first.
        await before?.done.catch(() => undefined);
        /** The mockup under this connection's key, from a list asked anew when the one here was refused. */
        const find = async (again: boolean): Promise<PhoneMockup> => {
          const l = await load(of, { again });
          if (stop.signal.aborted) throw new MockupFailed('cancelled');
          if (l.status === 'failed') throw new MockupFailed(l.why ?? 'read_failed');
          const found = sameMockup(l.items, item);
          if (!found || found.missing) throw new MockupFailed('gone');
          return found;
        };
        const read = (m: PhoneMockup) => client.open(m.key, 'page', { signal: stop.signal, onProgress });
        if (stop.signal.aborted || signal.aborted) throw new MockupFailed('cancelled');
        if (link.state() !== 'ready') throw new MockupFailed('offline');
        try { return await read(keys.has(item.key) ? item : await find(false)); } catch (e) {
          if (!(e instanceof MockupFailed) || e.reason !== 'expired') throw e;
          return read(await find(true));
        }
      })();
      const mine = { stop, done: run };
      opening = mine;
      try { return await run; } finally {
        signal.removeEventListener('abort', onAbort);
        if (opening === mine) { opening = null; pump(); }
      }
    },
    want(item) {
      if (!hasThumb(item)) return () => undefined;
      const t = thumbs.get(item.key) ?? { wanted: 0 };
      // Last in the map: the thumbs seen longest ago go first.
      thumbs.delete(item.key); thumbs.set(item.key, t);
      t.wanted++;
      pump();
      let held = true;
      return () => { if (held) { held = false; t.wanted--; trim(); } };
    },
    thumb: item => thumbs.get(item.key)?.url,
    close() {
      closed = true;
      clearTimeout(resting); offState(); opening?.stop.abort(); client.close();
      for (const t of thumbs.values()) revoke(t.url);
      thumbs.clear(); listeners.clear();
    }
  };
}
