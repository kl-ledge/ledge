import { z } from 'zod';
import { classify, errorText, type ForgeRepo, type ForgeRun, type ForgeRunResult } from '../forge/run.js';
import { apiArgs, githubRepo, type Issue } from './reader.js';

/**
 * The work that may already exist for an issue, so nobody starts it twice: pull requests that name it, remote branches, and
 * the local branches and worktrees of the owner's checkout. A source that cannot be read says so instead of passing for
 * « nothing found ».
 */

export interface RelatedPr { number: number; title: string; state: string; branch: string; url: string; author?: string }
export interface Related { prs: RelatedPr[]; remote: string[]; local: string[]; worktrees: string[]; errors: string[] }

/** Whether a branch or folder name points at issue `n`: `issue85`, `kl65-…`, `fix/gh-12`, or a span like `kl-issues-14-22`. */
export function namesIssue(name: string, n: number): boolean {
  for (const m of name.matchAll(/(?:issues?|kl|gh)[-_]?((?:\d+[-_])*\d+)(?!\d)/gi)) {
    const nums = m[1]!.split(/[-_]/).map(Number);
    if (nums.includes(n)) return true;
    if (nums.length === 2 && nums[0]! < n && n < nums[1]!) return true;
  }
  return false;
}

/** Whether a pull request's text refers to issue `n` (« Fixes #85 », « (#85) », « suite de #85 »). */
export const prNamesIssue = (pr: { title?: string; body?: string; headRefName?: string }, n: number): boolean =>
  new RegExp(`#${n}(?!\\d)`).test(`${pr.title ?? ''}\n${pr.body ?? ''}`) || namesIssue(pr.headRefName ?? '', n);

/** The open pull requests the issue's own author opened: they are then reviewed instead of the issue being fixed again. */
export const authorPrs = (r: Related, issue: Issue): RelatedPr[] =>
  r.prs.filter(p => p.state === 'OPEN' && p.author && p.author === issue.author);

/** What `gh` prints of the pull requests (its `--jq`): of a text, only whether it names issue `n`. Whole, a few long ones anyone may
 *  write would pass the bound on a run's output, and hide every pull request. */
export const prsFilter = (n: number): string => `map(.body = (if (.body // "" | test("#${n}(?:[^0-9]|$)")) then "#${n}" else "" end))`;

const PrsSchema = z.array(z.object({
  number: z.number().int().positive(), title: z.string(), state: z.string(), headRefName: z.string(), url: z.string(),
  body: z.string().nullable(), author: z.object({ login: z.string().optional() }).nullable()
}));

interface Source<T> { found: T[]; error?: string }
const failed = (name: string, why: string): Source<never> => ({ found: [], error: `${name} : ${why}` });

/** What a run found, or the error that names its source. */
function source<T>(name: string, cli: string, r: ForgeRunResult, parse: (stdout: string) => T[] | null): Source<T> {
  if (classify(r) !== 'ok') return failed(name, errorText(r, cli).slice(0, 200));
  const found = parse(r.stdout);
  return found ? { found } : failed(name, `réponse inattendue de ${cli}`);
}

const naming = (n: number) => (stdout: string): string[] => stdout.split('\n').filter(b => b && namesIssue(b, n));

function pulls(stdout: string, n: number): RelatedPr[] | null {
  let raw: unknown;
  try { raw = JSON.parse(stdout); } catch { return null; }
  const read = PrsSchema.safeParse(raw);
  if (!read.success) return null;
  return read.data.filter(p => prNamesIssue({ ...p, body: p.body ?? '' }, n)).map(p => ({
    number: p.number, title: p.title, state: p.state, branch: p.headRefName, url: p.url,
    ...(p.author?.login ? { author: p.author.login } : {})
  }));
}

function worktreesOf(stdout: string, n: number): string[] {
  return stdout.split('\n\n').flatMap(block => {
    const path = /^worktree (.+)$/m.exec(block)?.[1], branch = /^branch refs\/heads\/(.+)$/m.exec(block)?.[1];
    if (!path || !(namesIssue(path.split('/').pop()!, n) || (branch && namesIssue(branch, n)))) return [];
    return [`${path}${branch ? ` [${branch}]` : ''}`];
  });
}

async function onGithub<T>(name: string, repo: ForgeRepo | null, read: (repo: ForgeRepo) => Promise<Source<T>>): Promise<Source<T>> {
  return repo ? read(repo) : failed(name, 'dépôt GitHub non reconnu');
}

export async function findRelated(run: ForgeRun, o: { origin: string; checkout?: string }, n: number): Promise<Related> {
  const repo = githubRepo(o.origin), { checkout } = o;
  const git = async (name: string, args: string[], parse: (stdout: string) => string[]): Promise<Source<string>> =>
    checkout ? source(name, 'git', await run('git', ['-C', checkout, ...args]), parse) : { found: [] };
  const [prs, remote, local, worktrees] = await Promise.all([
    onGithub('PR', repo, async r => source('PR', 'gh', await run('gh', ['pr', 'list', '-R', r.repo, '--state', 'all', '--limit', '30',
      '--search', `${n} in:title,body`, '--json', 'number,title,state,headRefName,url,body,author', '--jq', prsFilter(n)]), s => pulls(s, n))),
    onGithub('branches GitHub', repo, async r => source('branches GitHub', 'gh',
      await run('gh', apiArgs(r, ['--paginate', `repos/${r.path}/branches?per_page=100`, '--jq', '.[].name'])), naming(n))),
    git('branches locales', ['for-each-ref', '--format=%(refname:short)', 'refs/heads'], naming(n)),
    git('worktrees', ['worktree', 'list', '--porcelain'], s => worktreesOf(s, n))
  ]);
  const errors = [prs, remote, local, worktrees].flatMap(s => (s.error ? [s.error] : []));
  return {
    prs: prs.found, remote: remote.found, local: local.found, worktrees: worktrees.found,
    errors: checkout ? errors : [...errors, 'checkout inconnu']
  };
}
