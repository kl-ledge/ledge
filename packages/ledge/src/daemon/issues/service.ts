import { RIG_CLOSED_STATES, type IssueWatchView } from '@ledge/protocol';
import { log } from '../../log.js';
import { paths } from '../../paths.js';
import { redact, type ForgeRun } from '../forge/run.js';
import { rowId } from '../seatForward.js';
import { gateOf, HELD_MS } from './gate.js';
import { createIntake, PASS_MS, type Fresh, type Reading } from './intake.js';
import { loginProblems, runtimeOf, seatOf, tmpProblems, type Problem } from './health.js';
import { rigOf, skipped, stale, stuck, tooMany, unread, unreadableState } from './notices.js';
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
  /** Since when issues wait for a cause that usually passes. */ heldSince?: number;
  /** Tried last, so an issue OpenRig refuses does not hold back the others. */ refused: Map<number, string>;
}

/** Claude's sign-in, read at most once in a pass whatever the number of watches. */
type Login = () => Promise<Problem[] | null>;

export function createIssueService(deps: IssueServiceDeps): IssueService {
  const { rig, loaded } = deps, now = deps.now ?? Date.now;
  const state: KeptState = loaded.ok ? loaded.state : { v: 1, watches: {} };
  const outbox = createOutbox(deps.journal, state);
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
    if (!run) runs.set(origin, run = { held: [], files: [], refused: new Map() });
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
      for (const run of runs.values()) { delete run.failure; delete run.heldSince; }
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

  /** Puts the new feature requests to the owner; the reason when OpenRig took one badly. */
  async function askOwner(kept: KeptWatch, fresh: Fresh): Promise<string | undefined> {
    for (const n of numbersOf(kept, e => e.asking === true)) {
      const issue = await intake.current(kept.watch.origin, fresh, n);
      if (!issue) continue;
      if (issue.closed) {
        kept.issues[n] = entryOf(issue, 'closed', now());
        outbox.save();
        continue;
      }
      const asked = await work.ask(kept, issue, () => isOn(kept));
      if (!asked) return undefined;
      if (!asked.ok) return asked.reason;
    }
    return undefined;
  }

  /** The issues that can be given now, oldest first: the new ones, those whose giving was cut short, the features picked. */
  async function readyOf(kept: KeptWatch, fresh: Fresh, toGive: number[], nodes: unknown): Promise<number[]> {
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
      const issue = await intake.current(kept.watch.origin, fresh, n);
      if (issue?.closed) {
        kept.issues[n] = { ...kept.issues[n]!, status: 'closed', at: iso() };
        outbox.save();
      } else if (issue) ready.push(n);
    }
    return ready.sort((a, b) => a - b);
  }

  /** Gives what the watch allows in one pass, up to the first failure; why one still waits, if any. */
  async function giveReady(kept: KeptWatch, run: Run, fresh: Fresh, ready: number[]): Promise<string | undefined> {
    const { seat, perPass } = kept.watch;
    const order = [...ready.filter(n => !run.refused.has(n)), ...ready.filter(n => run.refused.has(n))];
    for (const n of order.slice(0, perPass)) {
      // The seat was checked for this pass: another one, set meanwhile, waits for the next.
      const given = await work.give(kept, n, fresh.issues.get(n), kept.issues[n]?.answer === 'do', () => isOn(kept) && kept.watch.seat === seat);
      if (!given) return undefined;
      if (!given.ok) {
        run.refused.set(n, given.reason);
        log(`issues: ${kept.watch.origin} #${n} not given: ${given.reason}`);
        return given.reason;
      }
      run.refused.delete(n);
    }
    // One refused before and not tried this time still waits for the same reason.
    return order.flatMap(n => run.refused.get(n) ?? [])[0];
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
    const signIn = runtimeOf(nodes, seat) === 'claude-code' ? await login() : null;
    const out = signedOut(signIn, now()), running = seatOf(nodes, seat).state === 'running';
    if (running && kept.wake) {
      delete kept.wake;
      outbox.save();
    }
    let why: string | undefined, problem: Problem | undefined;
    if (kept.baseline !== undefined) await readAnswers(kept, nodes);
    if (fresh && isOn(kept)) {
      const toGive = intake.classify(kept, fresh);
      const notAsked = await askOwner(kept, fresh);
      const ready = await readyOf(kept, fresh, toGive, nodes);
      const gate = await gateOf(kept, { nodes, ready, signedOut: out, may: () => isOn(kept) }, { rig, outbox, now });
      if (gate.open) why = await giveReady(kept, run, fresh, ready);
      else ({ why, problem } = gate);
      // What was given meanwhile no longer waits.
      const left = ready.filter(n => kept.issues[n]?.status !== 'given');
      run.held = gate.open && !why ? [] : left;
      intake.raiseFloor(kept, fresh);

      why ??= notAsked;
      const waiting = [...(gate.open && !run.held.length ? [] : left), ...numbersOf(kept, e => e.asking === true)].sort((a, b) => a - b);
      if (!waiting.length || (gate.open && !why)) delete run.heldSince;
      else if (why) {
        run.heldSince ??= now();
        if (!problem && now() - run.heldSince >= HELD_MS) problem = stuck(origin, seat, waiting, why);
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
        ...(problem ? [problem] : []), ...rows.problems
      ],
      read: key => {
        if (key === 'gh' || key === 'pages') return fresh !== null;
        if (key.startsWith('seat')) return fresh !== null && !why && !out && running;
        return rows.read.has(key);
      },
      url: key => (key.startsWith('stale:') ? issueUrl(origin, Number(key.slice(6))) : issuesUrl(origin))
    }, { rig, outbox, now });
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
      return Object.values(state.watches).filter(kept => !kept.removed).map(kept => {
        const run = runOf(kept.watch.origin);
        return {
          watch: kept.watch, ...(kept.baseline === undefined ? {} : { baseline: kept.baseline }), ...(run.lastReadAt ? { lastReadAt: run.lastReadAt } : {}),
          held: run.held, instructions: run.files, problems: [...shown(kept.told), ...shown(state.told ?? {})],
          issues: Object.fromEntries(Object.entries(kept.issues).map(([n, { brief: _, asking: __, untold: ___, ...e }]) => [n, e]))
        };
      });
    }
  };
}

const closedRow = (row: { state: string; pickup?: string }): boolean =>
  row.pickup === 'terminal' || (RIG_CLOSED_STATES as readonly string[]).includes(row.state);

/** Whether Claude cannot work: signed out, or its sign-in is over. */
const signedOut = (signIn: Problem[] | null, now: number): boolean =>
  (signIn ?? []).some(p => p.key === 'login' || (p.key.startsWith(EXPIRY) && Date.parse(p.key.slice(EXPIRY.length)) <= now));
