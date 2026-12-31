import { beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { RoleTarget } from '@ledge/protocol';
import { fingerprint, pathOf, readRoleFile, readRoleFiles } from '../src/roles/files.js';
import { linuxOnly } from './platform.js';
import { offeredRoles, resolveRole, roleText } from '../src/roles/assemble.js';

let home: string;
beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'ledge-roles-')); });
const put = (t: RoleTarget, source: string) => { const f = pathOf(t, home); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, source); };
const role = (id: string): RoleTarget => ({ kind: 'role', role: id });
const extra = (id: string, project = 'berth'): RoleTarget => ({ kind: 'complement', role: id, project });
const rules = (project = 'berth'): RoleTarget => ({ kind: 'rules', project });
const file = (t: RoleTarget) => readRoleFiles(home).find(f => JSON.stringify(f.target) === JSON.stringify(t));
const REVIEWER = '---\nlabel: Relecteur\nquand: relire une branche\n---\nRelis la branche.\n';

describe('role files', () => {
  it('reads the head and the text of a role', () => {
    const source = '---\nlabel: Messager Teams\nquand: envoyer un message Teams en mon nom\noutils: [codex]\nraison: besoin du connecteur Teams\nautonomie: auto\nmodeles: { codex: gpt-5.5, claude: opus }\n---\nÉcris en français.\n';
    put(role('messager-teams'), source);
    expect(file(role('messager-teams'))).toMatchObject({
      source, fingerprint: fingerprint(source), body: 'Écris en français.\n',
      head: { label: 'Messager Teams', quand: 'envoyer un message Teams en mon nom', outils: ['codex'], raison: 'besoin du connecteur Teams', autonomie: 'auto', modeles: { codex: 'gpt-5.5', claude: 'opus' } }
    });
    expect(file(role('messager-teams'))!.error).toBeUndefined();
    expect(fingerprint('a')).toMatch(/^[0-9a-f]{64}$/);
  });
  it('lists a file at fault with its error and does not offer it', () => {
    put(role('a'), '---\nlabel: A\nquand: b\noutils: [codex]\n---\nx');
    put(role('b'), '---\nquand: b\n---\nx');
    put(role('c'), `---\nlabel: C\nquand: c\n---\n${'x'.repeat(5001)}`);
    mkdirSync(join(home, 'roles', 'd.md'));
    expect(file(role('a'))!.error).toContain('raison');
    expect(file(role('b'))!.error).toContain('label');
    expect(file(role('c'))!.error).toContain('5001');
    expect(offeredRoles(null, home)).toEqual([]);
    expect(resolveRole('a', null, home)).toEqual({ error: expect.stringContaining('raison') });
  });
  it('sets October’s roles apart', () => {
    put(role('back'), '---\nlabel: Dev back\ntool: claude\nautonomy: auto\n---\nx');
    expect(file(role('back'))).toMatchObject({ old: true });
    expect(file(role('back'))!.error).toBeUndefined();
    expect(offeredRoles(null, home)).toEqual([]);
    expect(resolveRole('back', null, home)).toEqual({ error: expect.stringContaining('quand') });
  });
  it('reads only regular files with a role’s name', () => {
    put(role('relecteur'), REVIEWER);
    writeFileSync(join(home, 'roles', 'Autre.md'), REVIEWER); writeFileSync(join(home, 'roles', 'note.txt'), 'x');
    mkdirSync(join(home, 'roles', '.historique', 'relecteur'), { recursive: true });
    expect(readRoleFiles(home).map(f => f.target)).toEqual([role('relecteur')]);
    expect(readRoleFiles(join(home, 'nulle-part'))).toEqual([]);
  });
  linuxOnly('symlinks')('follows no link', () => {
    put(role('relecteur'), REVIEWER);
    symlinkSync(join(home, 'roles', 'relecteur.md'), join(home, 'roles', 'lien.md'));
    expect(readRoleFiles(home).map(f => f.target)).toEqual([role('relecteur')]);
    expect(resolveRole('lien', null, home)).toEqual({ error: expect.stringContaining('lien') });
    expect(readRoleFile(role('lien'), home)).toMatchObject({ source: '', error: expect.stringContaining('lien') });
  });
  it('builds a path from valid ids only', () => {
    expect(pathOf(extra('relecteur'), home)).toBe(join(home, 'projets', 'berth', 'roles', 'relecteur.md'));
    expect(pathOf(rules(), home)).toBe(join(home, 'projets', 'berth', 'instructions.md'));
    expect(() => pathOf(rules('../..'), home)).toThrow();
    expect(() => pathOf(extra('relecteur', 'a/b'), home)).toThrow();
    expect(() => pathOf(role('../x'), home)).toThrow();
  });
  it('takes a project’s rules as plain text', () => {
    put(rules(), '---\nun trait\n---\nFais ceci.\n');
    expect(file(rules())).toMatchObject({ head: {}, body: '---\nun trait\n---\nFais ceci.\n' });
  });
});

describe('assembling a role', () => {
  it('gives role, complement and rules, in that order', () => {
    put(role('relecteur'), REVIEWER); put(extra('relecteur'), 'Regarde la barre.\n'); put(rules(), 'Commits sans portée.\n');
    const r = resolveRole('relecteur', 'berth', home);
    if ('error' in r) throw new Error(r.error);
    expect(r.parts).toEqual([{ kind: 'role', text: 'Relis la branche.' }, { kind: 'complement', text: 'Regarde la barre.' }, { kind: 'rules', text: 'Commits sans portée.' }]);
    const text = roleText(r.parts, 'Relecteur');
    expect(text).toMatch(/Relecteur[\s\S]*Relis la branche\.[\s\S]*Regarde la barre\.[\s\S]*Règles du projet[\s\S]*Commits sans portée\./);
    expect(text).toMatch(/règles du projet priment sur le rôle.*mission.*sur les deux/);
  });
  it('gives the role alone to a session of no project, or of a project with no text here', () => {
    put(role('relecteur'), REVIEWER); put(rules(), 'Commits sans portée.');
    for (const project of [null, 'autre']) expect(resolveRole('relecteur', project, home)).toMatchObject({ parts: [{ kind: 'role' }] });
  });
  it('lets a complement replace the role’s fields', () => {
    put(role('messager'), '---\nlabel: Messager\nquand: écrire\noutils: [codex]\nraison: Teams\nautonomie: auto\n---\nx');
    put(extra('messager'), '---\noutils: [claude]\nraison: Slack\n---\n');
    expect(resolveRole('messager', 'berth', home)).toMatchObject({ head: { label: 'Messager', outils: ['claude'], raison: 'Slack', autonomie: 'auto' }, parts: [{ kind: 'role', text: 'x' }] });
    expect(offeredRoles('berth', home)).toEqual([{ id: 'messager', label: 'Messager', quand: 'écrire', tools: ['claude'], raison: 'Slack' }]);
    expect(offeredRoles(null, home)[0]!.tools).toEqual(['codex']);
  });
  it('offers a project’s own role there only, and shows an orphan', () => {
    put(extra('graphiste'), '---\nlabel: Graphiste\nquand: dessiner\n---\nDessine.'); put(extra('perdu'), 'Texte.');
    expect(offeredRoles('berth', home)).toEqual([{ id: 'graphiste', label: 'Graphiste', quand: 'dessiner' }]);
    expect(offeredRoles('ledge', home)).toEqual([]);
    expect(resolveRole('graphiste', 'berth', home)).toMatchObject({ parts: [{ kind: 'complement', text: 'Dessine.' }] });
    expect(resolveRole('graphiste', null, home)).toEqual({ error: expect.stringContaining('graphiste') });
    expect(file(extra('graphiste'))!.orphan).toBeUndefined();
    expect(file(extra('perdu'))).toMatchObject({ orphan: true, error: expect.stringContaining('perdu') });
  });
  it('refuses more than 5,000 characters together, with the total', () => {
    put(role('r'), `---\nlabel: R\nquand: r\n---\n${'a'.repeat(3000)}\n`); put(rules(), 'b'.repeat(2000));
    expect(resolveRole('r', 'berth', home)).toHaveProperty('parts');
    put(rules(), 'b'.repeat(2001));
    expect(resolveRole('r', 'berth', home)).toEqual({ error: expect.stringContaining('5001') });
    expect(resolveRole('r', null, home)).toHaveProperty('parts');
  });
  it('refuses when a text of the project cannot be read', () => {
    put(role('relecteur'), REVIEWER); put(extra('relecteur'), '---\nautonomie: totale\n---\nx');
    expect(resolveRole('relecteur', 'berth', home)).toEqual({ error: expect.stringContaining('totale') });
    expect(resolveRole('absent', 'berth', home)).toEqual({ error: expect.stringContaining('absent') });
    expect(resolveRole('../x', 'berth', home)).toEqual({ error: expect.stringContaining('../x') });
  });
});
