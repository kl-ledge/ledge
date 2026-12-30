// The issue watch's `rig` calls: the exact argument lists, what is read back, and that nothing throws.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createIssueRig, issueRid } from '../src/daemon/issues/rig.js';
import { createSeatForwarder, rowId, FORWARD_MS } from '../src/daemon/seatForward.js';
import type { RigRun } from '../src/daemon/openrig.js';

type Out = { code: number | null; stdout: string; stderr: string };
const ok = (stdout = '{}', stderr = ''): Out => ({ code: 0, stdout, stderr });
const gone: Out = { code: null, stdout: '', stderr: 'spawn rig ENOENT' };
const fakeRun = (out: Out | ((args: string[]) => Out)): RigRun & { calls: Array<[string[], number]> } => {
  const calls: Array<[string[], number]> = [];
  const run = (async (args: string[], ms: number) => { calls.push([args, ms]); return typeof out === 'function' ? out(args) : out; }) as RigRun & { calls: typeof calls };
  run.calls = calls;
  return run;
};

const ORIGIN = 'github.com/kl-ledge/ledge';
const URL = 'https://github.com/kl-ledge/ledge/issues/283';
const SEAT = 'dev-lead@ledge-dev';
const ID = 'qitem-ledge-task-4dae726c72fa082fcb565710';
const ASK_ID = rowId('ext:github-issues', `ask:${issueRid(ORIGIN, 283)}`);
const BRIEF = { title: 'Issue GitHub #283 : une panne', text: 'le texte' };
const ASK = { summary: 'Fonctionnalité demandée, issue #283', body: 'le corps\nsur deux lignes', questions: [{ id: 'issue', question: 'Faire ?', options: [] }] };
const WAKE = { summary: 'Relancer le rig ledge-dev', body: 'Le rig est arrêté.' };

/** A `rig` that keeps what the files it was given held while it ran. */
const reading = (out: Out) => {
  const seen: Record<string, { path: string; content: string; mode: number }> = {};
  const run = fakeRun(args => {
    for (const flag of ['--body-file', '--human-questions-file']) {
      const path = args[args.indexOf(flag) + 1]!;
      if (args.includes(flag)) seen[flag] = { path, content: readFileSync(path, 'utf8'), mode: statSync(path).mode & 0o777 };
    }
    return out;
  });
  return { run, seen };
};

let tmp: string;
beforeEach(() => { tmp = mkdtempSync(join(tmpdir(), 'ledge-issues-rig-test-')); });
afterEach(() => { rmSync(tmp, { recursive: true, force: true }); });
const rigOf = (run: RigRun) => createIssueRig(run, createSeatForwarder(run), tmp);
/** The argument list with each temporary file's path left out. */
const argsOf = (args: string[]): string[] => args.map(a => (a.startsWith(tmp) ? '<file>' : a));

describe('issueRid', () => {
  it('makes the row id the bot made', () => {
    expect(issueRid(ORIGIN, 283)).toBe('ext:github-issues:issue:kl-ledge:ledge:283');
    expect(rowId('ext:github-issues', issueRid(ORIGIN, 283))).toBe(ID);
  });
});

describe('nodes', () => {
  it('reads the rig\'s nodes, past a note printed first', async () => {
    const run = fakeRun(ok('Note: a newer rig exists\n[{"canonicalSessionName":"dev-lead@ledge-dev"}]'));
    expect(await rigOf(run).nodes('ledge-dev')).toEqual([{ canonicalSessionName: SEAT }]);
    expect(run.calls).toEqual([[['ps', '--nodes', '--json', '--full', '--rig', 'ledge-dev'], FORWARD_MS]]);
  });
  it('is undefined when rig cannot run, fails or prints no JSON', async () => {
    for (const out of [gone, { code: 1, stdout: '{"error":"x"}', stderr: '' }, ok('nothing'), ok('[{')]) {
      expect(await rigOf(fakeRun(out)).nodes('ledge-dev')).toBeUndefined();
    }
  });
});

describe('holds', () => {
  it('tells a row that is not there from one that cannot be read', async () => {
    const holds = (out: Out) => rigOf(fakeRun(out)).holds(ID);
    expect(await holds(ok(JSON.stringify({ qitemId: ID, state: 'canceled' })))).toBe(true);
    expect(await holds({ code: 1, stdout: '{"error":"qitem_not_found","message":"x"}', stderr: '' })).toBe(false);
    for (const out of [gone, { code: 1, stdout: '', stderr: 'daemon not running' }, ok('nothing'), ok('{}')]) expect(await holds(out)).toBeUndefined();
  });
});

describe('give', () => {
  const reuse: Out = { code: 1, stdout: '{"error":"qitem_id_reuse","message":"used"}', stderr: '' };
  const held = (seat: string) => fakeRun(args => (args[1] === 'show' ? ok(JSON.stringify({ qitemId: ID, state: 'pending', destinationSession: seat })) : reuse));

  it('gives the brief to the seat under the issue\'s row id', async () => {
    const run = fakeRun(ok(JSON.stringify({ qitemId: ID })));
    expect(await rigOf(run).give(ORIGIN, 283, SEAT, BRIEF)).toEqual({ ok: true, qitem: ID });
    expect(run.calls).toEqual([[['queue', 'create', '--source', 'github-issues@external', '--destination', SEAT, '--id', ID,
      '--summary', BRIEF.title, '--body', `${BRIEF.title}\n\nle texte\n\n(confiée via Ledge par github-issues)`, '--json'], FORWARD_MS]]);
  });
  it('a row already there for the same seat is given', async () => {
    const run = held(SEAT);
    expect(await rigOf(run).give(ORIGIN, 283, SEAT, BRIEF)).toEqual({ ok: true, qitem: ID });
    expect(run.calls[1]).toEqual([['queue', 'show', ID, '--json'], FORWARD_MS]);
  });
  it('a row already there for another seat is an error naming it', async () => {
    expect(await rigOf(held('qa-check@ledge-dev')).give(ORIGIN, 283, SEAT, BRIEF))
      .toEqual({ ok: false, reason: expect.stringContaining('qa-check@ledge-dev') });
  });
  it('says the two ways out of a row held for another seat: that seat, or closing the row', async () => {
    const given = await rigOf(held('qa-check@ledge-dev')).give(ORIGIN, 283, SEAT, BRIEF);
    expect(given).toMatchObject({ reason: expect.stringContaining(`ledge issues edit ${ORIGIN} --to qa-check@ledge-dev`) });
    expect(given).toMatchObject({ reason: expect.stringMatching(new RegExp(`clos la ligne ${ID}`)) });
  });
  const closed = (row: object) => rigOf(fakeRun(args => (args[1] === 'show' ? ok(JSON.stringify({ qitemId: ID, destinationSession: 'qa-check@ledge-dev', ...row })) : reuse)))
    .give(ORIGIN, 283, SEAT, BRIEF);
  it.each(['done', 'handed-off'])('a row for another seat closed as %s is this issue already dealt with', async state => {
    expect(await closed({ state, pickup: { state: 'terminal' } })).toEqual({ ok: true, qitem: ID });
  });
  it.each(['canceled', 'failed', 'denied'])('a row for another seat closed as %s is refused: the work was not done, and the two ways out are said', async state => {
    const given = await closed({ state, pickup: { state: 'terminal' } });
    expect(given).toMatchObject({ ok: false, reason: expect.stringContaining('sans que le travail soit fait') });
    expect(given).toMatchObject({ reason: expect.stringContaining(`ledge issues edit ${ORIGIN} --to qa-check@ledge-dev`) });
    expect(given).toMatchObject({ reason: expect.stringContaining('comme faite') });
  });
  it('a row for another seat is not dealt with because its pickup is over', async () => {
    expect(await closed({ state: 'in-progress', pickup: { state: 'terminal' } })).toMatchObject({ ok: false });
  });
  it('a row that cannot be read back is not counted as given', async () => {
    const run = fakeRun(args => (args[1] === 'show' ? gone : reuse));
    expect(await rigOf(run).give(ORIGIN, 283, SEAT, BRIEF)).toEqual({ ok: false, reason: expect.stringContaining(ID) });
  });
  it('a refusal keeps OpenRig\'s words, without a secret', async () => {
    const run = fakeRun({ code: 1, stdout: '{"error":"x","message":"bad token=abc123"}', stderr: '' });
    expect(await rigOf(run).give(ORIGIN, 283, SEAT, BRIEF)).toEqual({ ok: false, reason: 'OpenRig a refusé : bad token=[redacted]' });
    expect(await rigOf(fakeRun(gone)).give(ORIGIN, 283, SEAT, BRIEF)).toEqual({ ok: false, reason: expect.stringContaining('rig introuvable') });
  });
});

describe('ask', () => {
  it('puts the decision to the owner from private files that are gone afterwards', async () => {
    const { run, seen } = reading(ok());
    expect(await rigOf(run).ask(ORIGIN, 283, ASK, URL)).toEqual({ ok: true, qitem: ASK_ID });
    expect(argsOf(run.calls[0]![0])).toEqual(['queue', 'create', '--source', 'github-issues@external', '--destination', 'ledge@external',
      '--id', ASK_ID, '--summary', ASK.summary, '--body-file', '<file>', '--human-questions-file', '<file>', '--evidence-ref', URL, '--json']);
    expect(seen['--body-file']!.content).toBe(ASK.body);
    expect(JSON.parse(seen['--human-questions-file']!.content)).toEqual(ASK.questions);
    if (process.platform !== 'win32') expect([seen['--body-file']!.mode, seen['--human-questions-file']!.mode]).toEqual([0o600, 0o600]);
    expect(existsSync(seen['--body-file']!.path)).toBe(false);
    expect(readdirSync(tmp)).toEqual([]);
  });
  it('a refusal says why and leaves no file', async () => {
    const run = fakeRun({ code: 1, stdout: '', stderr: 'Queue create request ID: 1\nno evidence' });
    expect(await rigOf(run).ask(ORIGIN, 283, ASK, URL)).toEqual({ ok: false, reason: 'OpenRig a refusé : no evidence' });
    expect(await rigOf(fakeRun(gone)).ask(ORIGIN, 283, ASK, URL)).toEqual({ ok: false, reason: expect.stringContaining('rig introuvable') });
    expect(readdirSync(tmp)).toEqual([]);
  });
  it('a temporary folder that cannot be made is a reason, not a throw', async () => {
    const run = fakeRun(ok());
    const rig = createIssueRig(run, createSeatForwarder(run), join(tmp, 'missing'));
    expect(await rig.ask(ORIGIN, 283, ASK, URL)).toEqual({ ok: false, reason: expect.stringContaining('ENOENT') });
    expect(await rig.news('x', URL, 'k')).toBe(false);
    expect(await rig.wake('id', WAKE)).toBe(false);
    expect(run.calls).toEqual([]);
  });
});

describe('a row already there', () => {
  // What OpenRig answers: the same body is a plain success; another body keeps the row and warns on stderr.
  const there: Out[] = [
    ok(), ok('{}', 'Warning: qitem q already exists with a different body. The supplied body was not saved'),
    { code: 1, stdout: '{"error":"qitem_body_not_saved"}', stderr: '' }, { code: 1, stdout: '{"error":"qitem_id_reuse"}', stderr: '' }
  ];
  it('is a success for an ask, a piece of news and a wake request', async () => {
    for (const out of there) {
      const rig = rigOf(fakeRun(out));
      expect(await rig.ask(ORIGIN, 283, ASK, URL)).toEqual({ ok: true, qitem: ASK_ID });
      expect(await rig.news('x', URL, 'k')).toBe(true);
      expect(await rig.wake('id', WAKE)).toBe(true);
    }
  });
});

/** What `execRun` answers for a call it killed, or one that printed nothing: Node's message, which echoes the whole command. */
const echo = (said: string): Out => ({ code: 1, stdout: '', stderr: `Command failed: /usr/bin/rig queue create --summary ${said} --body first\nECONNREFUSED ${said}` });
const killed = (said: string): Out => ({ ...echo(said), timedOut: true }) as Out;
const TRAPS = ['qitem_id_reuse', 'qitem_body_not_saved', 'already exists with a different body'];

describe('a call that did not go through', () => {
  const late = { ok: false, reason: "OpenRig n'a pas répondu à temps" };

  it('killed, is no success for any method, whatever the echoed command says', async () => {
    for (const said of TRAPS) {
      const rig = rigOf(fakeRun(killed(said)));
      expect(await rig.ask(ORIGIN, 283, ASK, URL)).toEqual(late);
      expect(await rig.news(said, URL, 'k')).toBe(false);
      expect(await rig.wake('id', WAKE)).toBe(false);
      expect(await rig.give(ORIGIN, 283, SEAT, BRIEF)).toEqual(late);
      expect(await rig.nodes('ledge-dev')).toBeUndefined();
      expect(await rig.row(ID)).toBeNull();
    }
    expect(readdirSync(tmp)).toEqual([]);
  });
  it('never gives the echoed command as its reason', async () => {
    const rig = rigOf(fakeRun(echo('qitem_id_reuse')));
    const failed = { ok: false, reason: 'OpenRig a refusé : rig a fini en erreur (1)' };
    expect(await rig.ask(ORIGIN, 283, ASK, URL)).toEqual(failed);
    expect(await rig.give(ORIGIN, 283, SEAT, BRIEF)).toEqual(failed);
  });
  it('a refusal of another kind that quotes those words is no success', async () => {
    for (const said of TRAPS) {
      const rig = rigOf(fakeRun({ code: 1, stdout: JSON.stringify({ error: 'invalid_input', message: `summary says ${said}` }), stderr: said }));
      expect((await rig.ask(ORIGIN, 283, ASK, URL)).ok).toBe(false);
      expect(await rig.news('x', URL, 'k')).toBe(false);
      expect(await rig.wake('id', WAKE)).toBe(false);
    }
  });
});

describe('row', () => {
  const show = (over: object) => rigOf(fakeRun(ok(JSON.stringify({ qitemId: ID, state: 'done', destinationSession: 'ledge@external', ...over })))).row(ID);

  it('reads the state, the pickup, the seat and the answer', async () => {
    const run = fakeRun(ok(JSON.stringify({ qitemId: ID, state: 'pending', destinationSession: SEAT, pickup: { state: 'unclaimed' } })));
    expect(await rigOf(run).row(ID)).toStrictEqual({ state: 'pending', pickup: 'unclaimed', seat: SEAT });
    expect(run.calls).toEqual([[['queue', 'show', ID, '--json'], FORWARD_MS]]);
  });
  it('reads « Faire » as do, anything else the owner said as later, no answer as none', async () => {
    expect((await show({ humanAnswers: { issue: 'do' } }))?.answer).toBe('do');
    expect((await show({ humanAnswers: { issue: 'later' } }))?.answer).toBe('later');
    expect((await show({ humanAnswers: { issue: { kind: 'typed-reply', text: 'pas maintenant' } } }))?.answer).toBe('later');
    expect((await show({}))?.answer).toBeUndefined();
    expect((await show({ humanAnswers: { other: 'do' } }))?.answer).toBeUndefined();
  });
  it('is null when the row cannot be read', async () => {
    for (const out of [gone, { code: 1, stdout: '{"state":"done"}', stderr: '' }, ok('not JSON'), ok('{"error":"not_found"}')]) {
      expect(await rigOf(fakeRun(out)).row(ID)).toBeNull();
    }
  });
});

describe('news', () => {
  it('is a quiet update to the owner, with the link and the first line as its summary', async () => {
    const { run, seen } = reading(ok());
    expect(await rigOf(run).news('Claude n’est plus connecté.\nLance claude.', URL, 'login:1')).toBe(true);
    expect(argsOf(run.calls[0]![0])).toEqual(['queue', 'create', '--source', 'github-issues@external', '--destination', 'ledge@external',
      '--id', rowId('ext:github-issues', 'news:login:1'), '--summary', 'Claude n’est plus connecté.', '--body-file', '<file>',
      '--human-intent', 'update', '--evidence-ref', URL, '--json']);
    expect(seen['--body-file']!.content).toBe('Claude n’est plus connecté.\nLance claude.');
    expect(readdirSync(tmp)).toEqual([]);
  });
  it('is false when rig cannot run or refuses', async () => {
    expect(await rigOf(fakeRun(gone)).news('x', URL, 'k')).toBe(false);
    expect(await rigOf(fakeRun({ code: 1, stdout: '', stderr: 'no' })).news('x', URL, 'k')).toBe(false);
  });
});

describe('wake', () => {
  it('asks the coordinator under the caller\'s id', async () => {
    const { run, seen } = reading(ok());
    expect(await rigOf(run).wake('qitem-ledge-task-wake', WAKE)).toBe(true);
    expect(argsOf(run.calls[0]![0])).toEqual(['queue', 'create', '--source', 'github-issues@external', '--destination', 'coord-agent@ledge',
      '--id', 'qitem-ledge-task-wake', '--summary', WAKE.summary, '--body-file', '<file>', '--tags', 'ledge-wake', '--json']);
    expect(seen['--body-file']!.content).toBe(WAKE.body);
    expect(readdirSync(tmp)).toEqual([]);
  });
  it('is false when rig cannot run', async () => {
    expect(await rigOf(fakeRun(gone)).wake('id', WAKE)).toBe(false);
  });
});
