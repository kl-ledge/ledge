// A PC that answers about mockups on a fake link: made-up lists and files, and what the test makes it refuse or keep waiting.
import { createHash } from 'node:crypto';
import { PHONE_MOCKUP_PART_BYTES, type PhoneClientMessage, type PhoneMockup, type PhoneMockupError, type PhoneServerMessage } from '@ledge/protocol';
import type { fakeLink } from '../state/helpers';

let count = 0;
/** A key, 22 characters, new each time. */
export const key = (): string => `k${count++}`.padEnd(22, '_');
export const mock = (name: string, over: Partial<PhoneMockup> = {}): PhoneMockup => ({ key: key(), name, title: name.replace(/\.\w+$/, ''), kind: name.endsWith('.png') ? 'png' : 'html', source: 'session', ...over });

export function mockupPc(f: Pick<ReturnType<typeof fakeLink>, 'link' | 'deliver'>, lists: Record<string, PhoneMockup[]>) {
  const pc = {
    asked: [] as Extract<PhoneClientMessage, { type: 'mockups.list' | 'mockup.open' | 'mockup.part' | 'mockup.close' }>[],
    lists, more: 0, /** By name: why it does not open. */ refused: {} as Record<string, PhoneMockupError>,
    /** Set: the pieces wait for `go()`. */ hold: false, held: [] as (() => void)[],
    go() { pc.hold = false; for (const fn of pc.held.splice(0)) fn(); },
    /** The link fell and came back: every mockup has a new key. */
    rekey() { for (const id of Object.keys(pc.lists)) pc.lists[id] = pc.lists[id]!.map(m => ({ ...m, key: key() })); },
    listed: () => pc.asked.filter(m => m.type === 'mockups.list').length,
    opened: (as: 'page' | 'thumb') => pc.asked.flatMap(m => (m.type === 'mockup.open' && m.as === as ? [names.get(m.key) ?? '?'] : []))
  };
  const names = new Map<string, string>(), open = new Map<string, Buffer>();
  const say = (m: PhoneServerMessage) => queueMicrotask(() => f.deliver(m));
  const send = f.link.send;
  (f.link as { send: typeof send }).send = async m => {
    const sent = await send(m);
    if (!sent) return false;
    if (m.type === 'mockups.list') {
      pc.asked.push(m);
      const items = pc.lists['session' in m.of ? m.of.session : m.of.card];
      for (const i of items ?? []) names.set(i.key, i.name);
      say({ type: 'mockups.listing', rid: m.rid, items: items ?? [], more: m.all ? 0 : pc.more, ...(items ? {} : { error: 'unknown' as const }) });
    } else if (m.type === 'mockup.open') {
      pc.asked.push(m);
      const item = Object.values(pc.lists).flat().find(i => i.key === m.key), no = item ? pc.refused[item.name] : 'expired';
      if (no) { say({ type: 'mockup.failed', rid: m.rid, error: no }); return true; }
      const body = Buffer.from(m.as === 'thumb' || item!.kind === 'png' ? `png ${item!.name}` : `<h1>${item!.name}</h1>`);
      open.set(m.rid, body);
      say({ type: 'mockup.head', rid: m.rid, mime: m.as === 'thumb' || item!.kind === 'png' ? 'image/png' : 'text/html', size: body.length, parts: 1, sha256: createHash('sha256').update(body).digest('hex') });
    } else if (m.type === 'mockup.part') {
      pc.asked.push(m);
      const go = () => say({ type: 'mockup.data', rid: m.rid, n: m.n, data: open.get(m.rid)!.subarray(m.n * PHONE_MOCKUP_PART_BYTES).toString('base64') });
      if (pc.hold) pc.held.push(go); else go();
    } else if (m.type === 'mockup.close') pc.asked.push(m);
    return true;
  };
  return pc;
}
