// @vitest-environment node
// A mockup from the PC's disk to the phone, sealed, through the real relay: the daemon's own code at one end, the phone's at the other.
import { afterEach, expect, it } from 'vitest';
import type { PhoneClientMessage } from '@ledge/protocol';
import { fingerprint, generateIdentity } from '@ledge/seal';
import { memoryKeys } from '../../src/link/keys';
import { createPhoneLink } from '../../src/link/link';
import { createMockups } from '../../src/mockups/client';
import { BOUQUET, BOUQUET_EVIDENCE, evidenceKey, fakeMockups, isMockupRequest } from '../fakeMockups';
import { startFakePc } from '../fakePc';

const ends: (() => unknown)[] = [];
afterEach(async () => { for (const e of ends.splice(0).reverse()) await e(); });

it('lists, opens in pieces and checks a mockup, of which the relay sees no name and no byte', async () => {
  const identity = await generateIdentity(), pc = await startFakePc({ devicePublicKey: identity.publicKey });
  ends.push(() => pc.close());
  const keys = memoryKeys(null);
  await keys.saveIdentity(identity);
  await keys.pin({ publicKey: pc.identity.publicKey, fingerprint: await fingerprint(pc.identity.publicKey), name: null, pinnedAt: '2026-10-20T08:00:00.000Z' });
  const long = `<title>Long</title>${'pétale '.repeat(100_000)}`;
  const disk = fakeMockups(m => { void pc.send(m); }, { ...BOUQUET, 'long.html': long });
  ends.push(() => disk.stop());
  let seen = 0;
  const timer = setInterval(() => { while (seen < pc.received.length) { const m = JSON.parse(pc.received[seen++]!) as PhoneClientMessage; if (isMockupRequest(m)) disk.receive(m); } }, 2);
  ends.push(() => clearInterval(timer));
  const link = createPhoneLink({ keys, url: pc.url, WebSocketImpl: pc.PhoneWebSocket, fetchImpl: (async () => new Response(null)) as typeof fetch });
  ends.push(() => link.close());
  await new Promise<void>(r => { const off = link.subscribe(() => { if (link.state() === 'ready') { off(); r(); } }); });

  const phone = createMockups(link), { items } = await phone.list({ session: 's1' });
  const page = items.find(i => i.name === 'bouquet.html')!;
  expect(page).toMatchObject({ title: 'Atelier de fleurs · commande', kind: 'html', shots: [{ name: 'bouquet.png' }] });
  const text = async (key: string) => new TextDecoder().decode((await phone.open(key, 'page')).bytes);
  expect(await text(page.key)).toContain('<script src="data:text/javascript;charset=utf-8;base64,');
  expect(await text(items.find(i => i.name === 'long.html')!.key)).toBe(long);
  expect(await phone.open(page.key, 'thumb')).toMatchObject({ kind: 'png' });
  expect((await phone.list({ card: 'c1' })).items).toMatchObject([{ source: 'evidence', by: 'design@fleurs', ref: evidenceKey(BOUQUET_EVIDENCE) }]);

  // What crossed the relay: sealed frames and nothing else.
  const wire = JSON.stringify([pc.sent, pc.frames]);
  for (const word of ['bouquet', 'mockup', page.key, Buffer.from('<h1>Composer').toString('base64').slice(0, 12)]) expect(wire).not.toContain(word);
  disk.gone();
  await expect(phone.open(page.key, 'page')).rejects.toMatchObject({ reason: 'expired' });
});
