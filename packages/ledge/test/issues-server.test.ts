// `issues.cmd` on the daemon's sockets, who cannot send it, and the service as the daemon makes it, on fake programs.
import { afterEach, describe, it, expect, vi } from 'vitest';
import { once } from 'node:events';
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { PassThrough } from 'node:stream';
import { WebSocket } from 'ws';
import type { IssuesCmd, IssuesResult } from '@ledge/protocol';
import { bridge } from '../src/cli/bridge.js';
import { startDaemon } from '../src/daemon/index.js';
import { createMachineIssues, claudeStatus, tmpUse } from '../src/daemon/issues/machine.js';
import { ISSUES_FILTER } from '../src/daemon/issues/reader.js';
import { newWatch } from '../src/daemon/issues/state.js';
import { writeProjects } from '../src/daemon/projects.js';
import { createOutbox } from '../src/daemon/remote/outbox.js';
import { createSeen } from '../src/daemon/remote/seen.js';
import { createPeerState } from '../src/daemon/remote/state.js';
import { startServer } from '../src/daemon/server.js';
import { Store } from '../src/daemon/store.js';
import { ensureLedgeDir, paths } from '../src/paths.js';
import type { Tmux } from '../src/tmux.js';
import { authHeaders, until } from './helpers.js';
import { fakeMobile, flush, setup, stopAll } from './helpers/gateway.js';
import { O, SEAT, world } from './helpers/issues.js';
import { linuxOnly } from './platform.js';

/** Called when the daemon writes its other journals for the last time. */
const lastWrite = vi.hoisted(() => ({ seen: () => {} }));
vi.mock('../src/daemon/routines.js', async load => {
  const m = await load<typeof import('../src/daemon/routines.js')>();
  return { ...m, routinesJournal: (path: string) => { const j = m.routinesJournal(path); return { ...j, flush: () => { lastWrite.seen(); return j.flush(); } }; } };
});

const cleanup: (() => unknown)[] = [];
afterEach(async () => { for (const fn of cleanup.splice(0).reverse()) await fn(); stopAll(); });
const tmux = { setOption: async () => {}, listSessions: async () => [] } as unknown as Tmux;
const SECRET = 'Titre d’un inconnu';
const list: IssuesCmd = { type: 'issues.cmd', rid: 'r1', op: 'list' };

type ServerOptions = Partial<Parameters<typeof startServer>[0]>;
async function server(more: ServerOptions = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'ledge-issues-srv-'));
  const srv = await startServer({
    store: new Store({ journalPath: join(dir, 's.json') }), tmux, port: 0, machinesFile: join(dir, 'machines.json'),
    daemon: { version: '1.0.0', install: 'npm', systemd: false }, ...more
  });
  cleanup.push(() => srv.close());
  return srv;
}
async function client(port: number, path = '/') {
  const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`, { headers: authHeaders() }), got: Array<{ type: string } & Record<string, unknown>> = [];
  ws.on('message', b => got.push(JSON.parse(String(b))));
  cleanup.push(() => ws.terminate());
  await once(ws, 'open');
  return { got, send: (m: unknown) => ws.send(JSON.stringify(m)), result: () => got.find(m => m.type === 'issues.result') as IssuesResult | undefined };
}
/** A watch that holds one issue with a stranger's title. */
const watched = () => world({}, { issues: { 11: { status: 'proposed', at: '2026-12-20T08:00:00.000Z', title: SECRET } } });

describe('issues.cmd on a local socket', () => {
  it('is offered in the snapshot and answered to the sender alone', async () => {
    const srv = await server({ issues: watched().w.service });
    const a = await client(srv.port), b = await client(srv.port);
    await until(() => a.got.length > 0 && b.got.length > 0);
    expect(a.got[0]).toMatchObject({ type: 'snapshot', daemon: { issues: true } });
    a.send(list);
    await until(() => a.result() !== undefined);
    expect(a.result()).toMatchObject({ rid: 'r1', views: [{ watch: { origin: O }, issues: { 11: { title: SECRET } } }] });
    expect(JSON.stringify(b.got)).not.toContain(SECRET);
  });

  it('is answered with its rid when a value is refused', async () => {
    const srv = await server({ issues: watched().w.service });
    const c = await client(srv.port);
    c.send({ type: 'issues.cmd', rid: 'r2', op: 'edit', repo: O, watch: { graceMinutes: -1 } });
    await until(() => c.result() !== undefined);
    expect(c.result()).toMatchObject({ rid: 'r2', code: 'invalid', reason: expect.stringContaining('watch.graceMinutes') });
    expect(c.got.filter(m => m.type === 'error')).toEqual([]);
  });

  it('is refused, and not offered, by a daemon without the service', async () => {
    const srv = await server();
    const c = await client(srv.port);
    c.send(list);
    await until(() => c.result() !== undefined);
    expect(c.got[0]).not.toHaveProperty('daemon.issues');
    expect(c.result()).toMatchObject({ rid: 'r1', code: 'failed', reason: expect.any(String) });
  });
});

describe('who cannot send it', () => {
  it('the phone: an unknown operation, and nothing reaches the daemon', async () => {
    const g = setup({ dispatch: async () => {} });
    g.send('dev1', { ...list, op: 'rm', repo: O });
    await flush();
    expect(g.got('dev1')).toEqual([{ type: 'error', code: 'invalid', request: 'issues.cmd' }]);
    expect(g.dispatched).toEqual([]);
  });

  it('another machine’s daemon: its frame is dropped', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ledge-issues-peer-')), t = watched();
    const remote = { state: createPeerState({ idFile: join(dir, 'daemon-id'), hostname: 'VM' }), outbox: createOutbox(), seen: createSeen() };
    const srv = await server({ issues: t.w.service, remote });
    const peer = await client(srv.port, '/peer');
    peer.send({ type: 'peer.hello', daemonId: 'a'.repeat(32), name: 'PC', version: '1.0.0', caps: ['peer-1'] });
    await until(() => peer.got.some(m => m.type === 'peer.welcome'));
    peer.send({ ...list, op: 'rm', repo: O });
    await new Promise(r => setTimeout(r, 60));
    expect(t.kept().removed).toBeUndefined();
    expect(peer.got.map(m => m.type).filter(type => !type.startsWith('peer.'))).toEqual([]);
  });

  it('another machine’s front, through the bridge: an unknown operation', async () => {
    const t = watched(), srv = await server({ issues: t.w.service });
    const input = new PassThrough(), output = new PassThrough();
    let text = '';
    output.on('data', b => { text += String(b); });
    const done = bridge({ input, output, port: srv.port, log: () => {} });
    await until(() => text.includes('"snapshot"'));
    input.write(`${JSON.stringify({ ...list, op: 'rm', repo: O })}\n`);
    await until(() => text.includes('issues.cmd'));
    const answers = text.trim().split('\n').map(l => JSON.parse(l) as { type: string });
    expect(answers.find(m => m.type === 'error')).toMatchObject({ request: 'issues.cmd', code: 'invalid' });
    expect(answers.some(m => m.type === 'issues.result')).toBe(false);
    expect(t.kept().removed).toBeUndefined();
    expect(answers[0]).toMatchObject({ type: 'snapshot', daemon: { version: '1.0.0' } });
    expect(answers[0]).not.toHaveProperty('daemon.issues');
    input.end();
    await done;
  });
});

describe('what a phone receives', () => {
  it('holds nothing of the watches, whatever a local front asks and the daemon tells', async () => {
    const phone = fakeMobile(['dev1'], undefined, true), t = watched();
    const mobile = { ...phone.mobile, onRecovery: () => () => {}, credential: () => null } as unknown as NonNullable<ServerOptions['mobile']>;
    const srv = await server({ issues: t.w.service, mobile });
    phone.receive('dev1', JSON.stringify({ type: 'snapshot.request' }));
    await until(() => phone.sent.length > 0);
    const local = await client(srv.port);
    local.send(list);
    await until(() => local.result() !== undefined);
    srv.broadcast(local.result()!);
    srv.broadcast({ type: 'error', message: 'fin' });
    await flush();
    const seen = phone.sent.map(([, text]) => text).join('\n');
    expect(seen).toContain('"snapshot"');
    for (const word of [SECRET, O, SEAT, 'issues']) expect(seen).not.toContain(word);
  });
});

/** `gh`, `rig`, `claude` and `du` that write each call to a file, first on the PATH. */
function programs(answers: Partial<Record<'gh' | 'rig' | 'claude' | 'du', string>> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'ledge-issues-bin-')), calls = join(dir, 'calls');
  for (const name of ['gh', 'rig', 'claude', 'du'] as const) {
    writeFileSync(join(dir, name), `#!/bin/sh\necho "${name} $*" >> '${calls}'\n${answers[name] ?? 'exit 1'}\n`);
    chmodSync(join(dir, name), 0o755);
  }
  const env: NodeJS.ProcessEnv = { ...process.env, PATH: `${dir}${delimiter}${process.env.PATH}`, GH_TOKEN: 'x', GH_CONFIG_DIR: dir };
  let reads = 0;
  return { dir, env: async () => { reads++; return env; }, reads: () => reads, calls: () => (existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n') : []) };
}
const home = async (): Promise<void> => {
  const before = process.env.LEDGE_HOME;
  process.env.LEDGE_HOME = mkdtempSync(join(tmpdir(), 'ledge-issues-home-'));
  cleanup.push(() => { process.env.LEDGE_HOME = before; });
  await ensureLedgeDir();
};
const keep = (watch: object, more: object = { baseline: 10 }): void => writeFileSync(paths().issues, JSON.stringify({ v: 1, watches: { [O]: { watch, issues: {}, told: {}, ...more } } }));

describe('the service the daemon makes', () => {
  linuxOnly('shebang')('runs no program without a watch, nor for one that is paused', async () => {
    for (const watch of [undefined, newWatch({ origin: O, seat: SEAT, state: 'paused' })]) {
      await home();
      if (watch) keep(watch);
      const p = programs(), issues = createMachineIssues(p.env);
      issues.start();
      await issues.pass();
      expect((await issues.run(list)).views).toHaveLength(watch ? 1 : 0);
      await issues.stop();
      expect([p.calls(), p.reads()]).toEqual([[], 0]);
    }
  });

  linuxOnly('shebang')('reads GitHub, OpenRig and Claude for a watch, with argument lists', async () => {
    await home();
    keep(newWatch({ origin: O, seat: SEAT }));
    const node = JSON.stringify([{ canonicalSessionName: SEAT, runtime: 'claude-code', sessionStatus: 'running', startupStatus: 'ready' }]);
    const p = programs({ gh: 'echo "[]"', rig: `echo '${node}'`, claude: `echo '{"loggedIn":true}'` });
    const issues = createMachineIssues(p.env);
    await issues.pass();
    expect(p.calls()).toEqual(expect.arrayContaining([
      `gh api --jq ${ISSUES_FILTER} repos/o/r/issues?state=all&sort=created&direction=desc&per_page=50&page=1`, 'rig ps --nodes --json --full --rig dev', 'claude auth status --json'
    ]));
    expect((await issues.run(list)).views).toMatchObject([{ lastReadAt: expect.any(String) }]);
    await issues.stop();
  });

  const edit = (seat: string): IssuesCmd => ({ type: 'issues.cmd', rid: seat, op: 'edit', repo: O, watch: { seat } });
  const seatOnDisk = (): unknown => (JSON.parse(readFileSync(paths().issues, 'utf8')) as { watches: Record<string, { watch: { seat: string } }> }).watches[O]!.watch.seat;

  linuxOnly('shebang')('starts no program once stopping: only the call in flight is waited for, and the commands queued behind are refused', async () => {
    await home();
    keep(newWatch({ origin: O, seat: SEAT }));
    const p = programs({ gh: 'sleep 0.4; echo "[]"', rig: 'sleep 0.4; echo "[]"' }), issues = createMachineIssues(p.env);
    void issues.pass();
    const edits = [issues.run(edit('a@dev')), issues.run({ ...edit('b'), watch: { perPass: 9 } })];
    await until(() => p.calls().length === 1);
    await issues.stop();
    expect(await Promise.all(edits)).toMatchObject([{ rid: 'a@dev', code: 'failed', reason: expect.stringContaining('s’arrête') }, { rid: 'b', code: 'failed' }]);
    expect(readFileSync(paths().issues, 'utf8')).toContain('"perPass":3');
    expect(p.calls()).toEqual([expect.stringContaining('gh api')]);
    expect(seatOnDisk()).toBe(SEAT);
  });

  linuxOnly('shebang')('does not apply a command whose check was in flight at the stop', async () => {
    await home();
    keep(newWatch({ origin: O, seat: SEAT, state: 'paused' }));
    const p = programs({ rig: `sleep 0.4; echo '[{"canonicalSessionName":"a@dev"}]'` }), issues = createMachineIssues(p.env);
    const edited = issues.run(edit('a@dev'));
    await until(() => p.calls().length === 1);
    await issues.stop();
    expect(await edited).toMatchObject({ code: 'failed', reason: expect.stringContaining('s’arrête') });
    expect(seatOnDisk()).toBe(SEAT);
  });

  linuxOnly('shebang')('records a row made while stopping, and does not read it back nor go on', async () => {
    await home();
    keep(newWatch({ origin: O, seat: SEAT, state: 'paused' }));
    const issue = { number: 5, title: 'T', body: '', html_url: 'u', user: null, author_association: 'NONE', created_at: '2026-12-20T08:00:00Z', state: 'open', labels: [] };
    const node = JSON.stringify([{ canonicalSessionName: SEAT, runtime: 'codex', sessionStatus: 'running', startupStatus: 'ready' }]);
    for (const [create, status] of [['echo \'{"qitemId":"qitem-x"}\'', 'given'], ['echo \'{"error":"qitem_id_reuse"}\'; exit 1', 'giving']] as const) {
      keep(newWatch({ origin: O, seat: SEAT, state: 'paused' }));
      const p = programs({
        gh: `case "$*" in *issues/5) echo '${JSON.stringify(issue)}';; "pr "*) echo "[]";; esac`,
        rig: `case "$1" in ps) echo '${node}';; *) sleep 0.4; ${create};; esac`
      });
      const issues = createMachineIssues(p.env), rows = () => p.calls().filter(c => c.startsWith('rig queue'));
      const given = issues.run({ type: 'issues.cmd', rid: 'g', op: 'give', repo: O, number: 5, confirm: true });
      await until(() => rows().length === 1);
      await issues.stop();
      await given;
      expect(rows()).toHaveLength(1);
      expect((JSON.parse(readFileSync(paths().issues, 'utf8')) as { watches: Record<string, unknown> }).watches[O]).toMatchObject({ issues: { 5: { status } } });
    }
  });

  linuxOnly('shebang')('looks for existing work in the project’s local folder of that repository', async () => {
    await home();
    keep(newWatch({ origin: O, seat: SEAT, state: 'paused' }));
    const folder = mkdtempSync(join(tmpdir(), 'ledge-issues-clone-'));
    writeProjects({ projects: [{ id: 'r', name: 'R', color: 'blue', description: '', repos: [{ machine: 'vm', path: '/ailleurs', origin: O }, { machine: 'local', path: folder, origin: 'github.com/O/R' }] }], rules: [] });
    const issue = { number: 5, title: 'T', body: '', html_url: 'u', user: null, author_association: 'NONE', created_at: '2026-12-20T08:00:00Z', state: 'open', labels: [] };
    const p = programs({ gh: `case "$*" in *issues/5) echo '${JSON.stringify(issue)}';; "pr "*) echo "[]";; esac` });
    const issues = createMachineIssues(p.env);
    const r = await issues.run({ type: 'issues.cmd', rid: 'r1', op: 'preview', repo: O, number: 5 });
    // The folder is no repository: git was asked, in that folder.
    expect(r.related).toContain('non vérifié (branches locales');
    expect(r.related).not.toContain('checkout inconnu');
    await issues.stop();
  });

  linuxOnly('shebang')('reads Claude’s sign-in from its JSON, whatever its exit code, and nothing else', async () => {
    expect(await claudeStatus(programs({ claude: 'echo \'{"loggedIn":false}\'; exit 1' }).env)).toEqual({ loggedIn: false });
    expect(await claudeStatus(programs({ claude: 'echo non' }).env)).toBeUndefined();
    expect(await claudeStatus(programs({ claude: 'exec sleep 20' }).env, 100)).toBeUndefined();
    expect(await claudeStatus(async () => ({ PATH: '/nulle-part' }))).toBeUndefined();
  });

  linuxOnly('shebang')('measures a folder without du, and lists its five biggest folders on request', async () => {
    const p = programs({ du: 'printf "12K\\t/t/a\\n3.5G\\t/t/b\\n900M\\t/t/c\\n1G\\t/t/d\\n4K\\t/t/e\\n8K\\t/t/f\\n5G\\t/t\\n"; exit 1' });
    const use = await tmpUse(p.env, tmpdir());
    expect(use!.size).toBeGreaterThan(0);
    expect(use!.used).toBeLessThanOrEqual(use!.size);
    expect(p.calls()).toEqual([]);
    expect(await (await tmpUse(p.env, '/t', async () => ({ blocks: 10, bfree: 4, bsize: 2 })))!.top()).toEqual(['3.5G\t/t/b', '1G\t/t/d', '900M\t/t/c', '12K\t/t/a', '8K\t/t/f']);
    expect(p.calls()).toEqual(['du -x -h -d 1 /t']);
    expect(await tmpUse(p.env, '/nulle/part')).toBeNull();
  });
});

describe('the daemon', () => {
  const offered = async (platform?: NodeJS.Platform): Promise<IssuesResult> => {
    const d = await startDaemon({ port: 0, tmux, ...(platform ? { platform } : {}) });
    try {
      const c = await client(d.port);
      c.send(list);
      await until(() => c.result() !== undefined);
      return c.result()!;
    } finally { await d.stop(); }
  };

  it('has the service, but on native Windows', async () => {
    await home();
    if (process.platform !== 'win32') expect(await offered()).toMatchObject({ views: [] });
    expect(await offered('win32')).toMatchObject({ code: 'failed' });
  });

  linuxOnly('shebang')('waits at stop for the running pass, whose last change is then on disk', async () => {
    await home();
    keep(newWatch({ origin: O, seat: SEAT }), {});
    const p = programs({ gh: 'sleep 0.5; echo "[]"; echo "gh done" >> "$(dirname "$0")/calls"' }), env = await p.env(), before = { ...process.env };
    cleanup.push(() => { process.env = before; });
    process.env = { ...before, ...env };
    delete process.env.SHELL;
    const d = await startDaemon({ port: 0, tmux });
    await until(() => p.calls().some(c => c.startsWith('gh api') && c.includes('repos/o/r/issues')));
    let doneAtLastWrite: boolean | undefined;
    lastWrite.seen = () => { doneAtLastWrite = p.calls().includes('gh done'); };
    cleanup.push(() => { lastWrite.seen = () => {}; });
    await d.stop();
    // The other journals do not wait for GitHub.
    expect([doneAtLastWrite, p.calls().includes('gh done')]).toEqual([false, true]);
    expect((JSON.parse(readFileSync(paths().issues, 'utf8')) as { watches: Record<string, unknown> }).watches[O]).toMatchObject({ baseline: 0 });
  });
});
