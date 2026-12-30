import { RIG_CLOSED_STATES, type IssueWatchView } from '@ledge/protocol';
import { log } from '../../log.js';
import { paths } from '../../paths.js';
import { redact, type ForgeRun } from '../forge/run.js';
import { rowId } from '../seatForward.js';
import { gateOf, HELD_MS } from './gate.js';
import { createIntake, PASS_MS, type Fresh, type Reading } from './intake.js';
import { loginProblems, runtimeOf, seatOf, tmpProblems, type Problem } from './health.js';
import { rigOf, skipped, stale, stuck, stuckIssue, tooMany, unread, unreadableState } from './notices.js';
import { createOutbox } from './outbox.js';
import { issueRid, type IssueRig } from './rig.js';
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
const EXPIRY = 'login-expiry:';

export { PASS_MS };

export interface IssueService {
  start(): void;
  /** Waits for the running pass; nothing more is given or told. */ stop(): Promise<void>;
  /** One pass of every watch, or of `origin` alone; never rejects. */ pass(origin?: string): Promise<void>;
  views(): IssueWatchView[];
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
  /** Since when the seat's state, which usually settles by itself, holds issues. */ heldSince?: number;
  /** The issues held for a cause of their own: refused by OpenRig, or no longer read. */ waits: Map<number, { why: string; todo: string; since: number }>;
}

/** Claude's sign-in, read at most once in a pass whatever the number of watches. */
type Login = () => Promise<Problem[] | null>;

export function createIssueService(deps: IssueServiceDeps): IssueService {
  const { rig, loaded } = deps, now = deps.now ?? Date.now;
  const state: KeptState = loaded.ok ? loaded.state : { v: 1, watches: {} };
  const outbox = createOutbox(deps.journal, state, now);
  const work = createWork({ forge: deps.forge, rig, outbox, dir: deps.dir, checkoutOf: deps.checkoutOf, now });
  const intake = createIntake({ forge: deps.forge, signedIn: deps.signedIn, outbox, now });
  const runs = new Map<string, Run>(), passes = new Map<string, Promise<void>>();
  const startedAt = new Date(now()).toISOString();
  let queue: Promise<void> = Promise.resolve();
  let timer: ReturnType<typeof setInterval> | undefined, stopping = false, unreadableTold = false;
  let lastPass: number | undefined, wokeAt: number | undefined;

  const iso = (): string => new Date(now()).toISOString();
  const runOf = (origin: string): Run => {
    let run = runs.get(origin);
    if (!run) runs.set(origin, run = { held: [], files: [], waits: new Map() });
    return run;
  };
  /** Asked again before each thing done: a watch can be paused or removed in the middle of a pass. */
  const isOn = (kept: KeptWatch): boolean => !stopping && !kept.removed && kept.watch.state === 'on';
  const watchesOn = (): KeptWatch[] => Object.values(state.watches).filter(isOn);

  /** Sees that the machine slept or that its clock was set: what was timed before means nothing after. */
  function tick(): void {
    const t = now();
    if (lastPass !== undefined && (t < lastPass || t - lastPass > GAP_MS)) {
      wokeAt = t;
      for (const run of runs.values()) {
        delete run.failure;
        delete run.heldSince;
        for (const wait of run.waits.values()) wait.since = t;
      }
    }
    lastPass = t;
  }

  /** The owner's answers to the feature requests put to them. */
  async function readAnswers(kept: KeptWatch, nodes: unknown): Promise<void> {
    for (const e of Object.values(kept.issues)) {
      if (e.status !== 'proposed' || !e.ask || e.answer) continue;
      if (!isOn(kept)) return;
      const row = await rig.row(e.ask);
      if (!row && !Array.isArray(nodes)) return;
      // A row closed without an answer is left for later, never asked again.
      const answer = row?.answer ?? (row && closedRow(row) ? 'later' : undefined);
      if (!answer) continue;
      e.answer = answer;
      outbox.save();
    }
  }

  const numbersOf = (kept: KeptWatch, test: (e: KeptWatch['issues'][string]) => boolean): number[] =>
    Object.entries(kept.issues).filter(([, e]) => test(e)).map(([n]) => Number(n));

  function wait(run: Run, n: number, why: string, todo: string): void {
    run.waits.set(n, { why, todo, since: run.waits.get(n)?.since ?? now() });
  }
  const refusedBy = (run: Run, kept: KeptWatch, n: number, reason: string): void => {
    log(`issues: ${kept.watch.origin} #${n} refused: ${reason}`);
    wait(run, n, reason, `Pour voir l’état du rig : rig ps --nodes --rig ${rigOf(kept.watch.seat)}`);
  };
  /** An issue GitHub gave before and gives no more, such as one moved to another repository. */
  const unreadIssue = (run: Run, kept: KeptWatch, n: number, error: string): void =>
    wait(run, n, `GitHub ne la donne plus (${error})`, `Regarde-la sur GitHub : ${issueUrl(kept.watch.origin, n)}`);

  /** An issue closed before it was given, then opened again, is new. A feature is proposed again, under the same ask: one that
   *  can no longer be answered is left for the owner to give by hand. */
  async function reopen(kept: KeptWatch, fresh: Fresh): Promise<void> {
    for (const n of numbersOf(kept, e => e.status === 'closed')) {
      const issue = fresh.issues.get(n), { answer: _, ...e } = kept.issues[n]!;
      if (!issue || issue.closed) continue;
      if (e.ask) {
        const row = await rig.row(e.ask);
        if (!row) continue;
        kept.issues[n] = { ...e, status: 'proposed', at: iso(), ...(row.answer || closedRow(row) ? { answer: 'later' } : {}) };
      } else if (e.feature) kept.issues[n] = { ...e, status: 'proposed', at: iso(), asking: true };
      else delete kept.issues[n];
      outbox.save();
    }
  }

  /** Puts the new feature requests to the owner. */
  async function askOwner(kept: KeptWatch, run: Run, fresh: Fresh, nodes: unknown): Promise<void> {
    for (const n of numbersOf(kept, e => e.asking === true)) {
      const read = await intake.current(kept.watch.origin, fresh, n);
      if (!read.ok) {
        unreadIssue(run, kept, n, read.error);
        continue;
      }
      if (read.value.closed) {
        const { asking: _, ...e } = kept.issues[n]!;
        kept.issues[n] = { ...e, status: 'closed', at: iso() };
        outbox.save();
        continue;
      }
      const asked = await work.ask(kept, read.value, () => isOn(kept));
      if (!asked) return;
      if (asked.ok) continue;
      // OpenRig does not answer at all: that holds every issue, and is told as such.
      if (!Array.isArray(nodes)) return;
      refusedBy(run, kept, n, asked.reason);
    }
  }

  /** The issues that can be given now, oldest first: the new ones, those whose giving was cut short, the features picked. */
  async function readyOf(kept: KeptWatch, run: Run, fresh: Fresh, toGive: number[], nodes: unknown): Promise<number[]> {
    const ready = [...toGive];
    for (const n of numbersOf(kept, e => e.status === 'giving')) {
      if (!fresh.issues.get(n)?.closed) ready.push(n);
      else if (Array.isArray(nodes)) {
        // Closed since a try whose outcome is unknown: given if OpenRig has its row, else no longer to give.
        const id = rowId('ext:github-issues', issueRid(kept.watch.origin, n));
        if (await rig.row(id)) work.settle(kept, n, id);
        else kept.issues[n] = entryOf(fresh.issues.get(n)!, 'closed', now());
        outbox.save();
      }
    }
    for (const n of numbersOf(kept, e => e.status === 'proposed' && e.answer === 'do')) {
      const read = await intake.current(kept.watch.origin, fresh, n);
      if (!read.ok) {
        unreadIssue(run, kept, n, read.error);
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
    const order = [...ready.filter(n => !run.waits.has(n)), ...ready.filter(n => run.waits.has(n))];
    for (const n of order.slice(0, perPass)) {
      // The seat was checked for this pass: another one, set meanwhile, waits for the next.
      const given = await work.give(kept, n, fresh.issues.get(n), kept.issues[n]?.answer === 'do', () => isOn(kept) && kept.watch.seat === seat);
      if (given && !given.ok) refusedBy(run, kept, n, given.reason);
      if (!given?.ok) return false;
    }
    return true;
  }

  /** One piece of news for each issue left out for its author. */
  async function tellSkipped(kept: KeptWatch): Promise<void> {
    const { origin } = kept.watch;
    for (const n of numbersOf(kept, e => e.untold === true)) {
      const e = kept.issues[n]!;
      const taken = await outbox.send(() => isOn(kept), () => rig.news(skipped(origin, n, e.author ?? ''), issueUrl(origin, n), `${origin}:skipped:${n}`));
      if (!taken) return;
      delete e.untold;
      outbox.save();
    }
  }

  /** The rows given that nobody takes, and the keys whose row was read. */
  async function staleRows(kept: KeptWatch, nodes: unknown): Promise<{ problems: Problem[]; read: Set<string> }> {
    const { origin, seat, staleHours } = kept.watch, problems: Problem[] = [], seen = new Set<string>();
    for (const [n, e] of Object.entries(kept.issues)) {
      if (e.status !== 'given' || e.settled || !e.qitem) continue;
      if (!isOn(kept)) break;
      const row = await rig.row(e.qitem);
      if (!row) {
        // OpenRig does not answer: each further row would wait for its time limit.
        if (!Array.isArray(nodes)) break;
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
    const onClaude = runtimeOf(nodes, seat) === 'claude-code', signIn = onClaude ? await login() : null;
    // An unreadable answer says nothing new: what was last known holds.
    const out = onClaude && signedOut(signIn ? signIn.map(p => p.key) : Object.keys(openOf(state.told ?? {})), now());
    const able = seatOf(nodes, seat).state === 'running' && !out;
    if (seatOf(nodes, seat).state === 'running' && kept.wake) {
      delete kept.wake;
      outbox.save();
    }
    let problem: Problem | undefined;
    if (kept.baseline !== undefined) await readAnswers(kept, nodes);
    if (fresh && isOn(kept)) {
      await reopen(kept, fresh);
      const toGive = intake.classify(kept, fresh);
      await askOwner(kept, run, fresh, nodes);
      const ready = await readyOf(kept, run, fresh, toGive, nodes);
      const gate = await gateOf(kept, { nodes, ready, signedOut: out, may: () => isOn(kept), wokeAt }, { rig, outbox, now });
      const allGiven = gate.open && await giveReady(kept, run, fresh, ready);
      intake.raiseFloor(kept, fresh);

      // What was given or settled meanwhile no longer waits.
      for (const n of run.waits.keys()) if (settled(kept.issues[n])) run.waits.delete(n);
      const left = allGiven ? [] : ready.filter(n => kept.issues[n]?.status !== 'given');
      const asking = numbersOf(kept, e => e.asking === true);
      run.held = sorted([...left, ...run.waits.keys(), ...asking]);
      if (!gate.open) problem = gate.problem;
      // An OpenRig that does not answer holds the asks too.
      const bySeat = gate.open ? [] : sorted([...left, ...(Array.isArray(nodes) ? [] : asking)]);
      if (!bySeat.length) delete run.heldSince;
      else if (!gate.open && gate.why) {
        run.heldSince ??= now();
        if (now() - run.heldSince >= HELD_MS) problem = stuck(origin, seat, bySeat, gate.why);
      }
    }

    const rows = await staleRows(kept, nodes);
    if (!isOn(kept)) return;
    const { failure } = run;
    // A seat stopped for another reason replaces the one told: only its return ends them.
    if (problem) for (const key of Object.keys(kept.told)) if (key.startsWith('seat') && key !== problem.key) delete kept.told[key];
    await tellSkipped(kept);
    await tell({
      told: kept.told, scope: origin, may: () => isOn(kept),
      current: [
        ...(failure && now() - failure.since >= HELD_MS ? [unread(origin, failure.kind, failure.error)] : []),
        ...(fresh?.truncated ? [tooMany(origin, fresh.oldest)] : []),
        ...(problem ? [problem] : []),
        ...[...run.waits].filter(([, w]) => now() - w.since >= HELD_MS).map(([n, w]) => stuckIssue(origin, n, w.why, w.todo)), ...rows.problems
      ],
      read: key => {
        if (key === 'gh' || key.startsWith('pages')) return fresh !== null;
        if (key.startsWith('seat')) return able;
        if (key.startsWith('held:')) return settled(kept.issues[key.slice(5)]);
        return rows.read.has(key);
      },
      url: key => (/^(?:stale|held):/.test(key) ? issueUrl(origin, Number(key.split(':')[1])) : issuesUrl(origin))
    }, { rig, outbox, now });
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
    }, { rig, outbox, now });
  }

  /** The state could not be read, so nothing is kept: told once for each start of the daemon. */
  async function tellUnreadable(error: string): Promise<void> {
    const path = paths().issues;
    if (!unreadableTold && !stopping) unreadableTold = await rig.news(unreadableState(path, error), path, `state:${startedAt}`);
  }

  async function passOf(origin: string | undefined): Promise<void> {
    if (stopping) return;
    if (!loaded.ok) return tellUnreadable(loaded.error);
    tick();
    let signIn: Promise<Problem[] | null> | undefined;
    const login: Login = () => signIn ??= deps.claudeAuth().then(s => loginProblems(s, now()), () => null);
    for (const kept of watchesOn()) {
      if (origin !== undefined && kept.watch.origin !== origin) continue;
      if (!isOn(kept)) continue;
      await watchPass(kept, login).catch(e => log(`issues: pass of ${kept.watch.origin} failed: ${redact((e as Error).message)}`));
    }
    await machinePass(signIn ? await signIn : null);
    await outbox.written();
    lastPass = now();
  }

  /** One pass at a time; a pass asked for while the same one, or a whole one, waits or runs is that one. */
  function pass(origin?: string): Promise<void> {
    const key = origin ?? '', same = passes.get(key) ?? passes.get('');
    if (same) return same;
    const asked = queue.then(() => passOf(origin)).catch(e => log(`issues: pass failed: ${redact((e as Error).message)}`)).finally(() => passes.delete(key));
    queue = asked;
    passes.set(key, asked);
    return asked;
  }

  return {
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
    views() {
      const shown = (told: KeptWatch['told']): IssueWatchView['problems'] =>
        Object.entries(openOf(told)).map(([key, t]) => ({ key, text: t.text ?? key, since: t.at }));
      const unsaved = outbox.problem();
      return Object.values(state.watches).filter(kept => !kept.removed).map(kept => {
        const run = runOf(kept.watch.origin);
        return {
          watch: kept.watch, ...(kept.baseline === undefined ? {} : { baseline: kept.baseline }), ...(run.lastReadAt ? { lastReadAt: run.lastReadAt } : {}),
          held: run.held, instructions: run.files, problems: [...shown(kept.told), ...shown(state.told ?? {}), ...(unsaved ? [unsaved] : [])],
          issues: Object.fromEntries(Object.entries(kept.issues).map(([n, { brief: _, asking: __, untold: ___, ...e }]) => [n, e]))
        };
      });
    }
  };
}

const closedRow = (row: { state: string; pickup?: string }): boolean =>
  row.pickup === 'terminal' || (RIG_CLOSED_STATES as readonly string[]).includes(row.state);

const sorted = (numbers: number[]): number[] => [...new Set(numbers)].sort((a, b) => a - b);

/** Whether an issue waits for nothing Ledge has to do. */
const settled = (e: KeptWatch['issues'][string] | undefined): boolean =>
  e !== undefined && e.status !== 'giving' && !e.asking && !(e.status === 'proposed' && e.answer === 'do');

/** Whether Claude cannot work, from the keys of its problems: signed out, or its sign-in is over. */
const signedOut = (keys: string[], now: number): boolean =>
  keys.some(key => key === 'login' || (key.startsWith(EXPIRY) && Date.parse(key.slice(EXPIRY.length)) <= now));
