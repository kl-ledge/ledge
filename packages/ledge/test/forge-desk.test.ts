import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prKey, type ForgeDeskMessage, type PullRequest } from '@ledge/protocol';
import { createForgeDesk, DESK_KEEP_MS, DESK_REQUESTS_MAX } from '../src/daemon/forge/desk.js';
import { createForgeService } from '../src/daemon/forge/service.js';
import type { ForgeReader, MinePr, ReadPr } from '../src/daemon/forge/types.js';
import { startServer } from '../src/daemon/server.js';
import { Store } from '../src/daemon/store.js';
import { connect, type Client } from '../src/client.js';
import type { Tmux } from '../src/tmux.js';

const AT = '2026-12-31T10:00:00.000Z';
const T0 = Date.parse(AT);
const DAY = 24 * 60 * 60_000;
const url = (n: number, host = 'github.com') => `https://${host}/acme/shop/pull/${n}`;
const pr = (n: number, extra: Partial<ReadPr> = {}): ReadPr => ({ id: `github.com/acme/shop#${n}`, forge: 'github', host: 'github.com', repo: 'acme/shop', number: n, ref: `#${n}`, url: url(n), title: `PR ${n}`, state: 'open',
  branch: `b${n}`, target: 'main', headSha: 'a'.repeat(40), pipeline: 'ok', approvals: { given: 0 }, mergeable: true, openThreads: 0, updatedAt: AT, blockers: [], head: 'acme/shop', ...extra });
const shown = (n: number, extra: Partial<ReadPr> = {}): PullRequest => ({ ...pr(n, extra), sessions: [] });
const hosts = new Set(['github.com']);

let dir: string, file: string, clock: number;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'ledge-desk-')); file = join(dir, 'forge-desk.json'); clock = T0; process.env.LEDGE_HOME = dir; });
const open = () => createForgeDesk(file, () => clock);

describe('the forge desk', () => {
  it('keeps the hidden requests and the files seen across a restart, in a file only the owner reads', async () => {
    const d = open();
    await d.set(`${url(1).toUpperCase()}/`, { hidden: AT });
    await d.set(url(1), { seen: { path: 'src/a.ts', print: 'p1' } });
    const again = open().state();
    expect(again).toEqual(d.state());
    expect(again.hidden).toEqual({ [prKey(url(1))]: AT });
    expect(Object.entries(again.seen[prKey(url(1))]!)).toContainEqual(['src/a.ts', 'p1']);
    if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(readdirSync(dir)).toEqual(['forge-desk.json']);
    await d.set(url(1), { hidden: null });
    await d.set(url(1), { seen: { path: 'src/a.ts', print: null } });
    expect(open().state().hidden).toEqual({});
  });

  it('one part it cannot read does not take the rest with it, and the file as it was is kept beside, once', async () => {
    const text = { id: 't1', at: { kind: 'general' }, body: 'Mine', state: 'kept', by: 'owner', headSha: 'a'.repeat(40) };
    const bad = JSON.stringify({ version: 1, requests: {
      [prKey(url(1))]: { hidden: AT, texts: [text, { ...text, id: 't2', state: 'to come' }], mandate: { key: 'k', mergeAfter: { state: 'merged' } } },
      [prKey(url(2))]: { seen: { 'a.ts': 'x' } }, [prKey(url(3))]: 'nothing' } });
    writeFileSync(file, bad);
    const d = open();
    expect(d.state()).toEqual({ type: 'forge.desk', hidden: { [prKey(url(1))]: AT }, seen: { [prKey(url(2))]: { 'a.ts': 'x' } }, texts: { [prKey(url(1))]: [text] } });
    expect(readFileSync(`${file}.broken-${clock}`, 'utf8')).toBe(bad);
    // Written whole again: the next start has nothing to put beside.
    await expect.poll(() => readFileSync(file, 'utf8')).not.toBe(bad);
    clock += 1000;
    expect(open().state()).toEqual(d.state());
    expect(readdirSync(dir).filter(f => f.includes('broken'))).toHaveLength(1);
  });
  it('sets a broken file aside and starts empty', async () => {
    for (const bad of ['{ not json', '{"version":1,"requests":[]}', '{"version":9}']) {
      writeFileSync(file, bad);
      clock++;
      expect(open().state()).toEqual({ type: 'forge.desk', hidden: {}, seen: {} });
      expect(readFileSync(`${file}.broken-${clock}`, 'utf8')).toBe(bad);
      expect(existsSync(file)).toBe(false);
    }
  });

  // Windows does not refuse a write in a folder made read-only.
  it.skipIf(process.platform === 'win32')('a change that could not be written is not kept, and the next one is', async () => {
    const d = open();
    await d.set(url(1), { hidden: AT });
    chmodSync(dir, 0o500);
    let told = 0;
    d.onChange(() => told++);
    await expect(d.set(url(1), { hidden: null })).rejects.toThrow();
    expect(d.state().hidden).toEqual({ [prKey(url(1))]: AT });
    expect(told).toBe(0);
    chmodSync(dir, 0o700);
    await d.set(url(2), { hidden: AT });
    expect(Object.keys(open().state().hidden)).toHaveLength(2);
  });

  it('a file it cannot read is left as it is, the change refused', async () => {
    // A folder in its place cannot be read as a file, on any system and whatever the rights.
    mkdirSync(file);
    writeFileSync(join(file, 'kept'), 'x');
    const d = open();
    await expect(d.set(url(2), { hidden: AT })).rejects.toThrow(/EISDIR|EPERM|EACCES/);
    expect(d.state().hidden).toEqual({});
    expect(readFileSync(join(file, 'kept'), 'utf8')).toBe('x');
    expect(readdirSync(dir).filter(n => n.startsWith('forge-desk'))).toEqual(['forge-desk.json']);
  });

  it('refuses a request past the bound, and keeps the others', async () => {
    writeFileSync(file, JSON.stringify({ version: 1, requests: Object.fromEntries(Array.from({ length: DESK_REQUESTS_MAX }, (_, i) => [prKey(url(i + 1)), { hidden: AT }])) }));
    const d = open();
    await expect(d.set(url(999_999), { hidden: AT })).rejects.toThrow('too many');
    await d.set(url(1), { hidden: null });
    await d.set(url(999_999), { hidden: AT });
  });

  it('drops a request closed for seven days, or that its forge no longer lists for as long', async () => {
    const d = open();
    for (const n of [1, 2, 3]) await d.set(url(n), { hidden: AT });
    d.sync([shown(1), shown(2, { state: 'merged' }), shown(3)], hosts);
    clock = T0 + DESK_KEEP_MS - 1;
    d.sync([shown(1), shown(2, { state: 'merged' })], hosts);
    expect(Object.keys(d.state().hidden)).toHaveLength(3);
    clock = T0 + DESK_KEEP_MS;
    d.sync([shown(1)], hosts);
    expect(Object.keys(d.state().hidden)).toEqual([prKey(url(1)), prKey(url(3))]);
    clock += DESK_KEEP_MS;
    d.sync([shown(1)], hosts);
    expect(Object.keys(d.state().hidden)).toEqual([prKey(url(1))]);
  });

  it('never drops one whose forge merely failed, one that came back, nor one only another machine reads', async () => {
    const d = open();
    await d.set(url(1), { hidden: AT });
    await d.set(url(2), { hidden: AT });
    await d.set(url(3, 'gitlab.example'), { hidden: AT });
    d.sync([shown(1), shown(2)], hosts);
    clock += 30 * DAY;
    d.sync([], new Set());
    expect(Object.keys(d.state().hidden)).toHaveLength(3);
    d.sync([], hosts);
    clock += 3 * DAY;
    d.sync([shown(1)], hosts);
    clock += 30 * DAY;
    d.sync([], new Set(['gitlab.example']));
    expect(Object.keys(d.state().hidden)).toContain(prKey(url(1)));
    expect(Object.keys(d.state().hidden)).toContain(prKey(url(3, 'gitlab.example')));
  });
});

describe('the hosts read in full', () => {
  it('leaves out a host whose own requests could not be read, and one not read yet', async () => {
    const store = new Store();
    let fail = false, long = false;
    const reader = (own: MinePr[]): ForgeReader => ({ async list() { return []; }, async detail() { throw new Error('unused'); }, async file() { return ''; }, async act() { return { command: '' }; }, async defaultBranch() { return 'main'; }, async hasCi() { return true; },
      async mine(_h, _s, cut) { if (fail) throw new Error('502'); if (long) cut?.(); return own; } });
    const s = createForgeService({ store, now: () => clock, run: async () => ({ code: 1, stdout: '', stderr: '' }), signedIn: async cli => new Set(cli === 'gh' ? ['github.com'] : []), installed: async () => true, readers: { gh: reader([]), glab: reader([]) } });
    expect([...s.readHosts()]).toEqual([]);
    await s.refresh();
    expect([...s.readHosts()]).toEqual(['github.com']);
    // A list cut at its first page cannot tell that a request is gone.
    long = true; clock += 10 * 60_000;
    await s.refresh();
    expect([...s.readHosts()]).toEqual([]);
    fail = true;
    clock += 10 * 60_000;
    await s.refresh();
    expect([...s.readHosts()]).toEqual([]);
  });
});

describe('server: the forge desk', () => {
  let srv: Awaited<ReturnType<typeof startServer>> | undefined;
  const clients: Client[] = [];
  afterEach(async () => { for (const c of clients.splice(0)) await c.close(); await srv?.close(); srv = undefined; });
  const tmux = (): Tmux => ({ async newSession() {}, async sendText() {}, async sendKeys() {}, async capture() { return ''; }, async hasSession() { return false; }, async listSessions() { return []; }, async setOption() {}, async killSession() {}, attachArgs: n => ['attach', n] });
  const client = async () => { const c = await connect({ port: srv!.port }); clients.push(c); return c; };

  it('says it keeps one, gives it at connection, and tells every client of a change', async () => {
    const store = new Store();
    const forge = createForgeService({ store, run: async () => ({ code: 1, stdout: '', stderr: '' }), signedIn: async () => new Set(), installed: async () => true });
    srv = await startServer({ store, tmux: tmux(), port: 0, daemon: { version: '1.0.0', install: 'npm', systemd: false }, forge });
    const [a, b] = [await client(), await client()];
    expect((await a.next('snapshot')).daemon?.forgeDesk).toBe(true);
    for (const c of [a, b]) expect(await c.next('forge.desk')).toEqual({ type: 'forge.desk', hidden: {}, seen: {} });
    a.send({ type: 'forge.desk.set', requestId: 'k1', key: prKey(url(1)), hidden: AT });
    expect(await a.next('forge.desk.reply')).toEqual({ type: 'forge.desk.reply', requestId: 'k1', ok: true });
    expect((await b.next('forge.desk') as ForgeDeskMessage).hidden).toEqual({ [prKey(url(1))]: AT });
    b.send({ type: 'forge.desk.set', requestId: 'k2', key: prKey(url(1)), seen: { path: 'src/a.ts', print: 'p1' } });
    await a.next('forge.desk');
    expect((await a.next('forge.desk') as ForgeDeskMessage).seen).toEqual({ [prKey(url(1))]: { 'src/a.ts': 'p1' } });
  });
});
