import { execFile } from 'node:child_process';
import { statfs } from 'node:fs/promises';
import { sameOrigin } from '@ledge/protocol';
import { paths } from '../../paths.js';
import { signedInHosts } from '../forge/hosts.js';
import { execForge } from '../forge/run.js';
import { execRun } from '../openrig.js';
import { readProjects } from '../projects.js';
import { createSeatForwarder, forwardEnv } from '../seatForward.js';
import { createIssueRig } from './rig.js';
import { createIssueService, type IssueService, type IssueServiceDeps } from './service.js';
import { issuesJournal, loadIssues } from './state.js';

/** The issue watch on this machine: its programs, run with the login shell's environment, its folders and its state file. */

type Env = () => Promise<NodeJS.ProcessEnv>;
const CLAUDE_MS = 20_000;
/** `du` may walk many files; the pass waits for it, once each time `/tmp` fills up. */
const DU_MS = 60_000;
const TOP = 5;

/** What a program printed, whatever its exit code; empty when it did not run or was stopped at its limit. */
async function printed(file: string, args: string[], env: Env, timeout: number): Promise<string> {
  const e = await env();
  return new Promise(resolve => {
    execFile(file, args, { env: e, timeout, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => resolve(err?.killed ? '' : String(stdout)));
  });
}

/** Claude Code's sign-in, as `claude auth status --json` says it (it exits in error when signed out); undefined when unreadable. */
export async function claudeStatus(env: Env, timeoutMs = CLAUDE_MS): Promise<unknown> {
  try { return JSON.parse(await printed('claude', ['auth', 'status', '--json'], env, timeoutMs)) as unknown; } catch { return undefined; }
}

const UNITS = ' KMGT';
/** The size at the start of a line of `du -h`. */
function sizeOf(line: string): number {
  const m = /^([\d.]+)([KMGT]?)/.exec(line);
  return m ? Number(m[1]) * 1024 ** UNITS.indexOf(m[2] || ' ') : 0;
}

/** How full `dir` is, null when unreadable; `top` runs `du` for its biggest folders, so it is called only to tell them. */
export async function tmpUse(
  env: Env, dir = '/tmp', stat: (path: string) => Promise<{ blocks: number; bfree: number; bsize: number }> = statfs
): Promise<Awaited<ReturnType<IssueServiceDeps['tmp']>>> {
  const s = await stat(dir).catch(() => null);
  if (!s) return null;
  return {
    size: s.blocks * s.bsize, used: (s.blocks - s.bfree) * s.bsize,
    async top() {
      // `du` exits in error for each folder it may not read, and still lists the others.
      const lines = (await printed('du', ['-x', '-h', '-d', '1', dir], async () => ({ ...await env(), LC_ALL: 'C' }), DU_MS)).split('\n');
      return lines.filter(l => l && !l.endsWith(`\t${dir}`)).sort((a, b) => sizeOf(b) - sizeOf(a)).slice(0, TOP);
    }
  };
}

/** The project folder of this machine that is a clone of the repository. */
const checkoutOf = (origin: string): string | undefined =>
  readProjects().projects.flatMap(p => p.repos).find(r => r.machine === 'local' && sameOrigin(r.origin, origin))?.path;

/** The daemon's issue watch. Nothing here runs a program: only a pass over a watch that is on, or a command, does. */
export function createMachineIssues(shellEnv: Env): IssueService {
  let stopped = false;
  // Every program asks for its environment just before it starts: none does once the daemon stops, not even the second one of a
  // call in flight.
  const env: Env = async () => {
    const e = await shellEnv();
    if (stopped) throw new Error('stopping');
    return e;
  };
  const run = execRun(async () => forwardEnv(await env()));
  const service = createIssueService({
    forge: execForge(env), rig: createIssueRig(run, createSeatForwarder(run)),
    journal: issuesJournal(paths().issues), loaded: loadIssues(paths().issues), dir: paths().issuesDir,
    signedIn: async () => signedInHosts('gh', await env()), checkoutOf, claudeAuth: () => claudeStatus(env), tmp: () => tmpUse(env)
  });
  return { ...service, stop: () => { stopped = true; return service.stop(); } };
}
