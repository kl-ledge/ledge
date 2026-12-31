import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { RoleTarget } from '@ledge/protocol';
import { connect, type Client } from '../src/client.js';
import { Store } from '../src/daemon/store.js';
import { startServer } from '../src/daemon/server.js';
import { fingerprint, pathOf, readRoleFile } from '../src/roles/files.js';
import { deletedRoles, deleteRole, roleHistory, saveRole, secretLike } from '../src/roles/write.js';
import { isWindows, needsSymlinks } from './platform.js';

let home: string;
beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'ledge-roles-write-')); process.env.LEDGE_HOME = home; });
const put = (t: RoleTarget, source: string) => { const f = pathOf(t); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, source); };
const role: RoleTarget = { kind: 'role', role: 'relecteur' }; const rules: RoleTarget = { kind: 'rules', project: 'berth' }; const complement: RoleTarget = { kind: 'complement', role: 'relecteur', project: 'berth' };
const text = (body: string, head = '') => `---\nlabel: Relecteur\nquand: relire\n${head}---\n${body}\n`;
const at = (n: number) => new Date(Date.UTC(2026, 11, 31, 12, 0, n)).toISOString();
const save = (target: RoleTarget, source: string, base: string | null, n = 0, by = 'toi') => saveRole({ target, source, base, by, at: at(n) });
const now = (t: RoleTarget) => readRoleFile(t)?.fingerprint ?? null;

describe('saving a role', () => {
  it('writes the file, private and whole, and keeps the former version with its author', () => {
    expect(save(role, text('Un.'), null, 0, 'Pim')).toMatchObject({ file: { target: role, body: 'Un.\n', fingerprint: fingerprint(text('Un.')) } });
    expect(roleHistory(role)).toEqual([]);
    save(role, text('Deux.'), now(role), 1);
    expect(readFileSync(pathOf(role), 'utf8')).toBe(text('Deux.'));
    expect(roleHistory(role)).toEqual([{ at: at(0), by: 'Pim', source: text('Un.') }]);
    save(role, text('Un.'), now(role), 2);
    expect(roleHistory(role).map(v => [v.by, v.source])).toEqual([['toi', text('Deux.')], ['Pim', text('Un.')]]);
    expect(readdirSync(join(home, 'roles')).sort()).toEqual(['.historique', 'relecteur.md']);
  });
  it('says a version was written by hand when Ledge did not write it', () => {
    put(role, text('À la main.')); utimesSync(pathOf(role), new Date(at(0)), new Date(at(0)));
    save(role, text('Deux.'), now(role), 5);
    expect(roleHistory(role)).toEqual([{ at: at(0), by: 'à la main', source: text('À la main.') }]);
  });
  it('keeps each project’s own history apart', () => {
    put(role, text('R.'));
    save(rules, 'A', null); save(rules, 'B', now(rules), 1); save(complement, 'C', null); save(complement, 'D', now(complement), 1);
    expect(roleHistory(rules).map(v => v.source)).toEqual(['A']); expect(roleHistory(complement).map(v => v.source)).toEqual(['C']); expect(roleHistory(role)).toEqual([]);
    expect(existsSync(join(home, 'projets', 'berth', '.historique'))).toBe(true);
    expect(roleHistory({ kind: 'rules', project: 'hold' })).toEqual([]);
  });
  it('writes nothing over a version it was not made on', () => {
    save(role, text('Un.'), null); const old = now(role); save(role, text('Deux.'), old, 1);
    for (const base of [old, null]) expect(save(role, text('Trois.'), base, 2)).toMatchObject({ code: 'stale', current: { source: text('Deux.') } });
    rmSync(pathOf(role)); expect(save(role, text('Trois.'), old, 3)).toMatchObject({ code: 'stale', current: null });
    expect(existsSync(pathOf(role))).toBe(false);
  });
  it('writes nothing it could not launch, and says why', () => {
    put(role, text('R'.repeat(3000))); put(rules, 'P'.repeat(1500)); put({ kind: 'complement', role: 'relecteur', project: 'hold' }, 'C'.repeat(100));
    const base = now(role);
    const cases: [RoleTarget, string, string | null, RegExp][] = [
      [role, text('x', 'autonmie: auto\n'), base, /autonmie/], [role, '---\nlabel: R\n---\nx', base, /quand/], [role, 'sans tête', base, /label|quand/],
      [role, text('R'.repeat(3600)), base, /5100.*berth/], [role, text('x'.repeat(5001)), base, /5001|5000/], [role, text('x'.repeat(8000)), base, /8000|5000/],
      [complement, 'C'.repeat(501), null, /5001.*berth/], [rules, 'P'.repeat(2001), now(rules), /5001.*berth/],
      [{ kind: 'complement', role: 'seul', project: 'berth' }, 'x', null, /n’existe pas/],
      [rules, 'le jeton est ghp_abcdefghijklmnop1234', now(rules), /secret/]
    ];
    for (const [target, source, b, why] of cases) { const r = save(target, source, b); expect(r).toMatchObject({ code: 'invalid' }); expect((r as { reason: string }).reason).toMatch(why); }
    expect(now(role)).toBe(base); expect(readFileSync(pathOf(rules), 'utf8')).toBe('P'.repeat(1500)); expect(existsSync(pathOf(complement))).toBe(false);
  });
  it('knows a secret from a sentence about one', () => {
    for (const s of ['Ne montre jamais le token du daemon.', 'Bearer ou Basic selon le service', 'demande le token à l’utilisateur']) expect(secretLike(s), s).toBe(false);
    for (const s of ['Authorization: Bearer abcdef1234567890', 'token abc123def456ghi', 'password=azerty', 'https://moi:pass@hote/x', 'glpat-abcdefghijkl', 'sk-ant-api03-abcdefghijklmnopqrst', '-----BEGIN OPENSSH PRIVATE KEY-----']) expect(secretLike(s), s).toBe(true);
  });
  it('keeps twenty versions', () => {
    save(role, text('0'), null);
    for (let i = 1; i <= 22; i++) save(role, text(`${i}`), now(role), i);
    const h = roleHistory(role);
    expect(h).toHaveLength(20); expect(h[0]!.source).toBe(text('21')); expect(h.at(-1)!.source).toBe(text('2'));
  });
  needsSymlinks('neither replaces nor deletes a file it could not read', () => {
    mkdirSync(join(home, 'projets', 'berth'), { recursive: true }); writeFileSync(join(home, 'ailleurs.md'), 'Ailleurs.'); symlinkSync(join(home, 'ailleurs.md'), pathOf(rules));
    expect(save(rules, 'Neuf.', now(rules))).toMatchObject({ code: 'invalid', reason: expect.stringContaining('lien') });
    expect(deleteRole({ target: rules, base: now(rules), by: 'toi', at: at(1) })).toMatchObject({ code: 'invalid' });
    expect(readFileSync(join(home, 'ailleurs.md'), 'utf8')).toBe('Ailleurs.'); expect(lstatSync(pathOf(rules)).isSymbolicLink()).toBe(true);
    put(role, 'x'.repeat(300_000)); expect(save(role, text('Neuf.'), now(role))).toMatchObject({ code: 'invalid' }); expect(statSync(pathOf(role)).size).toBe(300_000);
  });
  it('keeps its files and its history to their owner', () => {
    save(role, text('Un.'), null); save(role, text('Deux.'), now(role), 1);
    const dir = join(home, 'roles', '.historique', 'relecteur');
    expect(readdirSync(dir).length).toBeGreaterThan(0);
    if (isWindows) return;
    expect(statSync(pathOf(role)).mode & 0o777).toBe(0o600); expect(statSync(dir).mode & 0o777).toBe(0o700); for (const f of readdirSync(dir)) expect(statSync(join(dir, f)).mode & 0o777).toBe(0o600);
  });
});

describe('deleting a role', () => {
  it('archives it with its complements, from where it comes back', () => {
    put(role, text('R.')); put(complement, 'C'); put({ kind: 'complement', role: 'relecteur', project: 'hold' }, 'H'); put(rules, 'P');
    expect(deleteRole({ target: role, base: 'autre', by: 'toi', at: at(1) })).toMatchObject({ code: 'stale', current: { source: text('R.') } });
    expect(deleteRole({ target: role, base: now(role), by: 'toi', at: at(1) })).toEqual({ removed: [role, complement, { kind: 'complement', role: 'relecteur', project: 'hold' }] });
    expect(existsSync(pathOf(role))).toBe(false); expect(existsSync(pathOf(complement))).toBe(false); expect(existsSync(pathOf(rules))).toBe(true);
    expect(roleHistory(role).map(v => v.source)).toEqual([text('R.')]); expect(roleHistory(complement).map(v => v.source)).toEqual(['C']);
    expect(save(role, roleHistory(role)[0]!.source, null, 2)).toMatchObject({ file: { body: 'R.\n' } });
  });
  it('is still found once deleted, until it comes back', () => {
    expect(deletedRoles()).toEqual([]);
    put(role, text('R.')); put(complement, 'C'); put(rules, 'P'); save(rules, 'Q', now(rules));
    deleteRole({ target: role, base: now(role), by: 'toi', at: at(1) });
    expect(deletedRoles()).toEqual([role, complement]);
    save(role, roleHistory(role)[0]!.source, null, 2); expect(deletedRoles()).toEqual([complement]);
  });
  it('leaves the role alone when only a complement or rules go', () => {
    put(role, text('R.')); put(complement, 'C');
    expect(deleteRole({ target: complement, base: now(complement), by: 'toi', at: at(1) })).toEqual({ removed: [complement] });
    expect(existsSync(pathOf(role))).toBe(true);
    expect(deleteRole({ target: rules, base: null, by: 'toi', at: at(1) })).toMatchObject({ code: 'stale', current: null });
  });
});

describe('the fronts', () => {
  let srv: Awaited<ReturnType<typeof startServer>>; let c: Client; let other: Client;
  beforeEach(async () => {
    writeFileSync(join(home, 'projects.json'), JSON.stringify({ projects: [{ id: 'berth', name: 'Berth', color: 'blue', repos: [] }], rules: [] }));
    srv = await startServer({ store: new Store(), tmux: {} as never, port: 0, home }); c = await connect({ port: srv.port }); other = await connect({ port: srv.port });
  });
  afterEach(async () => { await c.close(); await other.close(); await srv.close(); });
  it('list, save, read the history, restore and delete; every change is told to all', async () => {
    c.send({ type: 'role.save', rid: '1', target: role, source: text('Un.'), base: null });
    expect(await c.next('role.result')).toMatchObject({ rid: '1', files: [{ body: 'Un.\n' }] }); await other.next('role.changed');
    c.send({ type: 'role.save', rid: '2', target: role, source: text('Deux.'), base: null });
    expect(await c.next('role.result')).toMatchObject({ rid: '2', code: 'stale', current: { body: 'Un.\n' }, reason: expect.any(String) });
    c.send({ type: 'role.save', rid: '3', target: role, source: text('Deux.'), base: fingerprint(text('Un.')) }); await c.next('role.result'); await other.next('role.changed');
    c.send({ type: 'role.history', rid: '4', target: role }); expect((await c.next('role.result')).versions).toMatchObject([{ by: 'toi', source: text('Un.') }]);
    c.send({ type: 'role.list', rid: '5' }); expect((await c.next('role.result')).files).toMatchObject([{ target: role, body: 'Deux.\n' }]);
    c.send({ type: 'role.delete', rid: '6', target: role, base: fingerprint(text('Deux.')) }); expect((await c.next('role.result')).reason).toBeUndefined(); await other.next('role.changed');
    c.send({ type: 'role.list', rid: '8' }); expect(await c.next('role.result')).toMatchObject({ files: [], deleted: [role] });
    c.send({ type: 'role.save', rid: '7', target: { kind: 'rules', project: 'inconnu' }, source: 'x', base: null });
    expect(await c.next('role.result')).toMatchObject({ code: 'invalid', reason: expect.stringContaining('inconnu') });
  });
});
