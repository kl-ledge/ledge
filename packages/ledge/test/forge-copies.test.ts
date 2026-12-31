import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createForgeCopies, type ForgeCopies } from '../src/daemon/forge/copies.js';
import { execForge, type ForgeRun } from '../src/daemon/forge/run.js';

// Real git on temporary repositories: `https://git.example.test/` is a folder of bare repositories here (`insteadOf`), and gh and glab
// are stand-ins whose « repo clone » runs git. Nothing leaves this machine.
const HOST = 'git.example.test', REPO = 'team/shop';
let root: string, home: string, forge: string, bare: string, local: string, seed: string, env: NodeJS.ProcessEnv, head: string;
let copies: ForgeCopies; let runs: string[][]; let breakClone: string | null; let before: ((args: string[]) => void) | null;

const git = (cwd: string, ...a: string[]): string => execFileSync('git', a, { cwd, env, stdio: 'pipe' }).toString().trim();
const commit = (cwd: string, file: string, text: string): string => { writeFileSync(join(cwd, file), text); git(cwd, 'add', file); git(cwd, 'commit', '-q', '-m', `change ${file}`); return git(cwd, 'rev-parse', 'HEAD'); };
/** Everything of the owner's folder a copy must leave as it is: branch, index, files, branches, remote-tracking ones, stash. */
const stateOf = (cwd: string) => ({ head: readFileSync(join(cwd, '.git/HEAD'), 'utf8'), index: readFileSync(join(cwd, '.git/index')).toString('base64'), files: readdirSync(cwd).sort(), status: git(cwd, 'status', '--porcelain'),
  refs: git(cwd, 'for-each-ref'), config: readFileSync(join(cwd, '.git/config'), 'utf8'), fetched: existsSync(join(cwd, '.git/FETCH_HEAD')) });

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'ledge-copies-'))); home = join(root, 'home'); forge = join(root, 'forge'); bare = join(forge, `${REPO}.git`); local = join(root, 'owner'); seed = join(root, 'seed');
  mkdirSync(home); mkdirSync(bare, { recursive: true });
  const config = join(root, 'gitconfig');
  writeFileSync(config, `[user]\n\tname = t\n\temail = t@example.test\n[init]\n\tdefaultBranch = main\n[url "${forge.replaceAll('\\', '/')}/"]\n\tinsteadOf = https://${HOST}/\n`);
  env = { ...process.env, GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: '1' };
  git(bare, 'init', '-q', '--bare');
  git(root, 'clone', '-q', `https://${HOST}/${REPO}.git`, seed); commit(seed, 'a.txt', 'one'); git(seed, 'push', '-q', 'origin', 'HEAD:main');
  git(root, 'clone', '-q', `https://${HOST}/${REPO}.git`, local);
  // Request 7: its branch, and the reference the forge keeps for it.
  git(seed, 'checkout', '-q', '-b', 'feat/x'); head = commit(seed, 'b.txt', 'two'); git(seed, 'push', '-q', 'origin', 'feat/x', 'HEAD:refs/merge-requests/7/head');
  runs = []; breakClone = null; before = null;
  const real = execForge(async () => env);
  const run: ForgeRun = async (file, args, opts) => {
    runs.push([file, ...args]);
    before?.(args);
    if (file === 'git') return real(file, args, opts);
    const [, , repo, dir, , ...flags] = args;
    if (breakClone) { mkdirSync(join(dir!, '.git'), { recursive: true }); return { code: 1, stdout: '', stderr: `Cloning into '${dir}'...\n${breakClone}` }; }
    return real('git', ['clone', ...flags, `${repo}.git`, dir!], opts);
  };
  copies = createForgeCopies(home, run);
});
afterEach(() => { rmSync(root, { recursive: true, force: true }); });

const open = (o: Partial<Parameters<ForgeCopies['open']>[0]> = {}) => copies.open({ host: HOST, repo: REPO, number: 7, headSha: head, ...o });
const clones = () => runs.filter(r => r[1] === 'repo' && r[2] === 'clone').length;
const folder = (n = '7') => join(home, 'worktrees', HOST, REPO, n);
const clone = () => join(home, 'repos', HOST, REPO);

describe('a copy of a repository that is here', () => {
  it('is detached at the last commit, and the owner’s folder does not move, even on that very branch', async () => {
    git(local, 'fetch', '-q'); git(local, 'checkout', '-q', 'feat/x');
    writeFileSync(join(local, 'a.txt'), 'being written'); writeFileSync(join(local, 'new.txt'), 'x'); git(local, 'add', 'new.txt'); rmSync(join(local, '.git/FETCH_HEAD'), { force: true });
    const before = stateOf(local);
    expect(await open({ local })).toEqual({ path: folder(), cloned: false });
    expect(git(folder(), 'rev-parse', 'HEAD')).toBe(head); expect(git(folder(), 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('HEAD');
    expect(readFileSync(join(folder(), 'a.txt'), 'utf8')).toBe('one');
    expect(stateOf(local)).toEqual(before); expect(clones()).toBe(0);
  });
  it('fetches a commit the folder does not have without touching its references', async () => {
    git(local, 'config', 'fetch.prune', 'true'); git(local, 'config', '--add', 'remote.origin.fetch', '+refs/merge-requests/*/head:refs/remotes/origin/mr/*'); git(local, 'update-ref', 'refs/remotes/origin/gone', 'HEAD');
    const before = stateOf(local);
    await open({ local });
    expect(git(folder(), 'rev-parse', 'HEAD')).toBe(head); expect(stateOf(local)).toEqual(before);
  });
  it('runs none of the folder’s hooks', async () => {
    const hook = join(local, '.git/hooks/post-checkout'); mkdirSync(join(local, '.git/hooks'), { recursive: true });
    writeFileSync(hook, `#!/bin/sh\ntouch "${join(root, 'hooked')}"\n`, { mode: 0o755 });
    await open({ local });
    expect(existsSync(join(root, 'hooked'))).toBe(false);
  });
  it('is not made from a folder of another repository', async () => {
    git(local, 'remote', 'set-url', 'origin', `https://${HOST}/team/other.git`);
    expect(await open({ local })).toMatchObject({ cloned: true });
    expect(git(local, 'worktree', 'list').split('\n')).toHaveLength(1);
  });
  it('finds the repository under another remote, or another case', async () => {
    git(local, 'remote', 'rename', 'origin', 'upstream'); git(local, 'remote', 'add', 'origin', `https://${HOST}/me/shop.git`);
    expect(await open({ local, repo: 'Team/Shop' })).toEqual({ path: folder(), cloned: false });
  });
  it('says so when the forge no longer has the commit', async () => {
    await expect(open({ local, headSha: 'f'.repeat(40) })).rejects.toThrow(/f{8}/);
    expect(existsSync(folder())).toBe(false);
  });
});

describe('a repository that is not here', () => {
  it('is cloned once, told as it starts, and used again', async () => {
    let told = 0;
    expect(await open({ onClone: () => told++ })).toEqual({ path: folder(), cloned: true });
    git(seed, 'push', '-q', 'origin', 'HEAD:refs/merge-requests/8/head');
    expect(await open({ number: 8, onClone: () => told++ })).toEqual({ path: folder('8'), cloned: false });
    expect(clones()).toBe(1); expect(told).toBe(1);
    expect(git(clone(), 'config', '--get-all', `credential.https://${HOST}.helper`)).toContain('!glab auth git-credential');
  });
  it('is cloned once for two requests at the same time', async () => {
    git(seed, 'push', '-q', 'origin', 'HEAD:refs/merge-requests/8/head');
    await Promise.all([open(), open({ number: 8 })]);
    expect(clones()).toBe(1); expect(existsSync(folder())).toBe(true); expect(existsSync(folder('8'))).toBe(true);
  });
  it('leaves nothing behind when the clone fails, and says why; the next try can work', async () => {
    breakClone = 'fatal: No space left on device';
    await expect(open()).rejects.toThrow(/No space left on device/);
    expect(existsSync(clone())).toBe(false); expect(existsSync(folder())).toBe(false); expect(readdirSync(join(home, 'repos')).filter(x => x !== '.partial')).toEqual([]);
    breakClone = null;
    expect(await open()).toMatchObject({ cloned: true });
  });
  it('hides a token in what a failed clone says', async () => {
    breakClone = `fatal: unable to access 'https://oauth2:glpat-abcdefghijklmnop@${HOST}/x': 403`;
    await expect(open()).rejects.toThrow(/403/); await expect(open()).rejects.not.toThrow(/glpat/);
  });
});

describe('what a copy is asked for', () => {
  it.each([['team/../x', HOST], ['../x', HOST], ['team', HOST], ['-x/y', HOST], ['a/..', HOST], [REPO, '..'], [REPO, 'a/b'], [REPO, '-h']])('refuses %s on %s', async (repo, host) => {
    await expect(open({ repo, host, local })).rejects.toThrow();
    expect(existsSync(join(home, 'worktrees'))).toBe(false); expect(runs).toEqual([]);
  });
  it.each([{ number: 0 }, { number: 1.5 }, { headSha: '--force' }, { headSha: 'main' }])('refuses %o', async o => { await expect(open({ ...o, local })).rejects.toThrow(); expect(runs).toEqual([]); });
});

describe('asked again for the same request', () => {
  it('brings a finished copy to the new last commit', async () => {
    await open({ local });
    const next = commit(seed, 'c.txt', 'three'); git(seed, 'push', '-q', 'origin', 'HEAD:feat/x', 'HEAD:refs/merge-requests/7/head');
    expect(await open({ local, headSha: next })).toEqual({ path: folder(), cloned: false });
    expect(git(folder(), 'rev-parse', 'HEAD')).toBe(next);
  });
  it('leaves a copy that still holds work, and makes another beside it', async () => {
    await open({ local }); writeFileSync(join(folder(), 'a.txt'), 'unsaved');
    expect(await open({ local })).toEqual({ path: folder('7-2'), cloned: false });
    expect(readFileSync(join(folder(), 'a.txt'), 'utf8')).toBe('unsaved');
  });
  it('starts again from one whose making was cut short, its folder there or not', async () => {
    const cut = () => { git(local, 'worktree', 'add', '-q', '--detach', folder(), 'HEAD'); const dir = git(folder(), 'rev-parse', '--absolute-git-dir'); writeFileSync(join(dir, 'locked'), 'initializing'); rmSync(join(folder(), 'a.txt')); };
    git(local, 'fetch', '-q'); mkdirSync(join(home, 'worktrees', HOST, REPO), { recursive: true });
    cut(); expect(await open({ local })).toEqual({ path: folder(), cloned: false }); expect(git(folder(), 'status', '--porcelain')).toBe('');
    git(local, 'worktree', 'remove', folder()); cut(); rmSync(folder(), { recursive: true });
    expect(await open({ local })).toEqual({ path: folder(), cloned: false });
  });
  it('leaves nothing in the owner’s folder when the making fails', async () => {
    before = args => { if (args.includes('update-ref')) { const dir = git(folder(), 'rev-parse', '--absolute-git-dir'); writeFileSync(join(dir, 'locked'), 'initializing'); rmSync(join(dir, 'HEAD')); writeFileSync(join(dir, 'HEAD'), 'broken'); } };
    const away = join(root, 'away'); git(local, 'worktree', 'add', '-q', '--detach', away); rmSync(away, { recursive: true });
    await expect(open({ local })).rejects.toThrow(); before = null;
    expect(git(local, 'worktree', 'list')).toContain(away.replaceAll('\\', '/')); expect(git(local, 'worktree', 'list').split('\n')).toHaveLength(2); expect(existsSync(folder())).toBe(false);
  });
  it('makes it again when its folder was removed by hand', async () => {
    await open({ local }); rmSync(folder(), { recursive: true });
    expect(await open({ local })).toEqual({ path: folder(), cloned: false });
  });
});

describe('closing a copy', () => {
  const kept = async (why: RegExp, path = folder()) => { expect(await copies.close(path)).toMatchObject({ kept: expect.stringMatching(why) }); expect(existsSync(path)).toBe(true); };
  const removed = async (path = folder()) => { expect(await copies.close(path)).toEqual({ removed: true }); expect(existsSync(path)).toBe(false); };

  it('removes one nothing was done in, and the owner’s folder is as before', async () => {
    const before = stateOf(local); await open({ local });
    await removed();
    expect(stateOf(local)).toEqual(before); expect(git(local, 'worktree', 'list').split('\n')).toHaveLength(1); expect(existsSync(local)).toBe(true);
    await removed(); // already gone
  });
  it('removes one whose files left are only ignored ones', async () => {
    await open({ local }); writeFileSync(join(local, '.git/info/exclude'), 'node_modules\n'); mkdirSync(join(folder(), 'node_modules')); writeFileSync(join(folder(), 'node_modules/x'), 'x');
    await removed();
  });
  it('keeps a change not committed, staged or not, and a new file, whatever the folder’s settings hide', async () => {
    await open({ local });
    writeFileSync(join(folder(), 'a.txt'), 'x'); await kept(/not committed/);
    git(folder(), 'add', 'a.txt'); await kept(/not committed/); git(folder(), 'reset', '-q', '--hard');
    git(local, 'config', 'status.showUntrackedFiles', 'no'); writeFileSync(join(folder(), 'new.txt'), 'x'); await kept(/not committed/);
  });
  it('keeps a change git was told not to look at', async () => {
    await open({ local }); git(folder(), 'update-index', '--skip-worktree', 'a.txt'); writeFileSync(join(folder(), 'a.txt'), 'x');
    await kept(/not committed/);
  });
  it('keeps a commit not pushed, then removes it once pushed', async () => {
    await open({ local }); commit(folder(), 'd.txt', 'x'); await kept(/not pushed/);
    git(folder(), 'push', '-q', 'origin', 'HEAD:feat/x');
    await removed();
  });
  it('removes one whose branch was merged and deleted since, the forge still knowing its commits', async () => {
    await open({ local }); const sha = commit(folder(), 'd.txt', 'x'); git(folder(), 'push', '-q', 'origin', 'HEAD:feat/x', 'HEAD:refs/merge-requests/7/head');
    git(bare, 'update-ref', '-d', 'refs/heads/feat/x'); git(local, 'fetch', '-q', '--prune');
    expect(git(local, 'branch', '-r', '--contains', sha)).toBe('');
    await removed();
  });
  it('knows a colleague’s commit over the agent’s for a pushed one', async () => {
    await open({ local }); commit(folder(), 'd.txt', 'x'); git(folder(), 'push', '-q', 'origin', 'HEAD:refs/heads/tmp');
    git(seed, 'fetch', '-q', 'origin', 'tmp'); git(seed, 'reset', '-q', '--hard', 'FETCH_HEAD'); commit(seed, 'e.txt', 'y'); git(seed, 'push', '-q', 'origin', 'HEAD:refs/merge-requests/7/head', ':refs/heads/tmp');
    git(local, 'fetch', '-q', '--prune');
    await removed();
  });
  it('keeps an unpushed commit when the forge does not answer', async () => {
    await open({ local }); commit(folder(), 'd.txt', 'x'); renameSync(bare, `${bare}.away`);
    await kept(/not pushed/);
  });
  it.each([['the owner’s clone', true], ['Ledge’s own clone', false]])('keeps a commit left for another one with a checkout, in %s', async (_n, mine) => {
    await open(mine ? { local } : {}); const sha = commit(folder(), 'd.txt', 'x'); git(folder(), 'checkout', '-q', '--detach', 'origin/main');
    await kept(/not pushed/);
    expect(await open(mine ? { local } : {})).toMatchObject({ path: folder('7-2') });
    git(folder(), 'push', '-q', 'origin', `${sha}:refs/heads/saved`);
    await removed();
  });
  it('a commit put on a branch as it was, then corrected and pushed, is not one left behind', async () => {
    await open({ local }); commit(folder(), 'd.txt', 'x'); git(folder(), 'checkout', '-q', '-b', 'fix'); writeFileSync(join(folder(), 'd.txt'), 'y'); git(folder(), 'commit', '-q', '-a', '--amend', '-m', 'better');
    git(folder(), 'push', '-q', 'origin', 'HEAD:refs/heads/fix');
    await removed();
  });
  it('removes one used again after the request was rewritten', async () => {
    await open({ local }); git(seed, 'commit', '-q', '--amend', '-m', 'again'); const next = git(seed, 'rev-parse', 'HEAD'); git(seed, 'push', '-q', '-f', 'origin', 'HEAD:feat/x', 'HEAD:refs/merge-requests/7/head');
    await open({ local, headSha: next }); git(local, 'fetch', '-q', '--prune');
    await removed();
  });
  it.each([['the owner’s clone', true], ['Ledge’s own', false]])('is used again on the same commit as often as asked, then removed (%s)', async (_, mine) => {
    const o = mine ? { local } : {};
    for (let i = 0; i < 3; i++) expect((await open(o)).path).toBe(folder());
    await removed();
  });
  it('still knows, used again, the pushed commits it had left whose branch is gone since', async () => {
    await open({ local }); commit(folder(), 'd.txt', 'x'); git(folder(), 'push', '-q', 'origin', 'HEAD:refs/heads/tmp'); git(folder(), 'checkout', '-q', '--detach', head);
    await open({ local }); git(bare, 'update-ref', '-d', 'refs/heads/tmp'); git(local, 'fetch', '-q', '--prune');
    await removed();
  });
  it.each([['as asked', true], ['closed', false]])('takes one whose making was not written down for what it is (%s)', async (_, again) => {
    git(local, 'fetch', '-q'); mkdirSync(join(home, 'worktrees', HOST, REPO), { recursive: true }); git(local, 'worktree', 'add', '-q', '--detach', folder(), head);
    if (again) expect((await open({ local })).path).toBe(folder());
    await removed();
  });
  it('keeps a commit left for a branch without a past', async () => {
    await open({ local }); commit(folder(), 'd.txt', 'x'); git(folder(), 'checkout', '-q', '--orphan', 'fresh'); git(folder(), 'commit', '-q', '-m', 'first');
    git(folder(), 'push', '-q', 'origin', 'HEAD:refs/heads/fresh');
    await kept(/not pushed/);
  });
  it('keeps one whose history of moves is gone', async () => {
    await open({ local }); git(folder(), 'reflog', 'expire', '--expire=all', '--expire-unreachable=all', 'HEAD');
    await kept(/moves/);
  });
  it('has that history even where the owner turned it off', async () => {
    git(local, 'config', 'core.logAllRefUpdates', 'false'); await open({ local }); commit(folder(), 'd.txt', 'x'); git(folder(), 'checkout', '-q', '--detach', 'origin/main');
    await kept(/not pushed/);
  });
  it('keeps the last copy of a clone where only a local tag holds a commit; the forge’s own tags hold nothing back', async () => {
    git(seed, 'checkout', '-q', '--detach'); commit(seed, 'r.txt', 'r'); git(seed, 'tag', 'v1'); git(seed, 'push', '-q', 'origin', 'v1');
    await open(); git(folder(), 'fetch', '-q', '--tags'); commit(folder(), 'd.txt', 'x'); git(folder(), 'tag', 'wip'); git(folder(), 'reset', '-q', '--hard', head);
    await kept(/wip/); git(folder(), 'tag', '-d', 'wip');
    await removed(); expect(existsSync(clone())).toBe(false);
  });
  it('keeps a commit made while it is being closed', async () => {
    await open(); before = args => { if (args.includes('refs/stash') && args.includes('--verify') && existsSync(folder()) && !existsSync(join(folder(), 'late.txt'))) commit(folder(), 'late.txt', 'x'); };
    await kept(/while/); expect(existsSync(clone())).toBe(true);
  });
  it('removes the clone when its last copy was deleted by hand, unless that copy had a commit not pushed', async () => {
    await open(); rmSync(folder(), { recursive: true });
    await removed(); expect(existsSync(clone())).toBe(false);
    await open(); commit(folder(), 'd.txt', 'x'); rmSync(folder(), { recursive: true });
    await removed(); expect(existsSync(clone())).toBe(true);
  });
  it('counts a commit made while it is being used again', async () => {
    await open({ local }); const next = commit(seed, 'c.txt', 'three'); git(seed, 'push', '-q', 'origin', 'HEAD:feat/x', 'HEAD:refs/merge-requests/7/head');
    before = args => { if (args.includes('fetch')) { before = null; commit(folder(), 'late.txt', 'x'); } };
    await open({ local, headSha: next }); expect(before).toBeNull();
    await kept(/not pushed/);
  });
  it('keeps the clone when the copy closed last is not the one that held a commit, deleted by hand', async () => {
    await open(); writeFileSync(join(folder(), 'a.txt'), 'unsaved'); await open();
    git(folder(), 'checkout', '-q', '--', 'a.txt'); commit(folder(), 'd.txt', 'x'); git(folder(), 'checkout', '-q', '--detach', head); rmSync(folder(), { recursive: true });
    await removed(); await removed(folder('7-2')); expect(existsSync(clone())).toBe(true);
    await removed(); expect(existsSync(clone())).toBe(true);
  });
  it('keeps the clone when a copy deleted by hand had left a commit not pushed', async () => {
    await open(); commit(folder(), 'd.txt', 'x'); git(folder(), 'checkout', '-q', '--detach', head); rmSync(folder(), { recursive: true });
    await removed(); expect(existsSync(clone())).toBe(true);
  });
  it('reads a repository whose list of files is longer than a forge’s answer may be', async () => {
    let bound: number | undefined; const small: ForgeRun = async (f, a, o) => { if (a.includes('ls-files')) bound = o?.maxOutput; return execForge(async () => env)(f, a, o); };
    copies = createForgeCopies(home, small); await open({ local }); await removed();
    expect(bound).toBeGreaterThan(50 * 1024 * 1024);
  });
  it('keeps one in the middle of a rebase', async () => {
    await open({ local }); git(folder(), 'checkout', '-q', '--detach');
    mkdirSync(git(folder(), 'rev-parse', '--path-format=absolute', '--git-path', 'rebase-merge'));
    await kept(/rebase/);
  });
  it('removes the clone with its last copy only', async () => {
    git(seed, 'push', '-q', 'origin', 'HEAD:refs/merge-requests/8/head'); await open(); await open({ number: 8 });
    await removed(); expect(existsSync(clone())).toBe(true);
    await removed(folder('8')); expect(existsSync(clone())).toBe(false); expect(readdirSync(join(home, 'worktrees'))).toEqual([]);
  });
  it('keeps the last copy of a clone that holds a branch not pushed, or a stash', async () => {
    await open(); git(folder(), 'checkout', '-q', '-b', 'aside'); commit(folder(), 'd.txt', 'x'); git(folder(), 'checkout', '-q', '--detach', head);
    await kept(/aside/); git(folder(), 'branch', '-q', '-D', 'aside');
    writeFileSync(join(folder(), 'a.txt'), 'x'); git(folder(), 'stash', '-q');
    await kept(/stash/);
    git(folder(), 'stash', 'drop', '-q'); await removed(); expect(existsSync(clone())).toBe(false);
  });
  it('keeps what is no working copy any more, even inside another repository', async () => {
    git(home, 'init', '-q'); await open({ local }); rmSync(join(folder(), '.git'));
    await kept(/working copy/);
  });
  it('never touches a folder of someone else’s, nor through a link', async () => {
    await open({ local });
    for (const p of [local, home, join(home, 'worktrees'), join(home, 'worktrees', HOST), join(folder(), '..', '..', '..', '..', '..'), clone(), `${folder()}/sub`]) await expect(copies.close(p)).rejects.toThrow();
    symlinkSync(local, folder('9')); await expect(copies.close(folder('9'))).rejects.toThrow();
    expect(existsSync(join(local, 'a.txt'))).toBe(true);
  });
});
