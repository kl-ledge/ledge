import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { WebSocketServer } from 'ws';
import { PROTOCOL_PORT } from '@ledge/protocol';
import { mapHook, runHook } from '../src/cli/hook.js';
import { fastMessage } from '../src/cli/hookFast.js';
import { QUESTION_TOOL_NAMES } from '../src/cli/hookTool.js';
import { findNativeHook, nativeHookCommand } from '../src/cli/setup.js';
import { base, CASES, CODEX_CASES, ENVS } from './hook-cases.js';
import { isWindows, linuxOnlySuite } from './platform.js';

// The native hook (crates/ledge-hook) as the npm package ships it, against hookFast.ts (and hook.ts for Codex) on the same calls. It needs the binary
// scripts/build-native-hook.mjs builds: CI's job native-hook builds it and sets LEDGE_NATIVE_HOOK=required; elsewhere a
// checkout without it skips these tests.
const BIN = fileURLToPath(new URL('../native/linux-x64/ledge-hook', import.meta.url));
const suite = isWindows ? linuxOnlySuite('linux-flow') : describe.skipIf(!existsSync(BIN) && process.env.LEDGE_NATIVE_HOOK !== 'required');

const TOKEN = 'ab'.repeat(32);
const home = mkdtempSync(join(tmpdir(), 'ledge-native-hook-'));
// A `ledge` that says how it was called and with what stdin: what the native hook hands over.
const bin = join(home, 'bin');
mkdirSync(bin);
writeFileSync(join(bin, 'ledge'), '#!/bin/sh\nprintf "%s|" "$*"\ncat\necho noise >&2\nexit 3\n', { mode: 0o755 });
writeFileSync(join(home, 'token'), `${TOKEN}\n`);

let wss: WebSocketServer;
let port = 0;
let auth: string | undefined;
const got: string[] = [];
beforeAll(async () => {
  wss = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await new Promise(r => wss.once('listening', r));
  port = (wss.address() as { port: number }).port;
  // As the daemon does: everything it knows, at once, to whoever connects.
  const greeting = JSON.stringify({ type: 'snapshot', filler: 'x'.repeat(300_000) });
  wss.on('connection', (ws, req) => { auth = req.headers.authorization; ws.send(greeting); ws.on('message', d => got.push(String(d))); });
});
afterAll(() => new Promise(r => wss.close(r)));
beforeEach(() => { got.length = 0; });

type Env = Record<string, string | undefined>;
function exec(cmd: string, args: string[], stdin: string | Buffer, env: Env): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const c = spawn(cmd, args, { env: { PATH: `${bin}:/usr/bin:/bin`, HOME: home, LEDGE_HOME: home, LEDGE_PORT: String(port), ...env } as NodeJS.ProcessEnv });
    let stdout = '', stderr = '';
    c.stdout.setEncoding('utf8');
    c.stderr.setEncoding('utf8');
    c.stdout.on('data', d => { stdout += d; });
    c.stderr.on('data', d => { stderr += d; });
    c.stdin.on('error', () => { /* a hook that never read it */ });
    c.on('error', reject);
    c.on('close', code => resolve({ code, stdout, stderr }));
    c.stdin.end(stdin);
  });
}
/** `event` as `ledge hook` takes it: `codex PreToolUse` names its agent first. */
const hook = (event: string, stdin: string | Buffer, env: Env) => exec(BIN, event.split(' '), stdin, env);

/** What the daemon got, its time set apart. */
async function sent(): Promise<{ message: unknown; at: string }> {
  for (let i = 0; i < 200 && !got.length; i++) await new Promise(r => setTimeout(r, 5));
  const message = JSON.parse(got.shift() ?? 'null') as { event: { at?: string } };
  const at = message.event.at ?? '';
  message.event.at = 'now';
  return { message, at };
}
const plain = (v: unknown) => JSON.parse(JSON.stringify(v)) as unknown;
const LAUNCHED = { LEDGE_SESSION: 'ledge-7' };

const CODEX = { LEDGE_CODEX_HOOK_SESSION: 'codex-7' };
/** Runs `f` with Codex's session in this process's environment, where hook.ts reads it. */
function asCodex<T>(f: () => T, env: Env = CODEX): T {
  const keys = ['LEDGE_SESSION', 'LEDGE_CODEX_SESSION', 'LEDGE_CODEX_HOOK_SESSION', 'OPENRIG_SESSION_NAME'];
  const saved = keys.map(k => process.env[k]);
  const set = (k: string, v: string | undefined) => { if (v === undefined) delete process.env[k]; else process.env[k] = v; };
  keys.forEach(k => { set(k, env[k]); });
  const back = () => { keys.forEach((k, i) => { set(k, saved[i]); }); };
  let r: T;
  try { r = f(); } catch (e) { back(); throw e; }
  if (r instanceof Promise) return r.finally(back) as T;
  back();
  return r;
}
/** What the full hook sends for a Codex call that asks nothing of it. */
function fullCodex(event: string, payload: unknown): unknown {
  const m = asCodex(() => mapHook('codex', event, payload, 'now'));
  return m && { type: 'session.event', ...m };
}

suite('the native hook sends what `ledge hook` sends', () => {
  for (const [envName, env] of [
    ['a session of its own thread', CODEX],
    ['a launch outside the shared daemon', { LEDGE_CODEX_SESSION: 'codex-8', LEDGE_SESSION: 'other' }],
    ['an OpenRig seat', { OPENRIG_SESSION_NAME: 'review-qa@ledge-dev' }]
  ] as Array<[string, Env]>) {
    for (const [event, what, payload] of CODEX_CASES) {
      it(`codex ${event}, ${what}, ${envName}`, async () => {
        const stdin = JSON.stringify(payload);
        await asCodex(() => runHook(event, stdin, { port, tool: 'codex' }), env);
        const full = (await sent()).message;
        expect(full).toMatchObject({ type: 'session.event', agent: 'codex' });
        expect(await hook(`codex ${event}`, stdin, env)).toEqual({ code: 0, stdout: '', stderr: '' });
        expect((await sent()).message).toEqual(full);
      });
    }
  }

  for (const [envName, env] of ENVS) {
    for (const [event, what, payload] of CASES) {
      it(`${event}, ${what}, ${envName}`, async () => {
        const stdin = JSON.stringify(payload);
        expect(await hook(event, stdin, env)).toEqual({ code: 0, stdout: '', stderr: '' });
        const { message, at } = await sent();
        expect(message).toEqual(plain(fastMessage(event, stdin, env, 'now')));
        expect(Math.abs(Date.now() - Date.parse(at))).toBeLessThan(5000);
        expect(new Date(at).toISOString()).toBe(at);
        expect(auth).toBe(`Bearer ${TOKEN}`);
      });
    }
  }

  // Payloads made at random (a fixed seed): each one is sent exactly as `ledge hook` would, or handed over whole.
  it.each(['claude', 'codex'] as const)('on 300 payloads of any shape, %s', async agent => {
    let seed = 20270102;
    const rnd = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
    const pick = <T>(of: readonly T[]): T => of[rnd(of.length)]!;
    const TEXT = ['', 'a', 'é😀', 'line\nnext\ttab', '"\\/', '\u0001\u001f\u007f\u2028', 'x'.repeat(8001), '😀'.repeat(13_000), ' padded ', '[Image: source: /x.png]'];
    const NUMBER = [0, -0, 1, -7, 0.1, 1.5e-5, 1e-7, 1e21, 123456789012345680000, 2 ** 53, 1 / 3, 1e300];
    const any = (depth: number): unknown => {
      switch (rnd(depth > 3 ? 4 : 6)) {
        case 0: return pick(TEXT);
        case 1: return pick(NUMBER);
        case 2: return pick([true, false, null]);
        case 3: return pick(TEXT);
        case 4: return Array.from({ length: rnd(4) }, () => any(depth + 1));
        default: return Object.fromEntries(Array.from({ length: rnd(5) }, () => [pick(['a', 'b', 'type', 'text', 'description', 'command', 'file_path', 'plan', 'stdout', 'stderr', 'backgroundTaskId', '7', '']), any(depth + 1)]));
      }
    };
    const KEYS = ['session_id', 'cwd', 'transcript_path', 'permission_mode', 'tool_use_id', 'agent_id', 'duration_ms', 'tool_input', 'tool_response'];
    let straight = 0;
    for (let i = 0; i < 300; i++) {
      const payload: Record<string, unknown> = { tool_name: pick(['Bash', 'Edit', 'Read', 'ExitPlanMode', 'apply_patch', 'mcp__x__y', 'Task', undefined]) };
      for (const k of KEYS) if (rnd(3)) payload[k] = any(k.startsWith('tool_') && k !== 'tool_use_id' ? 1 : 3);
      const event = pick(['PreToolUse', 'PostToolUse']);
      const stdin = JSON.stringify(payload);
      const want = agent === 'codex' ? fullCodex(event, payload) : fastMessage(event, stdin, LAUNCHED, 'now');
      const called = agent === 'codex' ? `codex ${event}` : event;
      const r = await hook(called, stdin, agent === 'codex' ? CODEX : LAUNCHED);
      expect(r, stdin.slice(0, 300)).toMatchObject({ code: 0, stderr: '' });
      // Handing over is always right; sending is right only when hookFast.ts would send, and then the same message.
      if (r.stdout) { expect(r.stdout).toBe(`hook ${called}|${stdin}`); continue; }
      straight++;
      expect((await sent()).message, stdin.slice(0, 300)).toEqual(plain(want));
    }
    expect(straight).toBeGreaterThan(100);
  }, 60_000);
});

suite('what the native hook leaves to `ledge hook`, with its stdin whole', () => {
  const call = (tool: string, extra: Record<string, unknown> = {}) => JSON.stringify({ ...base, tool_name: tool, tool_use_id: 'q', tool_input: {}, ...extra });
  const handed = async (event: string, stdin: string | Buffer, env: Env = LAUNCHED) => {
    const r = await hook(event, stdin, env);
    expect(r).toEqual({ code: 0, stdout: `hook ${event}|${stdin}`, stderr: '' });
    expect(got).toEqual([]);
  };
  it('a question, a SendMessage, an image, another event', async () => {
    for (const tool of QUESTION_TOOL_NAMES) await handed('PreToolUse', call(tool));
    await handed('PreToolUse', call('SendMessage', { tool_input: { to: 'x', message: 'y' } }));
    await handed('PostToolUse', call('Read', { tool_response: [{ type: 'image', source: { data: 'A'.repeat(500_000) } }] }));
    await handed('PostToolUse', call('Read', { tool_response: [{ type: 'text', text: '[Image: source: /x.png]' }] }));
    await handed('Stop', call('Bash'));
  });
  it('Codex: a question, a `ledge` command its hook runs, another event, no session', async () => {
    for (const tool of QUESTION_TOOL_NAMES) await handed('codex PreToolUse', call(tool), CODEX);
    for (const command of ['ledge who', "ledge send Otto 'Salut'", '"ledge" task list']) await handed('codex PreToolUse', call('Bash', { tool_input: { command } }), CODEX);
    await handed('codex Stop', call('Bash'), CODEX);
    // LEDGE_SESSION never names a Codex session: it may be the one Codex was started from.
    await handed('codex PostToolUse', call('Bash'), { LEDGE_SESSION: 'other' });
  });
  it('Codex under its shared app-server: the environment there is another session\'s', async () => {
    const fake = join(home, 'app-server-parent.sh');
    writeFileSync(fake, '"$1" codex PostToolUse\nexit 0\n');
    const env = { LEDGE_CODEX_SESSION: 'codex-8' };
    expect(await exec('/bin/sh', [fake, BIN, 'app-server'], call('Bash'), env)).toEqual({ code: 0, stdout: `hook codex PostToolUse|${call('Bash')}`, stderr: '' });
    expect(got).toEqual([]);
    expect(await exec('/bin/sh', [fake, BIN, 'tui'], call('Bash'), env)).toEqual({ code: 0, stdout: '', stderr: '' });
    expect((await sent()).message).toMatchObject({ id: 'codex-8', agent: 'codex' });
  });
  it('a payload it cannot read as JavaScript would', async () => {
    for (const bad of ['', '{{{', '"text"', 'null', '[]', '{"tool_name":"Bash","tool_input":{"command":"\\ud83d"}}', '{"tool_response":{"2":1,"1":2}}', '{"cwd":"a","cwd":"b"}']) await handed('PostToolUse', bad);
  });
  it('a session Ledge neither launched nor knows as a seat', async () => {
    await handed('PostToolUse', call('Bash'), {});
    await handed('PostToolUse', call('Bash'), { OPENRIG_SESSION_NAME: 'not a seat' });
    await handed('PostToolUse', JSON.stringify({ tool_name: 'Bash' }), { OPENRIG_SESSION_NAME: 'a@b' });
  });
  it('nothing to hand over to: still exit 0, nothing printed', async () => {
    expect(await hook('PostToolUse', '{{{', { ...LAUNCHED, PATH: '/nonexistent' })).toEqual({ code: 0, stdout: '', stderr: '' });
  });
});

suite('the native hook never fails the agent', () => {
  const stdin = JSON.stringify({ ...base, tool_name: 'Bash', tool_input: { command: 'ls' } });
  const logged = () => { try { return readFileSync(join(home, 'daemon.log'), 'utf8'); } catch { return ''; } };
  it('a daemon down: the event is dropped and logged, without its token', async () => {
    const t = Date.now();
    expect(await hook('PostToolUse', stdin, { ...LAUNCHED, LEDGE_PORT: '1' })).toEqual({ code: 0, stdout: '', stderr: '' });
    expect(Date.now() - t).toBeLessThan(900);
    expect(logged()).toMatch(/^\d{4}-\d\d-\d\dT[\d:.]+Z \| hook PostToolUse dropped: .+\n$/m);
    expect(logged()).not.toContain(TOKEN);
  });
  it('a daemon that accepts and never answers: one more try, then it gives up within a second or so', async () => {
    const { createServer } = await import('node:net');
    let tries = 0;
    const mute = createServer(s => { tries++; s.on('error', () => { /* the hook left */ }); });
    await new Promise<void>(r => mute.listen(0, '127.0.0.1', r));
    const t = Date.now();
    expect(await hook('PostToolUse', stdin, { ...LAUNCHED, LEDGE_PORT: String((mute.address() as { port: number }).port) })).toMatchObject({ code: 0, stderr: '' });
    expect(Date.now() - t).toBeLessThan(2500);
    expect(tries).toBe(2);
    expect(logged()).toContain('hook PostToolUse dropped: connect timeout');
    mute.close();
  });
  it('uses the protocol\'s port without LEDGE_PORT', () => {
    expect(execFileSync(BIN, ['--version'], { encoding: 'utf8' })).toMatch(new RegExp(`^ledge-hook \\d+\\.\\d+\\.\\d+ port ${PROTOCOL_PORT}\n$`));
  });
});

suite('the command in Claude Code\'s settings', () => {
  const stdin = JSON.stringify({ ...base, tool_name: 'Bash', tool_input: { command: 'ls' } });
  const sh = (command: string, env: Env = LAUNCHED) => exec('/bin/sh', ['-c', command], stdin, env);
  it('runs the native hook, and nothing else when it answers', async () => {
    expect(await sh(nativeHookCommand(BIN, 'PreToolUse'))).toEqual({ code: 0, stdout: '', stderr: '' });
    expect((await sent()).message).toMatchObject({ id: 'ledge-7', event: { name: 'PreToolUse' } });
    expect(got).toEqual([]);
  });
  it('a binary gone, or one this machine cannot run: `ledge hook` gets the whole stdin', async () => {
    const broken = join(home, "it's broken");
    mkdirSync(broken);
    writeFileSync(join(broken, 'ledge-hook'), Buffer.from('7f454c46020101000000000000000000', 'hex'));
    chmodSync(join(broken, 'ledge-hook'), 0o755);
    for (const path of ['/nonexistent/ledge-hook', join(broken, 'ledge-hook')]) {
      expect(await sh(nativeHookCommand(path, 'PreToolUse'))).toEqual({ code: 0, stdout: `hook PreToolUse|${stdin}`, stderr: '' });
    }
  });
  it('is found beside the built CLI, on Linux x64 only', async () => {
    const cli = fileURLToPath(new URL('../src/cli/index.ts', import.meta.url));
    expect(await findNativeHook(cli, 'linux', 'x64')).toBe(BIN);
    expect(await findNativeHook(cli, 'linux', 'arm64')).toBeUndefined();
    expect(await findNativeHook(cli, 'win32', 'x64')).toBeUndefined();
    expect(await findNativeHook('/nonexistent/dist/cli/index.js', 'linux', 'x64')).toBeUndefined();
  });
});
