import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { PassThrough } from 'node:stream';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ClientMessage, IssuesCmd, IssuesResult, IssueWatch, IssueWatchView, ServerMessage } from '@ledge/protocol';
import { confirmOnTerminal, issuesArgs, issuesOnClient, NoTerminal, runIssues, type IssuesOptions } from '../src/cli/issues.js';
import type { Client } from '../src/client.js';
import { createCommands, type CommandDeps } from '../src/daemon/issues/commands.js';
import { wakeOf } from '../src/daemon/issues/brief.js';
import { absent, notNow, refused, skipped, stale, stopped, stuck, stuckIssues, tooMany, unread } from '../src/daemon/issues/notices.js';
import { createIssueRig } from '../src/daemon/issues/rig.js';
import { newWatch, normalOrigin } from '../src/daemon/issues/state.js';

const REPO = 'github.com/kl-ledge/ledge';
const view = (over: Partial<IssueWatchView> = {}): IssueWatchView => ({
  watch: newWatch({ origin: REPO, seat: 'pilot-lead@ledge-dev' }), baseline: 85, lastReadAt: '2026-12-30T13:05:00.000Z', held: [], issues: {},
  problems: [], instructions: [{ file: '/h/.ledge/issues/kl-ledge--ledge/bug.md', own: true }], ...over
});

type Answer = Omit<IssuesResult, 'type' | 'rid'>;
/** A client whose daemon offers the watches unless `offers` is false, and answers each command with `answer`. */
function fake(answer: (cmd: IssuesCmd) => Answer | Promise<Answer>, offers = true, daemon: Record<string, unknown> = {}) {
  const sent: IssuesCmd[] = [], limits: number[] = [];
  let last: Promise<Answer> | undefined, rid = '';
  const client: Client = {
    send: (m: ClientMessage) => {
      const cmd = m as IssuesCmd;
      sent.push(cmd);
      rid = cmd.rid;
      last = Promise.resolve().then(() => answer(cmd));
      last.catch(() => {});
    },
    next: async <T extends ServerMessage['type']>(type: T, ms?: number) => {
      if (type === 'snapshot') return { type: 'snapshot', sessions: [], recents: [], daemon: { ...daemon, ...(offers ? { issues: true } : {}) } } as never;
      limits.push(ms!);
      return { type: 'issues.result', rid, ...(await last!) } as never;
    },
    nextOf: async () => { throw new Error('unused'); },
    close: async () => {}
  };
  return { client, sent, limits };
}
const options = (over: Partial<IssuesOptions> = {}): IssuesOptions => ({
  env: {}, ms: 100, lang: 'fr', confirm: async () => { throw new Error('asked'); }, readFile: async () => { throw new Error('read'); }, warn: () => {}, ...over
});

describe('ledge issues: arguments', () => {
  it('parses every form of the spec', () => {
    expect(issuesArgs(['add', REPO, '--to', 'a@r', '--authors', 'all', '--checkout', 'ledge', '--grace', '0', '--per-pass', '5', '--stale', '0.5', '--features', 'enhancement, feat', '--wake', 'no', '--paused'], '/w')).toEqual({
      op: 'add', repo: REPO, watch: { seat: 'a@r', authors: 'all', checkout: resolve('/w', 'ledge'), graceMinutes: 0, perPass: 5, staleHours: 0.5, featureLabels: ['enhancement', 'feat'], wake: 'no', state: 'paused' }
    });
    expect(issuesArgs(['add', REPO, '--to', 'a@r', '--wake', 'coordinator', '--checkout', '~/x'])).toMatchObject({ watch: { wake: 'coordinator', checkout: join(homedir(), 'x') } });
    expect(issuesArgs(['list'])).toEqual({ op: 'list', json: false });
    expect(issuesArgs(['list', '--json'])).toEqual({ op: 'list', json: true });
    expect(issuesArgs(['show', REPO])).toEqual({ op: 'show', repo: REPO, json: false });
    expect(issuesArgs(['show', REPO, '--json'])).toEqual({ op: 'show', repo: REPO, json: true });
    expect(issuesArgs(['edit', REPO, '--grace', '30'])).toEqual({ op: 'edit', repo: REPO, watch: { graceMinutes: 30 } });
    for (const op of ['pause', 'resume', 'rm']) expect(issuesArgs([op, REPO])).toEqual({ op, repo: REPO });
    expect(issuesArgs(['give', REPO, '12'])).toEqual({ op: 'give', repo: REPO, number: 12, yes: false });
    expect(issuesArgs(['give', REPO, '12', '--yes'])).toEqual({ op: 'give', repo: REPO, number: 12, yes: true });
    expect(issuesArgs(['preview', REPO, '12'])).toEqual({ op: 'preview', repo: REPO, number: 12 });
    expect(issuesArgs(['import-bot', 's.json', '--repo', REPO])).toEqual({ op: 'import-bot', file: 's.json', repo: REPO, dryRun: false });
    expect(issuesArgs(['import-bot', '--repo', REPO, 's.json', '--dry-run'])).toEqual({ op: 'import-bot', file: 's.json', repo: REPO, dryRun: true });
  });

  it('answers what does not fit with the usage, code 1, and sends nothing', async () => {
    const bad = [
      ['add', REPO, '--to', 'a@r', '--grace', '-1'], ['add', REPO, '--to', 'a@r', '--color', 'red'], ['add', REPO], ['add', REPO, '--to'],
      ['add', REPO, '--to', 'a@r', '--per-pass', '0'], ['add', REPO, '--to', 'a@r', '--per-pass', '1.5'], ['add', REPO, '--to', 'a@r', '--wake', 'yes'],
      ['edit', REPO], ['list', 'x'], ['show'], ['pause'], ['pause', REPO, 'x'], ['give', REPO], ['give', REPO, '0'], ['preview', REPO, '1', '--yes'],
      ['import-bot', 's.json'], ['import-bot', '--repo', REPO], ['frob']
    ];
    for (const args of bad) {
      const { client, sent } = fake(() => ({}));
      const r = await issuesOnClient(client, args, options());
      expect(r.code, args.join(' ')).toBe(1);
      expect(r.line).toContain('ledge issues import-bot');
      expect(sent).toEqual([]);
    }
  });
});

/** The words of a command line as a shell reads them, past `ledge issues`. */
const shellWords = (command: string): string[] =>
  execFileSync('sh', ['-c', `printf '%s\\0' ${command}`], { encoding: 'utf8' }).split('\0').slice(2, -1);

describe('ledge issues: the commands the daemon tells the owner to type', () => {
  /** The real `addCommand`, as the daemon says it when the bot wrote the repository in another case. */
  async function said(watch: IssueWatch): Promise<string> {
    const run = createCommands({
      state: { v: 1, watches: { [watch.origin]: { watch, issues: {}, told: {} } } }, loaded: { ok: true }, stopping: () => false,
      alone: (work: () => Promise<unknown>) => work()
    } as unknown as CommandDeps);
    const r = await run({ type: 'issues.cmd', rid: '1', op: 'import', repo: watch.origin, imported: { repo: 'KL-Ledge/Ledge', baseline: 1, sent: {} } });
    return /puis (ledge issues add .*)$/.exec(r.reason!)![1]!;
  }

  it('its add command gives the same settings back', async () => {
    const settings: Array<Partial<IssueWatch>> = [
      {},
      { authors: 'all', checkout: resolve("/home/o/l'atelier $HOME"), featureLabels: ['good first', 'fonctionnalit'], graceMinutes: 0, perPass: 7, staleHours: 0.5, wake: 'no' },
      { featureLabels: [] }
    ];
    for (const s of settings) {
      const watch = newWatch({ ...s, origin: REPO, seat: 'pilot-lead@ledge-dev', state: 'paused' });
      const parsed = issuesArgs(shellWords(await said(watch)));
      expect(parsed?.op).toBe('add');
      if (parsed?.op !== 'add') continue;
      expect(newWatch({ ...parsed.watch, origin: REPO, seat: parsed.watch.seat! })).toEqual(watch);
    }
  });

  it('every other command it names parses', async () => {
    const run = createCommands({
      state: { v: 1, watches: { [REPO]: { watch: newWatch({ origin: REPO, seat: 'a@r' }), issues: {}, told: {} } } }, loaded: { ok: true },
      stopping: () => false, alone: (work: () => Promise<unknown>) => work()
    } as unknown as CommandDeps);
    const exists = (await run({ type: 'issues.cmd', rid: '1', op: 'add', repo: REPO, watch: { seat: 'a@r' } })).reason!;
    const texts = [exists, absent(REPO, 'a@r', []).text, tooMany(REPO, 4).text, skipped(REPO, 9, 'x')];
    const named = [
      ...texts.flatMap(x => x.match(/ledge issues .*/g)!),
      // As commands.ts and rig.ts write them.
      `ledge issues edit ${REPO} --to a@r`, `ledge issues pause ${REPO}`, `ledge issues rm ${REPO}`,
      `ledge issues add ${REPO} --to <siège>`
    ];
    for (const command of named) {
      const filled = command.replace('<siège>', 'a@r').replace('<numéro>', '9');
      expect(issuesArgs(shellWords(filled)), command).toBeDefined();
    }
  });
});

describe('ledge issues: who may', () => {
  const changes = [['add', REPO, '--to', 'a@r'], ['edit', REPO, '--grace', '1'], ['pause', REPO], ['resume', REPO], ['rm', REPO],
    ['give', REPO, '1'], ['give', REPO, '1', '--yes'], ['import-bot', 's.json', '--repo', REPO], ['import-bot', 's.json', '--repo', REPO, '--dry-run']];
  const envs = [{ LEDGE_SESSION: 's1' }, { LEDGE_CODEX_HOOK_SESSION: 's2' }, { OPENRIG_SESSION_NAME: 'a@r' }];

  it('refuses a change from a session or a seat before anything is sent', async () => {
    for (const env of envs) for (const args of changes) {
      const { client, sent } = fake(() => ({}));
      const r = await issuesOnClient(client, args, options({ env }));
      expect(r.code).toBe(1);
      expect(r.line).toContain('réservé au propriétaire');
      expect(sent).toEqual([]);
    }
  });

  it('lets them read, and names the caller to the daemon', async () => {
    for (const env of envs) for (const args of [['list'], ['show', REPO], ['preview', REPO, '1']]) {
      const { client, sent } = fake(() => ({ views: [view()], brief: { title: 't', text: 'b' } }));
      expect((await issuesOnClient(client, args, options({ env }))).code).toBe(0);
      expect(sent[0]!.by).toBe(Object.values(env)[0]);
    }
    const { client, sent } = fake(() => ({ views: [] }));
    await issuesOnClient(client, ['list'], options());
    expect('by' in sent[0]!).toBe(false);
  });
});

describe('ledge issues: give', () => {
  const shown = { brief: { title: 'Issue GitHub #12 : Crash‮', text: 'long' }, related: 'Travail existant : PR #3' };
  const given = view({ issues: { '12': { status: 'given', at: '2026-12-30T13:00:00.000Z', qitem: 'qitem-x' } } });
  const daemon = () => fake(cmd => (cmd.confirm ? { views: [given] } : shown));

  it('shows the issue and the existing work, asks, and confirms only on yes', async () => {
    for (const yes of [false, true]) {
      const { client, sent } = daemon();
      let asked = '';
      const r = await issuesOnClient(client, ['give', REPO, '12'], options({ confirm: async q => { asked = q; return yes; } }));
      expect(asked).toBe(`Issue GitHub #12 : Crash[U+202E]\nTravail existant : PR #3\nDonner l'issue #12 de ${REPO} ? [o/N] `);
      expect(sent.map(c => c.confirm)).toEqual(yes ? [undefined, true] : [undefined]);
      expect(r).toEqual(yes ? { line: `issue #12 de ${REPO} donnée à pilot-lead@ledge-dev : ligne qitem-x`, code: 0 } : { line: 'rien n’est donné', code: 1 });
    }
  });

  it('--yes sends the confirmed give at once', async () => {
    const { client, sent, limits } = daemon();
    expect((await issuesOnClient(client, ['give', REPO, '12', '--yes'], options({ lang: 'en' }))).line).toBe(`issue #12 of ${REPO} given to pilot-lead@ledge-dev: row qitem-x`);
    expect(sent).toMatchObject([{ op: 'give', confirm: true }]);
    expect(limits).toEqual([expect.closeTo(300_000, -3)]);
  });

  it('without a terminal, shows and says to add --yes', async () => {
    const { client, sent } = daemon();
    const r = await issuesOnClient(client, ['give', REPO, '12'], options({ confirm: async () => { throw new NoTerminal(); } }));
    expect(r.code).toBe(1);
    expect(r.line).toContain('Travail existant : PR #3\nPas de terminal pour répondre : ajoute --yes');
    expect(sent).toHaveLength(1);
  });

  it('says a refusal, and a note with a success', async () => {
    const no = fake(() => ({ code: 'exists', reason: 'déjà donnée' }));
    expect(await issuesOnClient(no.client, ['give', REPO, '12'], options())).toEqual({ line: 'refusé : déjà donnée', code: 1 });
    const note = fake(() => ({ views: [given], reason: 'La question n’a plus d’effet.' }));
    expect((await issuesOnClient(note.client, ['give', REPO, '12', '--yes'], options())).line).toMatch(/donnée à .*\nLa question n’a plus d’effet\.$/);
  });
});

describe('ledge issues: printing', () => {
  const title = `Mode sombre\u001b[31m‮ ${'très long '.repeat(20)}`;
  const full = view({
    held: [12, 14], problems: [{ key: 'seat', text: 'Le rig est arrêté.\nPour le relancer : rig up ledge-dev', since: 'x' }],
    issues: {
      '7': { status: 'proposed', at: '2026-12-29T10:00:00.000Z', title },
      '8': { status: 'given', at: '2026-12-29T11:00:00.000Z', title: 'Crash' },
      '9': { status: undefined, at: 'garbage' }
    },
    instructions: [{ file: '/h/bug.md', own: true }, { file: '/h/feature.md', own: false, error: 'EACCES' }]
  });
  const safe = (s: string) => {
    expect(s).not.toMatch(/[\u001b‮]/);
    for (const line of s.split('\n')) expect(line.length, line).toBeLessThanOrEqual(100);
  };

  it('lists each watch', async () => {
    const { client, limits } = fake(() => ({ views: [full] }));
    const { line } = await issuesOnClient(client, ['list'], options());
    safe(line);
    expect(line).toContain(`${REPO} · pilot-lead@ledge-dev · active · lu le 30/12`);
    expect(line).toContain('  retenues : #12, #14\n  proposées :\n    #7  Mode sombre[U+001B][31m[U+202E] très');
    expect(line).toContain('…\n  données : 1\n  état inconnu : #9\n  problèmes :\n    - Le rig est arrêté.\n      Pour le relancer : rig up ledge-dev');
    expect(limits).toEqual([expect.closeTo(100, -2)]);
  });

  it('shows one watch with its settings, files and last issues', async () => {
    const { client, sent } = fake(() => ({ views: [full] }));
    const { line } = await issuesOnClient(client, ['show', REPO], options({ lang: 'en' }));
    safe(line);
    expect(sent[0]).toMatchObject({ op: 'list', repo: REPO });
    expect(line).toContain('    authors: collaborators\n    local folder: the project\'s\n');
    expect(line).toContain('    /h/bug.md (yours)\n    /h/feature.md (default)\n      error: EACCES');
    expect(line).toMatch(/last issues:\n {4}#9 +\? +\? +\?\n {4}#8 +given +29\/12.*Crash\n {4}#7 +proposed/);
  });

  it('keeps to the last 10 issues, and shows « ? » for values it does not know', async () => {
    const issues = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [String(i + 1), { status: 'given' as const, at: '2026-12-29T10:00:00.000Z' }]));
    const unknown = view({ watch: { ...full.watch, state: undefined, authors: undefined, wake: undefined }, issues, lastReadAt: undefined });
    const { client } = fake(() => ({ views: [unknown] }));
    const { line } = await issuesOnClient(client, ['show', REPO], options());
    expect(line).toContain('· ? · jamais lu');
    expect(line).toContain('auteurs : ?');
    expect(line).toContain('réveil du rig : ?');
    expect(line).toContain('#3 ');
    expect(line).not.toContain('#2 ');
  });

  it('--json is the view as the daemon sent it, hidden characters escaped', async () => {
    for (const [args, expected] of [[['list', '--json'], [full]], [['show', REPO, '--json'], full]] as const) {
      const { client } = fake(() => ({ views: [full] }));
      const { line } = await issuesOnClient(client, [...args], options());
      safe(line.replace(/.{100}/g, '$&\n'));
      expect(JSON.parse(line)).toEqual(JSON.parse(JSON.stringify(expected)));
    }
  });

  it('says there is nothing to list', async () => {
    const { client } = fake(() => ({ views: [] }));
    expect((await issuesOnClient(client, ['list'], options())).line).toBe('aucun dépôt surveillé');
  });
});

describe('ledge issues: against the daemon', () => {
  it('asks to update a daemon that does not offer the watches', async () => {
    const { client, sent } = fake(() => ({}), false);
    const r = await issuesOnClient(client, ['list'], options());
    expect(r.code).toBe(1);
    expect(r.line).toContain('mets Ledge à jour');
    expect(sent).toEqual([]);
  });

  it('add says to watch a repository from one machine only, and passes the daemon\'s note on', async () => {
    const paused = view({ watch: { ...view().watch, state: 'paused' } });
    const { client, sent } = fake(() => ({ views: [paused], reason: 'Le siège n’a pas été vérifié.' }));
    const r = await issuesOnClient(client, ['add', REPO, '--to', 'pilot-lead@ledge-dev', '--paused'], options());
    expect(sent[0]).toMatchObject({ op: 'add', repo: REPO, watch: { seat: 'pilot-lead@ledge-dev', state: 'paused' } });
    expect(r.code).toBe(0);
    expect(r.line).toContain(`ledge issues resume ${REPO}`);
    expect(r.line).toContain('une seule machine');
    expect(r.line).toContain('n’a pas été vérifié');
  });

  it('edit, pause, resume and rm send their command', async () => {
    for (const [args, op, said] of [[['edit', REPO, '--grace', '1'], 'edit', 'changés'], [['pause', REPO], 'pause', 'en pause'],
      [['resume', REPO], 'resume', 'reprise'], [['rm', REPO], 'rm', 'retirée']] as const) {
      const { client, sent } = fake(() => ({ views: op === 'rm' ? [] : [view()] }));
      expect((await issuesOnClient(client, [...args], options())).line).toContain(said);
      expect(sent).toMatchObject([{ op, repo: REPO }]);
    }
  });

  it('gives each change five minutes, the running pass included', async () => {
    for (const args of [['add', REPO, '--to', 'a@r'], ['edit', REPO, '--grace', '1'], ['pause', REPO], ['resume', REPO], ['rm', REPO],
      ['import-bot', 's.json', '--repo', REPO], ['import-bot', 's.json', '--repo', REPO, '--dry-run']]) {
      const { client, limits } = fake(() => ({ views: [view()] }));
      await issuesOnClient(client, args, options({ readFile: async () => '{}' }));
      expect(limits, args.join(' ')).toEqual([expect.closeTo(300_000, -3)]);
    }
  });

  it('says a failure that is not a missing answer as one, without the secrets it quotes', async () => {
    const thrown = fake(() => Promise.reject(new Error('boom token abc123')));
    expect(await issuesOnClient(thrown.client, ['list'], options())).toEqual({ line: 'la commande a échoué : boom token [redacted]', code: 1 });
    const shapeless = fake(() => ({ views: [{ ...view(), held: undefined as never }] }));
    const r = await issuesOnClient(shapeless.client, ['list'], options({ lang: 'en' }));
    expect(r.code).toBe(1);
    expect(r.line).toMatch(/^the command failed: /);
  });

  it('refuses a file too large for one message to the daemon, before sending', async () => {
    const { client, sent } = fake(() => ({}));
    const readFile = async () => JSON.stringify({ sent: 'x'.repeat(5 * 1024 * 1024) });
    const r = await issuesOnClient(client, ['import-bot', '/s.json', '--repo', REPO], options({ readFile }));
    expect(r).toEqual({ line: '/s.json est trop gros pour être envoyé à Ledge : 5,1 Mio, 4 Mio au plus', code: 1 });
    expect(sent).toEqual([]);
  });

  it('on native Windows, says where the watches run instead of asking for an update', async () => {
    const { client, sent } = fake(() => ({}), false, { platform: 'win32' });
    const r = await issuesOnClient(client, ['list'], options());
    expect(r.code).toBe(1);
    expect(r.line).toContain('WSL ou Linux');
    expect(r.line).not.toContain('à jour');
    expect(sent).toEqual([]);
  });

  it('says it waits for the running pass after a while, and that a change not answered may still apply', async () => {
    const warned: string[] = [];
    const late = fake(() => new Promise<Answer>(res => setTimeout(() => res({ views: [view()] }), 30)));
    await issuesOnClient(late.client, ['pause', REPO], options({ slowMs: 5, warn: l => warned.push(l) }));
    expect(warned).toEqual(['En attente : Ledge finit d’abord le passage en cours…']);
    const read = fake(() => new Promise<Answer>(res => setTimeout(() => res({ views: [] }), 30)));
    await issuesOnClient(read.client, ['list'], options({ slowMs: 5, warn: l => warned.push(l) }));
    expect(warned).toHaveLength(1);

    const silent = () => fake(() => Promise.reject(new Error('timeout waiting for issues.result')));
    const r = await issuesOnClient(silent().client, ['pause', REPO], options());
    expect(r).toEqual({ line: 'pas de réponse de Ledge : la commande peut encore être appliquée. Vérifie avec : ledge issues list', code: 1 });
    expect((await issuesOnClient(silent().client, ['list'], options())).line).toBe('pas de réponse de Ledge : timeout waiting for issues.result');
  });

  it('import-bot sends the file as read, and shows what would be taken', async () => {
    const state = { repo: 'kl-ledge/ledge', baseline: 85, sent: {} };
    const imported = view({ issues: { '62': { status: 'skipped', at: 'x' } } });
    const { client, sent } = fake(() => ({ views: [imported] }));
    const r = await issuesOnClient(client, ['import-bot', '/s.json', '--repo', REPO, '--dry-run'], options({ readFile: async p => (p === '/s.json' ? JSON.stringify(state) : '') }));
    expect(sent).toMatchObject([{ op: 'import', repo: REPO, imported: state, dryRun: true }]);
    expect(r.line).toContain('rien n\'est changé');
    expect(r.line).toContain('laissées de côté : #62');
  });

  it('import-bot refuses a missing or non-JSON file without sending', async () => {
    for (const [readFile, said] of [
      [async () => { throw Object.assign(new Error('no'), { code: 'ENOENT' }); }, 'impossible de lire /s.json (ENOENT)'],
      [async () => '{half', '/s.json n\'est pas un fichier JSON']
    ] as const) {
      const { client, sent } = fake(() => ({}));
      expect(await issuesOnClient(client, ['import-bot', '/s.json', '--repo', REPO], options({ readFile }))).toEqual({ line: said, code: 1 });
      expect(sent).toEqual([]);
    }
  });
});

describe('ledge issues: width', () => {
  const repo = 'github.com/kl-ledge/ledge-desktop-integration';
  const seat = 'integration-pilot-lead@ledge-dev-integration';
  const title = `Le mode sombre ${'ne suit plus le thème du système '.repeat(5)}`.slice(0, 200);
  const problem = `PROBLEM ${'le rig est arrêté et personne ne le relance '.repeat(4)}`;
  const file = `/home/owner/.ledge/issues/kl-ledge--ledge-desktop-integration/${'x'.repeat(60)}/bug.md`;
  const brief = `BRIEF ${'vérifie le travail existant avant de commencer '.repeat(4)}`;
  const long = view({
    watch: newWatch({ origin: repo, seat }), held: Array.from({ length: 40 }, (_, i) => 100 + i),
    issues: { '7': { status: 'proposed', at: '2026-12-29T10:00:00.000Z', title, qitem: 'qitem-ledge-task-4dae726c72fa082fcb565710' } },
    problems: [{ key: 'seat', text: problem, since: 'x' }], instructions: [{ file, own: true }]
  });
  const answer: Answer = {
    views: [long], brief: { title: `Issue GitHub #7 : ${title}`, text: brief },
    related: `Travail existant :\n- PR #3 (open) ${title} — fix/dark — https://github.com/kl-ledge/ledge-desktop-integration/pull/3\n- worktree /home/owner/worktrees/${'x'.repeat(100)}/un dossier avec des espaces/${'y'.repeat(40)}`,
    reason: 'La question « Faire / Plus tard » posée pour cette issue n’a plus d’effet : tu peux l’ignorer, rien d’autre n’est à faire.'
  };
  const exists: Answer = { code: 'exists', reason: `${repo} est déjà surveillé. Pour changer ses réglages, par exemple le siège : ledge issues edit ${repo} --to <siège>` };
  const commands = [['list'], ['show', repo], ['preview', repo, '7'], ['give', repo, '7'], ['give', repo, '7', '--yes'],
    ['add', repo, '--to', seat, '--paused'], ['edit', repo, '--grace', '1'], ['pause', repo], ['resume', repo], ['rm', repo],
    ['import-bot', 's.json', '--repo', repo], ['import-bot', 's.json', '--repo', repo, '--dry-run'], ['frob']];
  const within = (s: string, what: string) => {
    for (const line of s.split('\n')) {
      if (line.includes('PROBLEM') || line.includes(file) || line.includes('BRIEF')) continue;
      // The existing work is branches and worktree paths, to be copied too.
      if (answer.related!.split('\n').includes(line)) continue;
      // The preview's brief is its title and its text.
      if (what.startsWith('preview ') && line === `Issue GitHub #7 : ${title}`) continue;
      expect([...line].length, `${what}: ${line}`).toBeLessThanOrEqual(100);
    }
  };

  it.each(['fr', 'en'] as const)('keeps every message within 100 columns (%s)', async lang => {
    const run = async (args: string[], o: Partial<IssuesOptions> = {}, a: Answer | Error = answer, offers = true, daemon = {}) => {
      const { client } = fake(() => (a instanceof Error ? Promise.reject(a) : a), offers, daemon);
      const r = await issuesOnClient(client, args, options({ lang, readFile: async () => '{}', confirm: async q => { within(q, 'question'); return false; }, ...o }));
      within(r.line, args.join(' '));
      return r.line;
    };
    for (const args of commands) await run(args);
    await run(['give', repo, '7'], { confirm: async () => { throw new NoTerminal(); } });
    for (const args of commands.slice(3, 12)) await run(args, { env: { LEDGE_SESSION: 's' } });
    await run(['list'], {}, answer, false);
    await run(['list'], {}, answer, false, { platform: 'win32' });
    await run(['pause', repo], {}, new Error('timeout waiting for issues.result'));
    await run(['list'], {}, new Error(`boom ${'and again '.repeat(20)}`));
    await run(['import-bot', 's.json', '--repo', repo], { readFile: async () => JSON.stringify('x'.repeat(5 * 1024 * 1024)) });

    // A command the daemon tells the owner to type is moved to its own line, never split.
    const refused = await run(['add', repo, '--to', seat], {}, exists);
    expect(refused.split('\n').some(l => l.trim() === `ledge issues edit ${repo} --to <siège>`)).toBe(true);
    // What is to be copied stays on one line.
    expect(await run(['list'])).toContain(problem);
    expect(await run(['show', repo])).toContain(file);
    expect(await run(['preview', repo, '7'])).toContain(brief);
    const work = await run(['give', repo, '7'], { confirm: async () => { throw new NoTerminal(); } });
    for (const line of answer.related!.split('\n')) expect(work.split('\n')).toContain(line);
  });
});

describe('ledge issues: hostile text', () => {
  const H = '\u001b[2J\u0007\u009b31m\u202e\rX';
  const hostile: IssueWatchView = {
    watch: { ...view().watch, origin: `${REPO}${H}`, seat: `a@r${H}`, checkout: `/c${H}`, featureLabels: [`l${H}`] },
    baseline: 1, lastReadAt: `2026-12-30T13:05:00.000Z${H}`, held: [2],
    issues: {
      '7': { status: 'proposed', at: `x${H}`, title: `t${H}`, author: `a${H}`, association: `b${H}`, qitem: `q${H}`, ask: `k${H}` },
      '12': { status: 'given', at: '2026-12-30T13:00:00.000Z', title: `u${H}`, qitem: `q${H}` }
    },
    problems: [{ key: `k${H}`, text: `p${H}`, since: `s${H}` }], instructions: [{ file: `/f${H}`, own: false, error: `e${H}` }]
  };
  const answer: Answer = { views: [hostile], brief: { title: `title${H}`, text: `text${H}` }, related: `related${H}`, reason: `reason${H}` };

  it('never reaches the terminal raw', async () => {
    const shown: string[] = [];
    const run = async (args: string[], a: Answer = answer, confirm = async (q: string) => { shown.push(q); return false; }) => {
      const { client } = fake(() => a);
      shown.push((await issuesOnClient(client, args, options({ confirm, readFile: async () => '{}' }))).line);
    };
    for (const args of [['preview', REPO, '12'], ['give', REPO, '12'], ['give', REPO, '12', '--yes'], ['list'], ['show', REPO], ['list', '--json'],
      ['show', REPO, '--json'], ['add', REPO, '--to', 'a@r'], ['import-bot', 's.json', '--repo', REPO]]) await run(args);
    await run(['give', REPO, '12'], answer, async () => { throw new NoTerminal(); });
    await run(['pause', REPO], { code: 'failed', reason: `reason${H}` });
    for (const out of shown) expect(out).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202e]/);
  });
});

describe('ledge issues: the terminal', () => {
  const tty = () => Object.assign(new PassThrough(), { isTTY: true, setRawMode: () => {} });
  const typed = async (keys: string) => {
    const input = tty(), output = tty();
    output.resume();
    const answer = confirmOnTerminal('? ', input as never, output as never);
    setImmediate(() => input.write(keys));
    return answer;
  };

  it('takes a yes in both languages, and anything else as no', async () => {
    for (const yes of ['o', 'O', 'oui', 'y', 'yes', ' Oui ']) expect(await typed(`${yes}\r`), yes).toBe(true);
    for (const no of ['', 'n', 'non', 'no', 'ok', 'yess']) expect(await typed(`${no}\r`), no).toBe(false);
  });
  it('reads Ctrl-C as a no', async () => {
    expect(await typed('\u0003')).toBe(false);
  });
  it('has nobody to ask when either end is not a terminal', async () => {
    for (const [input, output] of [[new PassThrough(), tty()], [tty(), new PassThrough()]]) {
      await expect(confirmOnTerminal('? ', input as never, output as never)).rejects.toBeInstanceOf(NoTerminal);
    }
  });
});

describe('ledge issues: run', () => {
  it('help exits 0 and a usage error 1', async () => {
    for (const args of [[], ['--help'], ['-h']]) expect((await runIssues(args)).code, args.join(' ')).toBe(0);
    for (const args of [['frob'], ['give', REPO]]) {
      const r = await runIssues(args);
      expect(r.code, args.join(' ')).toBe(1);
      expect(r.line).toContain('ledge issues import-bot');
    }
  });
});

describe('ledge issues: commands in the daemon texts', () => {
  const repo = 'github.com/some-rather-long-organisation/ledge-desktop-integration';
  const seat = 'integration-pilot-lead@ledge-dev-integration', rig = 'ledge-dev-integration';
  const short = 'some-rather-long-organisation/ledge-desktop-integration';
  type Named = [text: string, commands: string[]];

  /** What commands.ts answers to `cmd` about a watch set as `over` says. */
  async function answered(cmd: Partial<IssuesCmd>, over: Partial<IssueWatch> = {}, at = repo): Promise<string> {
    const run = createCommands({
      state: { v: 1, watches: at ? { [at]: { watch: newWatch({ ...over, origin: at, seat }), issues: {}, told: {} } } : {} },
      loaded: { ok: true }, stopping: () => false, alone: (work: () => Promise<unknown>) => work(), signedIn: async () => new Set<string>()
    } as unknown as CommandDeps);
    return (await run({ type: 'issues.cmd', rid: '1', op: 'add', repo, ...cmd })).reason!;
  }
  /** What rig.ts says when OpenRig keeps the issue's row for another seat. */
  async function kept(state: string): Promise<string> {
    const there = `other-${seat}`;
    const rigs = createIssueRig(
      (async () => ({ code: 0, stdout: JSON.stringify({ state, destinationSession: there }) })) as never,
      { task: async () => ({ ok: false, reused: true, reason: 'qitem_id_reuse' }) } as never
    );
    const r = await rigs.give(repo, 7, seat, { title: 't', text: 'b' });
    return r.ok ? '' : r.reason;
  }

  async function texts(): Promise<Named[]> {
    const start = `rig up ${rig} --existing --yes`, alone = `rig launch ${rig} ${seat}`, recover = [`rig send ${seat} reprends`, `rig down ${rig}`, start],
      look = `rig ps --nodes --rig ${rig}`;
    const edit = `ledge issues edit ${repo} --to <siège>`, give = `ledge issues give ${repo} <numéro>`;
    const back = `ledge issues edit ${repo} --to other-${seat}`;
    const added = await answered(
      { op: 'import', imported: { repo: 'Some-Rather-Long-Organisation/ledge-desktop-integration', baseline: 1, sent: {} } },
      { state: 'paused', checkout: "/home/o/l'atelier, (vieux) travail", featureLabels: ['good first', 'fonctionnalit'] }
    );
    return [
      ...(['no-wake', 'no-coordinator', 'not-asked', 'not-back'] as const).map((why): Named => [stopped(repo, seat, [1, 2], why, false).text, [start]]),
      [stopped(repo, seat, [1, 2], 'seat-only', true).text, [alone]],
      [stuck(repo, seat, [1], 'le siège démarre').text, [look]],
      [stuckIssues(repo, 'held:1', [1], 'x', `Pour voir l’état du rig : ${look}`).text, [look]],
      [absent(repo, seat, [1]).text, [edit]],
      [refused(repo, seat, [1], 'auth').text, recover], [refused(repo, seat, [], 'billing').text, recover],
      [notNow(repo, seat, { state: 'stopped' }, false)!, [start]], [notNow(repo, seat, { state: 'stopped' }, true)!, [alone]],
      [notNow(repo, seat, { state: 'unreadable' }, false)!, [look]],
      [notNow(repo, seat, { state: 'absent' }, false)!, [edit]],
      [unread(repo, 'unauthenticated', 'x').text, ['gh auth login']], [unread(repo, 'error', 'x').text, [`gh repo view ${short}`]],
      [tooMany(repo, 4).text, [give]], [stale(repo, seat, 1, 2).text, [look]],
      [skipped(repo, 9, 'x'), [`ledge issues give ${repo} 9`]],
      [wakeOf({ rig, numbers: [1], origin: repo }).body, [start]],
      [await kept('failed'), [back]], [await kept('pending'), [back]],
      [await answered({ watch: { seat } }), [`ledge issues edit ${repo} --to <siège>`]],
      [await answered({ op: 'import', imported: {} }), [`ledge issues pause ${repo}`]],
      [await answered({ op: 'pause' }, {}, ''), [`ledge issues add ${repo} --to <siège>`]],
      [await answered({ op: 'preview', number: 7 }), ['gh auth login']],
      // The second is as `addCommand` writes it, a quoted argument holding a quote, a comma and a parenthesis.
      [added, [`ledge issues rm ${repo}`, added.slice(added.indexOf('puis ') + 5)]]
    ];
  }

  it('keeps each one whole on a line, wherever it starts', async () => {
    const named = await texts();
    expect(named.at(-1)![1][1]).toMatch(/^ledge issues add .*'good first,fonctionnalit'.* --paused$/);
    for (const [text, commands] of named) {
      expect(text.match(/ledge issues|rig (?:up|ps|down|launch|send)|gh auth|gh repo/g), text).toHaveLength(commands.length);
      // Padding walks the commands across every column.
      for (let pad = 0; pad < 100; pad += 3) {
        const { client } = fake(() => ({ code: 'failed', reason: `${'x '.repeat(pad / 2 | 0)}${pad % 2 ? 'y' : ''}${text}` }));
        const lines = (await issuesOnClient(client, ['give', repo, '7', '--yes'], options())).line.split('\n');
        for (const command of commands) expect(lines.some(l => l.includes(command)), `${pad}: ${command}\n${lines.join('\n')}`).toBe(true);
      }
    }
  });
});

describe('the guide', () => {
  const guide = readFileSync(new URL('../../../docs/guides/ledge-guide.md', import.meta.url), 'utf8');
  const section = guide.split('\n## La surveillance des issues\n')[1]?.split('\n## ')[0] ?? '';
  // The lines of its code blocks, then the commands quoted in its sentences.
  const blocks = [...section.matchAll(/^```\w*\n([\s\S]*?)^```/gm)].flatMap(m => m[1]!.split('\n'));
  const inline = [...section.replace(/^```[\s\S]*?^```/gm, '').matchAll(/`([^`]+)`/g)].map(m => m[1]!);
  const commands = [...blocks, ...inline].filter(l => l.startsWith('ledge issues ')).map(l => l.split(' #')[0]!.trim());

  it('writes each `ledge issues` command as the CLI parses it, every one of them included', () => {
    const parsed = commands.map(command => ({ command, args: issuesArgs(command.split(/\s+/).slice(2), '/w') }));
    expect(parsed.filter(p => !p.args).map(p => p.command)).toEqual([]);
    for (const p of parsed) if (p.args && 'repo' in p.args) expect(normalOrigin(p.args.repo), p.command).toBe(REPO);
    expect([...new Set(parsed.map(p => p.args!.op))].sort())
      .toEqual(['add', 'edit', 'give', 'import-bot', 'list', 'pause', 'preview', 'resume', 'rm', 'show']);
  });
});
