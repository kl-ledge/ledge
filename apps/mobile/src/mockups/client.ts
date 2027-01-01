// The mockups of the paired PC, without a screen (docs/contracts/mobile-rework-contract.md §2): the list, then a file piece by piece, one
// asked for at a time, its size and hash checked before anyone sees it. Every request ends: answered, failed, timed out, cancelled, or
// with the link.
import { PHONE_MOCKUP_PAGE_MAX, PHONE_MOCKUP_PART_BYTES, PHONE_MOCKUP_THUMB_MAX, type PhoneMockup, type PhoneMockupError, type PhoneMockupsOf, type PhoneServerMessage } from '@ledge/protocol';
import type { PhoneLink } from '../link/link';

/** The PC reads a project's folder and its git dates for a list, and every file of a page before its first piece. */
export const MOCKUP_ANSWER_MS = 30_000;

/** `offline`: no link, or it fell; `timeout`: the PC said nothing; `damaged`: what came is not what it announced; `cancelled`: by the caller. */
export type MockupFailure = PhoneMockupError | 'unknown' | 'offline' | 'timeout' | 'damaged' | 'cancelled';
export class MockupFailed extends Error { constructor(readonly reason: MockupFailure) { super(reason); this.name = 'MockupFailed'; } }

export interface MockupFile { kind: 'html' | 'png'; bytes: Uint8Array<ArrayBuffer> }
export interface Mockups {
  /** Rejects with a `MockupFailed`, as `open` does. */
  list(of: PhoneMockupsOf, o?: { all?: boolean; signal?: AbortSignal }): Promise<{ items: PhoneMockup[]; more: number }>;
  open(key: string, as: 'page' | 'thumb', o?: { signal?: AbortSignal; /** Bytes here, of bytes in all. */ onProgress?(got: number, of: number): void }): Promise<MockupFile>;
  close(): void;
}

type Answer = Extract<PhoneServerMessage, { type: 'mockups.listing' | 'mockup.head' | 'mockup.data' | 'mockup.failed' }>;
const KINDS: Record<string, MockupFile['kind'] | undefined> = { 'text/html': 'html', 'image/png': 'png' };

export function createMockups(link: Pick<PhoneLink, 'send' | 'state' | 'subscribe' | 'onMessage'>): Mockups {
  /** The requests under way, by `rid`: each waits for one answer at a time. */
  const waiting = new Map<string, { take(m: Answer): void; fail(why: MockupFailure): void }>();
  const offMessage = link.onMessage(m => {
    if (m.type === 'mockups.listing' || m.type === 'mockup.head' || m.type === 'mockup.data' || m.type === 'mockup.failed') waiting.get(m.rid)?.take(m);
  });
  const drop = (why: MockupFailure) => { for (const w of [...waiting.values()]) w.fail(why); };
  // The PC forgets the keys and what is open with the channel: nothing under way can go on.
  const offState = link.subscribe(() => { if (link.state() !== 'ready') drop('offline'); });

  /** Sends `m` and gives the next answer of its `rid`. */
  const ask = (m: Parameters<PhoneLink['send']>[0] & { rid: string }, signal?: AbortSignal) => new Promise<Answer>((resolve, reject) => {
    const end = () => { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); waiting.delete(m.rid); };
    const fail = (why: MockupFailure) => { end(); reject(new MockupFailed(why)); };
    const onAbort = () => fail('cancelled');
    const timer = setTimeout(() => fail('timeout'), MOCKUP_ANSWER_MS);
    if (signal?.aborted) return fail('cancelled');
    if (link.state() !== 'ready') return fail('offline');
    signal?.addEventListener('abort', onAbort);
    waiting.set(m.rid, { take(a) { end(); resolve(a); }, fail });
    link.send(m).then(sent => { if (!sent && waiting.has(m.rid)) fail('offline'); }, () => { if (waiting.has(m.rid)) fail('offline'); });
  });

  return {
    async list(of, o = {}) {
      const a = await ask({ type: 'mockups.list', rid: crypto.randomUUID(), of, ...(o.all ? { all: true as const } : {}) }, o.signal);
      if (a.type !== 'mockups.listing') throw new MockupFailed('damaged');
      if (a.error) throw new MockupFailed(a.error);
      return { items: a.items, more: a.more };
    },
    async open(key, as, o = {}) {
      const rid = crypto.randomUUID(), max = as === 'thumb' ? PHONE_MOCKUP_THUMB_MAX : PHONE_MOCKUP_PAGE_MAX;
      try {
        const head = await ask({ type: 'mockup.open', rid, key, as }, o.signal);
        if (head.type === 'mockup.failed') throw new MockupFailed(head.error);
        const kind = head.type === 'mockup.head' ? KINDS[head.mime] : undefined;
        if (head.type !== 'mockup.head' || !kind || head.size > max || head.parts !== Math.ceil(head.size / PHONE_MOCKUP_PART_BYTES)) throw new MockupFailed('damaged');
        const bytes = new Uint8Array(head.size);
        let got = 0;
        o.onProgress?.(0, head.size);
        for (let n = 0; n < head.parts; n++) {
          const part = await ask({ type: 'mockup.part', rid, n }, o.signal);
          if (part.type === 'mockup.failed') throw new MockupFailed(part.error);
          if (part.type !== 'mockup.data' || part.n !== n) throw new MockupFailed('damaged');
          let bin: string;
          try { bin = atob(part.data); } catch { throw new MockupFailed('damaged'); }
          if (!bin.length || got + bin.length > head.size) throw new MockupFailed('damaged');
          for (let i = 0; i < bin.length; i++) bytes[got + i] = bin.charCodeAt(i);
          got += bin.length;
          o.onProgress?.(got, head.size);
        }
        const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2, '0')).join('');
        if (got !== head.size || hash !== head.sha256) throw new MockupFailed('damaged');
        if (o.signal?.aborted) throw new MockupFailed('cancelled');
        return { kind, bytes };
      } finally {
        // Whatever the end, the PC frees it at once rather than after its minute.
        if (link.state() === 'ready') void link.send({ type: 'mockup.close', rid }).catch(() => undefined);
      }
    },
    close() { offMessage(); offState(); drop('cancelled'); }
  };
}
