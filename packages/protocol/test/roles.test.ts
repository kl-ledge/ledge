import { describe, it, expect } from 'vitest';
import {
  DaemonInfoSchema, RoleIdSchema, RoleTargetSchema, SessionSchema, TaskSchema, formatRole, parseClientMessage, parseRole, parseServerMessage, type RoleHead
} from '../src/index.js';

const A = '2026-12-31T10:00:00.000Z';
const session = { id: 's1', name: 'Rex', tool: 'codex', cwd: '/x', project: 'x', title: 't', tmuxSession: 'ledge-s1', state: 'idle', helpers: [], startedAt: A, lastActivityAt: A, source: 'launcher' };

describe('role ids and targets', () => {
  it('takes lower-case words, digits and dashes, 40 at most', () => {
    for (const id of ['relecteur', 'dev-rust', '2e-avis', 'a'.repeat(40)]) expect(RoleIdSchema.safeParse(id).success, id).toBe(true);
    for (const id of ['../x', 'Relecteur', '', 'a'.repeat(41), '-x', 'a/b', 'relecteur\n']) expect(RoleIdSchema.safeParse(id).success, id).toBe(false);
  });
  it('drops a role named on a project’s rules', () => {
    expect(RoleTargetSchema.parse({ kind: 'rules', project: 'p1', role: 'x' })).toEqual({ kind: 'rules', project: 'p1' });
    expect(RoleTargetSchema.safeParse({ kind: 'complement', role: 'relecteur' }).success).toBe(false);
  });
});

describe('role file format', () => {
  const head: RoleHead = { label: 'Messager « Teams »', quand: 'écrire : un "message" à l’équipe', outils: ['codex', 'claude'], raison: 'besoin du connecteur Teams', autonomie: 'auto',
    modeles: { codex: 'gpt-5.5', cursor: 'claude-opus-4-8[effort=high,fast=true]' } };
  it('gives the head and the body back as they were written', () => {
    for (const body of ['Écris en français.\n\n---\nSuite.\n', 'sans fin de ligne', '', '\n  en retrait\n']) expect(parseRole(formatRole(head, body))).toEqual({ head, body });
    expect(parseRole(formatRole({}, '---\nun trait\n'))).toEqual({ head: {}, body: '---\nun trait\n' });
    expect(formatRole({}, 'Texte.\n')).toBe('Texte.\n');
  });
  it('reads CRLF and a BOM as plain lines', () => {
    expect(parseRole('\uFEFF---\r\nlabel: Relecteur\r\nquand: relire\r\n---\r\nRelis.\r\nBien.\r\n')).toEqual({ head: { label: 'Relecteur', quand: 'relire' }, body: 'Relis.\nBien.\n' });
  });
  it('keeps a value on one line when it is written', () => {
    expect(parseRole(formatRole({ label: 'A', quand: 'un\ndeux\noutils: [codex]' }, 'x')).head).toEqual({ label: 'A', quand: 'un deux outils: [codex]' });
  });
  it('names the field at fault', () => {
    const wrong = (line: string) => parseRole(`---\nlabel: A\nquand: b\n${line}\n---\nx`).error;
    expect(wrong('outils: [codex]')).toContain('raison');
    expect(wrong('outils: [gemini]\nraison: r')).toMatch(/outils.*gemini/);
    expect(wrong('outils: codex\nraison: r')).toContain('outils');
    expect(wrong('autonomie: totale')).toMatch(/autonomie.*totale/);
    expect(wrong('modeles: { claude: --yolo }')).toContain('modeles');
    expect(wrong('modeles: { gemini: x }')).toMatch(/modeles.*gemini/);
    expect(wrong('autonmie: auto')).toContain('autonmie');
    expect(wrong('label: B')).toContain('label');
    expect(wrong('constructor: x')).toContain('constructor');
    expect(wrong('n’importe quoi')).toContain('n’importe quoi');
    expect(parseRole('---\nlabel: A\nRelis.').error).toContain('---');
  });
  it('reads October’s files, whose other fields are no longer used', () => {
    expect(parseRole('---\nlabel: Dev back\ntool: claude\nmodel: opus\neffort: high\nautonomy: auto\n---\nx')).toEqual({ head: { label: 'Dev back' }, body: 'x' });
  });
});

describe('role messages', () => {
  it('reads a save, an answer and a launch', () => {
    const target = { kind: 'role', role: 'relecteur' } as const;
    expect(parseClientMessage({ type: 'role.save', rid: 'r', target, source: 'x', base: null })).toMatchObject({ target, base: null });
    expect(parseClientMessage({ type: 'role.answer', rid: 'r', task: 't1', choice: { yes: true, source: 'y' }, base: 'abc' })).toMatchObject({ choice: { yes: true, source: 'y' } });
    expect(parseClientMessage({ type: 'role.launch', rid: 'r', role: 'relecteur', cwd: '/x', prompt: `-a $x\n'y'` })).toMatchObject({ prompt: `-a $x\n'y'` });
    expect(() => parseClientMessage({ type: 'role.launch', rid: 'r', role: '../x', cwd: '/x' })).toThrow();
    expect(() => parseClientMessage({ type: 'role.save', rid: 'r', target, source: 'x'.repeat(8001), base: null })).toThrow();
    expect(parseClientMessage({ type: 'tool.default', tool: 'codex' })).toMatchObject({ tool: 'codex' });
    expect(parseServerMessage({ type: 'role.changed' })).toEqual({ type: 'role.changed' });
    expect(parseServerMessage({ type: 'role.launched', rid: 'r', id: 's', name: 'Rex', tool: 'codex', why: 'asked', texts: ['role', 'rules'] })).toMatchObject({ texts: ['role', 'rules'] });
  });
  it('keeps a file whose head or refusal code a newer daemon wrote', () => {
    const f = { target: { kind: 'role', role: 'a' }, source: 's', fingerprint: 'f', head: { outils: ['nouvel-outil'] }, body: 'b', modifiedAt: A };
    expect(parseServerMessage({ type: 'role.result', rid: 'r', code: 'nouveau', reason: 'non', files: [f], current: null })).toMatchObject({ code: 'unknown', files: [{ head: {}, body: 'b' }], current: null });
  });
  it('still reads what an older part sends', () => {
    expect(SessionSchema.parse(session).role).toBeUndefined();
    expect(SessionSchema.parse({ ...session, role: 'relecteur', roleLabel: 'Relecteur', autonomy: 'auto' })).toMatchObject({ role: 'relecteur', roleLabel: 'Relecteur', autonomy: 'auto' });
    expect(SessionSchema.parse({ ...session, autonomy: 'totale' }).autonomy).toBeUndefined();
    expect(parseClientMessage({ type: 'session.launch', tool: 'codex', cwd: '/x' })).toEqual({ type: 'session.launch', tool: 'codex', cwd: '/x' });
    expect(parseClientMessage({ type: 'session.launch', tool: 'codex', cwd: '/x', role: 'relecteur' })).toMatchObject({ role: 'relecteur' });
    expect(DaemonInfoSchema.parse({ version: '1.0.0', install: 'npm', systemd: true }).roles).toBeUndefined();
    const t = { id: 't', title: 'x', giver: 'a', giverName: 'A', owner: 'ledge', ownerName: 'Ledge', state: 'open', at: A, updatedAt: A, log: [] };
    expect(TaskSchema.parse(t).role).toBeUndefined();
    const role = { target: { kind: 'rules', project: 'p' }, source: 's', why: 'w', base: null };
    expect(TaskSchema.parse({ ...t, role }).role).toEqual(role);
    expect(parseClientMessage({ type: 'task.cmd', rid: 'r', by: 'a', op: 'give', to: 'ledge', role })).toMatchObject({ role });
  });
});
