import type { PrPerson, PrText, PrVerdict } from '@ledge/protocol';
import { classify, errorText, type ForgeRepo, type ForgeRunResult } from './run.js';
import { ForgeError } from './types.js';

/** What a review needs of a forge (spec 2026-12-31-mr-pr, §6): the request read just before it goes, the calls that carry it, and its reviewers. */

/** Something the account wrote on the request, to recognise a text whose sending was never answered. */
export interface OwnText { id: string; kind: 'reply' | 'line' | 'general'; threadId?: string; path?: string; line?: number; body: string; at: string;
  /** Several texts may be in it: a GitHub review holds all its general ones. */ shared?: true }
export interface ReviewView {
  url: string; headSha: string;
  /** Neither merged nor closed. */ open: boolean;
  /** What the forge offers this account here. */ verdicts: PrVerdict[];
  /** The verdict of the account that stands on this head: never given twice. */ given?: PrVerdict;
  /** Why no review can go now, when the forge would mix it with something else. */ blocked?: string;
  own: OwnText[];
}
/** One call to the forge: it takes all its texts or none. `verdict`: it also gives the verdict. */
export interface ReviewStep { texts: string[]; verdict?: true; /** Resolves with the forge's id of each text. */ run(): Promise<Record<string, string>> }
/** A request to open: from a branch already pushed, in the same repository. */
export interface NewRequest { branch: string; target: string; title: string; body: string }
/** A branch name git takes, that no command nor path reads otherwise. */
export const BRANCH = /^(?![-/.])(?!.*(?:\.\.|\/\/|@\{|\.lock$|[/.]$))[^\s\x00-\x20\x7f~^:?*[\\]{1,255}$/;
export interface ForgeReviewer<V extends ReviewView = ReviewView> {
  view(repo: ForgeRepo, number: number): Promise<V>;
  /** The last commit, read alone: asked again before each call after the first. */
  head(repo: ForgeRepo, number: number): Promise<string>;
  /** The calls to make, in their order. Throws ForgeRefusal before anything goes when the forge would refuse the whole. */
  steps(repo: ForgeRepo, number: number, view: V, texts: readonly PrText[], verdict: PrVerdict): ReviewStep[];
  /** Opens a request and gives its web address; the open one of that branch when there is already one, so that asking again is safe. */
  open(repo: ForgeRepo, request: NewRequest): Promise<string>;
  people(repo: ForgeRepo, number: number, query?: string): Promise<PrPerson[]>;
  /** Adds reviewers to those asked, then leaves the message, unless the account left the same one a moment ago. */
  ask(repo: ForgeRepo, number: number, add: readonly string[], message: string | undefined, now: number): Promise<{ command: string }>;
}

/** The forge gave no answer to a write: it may have been done. */
export class ForgeUnsure extends Error {}

/** Never left this machine: the host was not found, or nothing listens there. */
const NOT_LEFT = /could not resolve|no such host|connection refused|error connecting to/i;
/** What a forge says when it does not know itself how far it went. */
const VAGUE = /something went wrong|time[d ]*out|temporar/i;
type GqlErrors = Array<{ message?: string }>;
/** The answer to a write: its JSON (null when empty), a ForgeError when it surely was not done, a ForgeUnsure otherwise. */
export function written<T>(r: ForgeRunResult, cli: string): T | null {
  let j: (T & { data?: Record<string, unknown> | null; errors?: GqlErrors }) | null | undefined;
  try { j = r.stdout.trim() ? JSON.parse(r.stdout) : null; } catch { j = undefined; }
  if (j?.data && Object.values(j.data).some(v => v !== null)) return j;
  if (j?.errors?.length) {
    const text = j.errors.map(e => e.message ?? '').join('; ').slice(0, 400);
    throw VAGUE.test(text) ? new ForgeUnsure(text) : new ForgeError('error', text || `${cli} answered with errors`);
  }
  const s = classify(r);
  if (s === 'ok') { if (j === undefined) throw new ForgeUnsure(`${cli} did not answer JSON`); return j; }
  if (s === 'missing' || s === 'unauthenticated' || NOT_LEFT.test(r.stderr) || (/\(HTTP 4\d\d\)/.test(r.stderr) && !/\(HTTP 408\)/.test(r.stderr))) throw new ForgeError(s, errorText(r, cli));
  throw new ForgeUnsure(errorText(r, cli));
}

/** A body as a forge keeps it, near enough to compare: no carriage return, no space at the end of a line or of the whole, and a line that
 *  starts with `/` the same with the backslash GitLab's was sent with. */
const plain = (s: string): string => s.replace(/\r/g, '').replace(/[ \t]+$/gm, '').replace(/^(\s*)\\\//gm, '$1/').trim();
/** How far a forge's clock may be behind this machine's. */
export const CLOCK_SKEW_MS = 2 * 60_000;
/** Whether the account wrote this, in that file or thread, since that time. A general text may be one of several in a review's words. A
 *  line is not looked at: a forge moves it with the next commits (`onLine` tells the one that did not move). */
export function isOwn(o: OwnText, t: Pick<PrText, 'at' | 'body'>, since: number): boolean {
  if (o.kind !== t.at.kind || Date.parse(o.at) < since - CLOCK_SKEW_MS) return false;
  const [a, b] = [plain(o.body), plain(t.body)];
  if (t.at.kind === 'general') return `\n\n${a}\n\n`.includes(`\n\n${b}\n\n`);
  if (a !== b) return false;
  if (t.at.kind === 'reply') return o.threadId === t.at.threadId;
  return t.at.kind === 'line' && (o.path === t.at.path || o.path === t.at.from);
}
export const onLine = (o: OwnText, t: Pick<PrText, 'at'>): boolean => t.at.kind === 'line' && o.line !== undefined && (o.line === t.at.line || o.line === t.at.otherLine);
/** How long a message is not left again: the time of a second try. */
const MESSAGE_AGAIN_MS = 10 * 60_000;
export const leftAlready = (own: readonly OwnText[], body: string, now: number): boolean => own.some(o => isOwn(o, { at: { kind: 'general' }, body }, now - MESSAGE_AGAIN_MS));

const fold = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
/** Those who already reviewed first, each once, without the author, that the query names. */
export function peopleOf(knows: ReadonlyArray<{ login: string; name?: string | null }>, others: ReadonlyArray<{ login: string; name?: string | null }>, author: string | undefined, query = ''): PrPerson[] {
  const out = new Map<string, PrPerson>(), q = fold(query.trim());
  const add = (known: boolean) => (p: { login: string; name?: string | null }): void => {
    const had = out.get(p.login);
    if (had) { if (had.name === had.login && p.name) had.name = p.name; return; }
    if (p.login !== author) out.set(p.login, { login: p.login, name: p.name || p.login, knows: known });
  };
  knows.forEach(add(true)); others.forEach(add(false));
  return [...out.values()].filter(p => fold(`${p.login} ${p.name}`).includes(q));
}
