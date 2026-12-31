import { existsSync } from 'node:fs';
import { lstat, mkdir, readdir, readFile, realpath, rename, rm, rmdir } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { classify, errorText, forgeOf, SAFE_PATH, type ForgeRepo, type ForgeRun, type ForgeRunResult } from './run.js';
import { ForgeError } from './types.js';

/**
 * The folder an agent works in for a pull or merge request (docs/superpowers/specs/2026-12-31-mr-pr-design.md, §7): a git worktree of
 * its own, detached at the request's last commit, in `<home>/worktrees/<host>/<repo>/<number>`. It comes from the owner's clone when
 * there is one, else from a clone Ledge makes once in `<home>/repos/<host>/<repo>`. The owner's folder keeps its branch, index, files,
 * settings and references: only objects, and the worktree's own entry, are added to its `.git`. A copy is removed only when all it
 * holds is committed and pushed; in doubt it stays.
 */

/** Why a copy stays: work not committed, not pushed, a rebase or a merge under way, or a folder git does not read as this copy. */
export type KeptWhy = 'uncommitted' | 'unpushed' | 'busy' | 'unreadable';
export type Closed = { removed: true } | { kept: string; why: KeptWhy };
export interface CopyRequest { host: string; repo: string; number: number;
  /** The request's last commit, whole, as the forge gave it. */ headSha: string;
  /** The owner's folder of that repository. One that has no such remote is left alone, and the repository cloned. */ local?: string;
  /** Called when the repository has to be cloned, as it starts. */ onClone?: () => void }
export interface ForgeCopies {
  /** `cloned`: the repository was cloned for this copy. Throws a ForgeError with the (redacted) reason. */
  open(o: CopyRequest): Promise<{ path: string; cloned: boolean }>;
  /** Removes a copy `open` gave, and Ledge's clone with its last copy. Throws for any other path. */
  close(path: string): Promise<Closed>;
}

/** The list of a very large repository's files. */
const FILES_MAX = 256 * 1024 * 1024;
const CLONE_MS = 20 * 60_000, FETCH_MS = 3 * 60_000, CHECKOUT_MS = 5 * 60_000;
const HOST = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i;
const FULL_SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const COPY = /^(\d+)(?:-\d+)?$/;
/** Copies of one request kept side by side, each still holding work. */
const BESIDE_MAX = 20;
/** The commit a copy was made at: a reference of that worktree alone, never one of the repository. */
const BASE = 'refs/worktree/ledge/base';
/** The commits it had when it was used again, all of them on the forge then: one reference each, of that worktree alone. */
const KNOWN = 'refs/worktree/ledge/known/';
/** All of these, for a copy looked at from inside. A copy that never got its base has none, and is judged by the forge alone. */
const FROM_FORGE = '--glob=refs/worktree/ledge/*';
/** No hook of the repository runs, git tidies nothing up by itself, and a copy has its history of moves (`lost`) whatever the owner's settings. */
const QUIET = ['-c', 'core.hooksPath=/dev/null', '-c', 'gc.auto=0', '-c', 'maintenance.auto=false', '-c', 'core.logAllRefUpdates=true'];
/** Fetches objects only: no reference is written, none pruned. */
const FETCH = ['fetch', '--quiet', '--no-tags', '--no-prune', '--no-write-fetch-head', '--refmap=', '--recurse-submodules=no'];
const BUSY: ReadonlyArray<[string, string]> = [['rebase-merge', 'a rebase'], ['rebase-apply', 'a rebase'], ['MERGE_HEAD', 'a merge'], ['CHERRY_PICK_HEAD', 'a cherry-pick'], ['REVERT_HEAD', 'a revert']];

const requestRef = (forge: ForgeRepo, number: number): string => `refs/${forge.cli === 'gh' ? 'pull' : 'merge-requests'}/${number}/head`;

/** `run`: gh, glab and git without a prompt (execForge). */
export function createForgeCopies(home: string, run: ForgeRun): ForgeCopies {
  const repos = join(home, 'repos'), worktrees = join(home, 'worktrees');
  /** One thing at a time in a repository: two copies asked together clone it once. */
  const queues = new Map<string, Promise<unknown>>();
  const alone = <T>(key: string, job: () => Promise<T>): Promise<T> => {
    const mine = (queues.get(key) ?? Promise.resolve()).then(job, job);
    const settled = mine.catch(() => undefined).finally(() => { if (queues.get(key) === settled) queues.delete(key); });
    queues.set(key, settled);
    return mine;
  };
  const git = (cwd: string, args: string[], timeoutMs?: number, maxOutput?: number): Promise<ForgeRunResult> => run('git', [...QUIET, ...args], { cwd, ...(timeoutMs ? { timeoutMs } : {}), ...(maxOutput ? { maxOutput } : {}) });
  const failed = (r: ForgeRunResult, cli: string): ForgeError => {
    const said = r.stderr.split('\n').filter(l => /^(?:fatal|error)\b/i.test(l)).join('\n');
    const s = classify(r);
    return new ForgeError(s === 'ok' ? 'error' : s, errorText(said ? { ...r, stderr: said } : r, cli));
  };
  const must = async (cwd: string, args: string[], timeoutMs?: number): Promise<string> => {
    const r = await git(cwd, args, timeoutMs);
    if (r.code !== 0) throw failed(r, 'git');
    return r.stdout.trim();
  };

  /** The name of the folder's remote that is this repository. */
  async function remoteOf(cwd: string, forge: ForgeRepo): Promise<string | undefined> {
    const r = await git(cwd, ['config', '--null', '--get-regexp', '^remote\\..*\\.url$']);
    if (r.code !== 0) return undefined;
    for (const entry of r.stdout.split('\0')) {
      const at = entry.indexOf('\n');
      const found = at < 0 ? null : forgeOf(entry.slice(at + 1));
      if (found && found.host === forge.host && found.path.toLowerCase() === forge.path.toLowerCase()) return entry.slice('remote.'.length, at - '.url'.length);
    }
    return undefined;
  }
  const holds = async (cwd: string, sha: string): Promise<boolean> => (await git(cwd, ['cat-file', '-e', `${sha}^{commit}`])).code === 0;

  /** Makes sure the commit is in the repository: from the request's own reference first, which a fork's request has too. */
  async function bring(cwd: string, forge: ForgeRepo, number: number, sha: string): Promise<void> {
    if (await holds(cwd, sha)) return;
    const remote = await remoteOf(cwd, forge);
    if (!remote) throw new ForgeError('error', `no remote of this folder is ${forge.host}/${forge.path}`);
    let last: ForgeRunResult | null = null;
    for (const ref of [requestRef(forge, number), sha]) {
      last = await git(cwd, [...FETCH, remote, ref], FETCH_MS);
      if (last.code === 0 && await holds(cwd, sha)) return;
    }
    const why = last && last.code !== 0 ? `: ${failed(last, 'git').message}` : '';
    throw new ForgeError('error', `commit ${sha.slice(0, 8)} could not be fetched${why}`);
  }

  /** Ledge's own clone. Made aside and put in place whole, so that a clone cut short is never taken for one. */
  async function clone(forge: ForgeRepo, key: string, onClone?: () => void): Promise<{ path: string; cloned: boolean }> {
    const path = join(repos, key), partial = join(repos, '.partial', key);
    if (existsSync(path)) return { path, cloned: false };
    onClone?.();
    await rm(partial, { recursive: true, force: true });
    await mkdir(dirname(partial), { recursive: true, mode: 0o700 });
    try {
      // The clone keeps asking gh or glab for the account's access, for its own fetches and the agent's pushes; no token is written.
      const helper = `credential.https://${forge.host}.helper=`;
      const r = await run(forge.cli, ['repo', 'clone', forge.repo, partial, '--', '--quiet', '--no-checkout', '-c', helper, '-c', `${helper}!${forge.cli} auth git-credential`], { timeoutMs: CLONE_MS });
      if (r.code !== 0) throw failed(r, forge.cli);
      if (!await remoteOf(partial, forge)) throw new ForgeError('error', `the clone is not ${forge.host}/${forge.path}`);
      await mkdir(dirname(path), { recursive: true, mode: 0o700 });
      await rename(partial, path);
    } finally {
      await rm(partial, { recursive: true, force: true });
      await tidy(dirname(partial), repos);
    }
    return { path, cloned: true };
  }

  /** Removes the empty folders from `from` up to `root`, `root` left. */
  async function tidy(from: string, root: string): Promise<void> {
    for (let d = from; d !== root && d.startsWith(root + sep); d = dirname(d)) if (!await rmdir(d).then(() => true, () => false)) return;
  }

  type Kept = Extract<Closed, { kept: string }>;
  const kept = (why: KeptWhy, text: string): Kept => ({ kept: text, why });
  /** The commits of `revs` that are nowhere on the forge, as far as this machine knows; null when git cannot tell. */
  async function unpushed(path: string, revs: string[], known: string[]): Promise<boolean | null> {
    const r = await git(path, ['rev-list', '--max-count=1', ...revs, '--not', '--remotes', ...known, '--']);
    return r.code === 0 ? r.stdout.trim() !== '' : null;
  }
  /** The same, the forge asked when it looks so: a branch merged and deleted leaves its commits in the request's own reference.
   *  `known`: commits known to come from the forge. */
  async function lost(path: string, forge: ForgeRepo, number: number, revs: string[], known: string[]): Promise<boolean | null> {
    const first = await unpushed(path, revs, known);
    if (!first) return first;
    const remote = await remoteOf(path, forge);
    if (!remote) return true;
    const ref = requestRef(forge, number);
    const r = await git(path, ['ls-remote', '--quiet', remote, ref], FETCH_MS);
    const sha = r.code === 0 ? r.stdout.split(/\s/)[0] ?? '' : '';
    if (!FULL_SHA.test(sha)) return true;
    if (!await holds(path, sha)) await git(path, [...FETCH, remote, ref], FETCH_MS);
    return await holds(path, sha) ? unpushed(path, revs, [...known, sha]) : true;
  }
  /**
   * The commits made on no branch, then left for another one with a checkout: nothing but the copy's history of moves holds them. A
   * reset, an amend or a rebase replaces its commits on purpose, and they are not counted. Nor is a commit left for a branch without a
   * past (`checkout --orphan`) before that branch has a commit: git writes nothing then. Null when that history is not there.
   * `head`: the copy's, from the repository when its folder is gone.
   */
  async function leftBehind(path: string, head = 'HEAD'): Promise<string[] | null> {
    const r = await git(path, ['log', '--walk-reflogs', '--format=%H %gs', head, '--']);
    const moves = r.stdout.split('\n').filter(Boolean);
    if (r.code !== 0 || !moves.length) return null;
    const left = moves.flatMap((l, i) => {
      const m = /^(\S+) (?:checkout: moving from ([0-9a-f]{40,64}) to |commit \(initial\))/.exec(l), from = m && (m[2] ?? moves[i + 1]?.split(' ')[0]);
      return from && m[1] !== from ? [from] : [];
    });
    return [...new Set(left)];
  }
  /** The commits git still knows of the copies whose folders were deleted by hand; null when it cannot tell. */
  async function ofDeleted(mine: string): Promise<string[] | null> {
    const all: string[] = [];
    for (const id of await readdir(join(mine, '.git/worktrees')).catch(() => [])) {
      const at = (await readFile(join(mine, '.git/worktrees', id, 'gitdir'), 'utf8').catch(() => '')).trim();
      if (at && existsSync(dirname(at))) continue;
      const head = await git(mine, ['rev-parse', '--quiet', '--verify', `worktrees/${id}/HEAD`]), left = await leftBehind(mine, `worktrees/${id}/HEAD`);
      if (head.code !== 0 || !left) return null;
      all.push(head.stdout.trim(), ...left);
    }
    return all;
  }
  /** What Ledge's own clone holds besides its copies, that is not on the forge, or null: it goes with the last of them. */
  async function heldByClone(mine: string, forge: ForgeRepo, number: number): Promise<Kept | null> {
    if ((await git(mine, ['rev-parse', '--quiet', '--verify', 'refs/stash'])).code === 0) return kept('uncommitted', 'its repository holds a stash');
    const refs = async (under: string) => (await must(mine, ['for-each-ref', '--format=%(objectname) %(refname)', under])).split('\n').filter(Boolean);
    const own = await refs('refs/heads');
    if (await unpushed(mine, ['--tags'], []) !== false) {
      // A tag the forge has too may be on no branch: only the others count.
      const remote = await remoteOf(mine, forge), there = remote ? await git(mine, ['ls-remote', '--quiet', '--tags', remote], FETCH_MS) : null;
      const theirs = new Set(there?.code === 0 ? there.stdout.split('\n').map(l => l.replace('\t', ' ')) : []);
      own.push(...(await refs('refs/tags')).filter(l => !theirs.has(l)));
    }
    for (const l of own) {
      const ref = l.slice(l.indexOf(' ') + 1), [, tag, name] = /^refs\/(?:heads|(tags))\/(.*)$/.exec(ref) ?? [];
      if (await lost(mine, forge, number, [ref], []) !== false) return kept('unpushed', `the ${tag ? 'tag' : 'branch'} ${name} holds commits that are not pushed`);
    }
    return (await readdir(mine)).some(f => f !== '.git') ? kept('uncommitted', `other files are in ${mine}`) : null;
  }

  /** What a copy holds that is not on the forge, or null. Whatever cannot be read counts as held. */
  async function held(path: string, forge: ForgeRepo, number: number): Promise<Kept | null> {
    const where = await git(path, ['rev-parse', '--path-format=absolute', '--show-toplevel', '--git-dir']);
    const [top = '', gitDir = ''] = where.stdout.split('\n');
    // A copy without its `.git` would be read as a part of whatever repository is around it.
    if (where.code !== 0 || await realpath(top).catch(() => '') !== await realpath(path)) return kept('unreadable', 'git does not read this folder as a working copy');
    const status = await git(path, ['status', '--porcelain', '-z', '--untracked-files=all', '--ignore-submodules=none'], CHECKOUT_MS);
    if (status.code !== 0) return kept('unreadable', `its changes could not be read: ${failed(status, 'git').message}`);
    if (status.stdout) return kept('uncommitted', 'it holds changes that are not committed');
    // Files git was told not to look at (skip-worktree, assume-unchanged) never show in a status.
    const files = await git(path, ['ls-files', '-v', '-z'], CHECKOUT_MS, FILES_MAX);
    if (files.code !== 0) return kept('unreadable', `its files could not be read: ${failed(files, 'git').message}`);
    if (files.stdout.split('\0').some(l => /^[a-zS] /.test(l) && existsSync(join(path, l.slice(2))))) return kept('uncommitted', 'it may hold changes that are not committed: git ignores some of its files’ changes');
    const doing = BUSY.find(([f]) => existsSync(join(gitDir, f)));
    if (doing) return kept('busy', `${doing[1]} is under way`);
    const left = await leftBehind(path);
    if (!left) return kept('unreadable', 'the history of its moves could not be read');
    const gone = await lost(path, forge, number, ['HEAD', ...left], [FROM_FORGE]);
    if (gone === null) return kept('unreadable', 'its commits could not be read');
    return gone ? kept('unpushed', 'it holds commits that are not pushed') : null;
  }

  const forgeFor = (host: string, repo: string): ForgeRepo => {
    const forge = HOST.test(host) && SAFE_PATH.test(repo) ? forgeOf(`https://${host}/${repo}`) : null;
    if (!forge) throw new ForgeError('error', 'not a repository of a forge');
    return forge;
  };
  /** The same folder whatever the case the repository is written in. */
  const keyOf = (f: ForgeRepo): string => join(f.host, ...f.path.toLowerCase().split('/'));

  async function create(path: string, source: string, sha: string): Promise<void> {
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    try {
      // Forced for a copy whose folder was removed by hand, which git still lists, twice for one it still locks; it never writes over a
      // folder that is there.
      await must(source, ['worktree', 'add', '--quiet', '--force', '--force', '--detach', path, sha], CHECKOUT_MS);
      await must(path, ['update-ref', BASE, sha]);
    } catch (e) {
      await discard(source, path);
      throw e;
    }
  }
  /** Takes away a copy that was never given to anyone, whatever state its making left it in. */
  async function discard(source: string, path: string): Promise<void> {
    if ((await git(source, ['worktree', 'remove', '--force', '--force', path])).code !== 0) {
      await rm(path, { recursive: true, force: true });
      // This one entry only: a prune would also forget the owner's own worktrees whose drive is away.
      await git(source, ['worktree', 'remove', '--force', '--force', path]);
    }
    await tidy(dirname(path), worktrees);
  }
  /** Whether a copy's making was cut short (the daemon stopped): git still holds it « initializing », and it never got its base. */
  async function unfinished(path: string): Promise<boolean> {
    const dir = await git(path, ['rev-parse', '--path-format=absolute', '--git-dir']);
    if (dir.code !== 0 || (await readFile(join(dir.stdout.trim(), 'locked'), 'utf8').catch(() => '')).trim() !== 'initializing') return false;
    return (await git(path, ['rev-parse', '--quiet', '--verify', BASE])).code !== 0;
  }

  return {
    async open({ host, repo, number, headSha, local, onClone }) {
      const forge = forgeFor(host, repo);
      if (!Number.isSafeInteger(number) || number < 1) throw new ForgeError('error', 'not a request’s number');
      if (!FULL_SHA.test(headSha)) throw new ForgeError('error', 'not a whole commit id');
      const key = keyOf(forge);
      return alone(key, async () => {
        for (let n = 1; n <= BESIDE_MAX; n++) {
          const path = join(worktrees, key, n === 1 ? String(number) : `${number}-${n}`);
          let at = await lstat(path).catch(() => null);
          if (at?.isDirectory() && await unfinished(path)) {
            await discard(await must(path, ['rev-parse', '--path-format=absolute', '--git-common-dir']), path);
            at = null;
          }
          if (!at) {
            const mine = local && await remoteOf(local, forge) ? { path: local, cloned: false } : await clone(forge, key, onClone);
            await bring(mine.path, forge, number, headSha);
            await create(path, mine.path, headSha);
            return { path, cloned: mine.cloned };
          }
          if (!at.isDirectory()) continue;
          // Read before they are looked for on the forge: a commit made from here on is not among them, and still counts when it is closed.
          const had = [(await git(path, ['rev-parse', '--quiet', '--verify', 'HEAD'])).stdout.trim(), ...await leftBehind(path) ?? []];
          if (await held(path, forge, number)) continue;
          await bring(path, forge, number, headSha);
          // All of them are on the forge now, and may no longer be when it is closed: written down first, its history left whole.
          for (const sha of had) await must(path, ['update-ref', `${KNOWN}${sha}`, sha]);
          await must(path, ['checkout', '--quiet', '--detach', headSha], CHECKOUT_MS);
          await must(path, ['update-ref', BASE, headSha]);
          return { path, cloned: false };
        }
        throw new ForgeError('error', `${BESIDE_MAX} copies of this request still hold work, in ${join(worktrees, key)}`);
      });
    },

    async close(given) {
      const path = resolve(given), parts = relative(resolve(worktrees), path).split(sep);
      const name = COPY.exec(parts.at(-1) ?? '');
      if (!name || parts.length < 4) throw new Error('not a copy of a request');
      const forge = forgeFor(parts[0]!, parts.slice(1, -1).join('/')), key = keyOf(forge), number = Number(name[1]);
      if (join(resolve(worktrees), key, name[0]) !== path) throw new Error('not a copy of a request');
      return alone(key, async (): Promise<Closed> => {
        const mine = join(repos, key);
        /** The clone's copies whose folders are there. One deleted by hand stays in git's list: its history may be all that holds a commit. */
        const copiesThere = async (): Promise<string[]> => (await must(mine, ['worktree', 'list', '--porcelain'])).split('\n\n').slice(1).flatMap(c => /^worktree (.*)$/m.exec(c)?.[1] ?? []).filter(at => existsSync(at));
        /** Whether nothing in the copies deleted by hand is missing from the forge. */
        const deletedArePushed = async (): Promise<boolean> => { const had = await ofDeleted(mine); return had !== null && (!had.length || await lost(mine, forge, number, had, []) === false); };
        const dropClone = async (): Promise<void> => { await rm(mine, { recursive: true, force: true }); await tidy(dirname(mine), repos); };
        if (!await lstat(path).catch(() => null)) {
          // Deleted by hand: only Ledge's clone is left to look at, with the commits git still knows of those copies.
          if (existsSync(mine) && !(await copiesThere()).length && await deletedArePushed() && !await heldByClone(mine, forge, number)) await dropClone();
          return { removed: true };
        }
        // A link put in its place would lead somewhere else.
        if (await realpath(path) !== join(await realpath(worktrees), key, name[0])) throw new Error('not a copy of a request');
        const seen = async (): Promise<string> => `${(await git(path, ['rev-parse', 'HEAD'])).stdout}${existsSync(mine) ? (await git(mine, ['for-each-ref', 'refs/heads', 'refs/tags', 'refs/stash'])).stdout : ''}`;
        const atFirst = await seen();
        const holding = await held(path, forge, number);
        if (holding) return holding;
        const common = await must(path, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
        let last = false;
        if (await realpath(common) === await realpath(join(mine, '.git')).catch(() => '')) {
          last = (await copiesThere()).length === 1 && await deletedArePushed();
          const more = last ? await heldByClone(mine, forge, number) : null;
          if (more) return more;
        }
        if (await seen() !== atFirst) return kept('busy', 'something was committed while it was being closed');
        // Not forced: git looks once more for changes, and refuses rather than lose one written meanwhile.
        const r = await git(common, ['worktree', 'remove', path], CHECKOUT_MS);
        if (r.code !== 0) return kept('unreadable', failed(r, 'git').message);
        await tidy(dirname(path), worktrees);
        if (last) await dropClone();
        return { removed: true };
      });
    }
  };
}
