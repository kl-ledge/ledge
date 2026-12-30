// The issue watch's test harness: a virtual clock, a real state file in a temporary folder, a fake `gh` and a fake `rig`.
import { afterEach, beforeEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { COORDINATOR_SEAT, type IssueWatch } from '@ledge/protocol';
import type { ForgeRun, ForgeRunResult } from '../../src/daemon/forge/run.js';
import { issueRid, type Given, type IssueRig } from '../../src/daemon/issues/rig.js';
import { createIssueService, PASS_MS, type IssueService, type IssueServiceDeps } from '../../src/daemon/issues/service.js';
import { issuesJournal, loadIssues, newWatch, type KeptState, type KeptWatch } from '../../src/daemon/issues/state.js';
import { rowId } from '../../src/daemon/seatForward.js';
import { ghFilter } from './gh-filter.js';

export const O = 'github.com/o/r', P = 'github.com/o/other', SEAT = 'lead@dev';
export const MIN = 60_000, HOUR = 60 * MIN;
export const T0 = Date.parse('2026-12-30T08:00:00.000Z');
export const idOf = (n: number, origin = O): string => rowId('ext:github-issues', issueRid(origin, n));
export const askIdOf = (n: number): string => rowId('ext:github-issues', `ask:${issueRid(O, n)}`);
export const page = (n: number, origin = O): string => `https://${origin}/issues/${n}`;

interface GhIssue { number: number; title: string; body: string; login: string; association: string; createdAt: number; closed: boolean; labels: string[]; pull: boolean }
export interface Row { state: string; pickup?: string; seat?: string; answer?: 'do' | 'later' }
/** What OpenRig says of the session in each state a seat can be in; `auth` and `billing` are live, stopped on a refused turn. */
const SESSIONS = {
  running: 'running', idle: 'idle', attached: 'attached', starting: 'running', stopped: 'exited', 'never started': null, detached: 'detached',
  superseded: 'superseded', unknown: 'unknown', auth: 'running', billing: 'running', 'auth, then exited': 'exited'
} as const;
export type Live = keyof typeof SESSIONS | 'absent' | 'unreadable';

export function nodesFor(seat: string, live: Live, runtime: string): unknown {
  if (live === 'unreadable') return undefined;
  if (live === 'absent') return [];
  return [{
    canonicalSessionName: seat, runtime, startupStatus: live === 'starting' ? 'pending' : 'ready',
    sessionStatus: SESSIONS[live],
    ...(/^(auth|billing)/.test(live) ? { agentActivity: { rawEvent: 'StopFailure', reason: `provider_${live.split(',')[0]}_error` } } : {})
  }];
}

export let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'ledge-issues-service-')); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

/** GitHub, OpenRig and the machine, which outlive the daemon; `boot` starts a service on the file the last one left. */
export function world(watch: Partial<IssueWatch> = {}, kept: Partial<KeptWatch> = {}) {
  const file = join(dir, 'issues.json');
  const w = {
    now: T0, file, issues: { [O]: [], [P]: [] } as Record<string, GhIssue[]>,
    /** What `gh` answers instead, for a repository. */ ghFails: {} as Record<string, ForgeRunResult | undefined>,
    prs: [] as object[], signedIn: new Set(['github.com']), gh: [] as string[],
    seat: 'running' as Live, coordinator: 'running' as Live, runtime: 'codex',
    /** Other seats of the same rig, running. */ others: [] as string[],
    auth: { loggedIn: true } as unknown, authReads: 0, disk: null as { size: number; used: number } | null, tops: 0,
    /** Every row OpenRig holds; an id names one row. */ rows: new Map<string, Row>(),
    gives: [] as Array<{ n: number; origin: string; seat: string; title: string; text: string }>, asks: [] as number[],
    news: [] as Array<{ text: string; url: string; key: string }>, wakes: [] as Array<{ id: string; summary: string; body: string }>,
    rowReads: [] as string[], rowsUnreadable: false, newsOk: true, wakeOk: true, askOk: true, askRefused: undefined as number | undefined,
    onGive: undefined as ((n: number) => Given | void) | undefined, onNodes: undefined as (() => void) | undefined,
    flushFails: false, /** The state is written, then the daemon stops. */ flushBreaks: false, state: undefined as unknown as KeptState, forge: undefined as unknown as ForgeRun, service: undefined as unknown as IssueService
  };
  const ok = (value: unknown): ForgeRunResult => ({ code: 0, stdout: typeof value === 'string' ? value : JSON.stringify(value), stderr: '' });
  const raw = (i: GhIssue, origin: string) => ({
    number: i.number, title: i.title, body: i.body, html_url: page(i.number, origin), user: { login: i.login }, author_association: i.association,
    created_at: new Date(i.createdAt).toISOString(), state: i.closed ? 'closed' : 'open', labels: i.labels, ...(i.pull ? { pull_request: {} } : {})
  });
  const forge: ForgeRun = async (cli, args) => {
    const call = args.join(' ');
    w.gh.push(`${cli} ${call}`);
    if (cli === 'git') return ok('');
    const at = args.indexOf('--jq'), filtered = (value: unknown): ForgeRunResult => ok(at < 0 ? value : ghFilter(args[at + 1]!, value));
    if (args[0] === 'pr') return filtered(w.prs);
    if (call.includes('/branches')) return ok('');
    const [, path, rest] = /repos\/([^/]+\/[^/]+)\/issues(.*)/.exec(call)!, origin = `github.com/${path}`;
    if (w.ghFails[origin]) return w.ghFails[origin]!;
    const all = [...w.issues[origin]!].sort((a, b) => b.number - a.number), one = /^\/(\d+)/.exec(rest!)?.[1];
    if (one) {
      const found = all.find(i => i.number === Number(one));
      return found ? filtered(raw(found, origin)) : { code: 1, stdout: '', stderr: 'gh: Not Found (HTTP 404)' };
    }
    const p = Number(/&page=(\d+)/.exec(rest!)![1]);
    return filtered(all.slice((p - 1) * 50, p * 50).map(i => raw(i, origin)));
  };
  /** OpenRig's create: the same id is the same row. */
  const create = (id: string, row: Row): void => { if (!w.rows.has(id)) w.rows.set(id, row); };
  const rig: IssueRig = {
    async nodes(name) {
      w.onNodes?.();
      return name === 'ledge' ? nodesFor(COORDINATOR_SEAT, w.coordinator, 'claude-code')
        : w.seat === 'unreadable' ? undefined : [nodesFor(SEAT, w.seat, w.runtime), ...w.others.map(s => nodesFor(s, 'running', 'codex'))].flat();
    },
    async give(origin, n, seat, brief) {
      w.gives.push({ n, origin, seat, ...brief });
      const said = w.onGive?.(n);
      if (said) return said;
      create(idOf(n, origin), { state: 'pending', pickup: 'unclaimed', seat });
      return { ok: true, qitem: idOf(n, origin) };
    },
    async ask(_origin, n) {
      w.asks.push(n);
      if (!w.askOk || w.askRefused === n) return { ok: false, reason: 'OpenRig n’est pas joignable' };
      create(askIdOf(n), { state: 'pending' });
      return { ok: true, qitem: askIdOf(n) };
    },
    async row(id) { w.rowReads.push(id); return w.rowsUnreadable ? null : w.rows.get(id) ?? null; },
    async holds(id) { return w.rowsUnreadable ? undefined : w.rows.has(id); },
    async news(text, url, key) { w.news.push({ text, url, key }); return w.newsOk; },
    async wake(id, text) { w.wakes.push({ id, ...text }); return w.wakeOk; }
  };
  w.forge = forge;
  const save = (state: KeptState): void => writeFileSync(file, JSON.stringify(state));
  save({ v: 1, watches: { [O]: { watch: newWatch({ origin: O, seat: SEAT, ...watch }), baseline: 10, issues: {}, told: {}, ...kept } } });

  const boot = (more: Partial<IssueServiceDeps> = {}): IssueService => {
    const loaded = loadIssues(file), real = issuesJournal(file);
    if (loaded.ok) w.state = loaded.state;
    w.service = createIssueService({
      forge, rig, loaded, dir: join(dir, 'issues'), now: () => w.now,
      journal: { ...real, flush: async () => {
        if (w.flushFails) throw new Error('ENOSPC');
        await real.flush();
        if (w.flushBreaks) throw new Error('crash');
      } },
      signedIn: async () => w.signedIn, checkoutOf: () => undefined,
      claudeAuth: async () => { w.authReads++; return w.auth; },
      tmp: async () => w.disk && { ...w.disk, top: async () => { w.tops++; return ['3G /tmp/gros']; } },
      ...more
    });
    return w.service;
  };
  boot();
  return {
    w, boot, save,
    /** An orderly stop and start; `boot` alone is a crash. */
    async restart(): Promise<void> { await w.service.stop(); boot(); },
    /** An issue `age` minutes old. */
    issue(number: number, age = 20, more: Partial<GhIssue> = {}, origin = O): GhIssue {
      const i = { number, title: `Bug ${number}`, body: 'Texte', login: 'kruril', association: 'OWNER', createdAt: w.now - age * MIN, closed: false, labels: [], pull: false, ...more };
      w.issues[origin]!.push(i);
      return i;
    },
    /** One pass now, then `times - 1` more, two minutes apart. */
    async pass(times = 1): Promise<void> {
      for (let i = 0; i < times; i++) {
        if (i) w.now += PASS_MS;
        await w.service.pass();
      }
    },
    /** Passes for `minutes`, the clock moving first. */
    async after(minutes: number): Promise<void> {
      for (let i = 0; i < minutes / 2; i++) { w.now += PASS_MS; await w.service.pass(); }
    },
    kept: (origin = O): KeptWatch => w.state.watches[origin]!,
    given: (): number[] => w.gives.map(g => g.n),
    lists: (origin = O): number => w.gh.filter(c => c.includes(`repos/${origin.slice(11)}/issues?`)).length
  };
}
