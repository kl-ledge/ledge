import { z } from 'zod';
import { classify, errorText, forgeOf, type ForgeRepo, type ForgeRun } from '../forge/run.js';

/**
 * GitHub issues through `gh api`. Everything in the answer is a stranger's: its shape is checked, and one odd issue fails
 * the whole read, since leaving it out would pass it for one that does not exist.
 */

export interface Issue {
  number: number; title: string; body: string; url: string; author: string; association: string;
  createdAt: string; labels: string[]; closed: boolean;
  /** `body` holds only the start of a longer text. */ cut?: true;
}
export type Read<T> = { ok: true; value: T } | { ok: false; kind: 'missing' | 'unauthenticated' | 'error'; error: string };

const PER_PAGE = 50;
/** Past this many full pages the list is reported truncated, so a long absence loses nothing silently. */
const MAX_PAGES = 5;

/** How much of a text is read, in characters: a little more than a brief shows. */
const BODY_READ = 8200;
/** What `gh` prints of an entry (its `--jq`): only the fields used, a text cut. Whole, a page of long texts anyone may write would
 *  pass the bound on a run's output, and no issue would be read any more. */
export const ISSUE_FILTER = 'if has("pull_request") then {number, pull_request: {}} else {number, title, html_url, author_association, created_at, state, ' +
  `body: (.body | if type == "string" then .[:${BODY_READ}] else . end), cut: (.body | type == "string" and length > ${BODY_READ}), ` +
  'user: (.user | if . then {login} else null end), labels: [.labels[] | if type == "object" then {name} else . end]} end';
export const ISSUES_FILTER = `[.[] | ${ISSUE_FILTER}]`;

/** `body` is null for an issue without text, `user` for a deleted account. */
const IssueSchema = z.object({
  number: z.number().int().positive(), title: z.string(), body: z.string().nullish(), cut: z.boolean().optional(), html_url: z.string(),
  user: z.object({ login: z.string() }).nullable(), author_association: z.string(),
  created_at: z.string().refine(s => Number.isFinite(Date.parse(s))), state: z.enum(['open', 'closed']),
  labels: z.array(z.union([z.string(), z.object({ name: z.string() })]))
}).transform((i): Issue => ({
  number: i.number, title: i.title, body: i.body ?? '', url: i.html_url, author: i.user?.login ?? '', association: i.author_association,
  createdAt: i.created_at, labels: i.labels.map(l => (typeof l === 'string' ? l : l.name)), closed: i.state === 'closed',
  ...(i.cut ? { cut: true } : {})
}));
/** GitHub lists pull requests among the issues, told apart by this field. */
const EntrySchema = z.record(z.string(), z.unknown());
const isPull = (e: Record<string, unknown>): boolean => e.pull_request !== undefined;

/** The GitHub repository of a watch's origin, or null. */
export function githubRepo(origin: string): ForgeRepo | null {
  const repo = forgeOf(`https://${origin}`);
  return repo?.cli === 'gh' ? repo : null;
}

/** `gh api` on the repository's host, which only GitHub Enterprise has to name. */
export function apiArgs(repo: ForgeRepo, args: string[]): string[] {
  return repo.host === 'github.com' ? ['api', ...args] : ['api', '--hostname', repo.host, ...args];
}

const odd = { ok: false, kind: 'error', error: 'réponse inattendue de gh' } as const;

/** One `gh api` call on the repository, its JSON reduced by `filter` and checked against `schema`. */
async function get<T>(run: ForgeRun, origin: string, filter: string, path: (repo: ForgeRepo) => string, schema: z.ZodType<T, z.ZodTypeDef, unknown>): Promise<Read<T>> {
  const repo = githubRepo(origin);
  if (!repo) return { ok: false, kind: 'error', error: 'dépôt GitHub non reconnu' };
  const r = await run('gh', apiArgs(repo, ['--jq', filter, path(repo)]));
  const kind = classify(r);
  if (kind !== 'ok') return { ok: false, kind, error: errorText(r, 'gh') };
  let raw: unknown;
  try { raw = JSON.parse(r.stdout); } catch { return odd; }
  const read = schema.safeParse(raw);
  return read.success ? { ok: true, value: read.data } : odd;
}

/** A page keeps the number of every entry: pull requests share the issues' numbering, so they too say how far back it goes. */
const PageSchema = z.array(z.object({ number: z.number().int().positive() }).passthrough()).transform((entries, ctx) => {
  const issues = z.array(IssueSchema).safeParse(entries.filter(e => !isPull(e)));
  if (issues.success) return { issues: issues.data, numbers: entries.map(e => e.number), full: entries.length >= PER_PAGE };
  ctx.addIssue({ code: z.ZodIssueCode.custom });
  return z.NEVER;
});

/** The newest issues, page after page until a number satisfies `reached` or the list ends. */
export async function readIssues(run: ForgeRun, origin: string, reached: (n: number) => boolean): Promise<Read<{ issues: Issue[]; truncated: boolean }>> {
  // Keyed by number: an issue opened between two pages shifts one already read onto the next.
  const found = new Map<number, Issue>();
  for (let page = 1; page <= MAX_PAGES; page++) {
    const r = await get(run, origin, ISSUES_FILTER, repo => `repos/${repo.path}/issues?state=all&sort=created&direction=desc&per_page=${PER_PAGE}&page=${page}`, PageSchema);
    if (!r.ok) return r;
    for (const i of r.value.issues) found.set(i.number, i);
    if (!r.value.full || r.value.numbers.some(n => reached(n))) return { ok: true, value: { issues: [...found.values()], truncated: false } };
  }
  return { ok: true, value: { issues: [...found.values()], truncated: true } };
}

/** One issue by its number; a pull request's number is refused. */
export async function readIssue(run: ForgeRun, origin: string, n: number): Promise<Read<Issue>> {
  const r = await get(run, origin, ISSUE_FILTER, repo => `repos/${repo.path}/issues/${n}`, EntrySchema);
  if (!r.ok) return r;
  if (isPull(r.value)) return { ok: false, kind: 'error', error: `#${n} est une pull request, pas une issue` };
  const read = IssueSchema.safeParse(r.value);
  if (!read.success) return odd;
  // `gh` follows a transferred issue to its new repository, where it has another number.
  if (read.data.number !== n) return { ok: false, kind: 'error', error: `GitHub a répondu #${read.data.number} pour #${n}` };
  return { ok: true, value: read.data };
}
