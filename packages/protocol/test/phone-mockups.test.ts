// Mockups on the phone, as messages (docs/contracts/mobile-rework-contract.md §2), and the policy of the frame they are shown in.
import { describe, expect, it } from 'vitest';
import { HumanAskSchema, MOCKUP_FRAME_CSP, MOCKUP_FRAME_HEADERS, PHONE_MOCKUP_PAGE_MAX, PHONE_MOCKUP_PART_BYTES, PhoneClientMessageSchema, PhoneServerMessageSchema, PLAIN_MAX, padPlain } from '../src/index.js';

const KEY = 'Ab_-'.repeat(5) + 'Ab', RID = 'r'.repeat(64);
const takes = (m: unknown) => PhoneClientMessageSchema.safeParse(m).success;

describe('mockup messages', () => {
  it('takes a key and nothing else for a file: no path, no extra field', () => {
    expect(takes({ type: 'mockup.open', rid: '1', key: KEY, as: 'page' })).toBe(true);
    for (const key of ['', '../secret', 'docs/mockups/a.html', '/etc/passwd', `${KEY}A`, KEY.slice(1), `${KEY.slice(2)}%2`, `${KEY}\n`]) expect(takes({ type: 'mockup.open', rid: '1', key, as: 'page' }), key).toBe(false);
    expect(takes({ type: 'mockup.open', rid: '1', key: KEY, as: 'page', path: '/etc/passwd' })).toBe(false);
    expect(takes({ type: 'mockup.open', rid: '1', key: KEY, as: 'raw' })).toBe(false);
    expect(takes({ type: 'mockups.list', rid: '1', of: { session: 's' } })).toBe(true);
    for (const of of [{}, { path: '/' }, { session: 's', card: 'c' }, { card: '' }]) expect(takes({ type: 'mockups.list', rid: '1', of }), JSON.stringify(of)).toBe(false);
    for (const n of [-1, 1.5, 10_000]) expect(takes({ type: 'mockup.part', rid: '1', n }), String(n)).toBe(false);
  });

  it('a full piece fits the largest frame, and no larger one is read', () => {
    const data = Buffer.alloc(PHONE_MOCKUP_PART_BYTES, 255).toString('base64');
    const full = { type: 'mockup.data', rid: RID, n: 17, data };
    expect(PhoneServerMessageSchema.safeParse(full).success).toBe(true);
    const plain = padPlain(JSON.stringify(full));
    expect(plain).not.toBeNull();
    expect(Buffer.byteLength(plain!)).toBeLessThanOrEqual(PLAIN_MAX);
    expect(PhoneServerMessageSchema.safeParse({ ...full, data: `${data}AAAA` }).success).toBe(false);
  });

  it('refuses a head past the limit, and reads what a newer PC may add', () => {
    const head = { type: 'mockup.head', rid: '1', mime: 'text/html', size: 10, parts: 1, sha256: 'a'.repeat(64) };
    expect(PhoneServerMessageSchema.safeParse({ ...head, size: PHONE_MOCKUP_PAGE_MAX + 1 }).success).toBe(false);
    expect(PhoneServerMessageSchema.safeParse({ ...head, later: true }).success).toBe(true);
    expect(PhoneServerMessageSchema.parse({ type: 'mockup.failed', rid: '1', error: 'asleep' })).toMatchObject({ error: 'read_failed' });
    expect(PhoneServerMessageSchema.parse({ type: 'mockups.listing', rid: '1', more: 0, items: [{ key: KEY, name: 'a', title: 'a', kind: 'video', source: 'cloud' }] })).toMatchObject({ items: [{ kind: 'html', source: 'project' }] });
  });

  it('a question without an evidence key, from an older PC, still reads', () => {
    expect('evidenceKey' in HumanAskSchema.shape && HumanAskSchema.shape.evidenceKey.safeParse(undefined).success).toBe(true);
  });
});

it('the frame\'s policy allows inline code and no way out', () => {
  const rules = new Map(MOCKUP_FRAME_CSP.split('; ').map(r => [r.split(' ')[0]!, r.split(' ').slice(1)]));
  expect(rules.get('sandbox')).toEqual(['allow-scripts']);
  for (const d of ['default-src', 'connect-src', 'worker-src', 'form-action', 'base-uri']) expect(rules.get(d), d).toEqual(["'none'"]);
  expect(rules.get('frame-ancestors')).toEqual(["'self'"]);
  // No other directive may open what `default-src` closes, and no source is an address on the network.
  expect([...rules.keys()].sort()).toEqual(['base-uri', 'connect-src', 'default-src', 'font-src', 'form-action', 'frame-ancestors', 'img-src', 'media-src', 'sandbox', 'script-src', 'style-src', 'worker-src']);
  for (const d of ['script-src', 'style-src', 'img-src', 'font-src', 'media-src']) for (const s of rules.get(d)!) expect(["'unsafe-inline'", 'data:', 'blob:']).toContain(s);
  expect(MOCKUP_FRAME_HEADERS['Content-Security-Policy']).toBe(MOCKUP_FRAME_CSP);
  expect(MOCKUP_FRAME_HEADERS['Connection-Allowlist']).toBe('()');
});
