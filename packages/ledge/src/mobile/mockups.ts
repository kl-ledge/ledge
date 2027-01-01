// Mockups on the phone (docs/contracts/mobile-rework-contract.md §2): the desktop's lists with an opaque key for each file, then one file at a
// time, in pieces the phone asks for. A key is random, known to one device, and gone with its channel; the file it names is checked
// again when it is opened. No path leaves, and a log holds no name.
import { createHash, createHmac, randomBytes } from 'node:crypto';
import {
  MOCKUP_GIVERS_MAX, PHONE_MOCKUP_IDLE_MS, PHONE_MOCKUP_PAGE_MAX, PHONE_MOCKUP_PART_BYTES, PHONE_MOCKUP_THUMB_MAX, PHONE_MOCKUPS_OPEN_MAX,
  type Mockup, type PhoneClientMessage, type PhoneMockup, type PhoneMockupError, type PhoneServerMessage
} from '@ledge/protocol';
import { servedFile, servedRoot } from '../daemon/mockups.js';
import { MockupGone, MockupTooLarge, openServed, readServed, unescapeHtml, wholePage } from './mockupPage.js';

/** The lists, as the desktop has them; null: no such session or card. */
export interface PhoneMockupLists {
  session(id: string, all: boolean): Promise<{ items: Mockup[]; more: number } | null>;
  card(id: string): Promise<{ items: Mockup[]; more: number } | null>;
}

type Request = Extract<PhoneClientMessage, { type: 'mockups.list' | 'mockup.open' | 'mockup.part' | 'mockup.close' }>;

/** Of this run of the daemon: a path is short enough to be guessed from a bare digest. */
const REF_SECRET = randomBytes(32);
/** What a list says of a row's evidence, which is a path: a keyed digest, the same on the question that names it, and another after a restart. */
export const evidenceKey = (ref: string): string => createHmac('sha256', REF_SECRET).update(ref).digest('base64url').slice(0, 22);

/** The items' bytes in one list, which keeps the message under `PLAIN_MAX`. */
const LIST_BYTES = 600_000;
/** A device's keys; past it the oldest go. */
const KEYS_MAX = 20_000;
/** How much of a page is read for its title, and how many pages at once. */
const TITLE_BYTES = 16 * 1024;
const READS = 16;
/** The files one device may have read at once: a phone that closes and opens again does not pile them up. */
const READING_MAX = 2 * PHONE_MOCKUPS_OPEN_MAX;

/** A file a device may open. `path` null: it was not on the disk when listed. `shot`: its thumb. */
interface Entry { path: string | null; shot?: string }
/** `body` null while the file is read, which `stop` ends. */
interface Open { body: Buffer | null; stop: AbortController; timer?: ReturnType<typeof setTimeout> }
interface Device { keys: Map<string, Entry>; byPath: Map<string, string>; open: Map<string, Open> }

const giversOf = (m: Mockup): NonNullable<Mockup['givers']> => m.givers ?? (m.seat && m.ref ? [{ seat: m.seat, ref: m.ref }] : []);
const clip = (s: string, max: number): string => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

export function createPhoneMockups(o: {
  lists: PhoneMockupLists;
  send(deviceId: string, m: PhoneServerMessage, key?: string): void;
  log(line: string): void;
  idleMs?: number;
}): { receive(deviceId: string, m: Request): void; deviceGone(deviceId: string): void; stop(): void } {
  const devices = new Map<string, Device>();
  /** Files being read for a device, the ones nobody waits for any more included: kept apart, so that a new channel does not start from none. */
  const reading = new Map<string, number>();
  const device = (id: string): Device => {
    let d = devices.get(id);
    if (!d) devices.set(id, d = { keys: new Map(), byPath: new Map(), open: new Map() });
    return d;
  };
  const keyOf = (d: Device, path: string, e: Entry): string => {
    const id = `${e.path === null ? '?' : ''}${path}`, had = d.byPath.get(id);
    const key = had ?? randomBytes(16).toString('base64url');
    // Set again at the end: the oldest listed goes first.
    d.keys.delete(key);
    d.keys.set(key, e);
    d.byPath.set(id, key);
    if (d.keys.size > KEYS_MAX) {
      const old = d.keys.keys().next().value!;
      d.keys.delete(old);
      for (const [p, k] of d.byPath) if (k === old) { d.byPath.delete(p); break; }
    }
    return key;
  };

  /** A page's title and its size, read through the same checks as the page itself. */
  const about = async (path: string, html: boolean): Promise<{ title?: string; size?: number; missing?: true }> => {
    const got = await servedFile(servedRoot(path), path);
    if (got === 413) return {};
    if (got === 404) return { missing: true };
    if (!html || !got.type.startsWith('text/html')) return { size: got.size };
    const head = await readHead(got.file).catch(() => '');
    const title = /<title[^>]{0,200}>([^<]{1,1000})/i.exec(head)?.[1];
    const words = title ? unescapeHtml(title).replace(/\s+/g, ' ').trim() : '';
    return { size: got.size, ...(words ? { title: words } : {}) };
  };

  const listing = async (d: Device, found: { items: Mockup[]; more: number }, wanted: () => boolean): Promise<{ items: PhoneMockup[]; more: number }> => {
    /** What the phone opens for each mockup: a canvas needs a reader, so its export, else its screenshots, stand for it. */
    const shown = new Map<string, { m: Mockup; path: string; name: string; kind: 'html' | 'png' }>();
    for (const m of found.items) {
      const it = m.kind !== 'canvas' ? { m, path: m.path, name: m.name, kind: m.kind }
        : m.missing ? null
          : m.export ? { m, path: m.export.path, name: m.export.name, kind: 'html' as const }
            : m.shots?.[0] ? { m, path: m.shots[0].path, name: m.shots[0].name, kind: 'png' as const } : null;
      if (!it) continue;
      const had = shown.get(it.path);
      // A canvas and its export are one mockup: the first listed, with the screenshots of either and every seat that gives one of them.
      if (had) {
        const givers = [...giversOf(had.m), ...giversOf(m).filter(g => !giversOf(had.m).some(x => x.seat === g.seat && x.ref === g.ref))].slice(0, MOCKUP_GIVERS_MAX);
        had.m = { ...m, ...had.m, ...(had.m.shots ?? m.shots ? { shots: had.m.shots ?? m.shots } : {}), ...(givers.length > 1 ? { givers } : {}) };
      }
      else shown.set(it.path, it);
    }
    const all = [...shown.values()], items: PhoneMockup[] = [];
    let bytes = 0;
    for (let i = 0; i < all.length; i += READS) {
      if (!wanted()) break;
      const some = all.slice(i, i + READS);
      const read = await Promise.all(some.map(s => (s.m.missing ? { missing: true as const } : about(s.path, s.kind === 'html'))));
      for (const [j, s] of some.entries()) {
        const a: Awaited<ReturnType<typeof about>> = read[j]!;
        const thumb = s.kind === 'png' ? s.path : s.m.shots?.[0]?.path;
        const item: PhoneMockup = {
          key: keyOf(d, s.path, a.missing ? { path: null } : { path: s.path, ...(thumb ? { shot: thumb } : {}) }),
          name: clip(s.name, 512), title: clip(a.title ?? (s.name.replace(/(\.dc)?\.(html?|png)$/i, '') || s.name), 200), kind: s.kind, source: s.m.source,
          ...(s.m.seat ? { by: clip(s.m.seat, 200) } : {}), ...(s.m.ref ? { ref: evidenceKey(s.m.ref) } : {}),
          ...(s.m.givers ? { givers: s.m.givers.map(g => ({ by: clip(g.seat, 200), ref: evidenceKey(g.ref) })) } : {}), ...(s.m.at ? { at: s.m.at } : {}),
          ...(a.missing ? { missing: true as const } : {}), ...(a.size !== undefined ? { size: a.size } : {}),
          ...(s.m.shots && !a.missing ? { shots: s.m.shots.map(f => ({ key: keyOf(d, f.path, { path: f.path, shot: f.path }), name: clip(f.name, 512) })) } : {})
        };
        bytes += Buffer.byteLength(JSON.stringify(item)) + 1;
        if (bytes > LIST_BYTES) return { items, more: found.more + all.length - items.length };
        items.push(item);
      }
    }
    return { items, more: found.more };
  };

  const list = async (deviceId: string, m: Extract<Request, { type: 'mockups.list' }>): Promise<void> => {
    const d = device(deviceId);
    const answer = (x: { items: PhoneMockup[]; more: number; error?: 'unknown' | 'read_failed' }) => {
      // Gone meanwhile: its keys are, too.
      if (devices.get(deviceId) === d) o.send(deviceId, { type: 'mockups.listing', rid: m.rid, ...x });
    };
    try {
      const found = 'session' in m.of ? await o.lists.session(m.of.session, m.all === true) : await o.lists.card(m.of.card);
      answer(found ? await listing(d, found, () => devices.get(deviceId) === d) : { items: [], more: 0, error: 'unknown' });
    } catch (e) {
      o.log(`phone mockups.list failed (${e instanceof Error ? e.name : 'error'})`);
      answer({ items: [], more: 0, error: 'read_failed' });
    }
  };

  const free = (d: Device, rid: string): void => { const x = d.open.get(rid); clearTimeout(x?.timer); x?.stop.abort(); d.open.delete(rid); };
  const fail = (deviceId: string, rid: string, error: PhoneMockupError): void => o.send(deviceId, { type: 'mockup.failed', rid, error });
  const arm = (d: Device, rid: string, x: Open): void => {
    clearTimeout(x.timer);
    x.timer = setTimeout(() => { if (d.open.get(rid) === x) d.open.delete(rid); }, o.idleMs ?? PHONE_MOCKUP_IDLE_MS);
    x.timer.unref?.();
  };

  const read = async (path: string, as: 'page' | 'thumb', signal: AbortSignal): Promise<{ mime: string; body: Buffer }> => {
    const at = servedRoot(path), got = await servedFile(at, path);
    if (got === 404) throw new MockupGone();
    if (got === 413) throw new MockupTooLarge();
    // Judged on the file a link leads to: only a page or a PNG is a mockup, whatever else the folder may serve.
    if (got.type === 'image/png') return { mime: 'image/png', body: await readServed(got.file, as === 'thumb' ? PHONE_MOCKUP_THUMB_MAX : PHONE_MOCKUP_PAGE_MAX, signal) };
    if (as === 'thumb' || !got.type.startsWith('text/html')) throw new MockupGone();
    return { mime: 'text/html', body: await wholePage(at, path, got.file, PHONE_MOCKUP_PAGE_MAX, signal) };
  };

  const openFile = async (deviceId: string, m: Extract<Request, { type: 'mockup.open' }>): Promise<void> => {
    const d = device(deviceId);
    free(d, m.rid);
    const e = d.keys.get(m.key);
    if (!e) return fail(deviceId, m.rid, 'expired');
    const path = m.as === 'thumb' ? e.shot : e.path;
    if (!path) return fail(deviceId, m.rid, 'gone');
    if (d.open.size >= PHONE_MOCKUPS_OPEN_MAX || (reading.get(deviceId) ?? 0) >= READING_MAX) return fail(deviceId, m.rid, 'busy');
    const x: Open = { body: null, stop: new AbortController() };
    d.open.set(m.rid, x);
    /** Closed, opened again or gone while it was read: nobody waits for this one. */
    const wanted = () => devices.get(deviceId) === d && d.open.get(m.rid) === x;
    reading.set(deviceId, (reading.get(deviceId) ?? 0) + 1);
    try {
      const { mime, body } = await read(path, m.as, x.stop.signal).finally(() => { const n = reading.get(deviceId)! - 1; if (n) reading.set(deviceId, n); else reading.delete(deviceId); });
      if (!wanted()) return;
      if (!body.length) { free(d, m.rid); return fail(deviceId, m.rid, 'read_failed'); }
      x.body = body;
      arm(d, m.rid, x);
      o.send(deviceId, { type: 'mockup.head', rid: m.rid, mime, size: body.length, parts: Math.ceil(body.length / PHONE_MOCKUP_PART_BYTES), sha256: createHash('sha256').update(body).digest('hex') });
    } catch (err) {
      if (!wanted()) return;
      free(d, m.rid);
      const gone = err instanceof MockupGone || ['ENOENT', 'ELOOP'].includes((err as NodeJS.ErrnoException).code ?? '');
      if (!gone && !(err instanceof MockupTooLarge)) o.log(`phone mockup.open failed (${err instanceof Error ? err.name : 'error'})`);
      fail(deviceId, m.rid, gone ? 'gone' : err instanceof MockupTooLarge ? 'too_large' : 'read_failed');
    }
  };

  const part = (deviceId: string, m: Extract<Request, { type: 'mockup.part' }>): void => {
    const d = device(deviceId), x = d.open.get(m.rid);
    if (!x?.body) return fail(deviceId, m.rid, 'expired');
    const from = m.n * PHONE_MOCKUP_PART_BYTES;
    if (from >= x.body.length) { free(d, m.rid); return fail(deviceId, m.rid, 'read_failed'); }
    arm(d, m.rid, x);
    // One piece of a file waits at most, however often the phone asks.
    o.send(deviceId, { type: 'mockup.data', rid: m.rid, n: m.n, data: x.body.subarray(from, from + PHONE_MOCKUP_PART_BYTES).toString('base64') }, `mockup.data:${m.rid}`);
  };

  const deviceGone = (id: string): void => {
    const d = devices.get(id);
    if (!d) return;
    for (const rid of [...d.open.keys()]) free(d, rid);
    devices.delete(id);
  };
  return {
    receive(deviceId, m) {
      if (m.type === 'mockups.list') return void list(deviceId, m);
      if (m.type === 'mockup.open') return void openFile(deviceId, m);
      if (m.type === 'mockup.part') return part(deviceId, m);
      const d = devices.get(deviceId);
      if (d) free(d, m.rid);
    },
    deviceGone,
    stop() { for (const id of [...devices.keys()]) deviceGone(id); }
  };
}

/** The first bytes of a page. */
async function readHead(real: string): Promise<string> {
  const { file } = await openServed(real);
  try { const buf = Buffer.alloc(TITLE_BYTES), { bytesRead } = await file.read(buf, 0, TITLE_BYTES, 0); return buf.toString('utf8', 0, bytesRead); } finally { await file.close(); }
}
