import { RigSeatNameSchema, sameOrigin, type IssueRefusal, type IssuesCmd, type IssuesResult, type IssueWatch, type IssueWatchView } from '@ledge/protocol';
import { log } from '../../log.js';
import { paths } from '../../paths.js';
import { redact, type ForgeRun } from '../forge/run.js';
import { oneLine } from './brief.js';
import { othersLive, seatOf } from './health.js';
import { importBot } from './importBot.js';
import { absent, leftOut, notNow, refused as refusedSeat, rigOf, SIGNED_OUT, unreadableState } from './notices.js';
import type { Outbox } from './outbox.js';
import { readIssue, readIssues, type Issue, type Read } from './reader.js';
import type { IssueRig } from './rig.js';
import { newWatch, normalOrigin, type KeptState, type KeptWatch, type Loaded } from './state.js';
import type { createWork } from './work.js';

/**
 * The commands of `ledge issues` (spec §9): the watches are set, and an issue given by hand. Every command is answered, with
 * its rid and, when refused, a reason in French; none throws.
 */

type Answer = Omit<IssuesResult, 'type' | 'rid'>;
const refused = (code: IssueRefusal, reason: string): Answer => ({ code, reason });
const STOPPING = 'Ledge s’arrête.';

export interface CommandDeps {
  state: KeptState; loaded: Loaded; forge: ForgeRun; rig: IssueRig; outbox: Outbox; work: ReturnType<typeof createWork>;
  signedIn: () => Promise<Set<string>>; stopping: () => boolean;
  /** Runs alone: after the pass or the command before it, and before the next one. */ alone: <T>(work: () => Promise<T>) => Promise<T>;
  /** A watch as fronts read it, its instruction files read now. */ view: (kept: KeptWatch) => Promise<IssueWatchView>;
  /** Forgets what failed or waited since the daemon started. */ restart: (origin: string) => void;
  /** Whether the seat's agent cannot work for want of a sign-in. */ signedOut: (nodes: unknown, seat: string) => Promise<boolean>;
}

/** One word of a command to paste in a shell. */
const word = (s: string): string => (/^[\p{L}\p{N}@%+=:,./_-]+$/u.test(s) ? s : `'${s.replaceAll("'", "'\\''")}'`);
/** The command that makes a watch again under the name `origin`, with the settings that are not the defaults. */
function addCommand(origin: string, w: IssueWatch): string {
  const usual = newWatch({ origin, seat: w.seat }), options: string[] = [];
  const option = (flag: string, value: string | number | undefined, dflt: string | number | undefined): void => {
    if (value !== undefined && value !== dflt) options.push(flag, word(String(value)));
  };
  option('--authors', w.authors, usual.authors);
  option('--checkout', w.checkout, undefined);
  option('--features', w.featureLabels.join(','), usual.featureLabels.join(','));
  option('--grace', w.graceMinutes, usual.graceMinutes);
  option('--per-pass', w.perPass, usual.perPass);
  option('--stale', w.staleHours, usual.staleHours);
  option('--wake', w.wake, usual.wake);
  return ['ledge issues add', origin, '--to', w.seat, ...options, '--paused'].join(' ');
}

/** Whether a command changes something: those are the owner's, never a session's, which may have read a hostile issue. */
const changes = (cmd: IssuesCmd): boolean => !(cmd.op === 'list' || cmd.op === 'preview' || (cmd.op === 'give' && !cmd.confirm));

export function createCommands(d: CommandDeps): (cmd: IssuesCmd) => Promise<IssuesResult> {
  const { state, rig, outbox, work } = d;
  /** One watch per repository, whatever the case it is written in. */
  const find = (origin: string): KeptWatch | undefined => Object.values(state.watches).find(k => sameOrigin(k.watch.origin, origin));

  /** Answers a change once it is on disk. */
  async function saved(views: () => Promise<IssueWatchView[]>, note?: string): Promise<Answer> {
    outbox.save();
    const written = await outbox.written(), shown = { views: await views() };
    if (!written) return { ...refused('failed', `Le changement est fait, mais pas encore enregistré.\n${outbox.problem()?.text ?? ''}`.trimEnd()), ...shown };
    return { ...shown, ...(note ? { reason: note } : {}) };
  }

  /** What a call answered, unless the daemon began to stop meanwhile: the command then ends there, with nothing changed. */
  async function answered<T>(call: Promise<T>): Promise<T> {
    const value = await call;
    if (d.stopping()) throw new Error(STOPPING);
    return value;
  }

  /** A call to GitHub, never to a host `gh` is not signed in to. */
  async function onGithub<T>(origin: string, read: () => Promise<Read<T>>): Promise<Read<T>> {
    const host = origin.slice(0, origin.indexOf('/'));
    const hosts = await d.signedIn().catch(() => new Set<string>());
    return hosts.has(host) ? answered(read()) : { ok: false, kind: 'unauthenticated', error: `gh n’est pas connecté à ${host}. Lance : gh auth login` };
  }

  /** Whether a watch may be given this seat; `note` when OpenRig did not say. */
  async function checkSeat(origin: string, seat: string): Promise<{ refusal?: Answer; note?: string }> {
    if (!RigSeatNameSchema.safeParse(seat).success) {
      return { refusal: refused('invalid', `« ${oneLine(seat)} » n’est pas un siège : écris-le sous la forme membre@rig.`) };
    }
    const nodes = await answered(rig.nodes(rigOf(seat)));
    if (!Array.isArray(nodes)) return { note: `Le siège ${seat} n’a pas été vérifié : OpenRig ne répond pas.` };
    return seatOf(nodes, seat).state === 'absent' ? { refusal: refused('unknown', absent(origin, seat, []).text) } : {};
  }

  async function add(typed: string, settings: Partial<IssueWatch>): Promise<Answer> {
    // A watch taken back keeps the case it had, since the ids of the rows it gave are made from it; with no issue, a mistyped
    // one is corrected.
    const known = find(typed), { seat } = settings;
    const origin = known && (!known.removed || Object.keys(known.issues).length) ? known.watch.origin : typed;
    if (known && !known.removed) return refused('exists', `${origin} est déjà surveillé. Pour changer ses réglages, par exemple le siège : ledge issues edit ${origin} --to <siège>`);
    if (!seat) return refused('invalid', 'Indique le siège qui reçoit les issues : --to membre@rig');
    const checked = await checkSeat(origin, seat);
    if (checked.refusal) return checked.refusal;
    // What a pass reads, not the repository's own page: one whose issues are turned off is refused too.
    // It is read down to where the watch had come, or one page of a new one; `more` when older ones may be left unread.
    const from = known?.floor ?? known?.baseline;
    let top = 0, more = false;
    const read = await onGithub(origin, () => readIssues(d.forge, origin, n => {
      top = Math.max(top, n);
      more = from === undefined;
      return from === undefined || n <= from + 1;
    }));
    if (!read.ok) return refused('unreadable', `Ledge ne peut pas lire les issues de ${origin} : ${oneLine(read.error)}`);
    const { issues, truncated } = read.value;
    const watch = newWatch({ ...settings, origin, seat });
    const kept: KeptWatch = known ?? { watch, issues: {}, told: {} };
    if (known) delete state.watches[known.watch.origin];
    kept.watch = watch;
    delete kept.removed;
    // What is there now is not given, whenever the first pass comes: turning a watch on never floods the rig. What the watch had
    // recorded goes on as it was.
    kept.baseline = kept.floor = Math.max(kept.baseline ?? 0, issues.length ? Math.max(...issues.map(i => i.number)) : top);
    state.watches[origin] = kept;
    const left = issues.filter(i => !i.closed && i.number > (from ?? 0) && !kept.issues[i.number]).map(i => i.number);
    const notes = [...(checked.note ? [checked.note] : []), ...(left.length ? [leftOut(origin, left, more || truncated)] : [])];
    return saved(async () => [await d.view(kept)], notes.join('\n'));
  }

  async function edit(kept: KeptWatch, { origin: _, ...settings }: Partial<IssueWatch>): Promise<Answer> {
    const { origin, seat, state: was } = kept.watch;
    if (!Object.keys(settings).length) return refused('invalid', 'Aucun réglage à changer.');
    const moved = settings.seat !== undefined && settings.seat !== seat;
    const checked = moved ? await checkSeat(origin, settings.seat!) : {};
    if (checked.refusal) return checked.refusal;
    kept.watch = { ...kept.watch, ...settings };
    const resumed = was === 'paused' && kept.watch.state === 'on';
    // The request was for another seat, or for a stop seen before the pause: one still stopped is asked for again.
    if (moved || resumed) {
      delete kept.wake;
      d.restart(origin);
    }
    if (moved) {
      // They were the other seat's, whose end is no news of this one.
      for (const key of Object.keys(kept.told)) if (key.startsWith('seat')) delete kept.told[key];
    }
    return saved(async () => [await d.view(kept)], checked.note);
  }

  /** The record of the issues stays, so adding the repository again gives none twice. */
  function remove(kept: KeptWatch): Promise<Answer> {
    kept.removed = true;
    // What was told, and asked of the coordinator, is over by the time the watch comes back.
    kept.told = {};
    delete kept.wake;
    d.restart(kept.watch.origin);
    return saved(async () => []);
  }

  /** The issue to show or give; a refusal when it cannot be read. */
  async function issueOf(kept: KeptWatch, n: number): Promise<{ issue: Issue } | { refusal: Answer }> {
    const { origin } = kept.watch, read = await onGithub(origin, () => readIssue(d.forge, origin, n));
    return read.ok ? { issue: read.value } : { refusal: refused('unreadable', `Ledge ne peut pas lire l’issue #${n} de ${origin} : ${oneLine(read.error)}`) };
  }

  /** The owner chose this issue: neither its age, its author nor a pause holds it back. */
  async function give(kept: KeptWatch, n: number, confirm: boolean): Promise<Answer> {
    const { origin, seat } = kept.watch, known = kept.issues[n];
    if (known?.status === 'given') return refused('exists', `L’issue #${n} de ${origin} est déjà donnée${known.qitem ? ` : ligne ${known.qitem}` : ''}.`);
    const read = await issueOf(kept, n);
    if ('refusal' in read) return read.refusal;
    if (read.issue.closed) return refused('invalid', `L’issue #${n} de ${origin} est fermée sur GitHub.`);
    if (!confirm) return work.preview(kept, read.issue, true);

    const nodes = await answered(rig.nodes(rigOf(seat))), seen = seatOf(nodes, seat);
    const why = notNow(origin, seat, seen, othersLive(nodes, seat)) ?? (seen.state !== 'refused' && await d.signedOut(nodes, seat) ? SIGNED_OUT : undefined);
    if (why) return refused('failed', why);
    const given = await work.give(kept, n, read.issue, true, () => !d.stopping());
    if (given?.ok) {
      const open = known?.ask !== undefined && known.answer === undefined;
      const notes = [
        ...(seen.state === 'refused' ? [`${refusedSeat(origin, seat, [], seen.why).text}\nLa ligne attend dans sa file qu’il reparte.`] : []),
        ...(open ? ['La question « Faire / Plus tard » posée pour cette issue n’a plus d’effet : tu peux l’ignorer.'] : [])
      ];
      return { views: [await d.view(kept)], ...(notes.length ? { reason: notes.join('\n') } : {}) };
    }
    if (!given && d.stopping()) return refused('failed', STOPPING);
    // Its brief is kept, since OpenRig may have the row: the next try sends the same one.
    const next = kept.watch.state === 'on' && seen.state !== 'refused' ? 'Ledge réessaie au prochain passage.' : 'Relance la même commande pour réessayer.';
    return refused('failed', `L’issue #${n} n’est pas donnée : ${given ? oneLine(given.reason) : outbox.problem()?.text ?? ''}\n${next}`);
  }

  async function takeOver(kept: KeptWatch, raw: unknown, dryRun: boolean): Promise<Answer> {
    const { origin } = kept.watch;
    if (kept.watch.state !== 'paused') return refused('invalid', `Mets d’abord la surveillance en pause : ledge issues pause ${origin}`);
    const bot = importBot(raw);
    if (!bot.ok) return refused('invalid', bot.reason);
    const named = normalOrigin(`github.com/${bot.repo}`);
    if (!named || !sameOrigin(named, origin)) return refused('invalid', `L’état du bot est celui d’un autre dépôt (${oneLine(bot.repo)}), pas de ${origin}.`);
    if (named !== origin) {
      // The ids of the rows are made from the name as written: another case would make a second row for an issue of the bot.
      return refused('invalid', `Le bot écrit ce dépôt ${named}, et cette surveillance ${origin} : une issue pourrait être donnée deux fois. ` +
        (Object.keys(kept.issues).length ? 'Elle a déjà des issues enregistrées sous ce nom, donc l’import est impossible.'
          : `Recrée-la sous le nom exact : ledge issues rm ${origin}, puis ${addCommand(named, kept.watch)}`));
    }
    const into = dryRun ? structuredClone(kept) : kept;
    into.issues = { ...bot.issues, ...into.issues };
    // The lower baseline loses nothing, and gives nothing twice: the bot's file names every issue it handled, those below its own
    // baseline included.
    if (into.baseline === undefined || bot.baseline < into.baseline) into.baseline = into.floor = bot.baseline;
    return dryRun ? { views: [await d.view(into)] } : saved(async () => [await d.view(into)]);
  }

  async function answerTo(cmd: IssuesCmd): Promise<Answer> {
    if (cmd.by !== undefined && changes(cmd)) {
      return refused('forbidden', 'Seul le propriétaire change la surveillance des issues ou donne une issue, depuis son propre terminal.');
    }
    if (!d.loaded.ok) return refused('failed', unreadableState(paths().issues, d.loaded.error));
    if (d.stopping()) return refused('failed', STOPPING);
    if (cmd.op === 'list' && cmd.repo === undefined) {
      return { views: await Promise.all(Object.values(state.watches).filter(k => !k.removed).map(d.view)) };
    }
    const settings = cmd.watch ?? {}, typed = cmd.repo ?? (cmd.op === 'add' ? settings.origin : undefined);
    if (typed === undefined) return refused('invalid', 'Indique le dépôt : github.com/propriétaire/nom');
    const origin = normalOrigin(typed);
    if (!origin) return refused('invalid', `« ${oneLine(typed)} » n’est pas un dépôt GitHub : écris-le sous la forme github.com/propriétaire/nom.`);
    if (settings.origin !== undefined && !sameOrigin(normalOrigin(settings.origin) ?? undefined, origin)) {
      return refused('invalid', 'Une surveillance ne change pas de dépôt : retire-la, puis ajoute l’autre dépôt.');
    }
    if (cmd.op === 'add') return d.alone(async () => (d.stopping() ? refused('failed', STOPPING) : add(origin, settings)));

    const { op, number: n } = cmd;
    const act = async (): Promise<Answer> => {
      const kept = find(origin);
      if (!kept || kept.removed) return refused('unknown', `${origin} n’est pas surveillé. Pour le surveiller : ledge issues add ${origin} --to <siège>`);
      switch (op) {
        case 'list': return { views: [await d.view(kept)] };
        case 'edit': return edit(kept, settings);
        case 'pause': return edit(kept, { state: 'paused' });
        case 'resume': return edit(kept, { state: 'on' });
        case 'rm': return remove(kept);
        case 'import': return takeOver(kept, cmd.imported, cmd.dryRun === true);
        case 'give': case 'preview': {
          if (n === undefined) return refused('invalid', 'Indique le numéro de l’issue.');
          if (op === 'give') return give(kept, n, cmd.confirm === true);
          const read = await issueOf(kept, n);
          return 'refusal' in read ? read.refusal : work.preview(kept, read.issue, false);
        }
      }
    };
    // What only reads does not wait for a pass, which may take minutes.
    if (!changes(cmd)) return act();
    const running = find(origin);
    if ((op === 'pause' || op === 'rm') && running && !running.removed) {
      // A running pass asks before each thing it does: it stops here, and the rest waits for its end. Already done, this change
      // is saved even if the daemon stops meanwhile.
      if (op === 'pause') running.watch.state = 'paused'; else running.removed = true;
      outbox.save();
      return d.alone(() => (op === 'pause' ? edit(running, { state: 'paused' }) : remove(running)));
    }
    return d.alone(async () => (d.stopping() ? refused('failed', STOPPING) : act()));
  }

  return async cmd => {
    const answer = (a: Answer): IssuesResult => ({ type: 'issues.result', rid: cmd.rid, ...a });
    try {
      return answer(await answerTo(cmd));
    } catch (e) {
      if (d.stopping()) return answer(refused('failed', STOPPING));
      const why = redact((e as Error).message);
      log(`issues: ${cmd.op} failed: ${why}`);
      return answer(refused('failed', `La commande a échoué : ${oneLine(why)}`));
    }
  };
}

/** An `issues.cmd` the message schema refused, answered with its rid and the place at fault: the generic error reads as a daemon
 *  too old for the command. Undefined when it is not one, or has no rid an answer can carry. */
export function issuesSchemaRefusal(raw: unknown, error: unknown): IssuesResult | undefined {
  const { type, rid } = (raw ?? {}) as { type?: unknown; rid?: unknown };
  if (type !== 'issues.cmd' || typeof rid !== 'string' || !rid || rid.length > 100) return undefined;
  const path = (error as { issues?: Array<{ path: PropertyKey[] }> } | null)?.issues?.[0]?.path ?? [];
  return { type: 'issues.result', rid, ...refused('invalid', `Valeur refusée pour ${path.map(String).join('.') || 'la commande'}.`) };
}
