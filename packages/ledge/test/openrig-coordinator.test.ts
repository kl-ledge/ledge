import { describe, it, expect } from 'vitest';
import { parse } from 'yaml';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { coordinatorAssets, installCoordinator, ROLE_PATH } from '../src/daemon/openrigCoordinator.js';
import { wakeOf } from '../src/daemon/issues/brief.js';

const tmp = () => mkdtempSync(join(tmpdir(), 'ledge-coord-'));

describe('installCoordinator', () => {
  it('renders runtime, model and cwd into ~/.ledge/rigs/ledge/rig.yaml', async () => {
    const rigsDir = tmp();
    const path = await installCoordinator({ rigsDir, runtime: 'codex', model: 'gpt-5.5', cwd: '/w' });
    expect(path).toBe(join(rigsDir, 'ledge', 'rig.yaml'));
    const spec = readFileSync(path, 'utf8');
    expect(spec).toContain('runtime: codex');
    expect(spec).toContain('model: "gpt-5.5"');
    expect(spec).toContain('cwd: "/w"');
    expect(spec).not.toContain('{{');
    const member = parse(spec).pods[0].members[0];
    expect(member).toMatchObject({ id: 'agent', runtime: 'codex', model: 'gpt-5.5', cwd: '/w', agent_ref: 'local:agents/coordinator' });
    expect(existsSync(join(rigsDir, 'ledge', 'agents', 'coordinator', 'agent.yaml'))).toBe(true);
    expect(existsSync(join(rigsDir, 'ledge', ROLE_PATH))).toBe(true);
  });

  it('a model YAML would read as another type stays a string', async () => {
    for (const model of ['1.5', 'true', 'null']) {
      const spec = readFileSync(await installCoordinator({ rigsDir: tmp(), runtime: 'codex', model, cwd: '/w' }), 'utf8');
      expect(parse(spec).pods[0].members[0].model).toBe(model);
    }
  });

  it('without a model, the spec has no model line', async () => {
    const path = await installCoordinator({ rigsDir: tmp(), runtime: 'claude-code', cwd: '/w' });
    const spec = readFileSync(path, 'utf8');
    expect(spec).not.toMatch(/^\s*model:/m);
    expect(spec).not.toContain('{{');
    expect(parse(spec).pods[0].members[0]).not.toHaveProperty('model');
  });

  it('a fresh role.md asks the coordinator to claim a request first, and to block it on the team\'s row when it hands it on', async () => {
    const rigsDir = tmp();
    await installCoordinator({ rigsDir, runtime: 'codex', cwd: '/w' });
    const role = readFileSync(join(rigsDir, 'ledge', ROLE_PATH), 'utf8');
    expect(role).toContain('ta première commande est `rig queue claim <id>`');
    expect(role).toContain('--state blocked --blocked-on <ligne>');
  });

  it('a fresh role.md lets the coordinator start a stopped rig for a ledge-wake row, and only then without asking', async () => {
    const rigsDir = tmp();
    await installCoordinator({ rigsDir, runtime: 'codex', cwd: '/w' });
    const role = readFileSync(join(rigsDir, 'ledge', ROLE_PATH), 'utf8');
    const [alone, asked] = role.split('## Ce que tu demandes à la personne');
    expect(alone).toContain('étiquetée `ledge-wake`');
    expect(alone).toContain('Ne traite pas les issues : Ledge les donne lui-même.');
    expect(asked).toContain('lancer (sauf une ligne `ledge-wake`) ou arrêter une équipe');
  });

  it('limits that exception to the daemon\'s own row and command, as `wakeOf` writes it, and the guide quotes it whole', () => {
    const role = readFileSync(join(coordinatorAssets(), 'agents/coordinator/guidance/role.md'), 'utf8');
    const line = role.split('\n').find(l => l.startsWith('- ') && l.includes('`github-issues@external`')) ?? '';
    const command = /^Lance : (.+)$/m.exec(wakeOf({ rig: '<rig>', numbers: [1], origin: 'github.com/o/r' }).body)![1]!;
    expect(line).toContain('étiquetée `ledge-wake` venue de `github-issues@external`');
    expect(line).toContain(`la seule commande \`${command}\`, sans rien y ajouter`);
    expect(line).toContain('qui existe déjà et qui est arrêté');
    expect(line).toContain('ne lance rien et préviens la personne');
    expect(line).toContain('vérifie que le lead tourne, puis clos la ligne');
    const guide = readFileSync(new URL('../../../docs/guides/ledge-guide.md', import.meta.url), 'utf8');
    const quoted = [...guide.matchAll(/^```\n([\s\S]*?)\n```$/gm)].map(m => m[1]!).filter(b => b.includes('ledge-wake'));
    expect(quoted).toEqual([line]);
  });

  it('a role.md the owner edited is kept on a second install', async () => {
    const rigsDir = tmp();
    await installCoordinator({ rigsDir, runtime: 'codex', cwd: '/w' });
    const role = join(rigsDir, 'ledge', ROLE_PATH);
    const agent = join(rigsDir, 'ledge', 'agents', 'coordinator', 'agent.yaml');
    writeFileSync(role, 'mon rôle');
    writeFileSync(agent, 'stale');
    await installCoordinator({ rigsDir, runtime: 'codex', cwd: '/w' });
    expect(readFileSync(role, 'utf8')).toBe('mon rôle');
    expect(readFileSync(agent, 'utf8')).not.toBe('stale');
  });

  it('the assets ship in the npm package', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { files: string[] };
    expect(pkg.files).toContain('assets/openrig');
    const dir = coordinatorAssets();
    for (const f of ['rig.yaml', 'agents/coordinator/agent.yaml', 'agents/coordinator/guidance/role.md']) expect(existsSync(join(dir, f))).toBe(true);
  });

  it('the role separates the seat from the person and the agent spec is self-contained', () => {
    const dir = coordinatorAssets();
    const role = readFileSync(join(dir, 'agents/coordinator/guidance/role.md'), 'utf8');
    expect(role).toContain('coord-agent@ledge');
    expect(role).toContain('ledge@external');
    expect(readFileSync(join(dir, 'agents/coordinator/agent.yaml'), 'utf8')).not.toMatch(/imports|shared:|local:\.\./);
  });
});
