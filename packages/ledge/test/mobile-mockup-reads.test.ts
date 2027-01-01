// What happens between the check of a mockup's file and its reading, and when nobody waits for it any more. Every name is made up.
import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { PhoneServerMessage } from '@ledge/protocol';

/** Runs at each opening of a file: before it, then once it is open. */
const hook = vi.hoisted(() => ({ before: async (_: string): Promise<void> => {}, after: async (_: string): Promise<void> => {}, resolved: (): void => {}, opened: 0 }));
vi.mock('node:fs/promises', async original => {
  const fs = await original<typeof import('node:fs/promises')>();
  return { ...fs, open: async (...a: Parameters<typeof fs.open>) => { hook.opened++; await hook.before(String(a[0])); const h = await fs.open(...a); await hook.after(String(a[0])); return h; },
    realpath: async (p: string) => { const r = await fs.realpath(p); hook.resolved(); return r; } };
});
const { MockupGone, readServed } = await import('../src/mobile/mockupPage.js');
const { createPhoneMockups } = await import('../src/mobile/mockups.js');

let dir: string, mockups: string;
beforeEach(() => { dir = realpathSync(mkdtempSync(join(tmpdir(), 'ledge-mockup-reads-'))); mockups = join(dir, 'docs', 'mockups'); mkdirSync(join(mockups, 'lot'), { recursive: true }); mkdirSync(join(dir, 'private')); writeFileSync(join(dir, 'private', 'a.html'), 'SECRET'); hook.opened = 0; });
afterEach(() => { hook.before = hook.after = async () => {}; hook.resolved = () => {}; rmSync(dir, { recursive: true, force: true }); });

it('a last name that became a link is not followed at all', async () => {
  const p = join(mockups, 'a.html');
  symlinkSync(join(dir, 'private', 'a.html'), p);
  // Windows cannot be told not to follow a link: the file is refused once opened there.
  await (process.platform === 'win32' ? expect(readServed(p, 100)).rejects.toThrow(MockupGone) : expect(readServed(p, 100)).rejects.toMatchObject({ code: 'ELOOP' }));
});

it('a folder that became a link, before the opening or around it, gives nothing', async () => {
  const p = join(mockups, 'lot', 'a.html');
  writeFileSync(p, 'fine');
  expect((await readServed(p, 100)).toString()).toBe('fine');
  const swap = () => { renameSync(join(mockups, 'lot'), join(mockups, 'old')); symlinkSync(join(dir, 'private'), join(mockups, 'lot')); };
  hook.before = async () => swap();
  await expect(readServed(p, 100)).rejects.toThrow(MockupGone);
  // Put back once opened: the path is the right one again, the open file is not.
  rmSync(join(mockups, 'lot')); renameSync(join(mockups, 'old'), join(mockups, 'lot'));
  hook.after = async () => { rmSync(join(mockups, 'lot')); renameSync(join(mockups, 'old'), join(mockups, 'lot')); };
  await expect(readServed(p, 100)).rejects.toThrow(MockupGone);
});

it.runIf(process.platform === 'linux')('the file opened is judged by itself, whatever its path leads to meanwhile (only Linux names an open file, in /proc)', async () => {
  const p = join(mockups, 'lot', 'a.html');
  writeFileSync(p, 'fine');
  const swap = () => { renameSync(join(mockups, 'lot'), join(mockups, 'old')); symlinkSync(join(dir, 'private'), join(mockups, 'lot')); };
  const back = () => { rmSync(join(mockups, 'lot')); renameSync(join(mockups, 'old'), join(mockups, 'lot')); };
  hook.before = async () => swap(); hook.after = async () => back(); hook.resolved = () => swap();
  await expect(readServed(p, 100)).rejects.toThrow(MockupGone);
});

function phone() {
  const got: PhoneServerMessage[] = [], path = join(mockups, 'page.html');
  writeFileSync(join(mockups, 'dot.png'), 'x'); writeFileSync(path, '<img src="dot.png">'.repeat(1900));
  const m = createPhoneMockups({ lists: { session: async () => ({ items: [{ path, name: 'page.html', kind: 'html', source: 'project' }], more: 0 }), card: async () => null }, send: (_, x) => got.push(x), log: () => {} });
  const key = async () => { const n = got.length; m.receive('d', { type: 'mockups.list', rid: 'l', of: { session: 's' } }); await vi.waitFor(() => expect(got.length).toBeGreaterThan(n), { interval: 1 }); const l = got.at(-1)!; if (l.type !== 'mockups.listing') throw new Error(l.type); return l.items[0]!.key; };
  return { m, got, key };
}

it.each(['close', 'gone', 'stop'] as const)('a page is read no further once nobody waits for it: %s', async end => {
  const { m, got, key } = phone(), k = await key(), answers = got.length;
  hook.opened = 0;
  m.receive('d', { type: 'mockup.open', rid: 'x', key: k, as: 'page' });
  await vi.waitFor(() => expect(hook.opened).toBeGreaterThan(5), { interval: 1 });
  if (end === 'close') m.receive('d', { type: 'mockup.close', rid: 'x' }); else if (end === 'gone') m.deviceGone('d'); else m.stop();
  const n = hook.opened;
  await new Promise(r => setTimeout(r, 80));
  expect(n).toBeLessThan(1900);
  expect(hook.opened - n).toBeLessThanOrEqual(1);
  expect(got.length).toBe(answers);
});

it('files still being read for nobody count, across channels too', async () => {
  const { m, got, key } = phone();
  let go!: () => void;
  const held = new Promise<void>(r => { go = r; });
  for (let i = 0; i < 4; i++) {
    const k = await key();
    hook.before = () => held;
    m.receive('d', { type: 'mockup.open', rid: `x${i}`, key: k, as: 'page' });
    await vi.waitFor(() => expect(hook.opened).toBe(2 * i + 2), { interval: 1 });
    hook.before = async () => {};
    if (i % 2) m.deviceGone('d'); else m.receive('d', { type: 'mockup.close', rid: `x${i}` });
  }
  const k = await key();
  m.receive('d', { type: 'mockup.open', rid: 'y', key: k, as: 'page' });
  expect(got.at(-1)).toEqual({ type: 'mockup.failed', rid: 'y', error: 'busy' });
  go();
  // The readings held end in their own time: asked until there is room again.
  await vi.waitFor(async () => {
    const n = got.length;
    m.receive('d', { type: 'mockup.open', rid: 'z', key: k, as: 'page' });
    await vi.waitFor(() => expect(got.length).toBeGreaterThan(n), { interval: 1, timeout: 5000 });
    expect(got.at(-1)).toMatchObject({ type: 'mockup.head', rid: 'z' });
  }, { interval: 10, timeout: 15_000 });
});
