import type { PrText, PrVerdict } from '@ledge/protocol';
import { ForgeUnsure, leftAlready, peopleOf, written, type ForgeReviewer, type OwnText, type ReviewStep, type ReviewView } from './review.js';
import type { ForgeRepo, ForgeRun } from './run.js';
import { ForgeError, ForgeRefusal, iso, notFound, ok, okJson, THREAD_ID } from './types.js';

/**
 * A review on GitLab: one call per text, then the verdict (GitLab's REST documentation and source, read 2026-12-31). An approval names the
 * head (`sha`), and GitLab refuses it when it has moved. A request for changes is the reviewer's own state, which only the publication of
 * drafts sets: it would publish those left on GitLab too, so it is offered only when there are none. Bodies go on standard input.
 */

interface User { id?: number; username?: string; name?: string | null }
interface Mr { web_url: string; state: string; sha: string; author?: User; reviewers?: User[]; diff_refs?: { base_sha?: string; head_sha?: string; start_sha?: string } | null }
interface Note { id: number; body: string; author?: User; created_at: string; system?: boolean; position?: { new_path?: string; old_path?: string; new_line?: number | null; old_line?: number | null } | null }
interface Discussion { id: string; notes: Note[] }
export interface GitlabApprovalRight { user_can_approve?: boolean; user_has_approved?: boolean }
export interface GitlabView extends ReviewView { refs: Mr['diff_refs'] }

/**
 * GitLab runs a line that starts with a command (`/merge`, `/approve`), and takes it out of the text. What the owner publishes is only
 * text: a backslash keeps such a line as it reads. Even in what looks like a block of code, where it shows: whether GitLab reads one there
 * depends on the whole Markdown (a comment, an unclosed fence), and a mistake would merge.
 */
export const asText = (body: string): string => body.replace(/^(\s*)\/(?=[a-z_]+(?:\s|$))/gim, '$1\\/');

/** What GitLab offers the account. `drafts`: whether it left some on this request, asked only when it matters. */
export async function gitlabVerdicts(open: boolean, right: GitlabApprovalRight, reviewer: boolean, drafts: () => Promise<boolean>): Promise<PrVerdict[] | undefined> {
  if (!open) return undefined;
  const may = right.user_can_approve === true;
  const changes = (may || right.user_has_approved === true) && reviewer && !(await drafts().catch(() => true));
  return ['comment', ...(changes ? ['changes' as const] : []), ...(may ? ['approve' as const] : [])];
}

export function gitlabReview(run: ForgeRun): ForgeReviewer<GitlabView> {
  const project = (repo: ForgeRepo): string => `projects/${encodeURIComponent(repo.path)}`;
  const mrPath = (repo: ForgeRepo, n: number): string => `${project(repo)}/merge_requests/${Math.trunc(n)}`;
  const get = async <T>(repo: ForgeRepo, path: string): Promise<T> => okJson<T>(await run('glab', ['api', '--hostname', repo.host, path]), 'glab');
  const send = async <T>(repo: ForgeRepo, method: 'POST' | 'PUT', path: string, body: Record<string, unknown>): Promise<T | null> =>
    written<T>(await run('glab', ['api', '--hostname', repo.host, '--method', method, path, '-H', 'Content-Type: application/json', '--input', '-'], { input: JSON.stringify(body) }), 'glab');
  const hasDrafts = async (repo: ForgeRepo, n: number): Promise<boolean> => (await get<unknown[]>(repo, `${mrPath(repo, n)}/draft_notes`)).length > 0;
  const stateOf = async (repo: ForgeRepo, n: number, me: string): Promise<string | undefined> =>
    (await get<Array<{ user?: User; state?: string }>>(repo, `${mrPath(repo, n)}/reviewers`)).find(r => r.user?.username === me)?.state;
  /** Every discussion, to the last: a text just written comes at the end, and one missed would be sent twice. */
  async function discussions(repo: ForgeRepo, n: number): Promise<Discussion[]> {
    const out: Discussion[] = [];
    for (let page = 1; ; page++) {
      if (page > 50) throw new ForgeError('error', 'the request has too many threads to be read whole');
      const batch = await get<Discussion[]>(repo, `${mrPath(repo, n)}/discussions?per_page=100&page=${page}`);
      out.push(...batch);
      if (batch.length < 100) return out;
    }
  }
  const me = async (repo: ForgeRepo): Promise<string> => {
    const name = (await get<User>(repo, 'user')).username;
    if (!name) throw new ForgeError('unauthenticated', `glab is not signed in to ${repo.host}`);
    return name;
  };
  const ownOf = (all: readonly Discussion[], name: string): OwnText[] => all.flatMap(d => d.notes.flatMap((n, i): OwnText[] => {
    if (n.system || n.author?.username !== name) return [];
    const base = { id: String(n.id), body: n.body, at: iso(n.created_at) };
    if (i > 0) return [{ ...base, kind: 'reply', threadId: d.id }];
    return [n.position ? { ...base, kind: 'line', path: n.position.new_path ?? n.position.old_path, line: n.position.new_line ?? n.position.old_line ?? undefined } : { ...base, kind: 'general' }];
  }));

  /** Where a line comment goes: the new line of an added one, the old line of a removed one, both of an unchanged one. */
  function position(v: GitlabView, at: Extract<PrText['at'], { kind: 'line' }>): Record<string, unknown> {
    const r = v.refs;
    if (!r?.base_sha || !r.start_sha || r.head_sha !== v.headSha) throw new ForgeError('error', 'GitLab has not prepared the changes of the last commit yet');
    const [now, before] = at.side === 'new' ? [at.line, at.otherLine] : [at.otherLine, at.line];
    return { position_type: 'text', base_sha: r.base_sha, start_sha: r.start_sha, head_sha: r.head_sha, new_path: at.path, old_path: at.from ?? at.path,
      ...(now ? { new_line: now } : {}), ...(before ? { old_line: before } : {}) };
  }

  return {
    async view(repo, n) {
      const base = mrPath(repo, n);
      const [name, mr, right, all] = await Promise.all([me(repo), get<Mr>(repo, base), get<GitlabApprovalRight>(repo, `${base}/approvals`), discussions(repo, n)]);
      const open = mr.state === 'opened', reviewer = (mr.reviewers ?? []).some(u => u.username === name);
      const asked = reviewer && (await stateOf(repo, n, name).catch(() => undefined)) === 'requested_changes';
      return {
        url: mr.web_url, headSha: mr.sha, open, refs: mr.diff_refs, own: ownOf(all, name), verdicts: (await gitlabVerdicts(open, right, reviewer, () => hasDrafts(repo, n))) ?? [],
        ...(right.user_has_approved ? { given: 'approve' as const } : asked ? { given: 'changes' as const } : {})
      };
    },
    async head(repo, n) { return (await get<Mr>(repo, mrPath(repo, n))).sha; },
    steps(repo, n, v, texts, verdict) {
      const base = mrPath(repo, n);
      const steps: ReviewStep[] = texts.map(t => ({
        texts: [t.id],
        async run() {
          const { at } = t, body = asText(t.body);
          if (at.kind === 'reply' && !THREAD_ID.test(at.threadId)) throw new ForgeRefusal('invalid', 'not a discussion id');
          const r = at.kind === 'line' ? await send<{ notes?: Array<{ id?: number }> }>(repo, 'POST', `${base}/discussions`, { body, position: position(v, at) })
            : await send<{ id?: number }>(repo, 'POST', at.kind === 'reply' ? `${base}/discussions/${at.threadId}/notes` : `${base}/notes`, { body });
          const id = r && 'notes' in r ? r.notes?.[0]?.id : (r as { id?: number } | null)?.id;
          if (id === undefined) throw new ForgeUnsure('GitLab did not say that it took the text');
          return { [t.id]: String(id) };
        }
      }));
      if (verdict === 'comment' || v.given === verdict) return steps;
      return [...steps, {
        texts: [], verdict: true,
        async run() {
          if (verdict === 'approve') {
            const r = await run('glab', ['api', '--hostname', repo.host, '--method', 'POST', `${base}/approve`, '-H', 'Content-Type: application/json', '--input', '-'], { input: JSON.stringify({ sha: v.headSha }) });
            if (/\(HTTP 409\)/.test(r.stderr)) throw new ForgeRefusal('stale', 'the request has new commits since you saw it');
            written(r, 'glab');
            return {};
          }
          // Nothing in this call names the head, and drafts may have been left since: both are read again just before.
          if ((await get<Mr>(repo, base)).sha !== v.headSha) throw new ForgeRefusal('stale', 'the request has new commits since you saw it');
          if (await hasDrafts(repo, n)) throw new ForgeRefusal('not_offered', 'you have pending comments on GitLab: they would be published too');
          await send(repo, 'POST', `${base}/draft_notes/bulk_publish`, { reviewer_state: 'requested_changes' });
          if ((await stateOf(repo, n, await me(repo))) !== 'requested_changes') throw new ForgeError('error', 'GitLab did not record the request for changes');
          return {};
        }
      }];
    },
    async open(repo, { branch, target, title, body }) {
      const had = (await get<Mr[]>(repo, `${project(repo)}/merge_requests?state=opened&source_branch=${encodeURIComponent(branch)}`))[0]?.web_url;
      if (had) return had;
      const ref = await run('glab', ['api', '--hostname', repo.host, `${project(repo)}/repository/branches/${encodeURIComponent(branch)}`]);
      if (notFound(ref)) throw new ForgeError('error', `the branch ${branch} is not on the forge`);
      ok(ref, 'glab');
      // GitLab runs the commands of a description too.
      const url = (await send<Mr>(repo, 'POST', `${project(repo)}/merge_requests`, { source_branch: branch, target_branch: target, title, description: asText(body) }))?.web_url;
      if (!url) throw new ForgeUnsure('GitLab did not say that it opened the request');
      return url;
    },
    async people(repo, n, query) {
      const search = query?.trim() ? `&search=${encodeURIComponent(query.trim())}` : '';
      const [mr, recent, members] = await Promise.all([get<Mr>(repo, mrPath(repo, n)),
        get<Array<{ author?: User; reviewers?: User[] }>>(repo, `${project(repo)}/merge_requests?state=merged&order_by=updated_at&sort=desc&per_page=50`),
        get<User[]>(repo, `${project(repo)}/users?per_page=50${search}`)]);
      const named = (l: readonly User[]) => l.flatMap(u => (u.username ? [{ login: u.username, name: u.name }] : []));
      return peopleOf(recent.flatMap(m => named((m.reviewers ?? []).filter(u => u.username !== m.author?.username))), named(members), mr.author?.username, query);
    },
    async ask(repo, n, add, message, now) {
      const base = mrPath(repo, n);
      const had = (await get<Mr>(repo, base)).reviewers ?? [];
      const wanted = add.filter(a => !had.some(u => u.username === a));
      if (wanted.length) {
        const ids = await Promise.all(wanted.map(async a => {
          const id = (await get<User[]>(repo, `users?username=${encodeURIComponent(a)}`)).find(u => u.username?.toLowerCase() === a.toLowerCase())?.id;
          if (id === undefined) throw new ForgeRefusal('invalid', `${a} is not known on ${repo.host}`);
          return id;
        }));
        // Those asked come first: a GitLab that takes only one reviewer keeps the first of the list.
        const r = await send<Mr>(repo, 'PUT', base, { reviewer_ids: [...had.flatMap(u => (u.id === undefined ? [] : [u.id])), ...ids] });
        const missing = wanted.filter(a => !(r?.reviewers ?? []).some(u => u.username?.toLowerCase() === a.toLowerCase()));
        if (missing.length) throw new ForgeError('error', `GitLab did not add ${missing.join(', ')}: this project may take only one reviewer`);
      }
      if (message) {
        const body = asText(message);
        if (!leftAlready(ownOf(await discussions(repo, n), await me(repo)), body, now)) await send(repo, 'POST', `${base}/notes`, { body });
      }
      return { command: `glab api --hostname ${repo.host} --method PUT ${base} --input -` };
    }
  };
}
