import { describe, expect, it, vi } from 'vitest';
import { deflateRawSync } from 'node:zlib';

// The real inflater, watched: what bounds it is checked, not only its result.
const seen: { maxOutputLength?: number }[] = [];
vi.mock('node:zlib', async real => {
  const zlib = await real<typeof import('node:zlib')>();
  return { ...zlib, inflateRawSync: (buf: Buffer, o?: { maxOutputLength?: number }) => { seen.push({ ...o }); return zlib.inflateRawSync(buf, o); } };
});
const { readZipEntries, readZipEntry, writeZip, ZipError } = await import('../src/daemon/zip.js');

describe('readZipEntry', () => {
  it('never lets an entry inflate past the size it announces (an entry that lies is stopped, not inflated whole)', () => {
    const zip = writeZip([{ name: 'a.png', data: Buffer.alloc(100_000) }]);
    const [entry] = readZipEntries(zip, { entries: 10, comment: 0 });
    expect(entry!.method).toBe(8);
    expect(readZipEntry(zip, entry!)).toHaveLength(100_000);
    expect(seen.at(-1)).toEqual({ maxOutputLength: 100_000 });
    // The same deflated bytes announced as 10 bytes: the inflater is told 10 and stops there.
    const lying = { ...entry!, size: 10 };
    expect(() => readZipEntry(zip, lying)).toThrow(ZipError);
    expect(seen.at(-1)).toEqual({ maxOutputLength: 10 });
    expect(deflateRawSync(Buffer.alloc(100_000)).length).toBe(entry!.compressed);
  });
});
