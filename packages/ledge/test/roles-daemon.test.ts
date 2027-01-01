import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ClientMessage, RoleTarget, Session, Tool } from '@ledge/protocol';
import { Store } from '../src/daemon/store.js';
import { startServer } from '../src/daemon/server.js';
import { History } from '../src/daemon/history.js';
import { createOmpHost } from '../src/daemon/omp/host.js';
import { connect, type Client } from '../src/client.js';
import { AGENT_BIN } from '../src/spawn.js';
import { pathOf } from '../src/roles/files.js';
import { roleProject } from '../src/roles/context.js';
import { keptText } from '../src/roles/texts.js';
import type { Tmux } from '../src/tmux.js';
import { until } from './helpers.js';
import { standIn } from './platform.js';

const FAKE_OMP = [process.execPath, fileURLToPath(new URL('./fake-omp.mjs', import.meta.url))];
type Launched = { name: string; command: string[]; kept: string | undefined };
let srv: Awaited<ReturnType<typeof startServer>>; let store: Store; let home: string; let work: string; let c: Client; let launched: Launched[]; let n = 0; let slow: Promise<void> | undefined; let history: History;

function fakeTmux(): Tmux {
  const panes = new Set<string>();
  return {
    async newSession(o) { launched.push({ name: o.name, command: o.command, kept: keptText(o.name.replace('ledge-', '')) }); await slow; panes.add(o.name); },
    async sendText() {}, async sendKeys() {}, async capture() { return ''; }, async hasSession(x) { return panes.has(x); }, async listSessions() { return [...panes]; },
    async setOption() {}, async killSession(x) { panes.delete(x); }, attachArgs: x => ['attach', x]
  };
}
const put = (t: RoleTarget, source: string) => { const f = pathOf(t); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, source); };
const REVIEWER = '---\nlabel: Relecteur\nquand: relire\n---\nRelis la branche.\n';
const install = (...tools: Tool[]) => { const bin = mkdtempSync(join(home, 'bin-')); for (const t of tools) standIn(bin, AGENT_BIN[t]); return bin; };

async function start(tools: Tool[] = ['claude', 'codex', 'cursor', 'agy', 'omp']) {
  const bin = install(...tools);
  const env = async () => ({ ...process.env, PATH: bin });
  history = new History({ dir: join(home, 'history') });
  srv = await startServer({ store, history, tmux: fakeTmux(), port: 0, home, close: { freeMs: 50, exitMs: 50 }, handoverBriefMs: 20, agentEnv: env, omp: createOmpHost({ store, env: async () => ({ ...process.env }), dir: join(home, 'omp'), command: FAKE_OMP }) });
  c = await connect({ port: srv.port }); await c.next('snapshot');
}
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'ledge-roles-srv-')); process.env.LEDGE_HOME = home; process.env.FAKE_OMP_LOG = join(home, 'omp.log');
  work = join(home, 'berth'); mkdirSync(work); launched = []; slow = undefined; store = new Store();
  writeFileSync(join(home, 'projects.json'), JSON.stringify({ projects: [{ id: 'berth', name: 'Berth', color: 'blue', repos: [{ machine: 'local', path: work }] }], rules: [] }));
});
afterEach(async () => { await c.close(); await srv.close(); delete process.env.FAKE_OMP_LOG; });

const ask = async (m: Omit<Extract<ClientMessage, { type: 'role.launch' }>, 'type' | 'rid'>) => {
  const rid = `r${++n}`;
  c.send({ type: 'role.launch', rid, ...m });
  const r = await c.next('role.launched', 5000); expect(r.rid).toBe(rid); return r;
};
const end = (id: string, key = 'conv-1') => store.upsert({ ...store.get(id)!, state: 'exited', agentSessionId: key });
const has = (argv: string[], ...run: string[]) => argv.some((_, i) => run.every((x, j) => argv[i + j] === x));

describe('launching with a role', () => {
  it('answers with the name, the tool, why and the texts, and passes the mission untouched', async () => {
    put({ kind: 'role', role: 'relecteur' }, REVIEWER.replace('---\nRelis', 'autonomie: demander\nmodeles: { claude: opus }\n---\nRelis')); put({ kind: 'rules', project: 'berth' }, 'Commits sans portée.');
    await start();
    const mission = `-a $x\n'y' "z"`;
    const r = await ask({ role: 'relecteur', tool: 'claude', name: 'Rex', cwd: work, prompt: mission });
    expect(r).toMatchObject({ name: 'Rex', tool: 'claude', why: 'asked', texts: ['role', 'rules'] });
    const [l] = launched;
    expect(has(l!.command, '--permission-mode', 'manual')).toBe(true); expect(has(l!.command, '--model', 'opus')).toBe(true);
    expect(l!.command.slice(-2)).toEqual(['--', mission]);
    expect(store.get(r.id!)).toMatchObject({ role: 'relecteur', roleLabel: 'Relecteur', autonomy: 'demander', model: 'opus' });
    // Kept before the agent starts: a hook quicker than the record still finds the role.
    expect(l!.kept).toMatch(/Relis la branche\.[\s\S]*Commits sans portée\./);
  });
  it('takes the model asked, then the role’s for that tool, then none', async () => {
    put({ kind: 'role', role: 'relecteur' }, REVIEWER.replace('---\nRelis', 'modeles: { codex: gpt-5.5 }\n---\nRelis'));
    await start();
    expect(store.get((await ask({ role: 'relecteur', tool: 'codex', cwd: work })).id!)!.model).toBe('gpt-5.5');
    expect(store.get((await ask({ role: 'relecteur', tool: 'codex', model: 'gpt-6', cwd: work })).id!)!.model).toBe('gpt-6');
    expect(store.get((await ask({ role: 'relecteur', tool: 'claude', cwd: work })).id!)!.model).toBeUndefined();
  });
  it('applies the same checks to a front’s launch', async () => {
    put({ kind: 'role', role: 'teams' }, '---\nlabel: Teams\nquand: écrire\noutils: [codex]\nraison: connecteur Teams\nautonomie: auto\n---\nx');
    await start();
    c.send({ type: 'session.launch', tool: 'claude', cwd: work, role: 'teams' });
    expect((await c.next('error')).message).toBe('Teams ne tourne que sur Codex (connecteur Teams).');
    c.send({ type: 'session.launch', tool: 'codex', cwd: work, role: 'teams', prompt: 'va' });
    const { id } = await c.next('session.launched');
    expect(store.get(id)).toMatchObject({ role: 'teams', roleLabel: 'Teams', autonomy: 'auto' });
    expect(has(launched[0]!.command, '-a', 'never', '-s', 'workspace-write')).toBe(true);
  });
  it('takes the first of the role’s agents installed when the front’s was only planned, without what was meant for that one', async () => {
    put({ kind: 'role', role: 'relecteur' }, REVIEWER.replace('---\nRelis', 'outils: [cursor, codex]\nraison: habitude\nmodeles: { codex: gpt-5.5 }\n---\nRelis'));
    await start(['codex']);
    c.send({ type: 'session.launch', tool: 'cursor', cwd: work, role: 'relecteur' });
    expect((await c.next('error')).message).toContain('Cursor Agent n’est pas installé');
    c.send({ type: 'session.launch', tool: 'cursor', toolFromRole: true, model: 'auto', effort: 'high', cwd: work, role: 'relecteur' });
    const s = store.get((await c.next('session.launched')).id)!;
    expect(s).toMatchObject({ tool: 'codex', model: 'gpt-5.5' }); expect(s.effort).toBeUndefined();
  });
  it('leaves the role’s model out when the person chose the agent’s own default', async () => {
    put({ kind: 'role', role: 'relecteur' }, REVIEWER.replace('---\nRelis', 'modeles: { claude: opus }\n---\nRelis'));
    await start();
    c.send({ type: 'session.launch', tool: 'claude', ownModel: true, cwd: work, role: 'relecteur' });
    expect(store.get((await c.next('session.launched')).id)!.model).toBeUndefined();
  });
  it('refuses an unknown or unreadable role, a level the tool cannot hold, and creates nothing', async () => {
    put({ kind: 'role', role: 'casse' }, '---\nlabel: C\nquand: c\nautonomie: totale\n---\nx');
    put({ kind: 'role', role: 'prudent' }, REVIEWER.replace('---\nRelis', 'autonomie: demander\n---\nRelis'));
    await start();
    expect((await ask({ role: 'absent', cwd: work })).reason).toContain('absent');
    expect((await ask({ role: 'casse', cwd: work })).reason).toContain('totale');
    expect((await ask({ role: 'prudent', tool: 'agy', cwd: work })).reason).toMatch(/Antigravity.*demander/);
    expect((await ask({ role: 'prudent', cwd: join(home, 'nulle-part') })).reason).toBeTruthy();
    expect(launched).toEqual([]); expect(store.all()).toEqual([]);
  });
  it('prefers the default agent, which survives a restart, then the launcher’s tool', async () => {
    put({ kind: 'role', role: 'relecteur' }, REVIEWER);
    await start(['claude', 'codex', 'agy']);
    const at = new Date().toISOString();
    store.upsert({ id: 'pim', name: 'Pim', tool: 'codex', cwd: work, project: 'berth', title: 'Pim', tmuxSession: null, state: 'idle', helpers: [], startedAt: at, lastActivityAt: at, source: 'launcher' });
    expect(await ask({ role: 'relecteur', cwd: work })).toMatchObject({ tool: 'claude', why: 'fallback', texts: ['role'] });
    expect(await ask({ role: 'relecteur', cwd: work, by: 'pim' })).toMatchObject({ tool: 'codex', why: 'launcher' });
    c.send({ type: 'tool.default', tool: 'agy' });
    expect(await ask({ role: 'relecteur', cwd: work, by: 'pim' })).toMatchObject({ tool: 'agy', why: 'default' });
    await c.close(); await srv.close(); await start(['claude', 'codex', 'agy']);
    expect(await ask({ role: 'relecteur', cwd: work })).toMatchObject({ tool: 'agy', why: 'default' });
  });
  it('gives two launches in flight two names', async () => {
    put({ kind: 'role', role: 'relecteur' }, REVIEWER); await start();
    let go = () => {}; slow = new Promise(r => { go = r; });
    for (const rid of ['a', 'b']) c.send({ type: 'role.launch', rid, role: 'relecteur', tool: 'claude', cwd: work });
    await until(() => launched.length === 2); go();
    const names = [(await c.next('role.launched')).name, (await c.next('role.launched')).name];
    expect(new Set(names).size).toBe(2);
  });
  it('puts the role before the mission for Cursor, which takes no text from a hook', async () => {
    put({ kind: 'role', role: 'relecteur' }, REVIEWER); await start();
    const r = await ask({ role: 'relecteur', tool: 'cursor', cwd: work, prompt: 'Relis feat/x' });
    expect(launched[0]!.command.at(-1)).toMatch(/^Ton rôle : Relecteur[\s\S]*Relis la branche\.[\s\S]*ledge start[\s\S]*Relis feat\/x$/);
    expect(store.get(r.id!)!.topic).toBe('Relis feat/x');
    await ask({ role: 'relecteur', tool: 'cursor', cwd: work });
    expect(launched[1]!.command.at(-1)).toMatch(/Relis la branche\.[\s\S]*attends/);
  });
  it('gives OMP its role on its command line, and its approval mode', async () => {
    put({ kind: 'role', role: 'relecteur' }, REVIEWER.replace('---\nRelis', 'autonomie: modifs\n---\nRelis')); await start();
    const argv = () => readFileSync(join(home, 'omp.log'), 'utf8').trim().split('\n').map(l => JSON.parse(l) as { argv?: string[] }).flatMap(x => (x.argv ? [x.argv] : []));
    const r = await ask({ role: 'relecteur', tool: 'omp', cwd: work, prompt: 'va' });
    const said = (a: string[]) => a[a.indexOf('--append-system-prompt') + 1];
    expect(said(argv()[0]!)).toMatch(/Relis la branche\.[\s\S]*ledge start/); expect(has(argv()[0]!, '--approval-mode', 'write')).toBe(true);
    expect(store.get(r.id!)).toMatchObject({ role: 'relecteur', autonomy: 'modifs', approval: 'write' });
    // Resumed, it reads the role as it is now, with the autonomy it was launched with.
    put({ kind: 'role', role: 'relecteur' }, REVIEWER.replace('---\nRelis la branche.', 'autonomie: auto\n---\nRelis deux fois.'));
    c.send({ type: 'session.archive', id: r.id! }); await until(() => store.get(r.id!)!.archivedAt !== undefined, 5000);
    c.send({ type: 'session.resume', id: r.id! }); await until(() => argv().length === 2 && store.get(r.id!)!.state === 'idle', 5000);
    expect(said(argv()[1]!)).toContain('Relis deux fois.'); expect(has(argv()[1]!, '--approval-mode', 'write')).toBe(true);
    expect(store.get(r.id!)).toMatchObject({ role: 'relecteur', roleLabel: 'Relecteur', autonomy: 'modifs' });
  });
  it('lets the approval the person chose for OMP win over the role’s', async () => {
    put({ kind: 'role', role: 'relecteur' }, REVIEWER.replace('---\nRelis', 'autonomie: auto\n---\nRelis')); await start();
    c.send({ type: 'session.launch', tool: 'omp', cwd: work, role: 'relecteur', approval: 'always-ask' });
    const s = store.get((await c.next('session.launched', 5000)).id)!;
    expect(s.role).toBe('relecteur'); expect(s.approval).toBeUndefined(); expect(s.autonomy).toBeUndefined();
  });
});

describe('what the thread is told of a prompt (chat cards)', () => {
  const submit = (id: string, text: string) => store.apply(id, { name: 'UserPromptSubmit', at: new Date().toISOString(), source: 'hook', text });
  it('the first instruction of a role, whatever the tool; Cursor’s holds the role’s rules, its mission apart', async () => {
    put({ kind: 'role', role: 'relecteur' }, REVIEWER); await start();
    const claude = (await ask({ role: 'relecteur', tool: 'claude', cwd: work, prompt: 'Relis feat/x' })).id!;
    submit(claude, 'Relis feat/x'); submit(claude, 'Relis feat/x');
    expect(history.items(claude)).toMatchObject([{ kind: 'prompt', text: 'Relis feat/x', brief: { role: 'relecteur', label: 'Relecteur' } }, { kind: 'prompt' }]);
    expect(history.items(claude)[1]).not.toHaveProperty('brief');
    const cursor = (await ask({ role: 'relecteur', tool: 'cursor', cwd: work, prompt: 'Relis feat/y' })).id!, sent = launched.at(-1)!.command.at(-1)!;
    submit(cursor, sent);
    expect(history.items(cursor)).toMatchObject([{ kind: 'prompt', text: sent.trim(), brief: { role: 'relecteur', mission: 'Relis feat/y' } }]);
    const omp = (await ask({ role: 'relecteur', tool: 'omp', cwd: work, prompt: 'Relis feat/z' })).id!;
    await until(() => history.items(omp).some(i => i.kind === 'prompt'));
    expect(history.items(omp).find(i => i.kind === 'prompt')).toMatchObject({ text: 'Relis feat/z', brief: { role: 'relecteur' } });
  });
  it('without a role: nothing; what a screen of Ledge sends: the person’s', async () => {
    await start();
    c.send({ type: 'session.launch', tool: 'claude', cwd: work, prompt: 'Salut' });
    const { id } = await c.next('session.launched', 5000);
    submit(id, 'Salut');
    expect(history.items(id).at(-1)).toEqual(expect.not.objectContaining({ brief: expect.anything() }));
    store.upsert({ ...store.get(id)!, state: 'idle' });
    const quoted = '<ledge-task id="t0000a1" from="Otto">Tâche de Otto : « Trier ». Lis-la : ledge task show t0000a1</ledge-task>';
    c.send({ type: 'session.reply', id, text: quoted }); c.send({ type: 'ping', requestId: 'p' }); await c.next('pong', 5000);
    submit(id, quoted);
    expect(history.items(id).at(-1)).toMatchObject({ kind: 'prompt', text: quoted, typed: 'person' });
  });
});

describe('keeping the role of a session', () => {
  const launchAuto = async (tool: Tool = 'claude'): Promise<Session> => {
    put({ kind: 'role', role: 'relecteur' }, REVIEWER.replace('---\nRelis', 'autonomie: modifs\n---\nRelis')); await start();
    const s = store.get((await ask({ role: 'relecteur', tool, cwd: work, prompt: 'va' })).id!)!;
    put({ kind: 'role', role: 'relecteur' }, REVIEWER.replace('---\nRelis', 'autonomie: auto\n---\nRelis'));
    return s;
  };
  it('resumes with the autonomy it was launched with', async () => {
    for (const [tool, args] of [['claude', ['--permission-mode', 'acceptEdits']], ['codex', ['-a', 'on-request', '-s', 'workspace-write']], ['agy', ['--mode', 'accept-edits']]] as const) {
      const s = await launchAuto(tool); end(s.id); launched = [];
      c.send({ type: 'session.resume', id: s.id }); await until(() => store.get(s.id)!.state === 'starting' && launched.length === 1);
      expect(has(launched[0]!.command, ...args), tool).toBe(true);
      expect(launched[0]!.command.filter(x => x === '--mode').length).toBeLessThan(2);
      await until(() => store.get(s.id)!.role === 'relecteur');
      expect(store.get(s.id)).toMatchObject({ role: 'relecteur', roleLabel: 'Relecteur', autonomy: 'modifs' });
      if (tool !== 'agy') { await c.close(); await srv.close(); }
    }
  });
  it('keeps it through a model change', async () => {
    const s = await launchAuto(); launched = [];
    store.upsert({ ...store.get(s.id)!, state: 'idle', agentSessionId: 'conv-1' });
    c.send({ type: 'session.model', id: s.id, model: 'sonnet', effort: null });
    await until(() => launched.length === 1, 8000);
    expect(has(launched[0]!.command, '--permission-mode', 'acceptEdits')).toBe(true);
    await until(() => store.get(s.id)!.model === 'sonnet');
    expect(store.get(s.id)).toMatchObject({ role: 'relecteur', autonomy: 'modifs' });
  });
  it('hands it to the session that relieves it, even once the file is gone', async () => {
    const s = await launchAuto(); launched = [];
    put({ kind: 'role', role: 'relecteur' }, '---\nlabel: Relecteur\nquand: x\nautonomie: totale\n---\nCassé.');
    store.upsert({ ...store.get(s.id)!, state: 'idle' });
    c.send({ type: 'session.handover', rid: 'h', id: s.id } as never);
    await until(() => launched.length === 1, 8000);
    expect(has(launched[0]!.command, '--permission-mode', 'acceptEdits')).toBe(true); expect(launched[0]!.kept).toContain('Relis la branche.');
    await until(() => store.all().some(x => x.id !== s.id && x.role === 'relecteur' && x.autonomy === 'modifs' && x.roleLabel === 'Relecteur'));
  });
  it('files the relief in the project its predecessor was put in by hand', async () => {
    const hold = join(home, 'hold'); mkdirSync(hold);
    writeFileSync(join(home, 'projects.json'), JSON.stringify({ projects: [{ id: 'hold', name: 'Hold', color: 'blue', repos: [{ machine: 'local', path: hold }] }, { id: 'berth', name: 'Berth', color: 'red', repos: [{ machine: 'local', path: work }] }], rules: [] }));
    put({ kind: 'rules', project: 'hold' }, 'Règle de Hold.');
    const s = await launchAuto(); launched = [];
    c.send({ type: 'projects.set', projects: { projects: JSON.parse(readFileSync(join(home, 'projects.json'), 'utf8')).projects, rules: [], sessions: [{ machine: 'local', session: s.id, project: 'hold' }] } });
    await until(() => readFileSync(join(home, 'projects.json'), 'utf8').includes(s.id));
    store.upsert({ ...store.get(s.id)!, state: 'idle' });
    c.send({ type: 'session.handover', rid: 'h', id: s.id } as never);
    await until(() => store.all().some(x => x.id !== s.id && x.role === 'relecteur'), 8000);
    const relief = store.all().find(x => x.id !== s.id)!;
    expect(launched[0]!.kept).toContain('Règle de Hold.');
    expect(await roleProject(relief)).toBe('hold');
  });
  it('drops the kept text with the session', async () => {
    const s = await launchAuto(); expect(existsSync(join(home, 'role-texts', `${s.id}.md`))).toBe(true);
    end(s.id); c.send({ type: 'session.delete', id: s.id }); await until(() => !store.get(s.id));
    expect(existsSync(join(home, 'role-texts', `${s.id}.md`))).toBe(false);
  });
});
