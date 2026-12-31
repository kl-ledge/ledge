import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { connect, type Client } from '../src/client.js';
import type { RoleTarget } from '@ledge/protocol';
import { Store } from '../src/daemon/store.js';
import { startServer } from '../src/daemon/server.js';
import { AGENT_BIN } from '../src/spawn.js';
import { pathOf } from '../src/roles/files.js';
import { runRole, runStart, startLine } from '../src/cli/role.js';
import { parseLedgeCommand } from '../src/cli/send.js';
import { formatWho } from '../src/cli/who.js';
import { sessionRow } from '../src/cli/sessions.js';
import { runHook } from '../src/cli/hook.js';
import { linuxOnlySuite, posixPath } from './platform.js';
import type { Tmux } from '../src/tmux.js';

let home: string; let work: string;
const put = (t: RoleTarget, source: string) => { const f = pathOf(t); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, source); };
const REVIEWER = '---\nlabel: Relecteur\nquand: relire une branche\n---\nRelis la branche.\n';
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'ledge-role-cli-')); process.env.LEDGE_HOME = home; work = join(home, 'berth'); mkdirSync(work);
  writeFileSync(join(home, 'projects.json'), JSON.stringify({ projects: [{ id: 'berth', name: 'Berth', color: 'blue', repos: [{ machine: 'local', path: work }] }], rules: [] }));
  put({ kind: 'role', role: 'relecteur' }, REVIEWER); put({ kind: 'rules', project: 'berth' }, 'Commits sans portée.');
});

describe('ledge role', () => {
  it('lists the roles of the folder’s project, for a person and for a script', async () => {
    put({ kind: 'complement', role: 'pixel', project: 'berth' }, '---\nlabel: Pixel\nquand: dessiner\noutils: [codex]\nraison: images\n---\nDessine.');
    const here = await runRole(['list'], { cwd: work });
    expect(here.code).toBe(0); expect(here.line).toMatch(/pixel\s+Pixel\s+dessiner.*codex \(images\)\nrelecteur\s+Relecteur\s+relire une branche/);
    expect((await runRole(['list'], { cwd: home })).line).not.toContain('pixel');
    expect(JSON.parse((await runRole(['list', '--json'], { cwd: work })).line)).toEqual([
      { id: 'pixel', label: 'Pixel', quand: 'dessiner', tools: ['codex'], raison: 'images' }, { id: 'relecteur', label: 'Relecteur', quand: 'relire une branche' }]);
  });
  it('says so when there is none', async () => {
    process.env.LEDGE_HOME = mkdtempSync(join(tmpdir(), 'ledge-role-none-'));
    expect(await runRole(['list'], { cwd: work })).toEqual({ line: 'aucun rôle : ils se créent dans Ledge, Réglages › Rôles', code: 0 });
  });
  it('says which roles it leaves out, and why', async () => {
    put({ kind: 'role', role: 'casse' }, '---\nlabel: C\nquand: c\nautonomie: totale\n---\nx'); put({ kind: 'role', role: 'ancien' }, '---\nlabel: Ancien\n---\nx');
    const { line } = await runRole(['list'], { cwd: work });
    expect(line).toMatch(/^relecteur /); expect(line).toMatch(/À corriger avant de pouvoir les lancer :\n- ancien : .*quand[^\n]*\n- casse : .*totale/);
    put({ kind: 'rules', project: 'berth' }, 'x'.repeat(5001));
    const all = (await runRole(['list'], { cwd: work })).line;
    expect(all).not.toContain('aucun rôle'); expect(all).toMatch(/- relecteur : .*règles du projet.*5001/);
    expect(JSON.parse((await runRole(['list', '--json'], { cwd: work })).line)).toContainEqual({ id: 'relecteur', error: expect.stringContaining('5001') });
  });
  it('shows a role as a session of this folder gets it, or its file', async () => {
    expect((await runRole(['show', 'relecteur'], { cwd: work })).line).toMatch(/Relis la branche\.[\s\S]*Commits sans portée\./);
    expect(await runRole(['show', 'relecteur', '--source'], { cwd: work })).toEqual({ line: REVIEWER.trimEnd(), code: 0 });
    expect((await runRole(['show', 'absent'], { cwd: work }))).toMatchObject({ code: 1, line: expect.stringContaining('n’existe pas') });
    expect((await runRole(['danse'], { cwd: work }))).toMatchObject({ code: 1, line: expect.stringContaining('ledge role list') });
  });
});

describe('the line of ledge start', () => {
  it('says the name, the role, the tool and why, the folder and the texts', () => {
    // The folder is shown with the machine's own separators.
    const line = (x: Parameters<typeof startLine>[0]) => posixPath(startLine(x));
    const o = { name: 'Rex', label: 'Relecteur', tool: 'codex' as const, cwd: join(homedir(), 'x'), project: 'Berth' };
    expect(line({ ...o, why: 'asked', texts: ['role', 'rules'] })).toBe('Rex · Relecteur · codex (demandé) · ~/x · rôle et règles de Berth');
    expect(line({ ...o, why: 'fallback', texts: ['role', 'complement', 'rules'] })).toBe('Rex · Relecteur · codex (par défaut) · ~/x · rôle, complément et règles de Berth');
    expect(line({ ...o, project: 'Hold', why: 'asked', texts: ['role', 'rules'] })).toMatch(/règles de Hold$/);
    expect(line({ ...o, project: 'Épices', why: 'asked', texts: ['role', 'rules'] })).toMatch(/règles d’Épices$/);
    expect(line({ ...o, cwd: '/srv/x', why: 'nouveau', texts: ['role'] })).toBe('Rex · Relecteur · codex · /srv/x · rôle seul, aucune règle de projet sur cette machine');
  });
});

describe('who and the sandboxed agents', () => {
  const at = '2026-12-31T10:00:00.000Z';
  const s = { id: 'a1', name: 'Rex', tool: 'claude' as const, cwd: '/w', project: 'w', title: 'Rex', tmuxSession: 'x', state: 'idle' as const, helpers: [], startedAt: at, lastActivityAt: at, source: 'launcher' as const };
  it('shows the role before the subject', () => {
    expect(formatWho([{ ...s, role: 'relecteur', roleLabel: 'Relecteur', topic: 'feat/x' }])).toMatch(/Relecteur · feat\/x$/);
    expect(formatWho([{ ...s, role: 'relecteur', roleLabel: 'Relecteur' }])).toMatch(/ Relecteur$/);
    expect(sessionRow({ ...s, role: 'relecteur', roleLabel: 'Relecteur' })).toMatchObject({ role: 'relecteur', roleLabel: 'Relecteur' });
    expect(sessionRow(s)).toMatchObject({ role: null, roleLabel: null });
  });
  it('lets the hook run start and role for an agent whose sandbox cannot', () => {
    expect(parseLedgeCommand('ledge start relecteur -- "Relis feat/x"')).toEqual({ cmd: 'start', args: ['relecteur', '--', 'Relis feat/x'] });
    expect(parseLedgeCommand('ledge role propose relecteur --file /tmp/x --why "y"')).toEqual({ cmd: 'role', args: ['propose', 'relecteur', '--file', '/tmp/x', '--why', 'y'] });
    expect(parseLedgeCommand('ledge role list')).toEqual({ cmd: 'role', args: ['list'] });
    expect(parseLedgeCommand('ledge start relecteur -- "x" && rm y')).toBeUndefined();
  });
});

linuxOnlySuite('shebang')('ledge start', () => {
  let srv: Awaited<ReturnType<typeof startServer>>; let store: Store; let c: Client; let launched: string[][];
  beforeEach(async () => {
    launched = [];
    const bin = mkdtempSync(join(home, 'bin-')); for (const t of ['claude', 'codex'] as const) writeFileSync(join(bin, AGENT_BIN[t]), '#!/bin/sh\n', { mode: 0o755 });
    const tmux = { async newSession(o: { command: string[] }) { launched.push(o.command); }, async hasSession() { return true; }, async listSessions() { return []; }, async setOption() {}, async capture() { return ''; } } as unknown as Tmux;
    store = new Store(); srv = await startServer({ store, tmux, port: 0, home, agentEnv: async () => ({ ...process.env, PATH: bin }) }); c = await connect({ port: srv.port });
  });
  afterEach(async () => { await c.close(); await srv.close(); });
  const start = (args: string[], env: NodeJS.ProcessEnv = {}) => runStart(args, { port: srv.port, env, cwd: work });

  it('launches and returns at once', async () => {
    const r = await start(['relecteur', '--tool', 'codex', '--name', 'Rex', '--', 'Relis la branche feat/lot-2']);
    expect(r).toEqual({ line: `Rex · Relecteur · codex (demandé) · ${work} · rôle et règles de Berth`, code: 0 });
    expect(launched[0]!.at(-1)).toBe('Relis la branche feat/lot-2');
  });
  it('takes another folder, from here, and the launcher’s tool', async () => {
    mkdirSync(join(home, 'autre'));
    const at = new Date().toISOString();
    store.upsert({ id: 'pim', name: 'Pim', tool: 'codex', cwd: work, project: 'berth', title: 'Pim', tmuxSession: null, state: 'idle', helpers: [], startedAt: at, lastActivityAt: at, source: 'launcher' });
    const r = await start(['relecteur', '--cwd', '../autre', '--model', 'gpt-6', '--', 'va'], { LEDGE_SESSION: 'pim' });
    expect(r.line).toMatch(/ · Relecteur · codex \(comme toi\) · .*\/autre · rôle seul, aucune règle de projet sur cette machine$/); expect(launched[0]).toContain('gpt-6');
  });
  it('gives the reason of a refusal, and its usage to an incomplete command', async () => {
    expect(await start(['absent', '--', 'va'])).toMatchObject({ code: 1, line: expect.stringMatching(/^refusé : .*absent/) });
    for (const args of [['relecteur'], ['relecteur', 'va'], ['relecteur', '--'], ['relecteur', '--', ' '], ['relecteur', '--', 'a', 'b'], ['relecteur', '--tool', 'vim', '--', 'va'], ['relecteur', '--quoi', '--', 'va'], ['relecteur', '--name', '--', 'va']]) {
      expect(await start(args), args.join(' ')).toMatchObject({ code: 1, line: expect.stringContaining('ledge start <rôle>') });
    }
    expect(launched).toEqual([]);
    expect(await runStart(['relecteur', '--', 'va'], { port: 1, env: {}, cwd: work })).toMatchObject({ code: 1, line: expect.stringMatching(/daemon/) });
  });
  it('is run by the hook for a sandboxed Codex, in its folder', async () => {
    const at = new Date().toISOString();
    store.upsert({ id: 'nova', name: 'Nova', tool: 'codex', cwd: work, project: 'berth', title: 'Nova', tmuxSession: null, state: 'working', helpers: [], startedAt: at, lastActivityAt: at, source: 'launcher' });
    process.env.LEDGE_CODEX_HOOK_SESSION = 'nova';
    try {
      const out = await runHook('PreToolUse', JSON.stringify({ session_id: 'u', cwd: work, tool_name: 'Bash', tool_input: { command: 'ledge start relecteur --name Rex -- "va"' } }), { port: srv.port, tool: 'codex' });
      expect(out).toContain('Rex · Relecteur · codex (comme toi)');
    } finally { delete process.env.LEDGE_CODEX_HOOK_SESSION; }
  });
});
