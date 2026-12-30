import type { IssuesCmd, IssuesResult, IssueWatchView } from '@ledge/protocol';
import { log } from '../../log.js';
import { paths } from '../../paths.js';
import { redact, type ForgeRun } from '../forge/run.js';
import { rowId } from '../seatForward.js';
import { heldIssues, issueBoard, type HeldIssue, type IssueBoard } from './board.js';
import { createCommands } from './commands.js';
import { createFeatures, numbersOf } from './features.js';
import { gateOf, HELD_MS } from './gate.js';
import { heldOver, heldProblems, pauseGivings, refusedBy, restartWaits, settled, tryOrder, unreadIssue, type Waits } from './held.js';
import { createIntake, PASS_MS, type Fresh, type Reading } from './intake.js';
import { loginProblems, runtimeOf, seatOf, tmpProblems, type Problem } from './health.js';
import { gone, rigOf, skipped, stale, stuck, tooMany, unread, unreadableState } from './notices.js';
import { createOutbox } from './outbox.js';
import { closedRow, issueRid, type IssueRig } from './rig.js';
import { instructions, type issuesJournal, type KeptState, type KeptWatch, type Loaded } from './state.js';
import { openOf, tell } from './tell.js';
import { createWork, entryOf, issuesUrl, issueUrl } from './work.js';

/**
 * The issue watch (spec 2026-12-30-issue-watch-design §6 to §8): every two minutes, reads each watched repository's issues and
 * gives each new one, once, to its seat. What cannot be given waits, and the owner is told why.
 */

/** A longer time between two passes is a machine that slept, or a clock that was set. */
const GAP_MS = 10 * 60_000;
const HOUR_MS = 3600_000;
/** The rows given are read less often than the asks, whose answer is waited for: each read is a run of `rig`. */
const ROWS_MS = 10 * 60_000;
const EXPIRY = 'login-expiry:';

export { PASS_MS };

export interface IssueService {
  start(): void;
  /** Waits for the call in flight, whose result is saved; no other is made. */ stop(): Promise<void>;
  /** One pass of every watch, or of `origin` alone; never rejects. */ pass(origin?: string): Promise<void>;
  views(): IssueWatchView[];
  /** What the Missions board shows of the watches. */ board(): IssueBoard;
  /** `call` gets the first line of each problem that starts, once OpenRig has its news: the phone's push. */ onAlert(call: (text: string, scope: string, key: string) => void): void;
  /** Answers a command; never rejects. */ run(cmd: IssuesCmd): Promise<IssuesResult>;
}

export interface IssueServiceDeps {
  forge: ForgeRun; rig: IssueRig; journal: ReturnType<typeof issuesJournal>; loaded: Loaded;
  /** Where the owner's instruction files are. */ dir: string;
  signedIn: () => Promise<Set<string>>; checkoutOf: (origin: string) => string | undefined;
  /** The answer of `claude auth status --json`. */ claudeAuth: () => Promise<unknown>;
  tmp: () => Promise<{ size: number; used: number; top: () => Promise<string[]> } | null>;
  now?: () => number;
}

/** What is known of a watch since the daemon started. */
interface Run extends Reading {
  held: number[]; files: IssueWatchView['instructions'];
  /** Those kept because the team is stopped, as the board shows them. */ stopped: HeldIssue[];
  /** Since when the seat's state, which usually settles by itself, holds issues. */ heldSince?: number;
  waits: Waits;
  /** When the rows given were last read. */ rowsReadAt?: number;
}

/** Claude's sign-in, read at most once in a pass whatever the number of watches. */
type Login = () => Promise<Problem[] | null>;

export function createIssueService(deps: IssueServiceDeps): IssueService {
  const { loaded } = deps, now = deps.now ?? Date.now;
  let heard: ((text: string, scope: string, key: string) => void) | undefined;
  const alert = (text: string, scope: string, key: string): void => heard?.(text, scope, key);
  let stopping = false;
  /** A call that is not made once the daemon stops: throwing ends the pass there, where an answer could pass for a fact. */
  const live = <A extends unknown[], R>(call: (...args: A) => Promise<R>) => async (...args: A): Promise<R> => {
    if (stopping) throw new Error('stopping');
    return call(...args);
  };
  const forge = live(deps.forge), claudeAuth = live(deps.claudeAuth);
  const rig: IssueRig = {
    nodes: live(deps.rig.nodes), give: live(deps.rig.give), ask: live(deps.rig.ask), row: live(deps.rig.row), holds: live(deps.rig.holds),
    news: live(deps.rig.news), wake: live(deps.rig.wake)
  };
  const state: KeptState = loaded.ok ? loaded.state : { v: 1, watches: {} };
  const outbox = createOutbox(deps.journal, state, now);
  const work = createWork({ forge, rig, outbox, dir: deps.dir, checkoutOf: deps.checkoutOf, now });
  const intake = createIntake({ forge, signedIn: deps.signedIn, outbox, now });
  const features = createFeatures({ rig, outbox, work, intake, isOn: kept => isOn(kept), now });
  const runs = new Map<string, Run>(), passes = new Map<string, Promise<void>>();
  const startedAt = new Date(now()).toISOString();
  let queue: Promise<unknown> = Promise.resolve();
  let timer: ReturnType<typeof setInterval> | undefined, unreadableTold = false;
  let lastPass: number | undefined, wokeAt: number | undefined;

  const iso = (): string => new Date(now()).toISOString();
  const runOf = (origin: string): Run => {
    let run = runs.get(origin);
    if (!run) runs.set(origin, run = { held: [], stopped: [], files: [], waits: new Map() });
    return run;
  };
  /** Asked again before each thing done: a watch can be paused or removed in the middle of a pass. */
  const isOn = (kept: KeptWatch): boolean => !stopping && !kept.removed && kept.watch.state === 'on';
  const watchesOn = (): KeptWatch[] => Object.values(state.watches).filter(isOn);

  /** Forgets what failed or waited since the daemon started. */
  function restart(origin: string): void {
    const lastReadAt = runs.get(origin)?.lastReadAt;
    runs.set(origin, { held: [], stopped: [], files: [], waits: new Map(), ...(lastReadAt ? { lastReadAt } : {}) });
  }

  const readLogin: Login = () => claudeAuth().then(s => loginProblems(s, now()), () => null);
  /** Whether the seat's agent cannot work for want of a sign-in, and whether that was read now. An unreadable answer says nothing
   *  new: what was last known holds. */
  async function signInOf(nodes: unknown, seat: string, login: Login): Promise<{ out: boolean; read: boolean }> {
    if (runtimeOf(nodes, seat) !== 'claude-code') return { out: false, read: false };
    const signIn = await login();
    return { out: signedOut(signIn ? signIn.map(p => p.key) : Object.keys(openOf(state.told ?? {})), now()), read: signIn !== null };
  }

  /** Sees that the machine slept or that its clock was set: what was timed before means nothing after. */
  function tick(): void {
    const t = now();
    if (lastPass !== undefined && (t < lastPass || t - lastPass > GAP_MS)) {
      wokeAt = t;
      for (const run of runs.values()) {
        delete run.failure;
        delete run.heldSince;
        delete run.rowsReadAt;
        restartWaits(run.waits, t);
      }
    }
    lastPass = t;
  }

  /** The issues that can be given now, oldest first: the new ones, those whose giving was cut short, the features picked. */
  async function readyOf(kept: KeptWatch, run: Run, fresh: Fresh, toGive: number[], nodes: unknown): Promise<number[]> {
    const ready = [...toGive];
    for (const n of numbersOf(kept, e => e.status === 'giving')) {
      if (!fresh.issues.get(n)?.closed) ready.push(n);
      else if (Array.isArray(nodes)) {
        // Closed since a try whose outcome is unknown: given if OpenRig has its row, no longer to give if it says it has none.
        const id = rowId('ext:github-issues', issueRid(kept.watch.origin, n)), there = await rig.holds(id);
        if (there === undefined) continue;
        if (there) work.settle(kept, n, id);
        else kept.issues[n] = entryOf(fresh.issues.get(n)!, 'closed', now());
        outbox.save();
      }
    }
    for (const n of numbersOf(kept, e => e.status === 'proposed' && e.answer === 'do')) {
      const read = await intake.current(kept.watch.origin, fresh, n);
      if (!read.ok) {
        unreadIssue(run.waits, kept, n, read.error, now());
        continue;
      }
      run.waits.delete(n);
      if (read.value.closed) {
        kept.issues[n] = { ...kept.issues[n]!, status: 'closed', at: iso() };
        outbox.save();
      } else ready.push(n);
    }
    return ready.sort((a, b) => a - b);
  }

  /** Gives what the watch allows in one pass, an issue refused before last, so it does not hold back the others. False when it
   *  stopped before that: at the first refusal, or because nothing could be sent. */
  async function giveReady(kept: KeptWatch, run: Run, fresh: Fresh, ready: number[]): Promise<boolean> {
    const { seat, perPass } = kept.watch;
    for (const n of tryOrder(run.waits, ready).slice(0, perPass)) {
      // The seat was checked for this pass: another one, set meanwhile, waits for the next.
      const given = await work.give(kept, n, fresh.issues.get(n), kept.issues[n]?.answer === 'do', () => isOn(kept) && kept.watch.seat === seat);
      if (given && !given.ok) refusedBy(run.waits, kept, n, { reason: given.reason, giving: true }, now());
      if (!given?.ok) return false;
    }
    return true;
  }

  /** One piece of news for each issue left out for its author, and for each one given whose row is gone. */
  async function tellIssues(kept: KeptWatch): Promise<void> {
    const { origin } = kept.watch;
    for (const n of numbersOf(kept, e => e.untold === true)) {
      const e = kept.issues[n]!;
      const [text, key] = e.status === 'given' ? [gone(origin, n, e.qitem ?? '?'), 'gone'] : [skipped(origin, n, e.author ?? ''), 'skipped'];
      const taken = await outbox.send(() => isOn(kept), () => rig.news(text, issueUrl(origin, n), `${origin}:${key}:${n}`));
      if (!taken) return;
      delete e.untold;
      outbox.save();
    }
  }

  /** The rows given that nobody takes, and the keys whose row was read: none between two reads, which changes nothing told. */
  async function staleRows(kept: KeptWatch, run: Run, nodes: unknown): Promise<{ problems: Problem[]; read: Set<string> }> {
    const { origin, seat, staleHours } = kept.watch, problems: Problem[] = [], seen = new Set<string>();
    // A timer may fire a little early.
    if (run.rowsReadAt !== undefined && now() - run.rowsReadAt < ROWS_MS - 1000) return { problems, read: seen };
    run.rowsReadAt = now();
    for (const [n, e] of Object.entries(kept.issues)) {
      if (e.status !== 'given' || e.settled || !e.qitem) continue;
      if (!isOn(kept)) break;
      const row = await rig.row(e.qitem);
      if (!row) {
        // OpenRig does not answer: each further row would wait for its time limit.
        if (!Array.isArray(nodes)) break;
        if (await rig.holds(e.qitem) === false) {
          // Nothing more will be known of it: told once, whether or not it was told as not taken.
          e.settled = e.untold = true;
          delete kept.told[`stale:${n}`];
          outbox.save();
        }
        continue;
      }
      const key = `stale:${n}`, given = Date.parse(e.at);
      seen.add(key);
      if (closedRow(row)) {
        e.settled = true;
        outbox.save();
      } else if (row.pickup === 'unclaimed') {
        // While the machine slept, so did the seat: its time to take the row starts again on waking.
        const since = given > now() ? wokeAt ?? given : Math.max(given, wokeAt ?? 0);
        if (openOf(kept.told)[key] || now() - since >= staleHours * HOUR_MS) problems.push(stale(origin, row.seat ?? seat, Number(n), staleHours));
      }
    }
    return { problems, read: seen };
  }

  async function watchPass(kept: KeptWatch, login: Login): Promise<void> {
    const { origin, seat } = kept.watch, run = runOf(origin);
    run.files = (await instructions(deps.dir, origin)).files;
    const fresh = await intake.read(kept, run);
    if (fresh && kept.baseline === undefined) {
      kept.baseline = kept.floor = fresh.issues.size ? Math.max(...fresh.issues.keys()) : fresh.top;
      outbox.save();
      return;
    }

    const nodes = await rig.nodes(rigOf(seat));
    const { out, read: signInRead } = await signInOf(nodes, seat, login);
    const seen = seatOf(nodes, seat).state, able = seen === 'running' && !out;
    if (seen === 'running' && kept.wake) {
      delete kept.wake;
      outbox.save();
    }
    // Only what was read says that the seat cannot work.
    if ((seen !== 'running' && seen !== 'unreadable') || (signInRead && out)) pauseGivings(run.waits);
    let problem: Problem | undefined;
    if (kept.baseline !== undefined) await features.readAnswers(kept, nodes);
    if (fresh && isOn(kept)) {
      await features.reopen(kept, fresh);
      const toGive = intake.classify(kept, fresh);
      await features.askOwner(kept, run.waits, fresh, nodes);
      const ready = await readyOf(kept, run, fresh, toGive, nodes);
      const gate = await gateOf(kept, { nodes, ready, signedOut: out, may: () => isOn(kept), wokeAt }, { rig, outbox, now });
      const allGiven = gate.open && await giveReady(kept, run, fresh, ready);
      intake.raiseFloor(kept, fresh);

      // What was given or settled meanwhile no longer waits.
      for (const n of run.waits.keys()) if (settled(kept.issues[n])) run.waits.delete(n);
      const left = allGiven ? [] : ready.filter(n => kept.issues[n]?.status !== 'given');
      const asking = numbersOf(kept, e => e.asking === true);
      run.held = sorted([...left, ...run.waits.keys(), ...asking]);
      // A team asked to start is still away until its seat runs.
      run.stopped = !gate.open && (seen === 'stopped' || kept.wake) ? heldIssues(kept, left, fresh.issues, run.stopped, iso()) : [];
      if (!gate.open) problem = gate.problem;
      // An OpenRig that does not answer holds the asks too.
      const bySeat = gate.open ? [] : sorted([...left, ...(Array.isArray(nodes) ? [] : asking)]);
      if (!bySeat.length) delete run.heldSince;
      else if (!gate.open && gate.why) {
        run.heldSince ??= now();
        if (now() - run.heldSince >= HELD_MS) problem = stuck(origin, seat, bySeat, gate.why);
      }
    }

    const rows = await staleRows(kept, run, nodes);
    if (!isOn(kept)) return;
    const { failure } = run;
    // A seat stopped for another reason replaces the one told: only its return ends them.
    if (problem) for (const key of Object.keys(kept.told)) if (key.startsWith('seat') && key !== problem.key) delete kept.told[key];
    await tellIssues(kept);
    await tell({
      told: kept.told, scope: origin, may: () => isOn(kept),
      current: [
        ...(failure && now() - failure.since >= HELD_MS ? [unread(origin, failure.kind, failure.error)] : []),
        ...(fresh?.truncated ? [tooMany(origin, fresh.oldest)] : []),
        ...(problem ? [problem] : []), ...heldProblems(kept, run.waits, now()), ...rows.problems
      ],
      read: key => {
        if (key === 'gh' || key.startsWith('pages')) return fresh !== null;
        if (key.startsWith('seat')) return able;
        if (key.startsWith('held:')) return heldOver(kept, kept.told[key]);
        return rows.read.has(key);
      },
      url: key => (/^(?:stale|held):/.test(key) ? issueUrl(origin, Number(key.split(':')[1])) : issuesUrl(origin))
    }, { rig, outbox, now, alert });
    const pages = Object.keys(kept.told).find(key => key.startsWith('pages'));
    if (fresh?.truncated && pages && !kept.told[pages]!.untold) {
      delete kept.told[pages];
      intake.leaveOlder(kept, fresh);
    }
  }

  /** What stops the whole machine, told once whatever the number of watches. `login` is null when it was not read. */
  async function machinePass(signIn: Problem[] | null): Promise<void> {
    const first = watchesOn()[0];
    if (!first) return;
    const told = state.told ??= {}, known = openOf(told).tmp;
    const disk = await deps.tmp().catch(() => null);
    let full = disk ? tmpProblems(disk, { alerted: known !== undefined, top: [] }) : [];
    if (disk && full.length && !known) full = tmpProblems(disk, { alerted: false, top: await disk.top().catch(() => []) });
    // Its folders are listed once: a text already made is kept.
    if (known?.text) full = full.map(p => ({ ...p, text: known.text! }));
    await tell({
      told, scope: 'machine', may: () => watchesOn().length > 0, current: [...(signIn ?? []), ...full],
      read: key => (key === 'tmp' ? disk !== null : signIn !== null), url: () => issuesUrl(first.watch.origin)
    }, { rig, outbox, now, alert });
  }

  /** The state could not be read, so nothing is kept: told once for each start of the daemon. */
  async function tellUnreadable(error: string): Promise<void> {
    const path = paths().issues;
    if (unreadableTold || stopping) return;
    const text = unreadableState(path, error);
    unreadableTold = await rig.news(text, path, `state:${startedAt}`);
    if (unreadableTold) alert(text.split('\n')[0]!, 'state', 'unreadable');
  }

  async function passOf(origin: string | undefined): Promise<void> {
    if (stopping) return;
    if (!loaded.ok) return tellUnreadable(loaded.error);
    tick();
    let signIn: Promise<Problem[] | null> | undefined;
    const login: Login = () => signIn ??= readLogin();
    for (const kept of watchesOn()) {
      if (origin !== undefined && kept.watch.origin !== origin) continue;
      if (!isOn(kept)) continue;
      await watchPass(kept, login).catch(e => {
        if (!stopping) log(`issues: pass of ${kept.watch.origin} failed: ${redact((e as Error).message)}`);
      });
    }
    await machinePass(signIn ? await signIn : null);
    await outbox.written();
    lastPass = now();
  }

  /** Runs `work` after what was asked before it; a failure is its caller's alone. */
  function alone<T>(work: () => Promise<T>): Promise<T> {
    const asked = queue.then(work);
    queue = asked.catch(() => {});
    return asked;
  }

  /** One pass at a time; a pass asked for while the same one, or a whole one, waits or runs is that one. */
  function pass(origin?: string): Promise<void> {
    const key = origin ?? '', same = passes.get(key) ?? passes.get('');
    if (same) return same;
    const asked = alone(() => passOf(origin)).catch(e => log(`issues: pass failed: ${redact((e as Error).message)}`)).finally(() => passes.delete(key));
    passes.set(key, asked);
    return asked;
  }

  function viewOf(kept: KeptWatch): IssueWatchView {
    const shown = (told: KeptWatch['told']): IssueWatchView['problems'] =>
      Object.entries(openOf(told)).map(([key, t]) => ({ key, text: t.text ?? key, since: t.at }));
    const run = runOf(kept.watch.origin), unsaved = outbox.problem();
    return {
      watch: kept.watch, ...(kept.baseline === undefined ? {} : { baseline: kept.baseline }), ...(run.lastReadAt ? { lastReadAt: run.lastReadAt } : {}),
      held: run.held.filter(n => kept.issues[n]?.status !== 'given'), instructions: run.files,
      problems: [...shown(kept.told), ...shown(state.told ?? {}), ...(unsaved ? [unsaved] : [])],
      issues: Object.fromEntries(Object.entries(kept.issues).map(([n, { brief: _, asking: __, untold: ___, ...e }]) => [n, e]))
    };
  }

  const run = createCommands({
    state, loaded, forge, rig, outbox, work, signedIn: deps.signedIn, stopping: () => stopping, alone, restart,
    signedOut: async (nodes, seat) => (await signInOf(nodes, seat, readLogin)).out,
    async view(kept) {
      runOf(kept.watch.origin).files = (await instructions(deps.dir, kept.watch.origin)).files;
      return viewOf(kept);
    }
  });

  return {
    run,
    start() {
      if (timer) return;
      if (!loaded.ok) log(`issues: ${paths().issues} not read: ${loaded.error}`);
      timer = setInterval(() => void pass(), PASS_MS);
      timer.unref();
      void pass();
    },
    async stop() {
      stopping = true;
      clearInterval(timer);
      await queue;
      if (loaded.ok) await deps.journal.flush().catch(e => log(`issues: state not saved at stop: ${redact((e as Error).message)}`));
    },
    pass,
    onAlert(call) { heard = call; },
    // A watch removed leaves its team at work on the issues it gave.
    board: () => issueBoard(Object.values(state.watches).map(kept => ({ kept, held: isOn(kept) ? runOf(kept.watch.origin).stopped : [] }))),
    views: () => Object.values(state.watches).filter(kept => !kept.removed).map(viewOf)
  };
}

const sorted = (numbers: number[]): number[] => [...new Set(numbers)].sort((a, b) => a - b);

/** Whether Claude cannot work, from the keys of its problems: signed out, or its sign-in is over. */
const signedOut = (keys: string[], now: number): boolean =>
  keys.some(key => key === 'login' || (key.startsWith(EXPIRY) && Date.parse(key.slice(EXPIRY.length)) <= now));
