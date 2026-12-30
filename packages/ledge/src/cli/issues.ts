import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import {
  IssueWatchSchema, type IssueStatus, type IssuesCmd, type IssuesResult, type IssueWatch, type IssueWatchView
} from '@ledge/protocol';
import { connect, type Client } from '../client.js';
import { redact } from '../daemon/forge/run.js';
import { oneLine, visible } from '../daemon/issues/brief.js';
import { CODEX_HOOK_VAR } from '../spawn.js';
import { MAX_FRAME } from '../transport/frames.js';
import { cells, cut, row, type Line } from '../tui/model/cells.js';
import { daemonDown } from './action.js';
import { langOf, type Lang } from './routine.js';

/** `ledge issues`: the watches of GitHub repositories' issues (spec 2026-12-30), which the daemon holds and applies. */

const TEXT = {
  fr: {
    usage: `ledge issues add <hôte/propriétaire/nom> --to <siège> [options]   surveiller les issues d'un dépôt
ledge issues list [--json]                les surveillances : dernière lecture, issues, problèmes
ledge issues show <dépôt> [--json]        réglages, fichiers de consignes, dernières issues
ledge issues edit <dépôt> [options]       changer les réglages
ledge issues pause|resume|rm <dépôt>      suspendre, reprendre, retirer
ledge issues give <dépôt> <n> [--yes]     donner cette issue maintenant (--yes : sans demander)
ledge issues preview <dépôt> <n>          voir ce que le siège recevrait, sans rien envoyer
ledge issues import-bot <state.json> --repo <dépôt> [--dry-run]     reprendre l'état de l'ancien bot
options : --to <siège> --authors all|collaborators --checkout <dossier> --features a,b --grace <min>
          --per-pass <n> --stale <heures> --wake coordinator|no --paused
Seuls list, show et preview sont ouverts aux sessions Ledge et aux sièges OpenRig.`,
    noDaemon: 'Ledge ne tourne pas (lance une session avec `ledge claude`, ou `ledge daemon`)',
    noAnswer: (why: string) => `pas de réponse de Ledge : ${why}`,
    refused: (why: string) => `refusé : ${why}`,
    failed: (why: string) => `la commande a échoué : ${why}`,
    update: 'ce Ledge ne surveille pas les issues : mets Ledge à jour (puis relance son daemon)',
    windows: 'la surveillance des issues demande Ledge dans WSL ou Linux : ce Ledge tourne sur Windows natif',
    tooBig: (path: string, size: string, max: string) => `${path} est trop gros pour être envoyé à Ledge : ${size} Mio, ${max} Mio au plus`,
    owner: (op: string) => `réservé au propriétaire : « ledge issues ${op} » ne se lance ni d'une session Ledge ni d'un siège OpenRig. Lance-la depuis ton propre terminal.`,
    waiting: 'En attente : Ledge finit d’abord le passage en cours…',
    maybeApplied: 'pas de réponse de Ledge : la commande peut encore être appliquée. Vérifie avec : ledge issues list',
    noFile: (path: string, why: string) => `impossible de lire ${path} (${why})`,
    notJson: (path: string) => `${path} n'est pas un fichier JSON`,
    none: 'aucun dépôt surveillé',
    added: (repo: string, seat: string) => `${repo} est surveillé : ses nouvelles issues vont à ${seat}`,
    addedPaused: (repo: string) => `La surveillance est en pause. Pour la démarrer : ledge issues resume ${repo}`,
    oneMachine: 'Surveille ce dépôt depuis une seule machine : Ledge ne voit pas les surveillances des autres, et une issue serait donnée deux fois.',
    edited: (repo: string) => `réglages de ${repo} changés`,
    paused: (repo: string) => `surveillance de ${repo} en pause`,
    resumed: (repo: string) => `surveillance de ${repo} reprise`,
    removed: (repo: string) => `surveillance de ${repo} retirée (les issues déjà données restent notées)`,
    given: (repo: string, n: number, seat: string) => `issue #${n} de ${repo} donnée à ${seat}`,
    line: (id: string) => `ligne ${id}`,
    ask: (repo: string, n: number) => `Donner l'issue #${n} de ${repo} ? [o/N] `,
    needYes: 'Pas de terminal pour répondre : ajoute --yes pour donner l’issue.',
    notGiven: 'rien n’est donné',
    imported: (repo: string) => `état du bot repris pour ${repo}`,
    dryRun: (repo: string) => `essai pour ${repo} : rien n'est changé`,
    states: { on: 'active', paused: 'en pause' } as Record<IssueWatch['state'], string>,
    statuses: { giving: 'en cours d’envoi', given: 'donnée', proposed: 'proposée', skipped: 'laissée de côté', closed: 'close' } as Record<IssueStatus, string>,
    authors: { all: 'tout le monde', collaborators: 'collaborateurs' } as Record<IssueWatch['authors'], string>,
    wake: { coordinator: 'par le coordinateur', no: 'non, seulement prévenir' } as Record<IssueWatch['wake'], string>,
    lastRead: (when: string) => `lu le ${when}`, neverRead: 'jamais lu',
    held: 'retenues', proposed: 'proposées', givenCount: 'données', skipped: 'laissées de côté', unknown: 'état inconnu', problems: 'problèmes',
    nothing: 'aucune', noProblem: 'aucun',
    settings: 'réglages', instructions: 'consignes', lastIssues: 'dernières issues',
    labels: {
      seat: 'siège', authors: 'auteurs', checkout: 'dossier local', features: 'étiquettes de fonctionnalité', grace: 'délai avant de donner',
      perPass: 'au plus par passage', stale: 'signalée non prise après', wake: 'réveil du rig', baseline: 'issues ignorées jusqu’à'
    },
    fromProject: 'celui du projet', own: 'à toi', byDefault: 'par défaut', error: 'erreur'
  },
  en: {
    usage: `ledge issues add <host/owner/name> --to <seat> [options]          watch a repository's issues
ledge issues list [--json]                the watched repositories: last read, issues, problems
ledge issues show <repo> [--json]         settings, instruction files, last issues
ledge issues edit <repo> [options]        change the settings
ledge issues pause|resume|rm <repo>       suspend, resume, remove
ledge issues give <repo> <n> [--yes]      give this issue now (--yes: without asking)
ledge issues preview <repo> <n>           see what the seat would receive, and send nothing
ledge issues import-bot <state.json> --repo <repo> [--dry-run]     take over the old bot's state
options: --to <seat> --authors all|collaborators --checkout <dir> --features a,b --grace <min>
         --per-pass <n> --stale <hours> --wake coordinator|no --paused
Only list, show and preview are open to Ledge sessions and OpenRig seats.`,
    noDaemon: 'daemon not running (start a session with `ledge claude`, or run `ledge daemon`)',
    noAnswer: (why: string) => `no answer from Ledge: ${why}`,
    refused: (why: string) => `refused: ${why}`,
    failed: (why: string) => `the command failed: ${why}`,
    update: 'this Ledge does not watch issues: update Ledge (then restart its daemon)',
    windows: 'watching issues needs Ledge in WSL or Linux: this Ledge runs on native Windows',
    tooBig: (path: string, size: string, max: string) => `${path} is too large to send to Ledge: ${size} MiB, ${max} MiB at most`,
    owner: (op: string) => `only the owner can do this: "ledge issues ${op}" does not run from a Ledge session or an OpenRig seat. Run it from your own terminal.`,
    waiting: 'Waiting: Ledge first finishes the pass it is running…',
    maybeApplied: 'no answer from Ledge: the command may still be applied. Check with: ledge issues list',
    noFile: (path: string, why: string) => `cannot read ${path} (${why})`,
    notJson: (path: string) => `${path} is not a JSON file`,
    none: 'no watched repository',
    added: (repo: string, seat: string) => `${repo} is watched: its new issues go to ${seat}`,
    addedPaused: (repo: string) => `The watch is paused. To start it: ledge issues resume ${repo}`,
    oneMachine: 'Watch this repository from one machine only: Ledge cannot see other machines\' watches, and an issue would be given twice.',
    edited: (repo: string) => `settings of ${repo} changed`,
    paused: (repo: string) => `watch of ${repo} paused`,
    resumed: (repo: string) => `watch of ${repo} resumed`,
    removed: (repo: string) => `watch of ${repo} removed (the issues already given stay on record)`,
    given: (repo: string, n: number, seat: string) => `issue #${n} of ${repo} given to ${seat}`,
    line: (id: string) => `row ${id}`,
    ask: (repo: string, n: number) => `Give issue #${n} of ${repo}? [y/N] `,
    needYes: 'No terminal to answer on: add --yes to give the issue.',
    notGiven: 'nothing is given',
    imported: (repo: string) => `bot state taken over for ${repo}`,
    dryRun: (repo: string) => `dry run for ${repo}: nothing is changed`,
    states: { on: 'active', paused: 'paused' } as Record<IssueWatch['state'], string>,
    statuses: { giving: 'being given', given: 'given', proposed: 'proposed', skipped: 'left out', closed: 'closed' } as Record<IssueStatus, string>,
    authors: { all: 'everyone', collaborators: 'collaborators' } as Record<IssueWatch['authors'], string>,
    wake: { coordinator: 'by the coordinator', no: 'no, only tell me' } as Record<IssueWatch['wake'], string>,
    lastRead: (when: string) => `read ${when}`, neverRead: 'never read',
    held: 'held', proposed: 'proposed', givenCount: 'given', skipped: 'left out', unknown: 'unknown state', problems: 'problems',
    nothing: 'none', noProblem: 'none',
    settings: 'settings', instructions: 'instructions', lastIssues: 'last issues',
    labels: {
      seat: 'seat', authors: 'authors', checkout: 'local folder', features: 'feature labels', grace: 'wait before giving',
      perPass: 'at most per pass', stale: 'reported as not taken after', wake: 'rig wake-up', baseline: 'issues ignored up to'
    },
    fromProject: 'the project\'s', own: 'yours', byDefault: 'default', error: 'error'
  }
};

export type Parsed =
  | { op: 'list'; json: boolean }
  | { op: 'show'; repo: string; json: boolean }
  | { op: 'add' | 'edit'; repo: string; watch: Partial<IssueWatch> }
  | { op: 'pause' | 'resume' | 'rm'; repo: string }
  | { op: 'give'; repo: string; number: number; yes: boolean }
  | { op: 'preview'; repo: string; number: number }
  | { op: 'import-bot'; file: string; repo: string; dryRun: boolean };

/** The settings the options of `add` and `edit` say; undefined when one is unknown or malformed. */
function settingsOf(rest: string[], cwd: string): Partial<IssueWatch> | undefined {
  const w: Record<string, unknown> = {};
  const shape = IssueWatchSchema.shape;
  const number = (v: string): number | undefined => (/^\d+(\.\d+)?$/.test(v) ? Number(v) : undefined);
  for (let i = 0; i < rest.length; i++) {
    const flag = rest[i]!;
    if (flag === '--paused') { w.state = 'paused'; continue; }
    const v = rest[++i];
    // An empty list of feature labels is a setting: no issue is then a feature request.
    if (v === undefined || v.startsWith('--') || (v.trim() === '' && flag !== '--features')) return undefined;
    const [key, value] =
      flag === '--to' ? ['seat', v] as const
        : flag === '--authors' ? ['authors', v] as const
          : flag === '--checkout' ? ['checkout', v === '~' || v.startsWith('~/') ? join(homedir(), v.slice(1)) : resolve(cwd, v)] as const
            : flag === '--features' ? ['featureLabels', v.split(',').map(x => x.trim()).filter(Boolean)] as const
              : flag === '--grace' ? ['graceMinutes', number(v)] as const
                : flag === '--per-pass' ? ['perPass', number(v)] as const
                  : flag === '--stale' ? ['staleHours', number(v)] as const
                    : flag === '--wake' ? ['wake', v] as const
                      : [undefined, undefined] as const;
    if (key === undefined || value === undefined || !shape[key].safeParse(value).success) return undefined;
    w[key] = value;
  }
  return w as Partial<IssueWatch>;
}

/** The arguments of `ledge issues`, or undefined when they do not fit its usage. A relative folder is resolved against `cwd`. */
export function issuesArgs(args: string[], cwd = process.cwd()): Parsed | undefined {
  const [op, repo, ...rest] = args;
  const named = repo !== undefined && repo !== '' && !repo.startsWith('-');
  const issue = (s: string | undefined): number | undefined => (s && /^[1-9]\d{0,8}$/.test(s) ? Number(s) : undefined);
  switch (op) {
    case 'list':
      return args.length === 1 ? { op, json: false } : args.length === 2 && repo === '--json' ? { op, json: true } : undefined;
    case 'show':
      return named && (rest.length === 0 || (rest.length === 1 && rest[0] === '--json')) ? { op, repo, json: rest.length === 1 } : undefined;
    case 'add': case 'edit': {
      const watch = named ? settingsOf(rest, cwd) : undefined;
      if (!watch || (op === 'add' ? !watch.seat : !Object.keys(watch).length)) return undefined;
      return { op, repo: repo!, watch };
    }
    case 'pause': case 'resume': case 'rm':
      return named && rest.length === 0 ? { op, repo } : undefined;
    case 'give': case 'preview': {
      const [n, ...more] = rest, number = issue(n), yes = op === 'give' && more.length === 1 && more[0] === '--yes';
      if (!named || number === undefined || (more.length && !yes)) return undefined;
      return op === 'give' ? { op, repo, number, yes } : { op, repo, number };
    }
    case 'import-bot': {
      const words = args.slice(1), dry = words.indexOf('--dry-run');
      if (dry >= 0) words.splice(dry, 1);
      const at = words.indexOf('--repo'), target = at >= 0 ? words.splice(at, 2)[1] : undefined;
      const [file] = words;
      if (words.length !== 1 || !file || file.startsWith('--') || !target || target.startsWith('-')) return undefined;
      return { op, file, repo: target, dryRun: dry >= 0 };
    }
    default: return undefined;
  }
}

// ── Printing ──

const WIDTH = 100;
/**
 * A command the owner is told to type, wherever it stands in a sentence: it runs to the end of its line, or to the comma,
 * parenthesis or closing quote that ends it. A quoted argument is part of it, whatever it holds.
 */
const COMMAND = /(?<![\w-])(?:ledge (?:issues|claude|daemon)|rig (?:up|ps|down|launch|send)|gh (?:auth|repo))(?![\w-])(?:'[^']*'|\\.|,(?!\s|$)|[^'\\,)"`»])*/g;
/**
 * A message wrapped between words. A URL stays whole, and so does a command, to be copied. Problem texts, instruction paths,
 * the existing work and the preview's brief are not passed through here: they are printed as they are, so their commands and
 * paths copy whole.
 */
function wrap(message: string): string {
  return message.split('\n').flatMap(line => {
    // A command's spaces are held by NUL, which `visible` lets no text of the daemon carry, so that it is one word.
    const held = line.replace(COMMAND, c => c.trimEnd().replaceAll(' ', '\0') + c.slice(c.trimEnd().length));
    const out: string[] = [];
    let current: string | undefined;
    for (const part of held.split(' ')) {
      const word = part.replaceAll('\0', ' ');
      const joined = current === undefined ? word : `${current} ${word}`;
      if (cells(joined) <= WIDTH) { current = joined; continue; }
      if (current !== undefined) out.push(current.trimEnd());
      current = current === undefined ? word : `  ${word}`;
      // A word wider than a line is broken, unless it is there to be copied.
      if (cells(current) > WIDTH && word === part && !word.startsWith('https://')) {
        const pieces = row([], [{ text: word }], null, WIDTH - 2).map(text);
        current = `  ${pieces.pop()!}`;
        out.push(...pieces.map(p => `  ${p}`));
      }
    }
    return [...out, current ?? ''];
  }).join('\n');
}
const failed = (line: string): { line: string; code: number } => ({ line: wrap(line), code: 1 });
/** Mebibytes to one decimal, rounded up so that a size over the limit never reads as the limit. */
const mebibytes = (bytes: number, lang: Lang): string =>
  (Math.ceil(bytes / 1024 / 1024 * 10) / 10).toLocaleString(lang === 'fr' ? 'fr-FR' : 'en-GB');
const colon = (lang: Lang) => (lang === 'fr' ? ' : ' : ': ');
/** « label : value », wrapped under itself past the width. */
const field = (indent: string, label: string, value: string, lang: Lang): string[] =>
  row([{ text: `${indent}${label}${colon(lang)}` }], [{ text: value }], null, WIDTH, { indent: indent.length + 2 }).map(text);
const text = (line: Line): string => line.map(s => s.text).join('').trimEnd();
/** A line of a table: what is past the width is cut, a stranger's title above all. */
const fit = (s: string): string => text(cut([{ text: s }], WIDTH));

function moment(iso: string | undefined, lang: Lang): string | undefined {
  if (iso === undefined) return undefined;
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '?';
  return new Intl.DateTimeFormat(lang === 'fr' ? 'fr-FR' : 'en-GB', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);
}

/** What the daemon remembers of the issues, by number. */
const issuesOf = (view: IssueWatchView) => Object.entries(view.issues).map(([n, e]) => ({ n: Number(n), ...e })).sort((a, b) => a.n - b.n);
const numbers = (list: number[]): string => list.map(n => `#${n}`).join(', ');

function header(view: IssueWatchView, lang: Lang): string[] {
  const t = TEXT[lang], { origin, seat, state } = view.watch, read = moment(view.lastReadAt, lang);
  const line = [oneLine(origin), oneLine(seat), state ? t.states[state] : '?', read ? t.lastRead(read) : t.neverRead].join(' · ');
  return row([], [{ text: line }], null, WIDTH, { indent: 2 }).map(text);
}

function summary(view: IssueWatchView, lang: Lang): string[] {
  const t = TEXT[lang], all = issuesOf(view);
  const proposed = all.filter(i => i.status === 'proposed'), unknown = all.filter(i => i.status === undefined);
  return [
    ...field('  ', t.held, numbers(view.held) || t.nothing, lang),
    ...(proposed.length
      ? [`  ${t.proposed}${colon(lang).trimEnd()}`, ...proposed.map(i => fit(`    #${i.n}  ${oneLine(i.title ?? '?')}`))]
      : field('  ', t.proposed, t.nothing, lang)),
    ...field('  ', t.givenCount, String(all.filter(i => i.status === 'given').length), lang),
    ...(unknown.length ? field('  ', t.unknown, numbers(unknown.map(i => i.n)), lang) : [])
  ];
}

/** Problems are sentences with commands to copy: they are not cut, nor wrapped by Ledge. */
function problems(view: IssueWatchView, lang: Lang): string[] {
  const t = TEXT[lang];
  if (!view.problems.length) return field('  ', t.problems, t.noProblem, lang);
  return [`  ${t.problems}${colon(lang).trimEnd()}`, ...view.problems.map(p => `    - ${visible(p.text).replace(/\n/g, '\n      ')}`)];
}

function formatList(views: IssueWatchView[], lang: Lang): string {
  if (!views.length) return TEXT[lang].none;
  return views.map(v => [...header(v, lang), ...summary(v, lang), ...problems(v, lang)].join('\n')).join('\n\n');
}

function formatShow(view: IssueWatchView, lang: Lang): string {
  const t = TEXT[lang], l = t.labels, w = view.watch;
  const title = (s: string) => `  ${s}${colon(lang).trimEnd()}`;
  const set = (label: string, value: string) => field('    ', label, value, lang);
  const last = issuesOf(view).slice(-10).reverse();
  const status = (s: IssueStatus | undefined) => (s ? t.statuses[s] : '?');
  const pad = Math.max(1, ...Object.values(t.statuses).map(s => s.length));
  return [
    ...header(view, lang),
    title(t.settings),
    ...set(l.seat, oneLine(w.seat)),
    ...set(l.authors, w.authors ? t.authors[w.authors] : '?'),
    ...set(l.checkout, w.checkout ? oneLine(w.checkout) : t.fromProject),
    ...set(l.features, w.featureLabels.map(oneLine).join(', ') || t.nothing),
    ...set(l.grace, `${w.graceMinutes} min`),
    ...set(l.perPass, String(w.perPass)),
    ...set(l.stale, `${w.staleHours} h`),
    ...set(l.wake, w.wake ? t.wake[w.wake] : '?'),
    ...set(l.baseline, view.baseline === undefined ? '?' : `#${view.baseline}`),
    title(t.instructions),
    ...view.instructions.flatMap(f => [
      `    ${oneLine(f.file)} (${f.own ? t.own : t.byDefault})`,
      ...(f.error ? field('      ', t.error, oneLine(f.error), lang) : [])
    ]),
    ...summary(view, lang),
    title(t.lastIssues),
    ...(last.length
      ? last.map(i => fit(`    ${`#${i.n}`.padEnd(6)} ${status(i.status).padEnd(pad)}  ${moment(i.at, lang)}  ${oneLine(i.title ?? '?')}`))
      : [`    ${t.nothing}`]),
    ...problems(view, lang)
  ].join('\n');
}

/** What an import would take, or took: what the owner compares with the bot's own state. */
function formatImport(view: IssueWatchView, lang: Lang): string[] {
  const t = TEXT[lang], skipped = issuesOf(view).filter(i => i.status === 'skipped').map(i => i.n);
  return [
    ...field('  ', t.labels.baseline, view.baseline === undefined ? '?' : `#${view.baseline}`, lang),
    ...summary(view, lang),
    ...field('  ', t.skipped, numbers(skipped) || t.nothing, lang)
  ];
}

/** The daemon's view as it is: a stranger's hidden characters are written as JSON escapes, which read back the same. */
const json = (value: unknown): string => JSON.stringify(value).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu,
  c => Array.from({ length: c.length }, (_, i) => `\\u${c.charCodeAt(i).toString(16).padStart(4, '0')}`).join(''));

// ── Running ──

/** What reads answers at once, GitHub included; what changes waits for the running pass. */
const QUICK_MS = 30_000, CHANGE_MS = 5 * 60_000, SLOW_MS = 3000;

/** Thrown by `confirm` when there is nobody to ask. */
export class NoTerminal extends Error {}

/** The variable that says the command runs in a Ledge session or an OpenRig seat, as the daemon is told it. */
const callerIn = (env: NodeJS.ProcessEnv): string | undefined =>
  (env.OPENRIG_SESSION_NAME || env[CODEX_HOOK_VAR] || env.LEDGE_SESSION || undefined)?.slice(0, 100);

export interface IssuesOptions {
  env: NodeJS.ProcessEnv; ms: number; lang: Lang; confirm: (q: string) => Promise<boolean>; readFile: (p: string) => Promise<string>;
  changeMs?: number; slowMs?: number; warn?: (line: string) => void;
}

/** `ledge issues …` over a connected client. */
export async function issuesOnClient(client: Client, args: string[], o: IssuesOptions): Promise<{ line: string; code: number }> {
  const t = TEXT[o.lang];
  const parsed = issuesArgs(args);
  if (!parsed) return { line: t.usage, code: 1 };
  const by = callerIn(o.env);
  if (by && !(parsed.op === 'list' || parsed.op === 'show' || parsed.op === 'preview')) return failed(t.owner(parsed.op));

  let imported: unknown;
  if (parsed.op === 'import-bot') {
    let content: string;
    try { content = await o.readFile(parsed.file); }
    catch (e) { return failed(t.noFile(parsed.file, (e as NodeJS.ErrnoException).code ?? '?')); }
    try { imported = JSON.parse(content); } catch { return failed(t.notJson(parsed.file)); }
    // The daemon drops a longer message without an answer, so the file is measured as the message will carry it.
    const bytes = Buffer.byteLength(JSON.stringify({ type: 'issues.cmd', rid: randomUUID(), op: 'import', repo: parsed.repo, imported, dryRun: true }));
    if (bytes > MAX_FRAME) return failed(t.tooBig(parsed.file, mebibytes(bytes, o.lang), mebibytes(MAX_FRAME, o.lang)));
  }

  /** One command and its answer. `changes`: it waits for the running pass, and says so when that takes a while. */
  async function ask(cmd: Omit<IssuesCmd, 'type' | 'rid' | 'by'>, changes: boolean): Promise<IssuesResult> {
    const rid = randomUUID(), ms = changes ? o.changeMs ?? CHANGE_MS : o.ms, deadline = Date.now() + ms;
    client.send({ type: 'issues.cmd', rid, ...cmd, ...(by ? { by } : {}) });
    const slow = changes ? setTimeout(() => (o.warn ?? console.error)(t.waiting), o.slowMs ?? SLOW_MS) : undefined;
    try {
      for (;;) {
        const r = await client.next('issues.result', Math.max(0, deadline - Date.now()));
        if (r.rid === rid) return r;
      }
    } finally { clearTimeout(slow); }
  }
  const failure = (r: IssuesResult) => (r.code ? failed(t.refused(visible(r.reason ?? r.code))) : undefined);
  // What the daemon adds to a success: the seat it could not check, the question that no longer counts.
  const note = (r: IssuesResult): string[] => (r.reason ? [wrap(visible(r.reason))] : []);
  const done = (r: IssuesResult, ...lines: string[]) => ({ line: [...lines.map(wrap), ...note(r)].join('\n'), code: 0 });

  let changing = false;
  try {
    const snapshot = await client.next('snapshot', o.ms);
    if (snapshot.daemon?.issues !== true) return failed(snapshot.daemon?.platform === 'win32' ? t.windows : t.update);

    switch (parsed.op) {
      case 'list': case 'show': {
        const r = await ask({ op: 'list', ...(parsed.op === 'show' ? { repo: parsed.repo } : {}) }, false);
        const refused = failure(r);
        if (refused) return refused;
        const views = r.views ?? [];
        if (parsed.op === 'list') return { line: parsed.json ? json(views) : formatList(views, o.lang), code: 0 };
        return { line: parsed.json ? json(views[0]) : formatShow(views[0]!, o.lang), code: 0 };
      }
      case 'preview': {
        const r = await ask({ op: 'preview', repo: parsed.repo, number: parsed.number }, false);
        // The brief is printed as the seat would receive it, not wrapped.
        return failure(r) ?? { line: [visible(r.brief?.title ?? ''), '', visible(r.brief?.text ?? ''), ...note(r)].join('\n'), code: 0 };
      }
      case 'give': {
        const { repo, number } = parsed;
        if (!parsed.yes) {
          const r = await ask({ op: 'give', repo, number }, false);
          const refused = failure(r);
          if (refused) return refused;
          const title = row([], [{ text: oneLine(r.brief?.title ?? '') }], null, WIDTH, { indent: 2 }).map(text);
          const shown = [...title, visible(r.related ?? '')].join('\n');
          let yes: boolean;
          // Wrapping trims the line's end, and the answer is typed one space after the question.
          try { yes = await o.confirm(`${shown}\n${wrap(t.ask(oneLine(repo), number).trimEnd())} `); }
          catch (e) {
            if (!(e instanceof NoTerminal)) throw e;
            return { line: `${shown}\n${wrap(t.needYes)}`, code: 1 };
          }
          if (!yes) return { line: t.notGiven, code: 1 };
        }
        changing = true;
        const r = await ask({ op: 'give', repo, number, confirm: true }, true);
        const refused = failure(r);
        if (refused) return refused;
        const view = r.views?.[0], qitem = view?.issues[number]?.qitem;
        const head = t.given(oneLine(view?.watch.origin ?? repo), number, oneLine(view?.watch.seat ?? '?'));
        return done(r, qitem ? `${head}${colon(o.lang)}${t.line(oneLine(qitem))}` : head);
      }
      case 'import-bot': {
        changing = !parsed.dryRun;
        const r = await ask({ op: 'import', repo: parsed.repo, imported, ...(parsed.dryRun ? { dryRun: true as const } : {}) }, true);
        const refused = failure(r);
        if (refused) return refused;
        const view = r.views?.[0], repo = oneLine(view?.watch.origin ?? parsed.repo);
        return done(r, parsed.dryRun ? t.dryRun(repo) : t.imported(repo), ...(view ? formatImport(view, o.lang) : []));
      }
      default: {
        changing = true;
        const r = await ask({ op: parsed.op, repo: parsed.repo, ...('watch' in parsed ? { watch: parsed.watch } : {}) }, true);
        const refused = failure(r);
        if (refused) return refused;
        const view = r.views?.[0], repo = oneLine(view?.watch.origin ?? parsed.repo);
        switch (parsed.op) {
          case 'add': return done(r, t.added(repo, oneLine(view?.watch.seat ?? parsed.watch.seat!)),
            ...(view?.watch.state === 'paused' ? [t.addedPaused(repo)] : []), t.oneMachine);
          case 'edit': return done(r, t.edited(repo));
          case 'pause': return done(r, t.paused(repo));
          case 'resume': return done(r, t.resumed(repo));
          case 'rm': return done(r, t.removed(repo));
        }
      }
    }
  } catch (e) {
    // Only the client's own timeout means that no answer came.
    const why = redact(visible((e as Error).message));
    if (!why.startsWith('timeout waiting for ')) return failed(t.failed(why));
    return failed(changing ? t.maybeApplied : t.noAnswer(why));
  }
}

/** Asks on the terminal; anything but a yes, Ctrl-C and an end of input included, is a no. */
export async function confirmOnTerminal(q: string, input: NodeJS.ReadStream = process.stdin, output: NodeJS.WriteStream = process.stdout): Promise<boolean> {
  if (!input.isTTY || !output.isTTY) throw new NoTerminal();
  const rl = createInterface({ input, output });
  // Some Node versions leave the question unsettled when the interface closes: the close itself answers no.
  const closed = new Promise<string>(res => rl.once('close', () => res('')));
  try { return /^(o|oui|y|yes)$/i.test((await Promise.race([rl.question(q), closed])).trim()); }
  catch { return false; }
  finally { rl.close(); }
}

/** `ledge issues …`. */
export async function runIssues(args: string[]): Promise<{ line: string; code: number }> {
  const lang = langOf(process.env);
  if (!issuesArgs(args)) return { line: TEXT[lang].usage, code: args.length && !args.every(a => a === '--help' || a === '-h') ? 1 : 0 };
  let client;
  try { client = await connect({ timeoutMs: 1500 }); }
  catch { return failed(daemonDown(TEXT[lang].noDaemon)); }
  try {
    return await issuesOnClient(client, args, {
      env: process.env, ms: QUICK_MS, lang, confirm: confirmOnTerminal, readFile: p => readFile(p, 'utf8')
    });
  } finally { await client.close(); }
}
