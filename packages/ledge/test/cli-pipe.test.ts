import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { readGuide } from '../src/brain/guide.js';
import { linuxOnlySuite } from './platform.js';

// What a command prints into a pipe: `ledge brain @ledge`, over the 64 KB a Linux pipe holds, stands for every command (one exit
// for all). bash makes the pipe: Node gives a child it spawns a socket, which holds more and hides the cut.
let home: string;
beforeAll(() => { home = mkdtempSync(join(tmpdir(), 'ledge-pipe-')); });
afterAll(() => rmSync(home, { recursive: true, force: true }));

/** Node on `args`, its `from` piped into `reader`: what the reader printed, and Node's own exit code. */
function piped(args: string[], reader: string, from: 'stdout' | 'stderr' = 'stdout'): { code: string; out: string } {
  const script = `"$@" ${from === 'stdout' ? '2>/dev/null' : '2>&1 >/dev/null'} | ${reader}; echo "\${PIPESTATUS[0]}" >&2`;
  const r = spawnSync('bash', ['-c', script, 'bash', process.execPath, '--import', 'tsx', ...args], { env: { ...process.env, LEDGE_HOME: home }, encoding: 'utf8', timeout: 15_000, maxBuffer: 1e7 });
  return { code: r.stderr.trim(), out: r.stdout };
}
const LATE = '{ sleep 1; cat; }';
/** A program that writes `size` characters, then leaves as every command does, a timer still running. */
const leaving = (to: 'stdout' | 'stderr', size: number, code: number) => ['--input-type=module', '-e',
  `import { leave } from ${JSON.stringify(new URL('../src/cli/leave.ts', import.meta.url).href)}; setInterval(() => {}, 1000); process.${to}.write('x'.repeat(${size})); void leave(${code});`];

linuxOnlySuite('linux-flow')('what a command prints into a pipe', () => {
  it('arrives whole, over 64 KB, even when the reader starts late', async () => {
    const guide = (await readGuide())!;
    expect(guide.length).toBeGreaterThan(65_536);
    const { code, out } = piped(['src/cli/index.ts', 'brain', '@ledge'], LATE);
    expect(code).toBe('0');
    expect(out.includes(guide.trim())).toBe(true);
  }, 20_000);

  it('a reader that closes the pipe (| head) ends the command, with its own code', () => {
    const { code, out } = piped(['src/cli/index.ts', 'brain', '@ledge'], 'head -n 1');
    expect(code).toBe('0');
    expect(out).not.toBe('');
  }, 20_000);

  it.each(['stdout', 'stderr'] as const)('%s leaves whole and the exit code is kept, a handle still open', to => {
    const { code, out } = piped(leaving(to, 300_000, 3), LATE, to);
    expect(code).toBe('3');
    expect(out).toHaveLength(300_000);
  }, 20_000);

  it('a closed pipe keeps the exit code too', () => {
    expect(piped(leaving('stdout', 300_000, 3), 'head -c 10')).toEqual({ code: '3', out: 'x'.repeat(10) });
  }, 20_000);
});
