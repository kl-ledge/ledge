import { beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { RoleTarget } from '@ledge/protocol';
import { pathOf } from '../src/roles/files.js';
import { dropText, keepText, keptText } from '../src/roles/texts.js';
import { fitContext, sessionRoles } from '../src/roles/context.js';
import { isWindows } from './platform.js';

let home: string;
beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'ledge-roles-ctx-')); process.env.LEDGE_HOME = home; });
const put = (t: RoleTarget, source: string) => { const f = pathOf(t); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, source); };
const reviewer: RoleTarget = { kind: 'role', role: 'relecteur' };
const REVIEWER = '---\nlabel: Relecteur\nquand: relire une branche\n---\nRelis la branche.\n';

describe('the text kept for a session', () => {
  it('is private, replaced, and dropped with the session', () => {
    keepText('s1', 'un'); keepText('s1', 'deux');
    expect(keptText('s1')).toBe('deux');
    dropText('s1');
    expect(keptText('s1')).toBeUndefined();
    expect(() => keepText('../x', 'y')).toThrow();
    expect(keptText('../x')).toBeUndefined();
  });
  it('is kept in a file only its owner reads', () => {
    keepText('s1', 'un'); expect(statSync(join(home, 'role-texts', 's1.md')).isFile()).toBe(true);
    if (isWindows) return;
    expect(statSync(join(home, 'role-texts', 's1.md')).mode & 0o777).toBe(0o600);
    expect(statSync(join(home, 'role-texts')).mode & 0o777).toBe(0o700);
  });
});

describe('what a session is told of the roles', () => {
  it('reads the role again each time and keeps what it gave', () => {
    put(reviewer, REVIEWER); put({ kind: 'rules', project: 'berth' }, 'Commits sans portée.');
    const first = sessionRoles({ session: 's1', role: 'relecteur', project: 'berth' });
    expect(first.text).toMatch(/Relis la branche\.[\s\S]*Commits sans portée\./);
    expect(first.warning).toBeUndefined();
    expect(first.text).toContain('ledge role propose relecteur --file');
    put(reviewer, REVIEWER.replace('Relis la branche.', 'Relis deux fois.'));
    expect(sessionRoles({ session: 's1', role: 'relecteur', project: 'berth' }).text).toContain('Relis deux fois.');
    expect(keptText('s1')).toContain('Relis deux fois.');
    expect(keptText('s1')).not.toContain('role propose');
  });
  it('gives the kept text, and says so, once the file is gone or broken', () => {
    put(reviewer, REVIEWER); sessionRoles({ session: 's1', role: 'relecteur', project: null });
    put(reviewer, '---\nlabel: Relecteur\nquand: x\nautonmie: auto\n---\nCassé.');
    const broken = sessionRoles({ session: 's1', role: 'relecteur', project: null });
    expect(broken.text).toContain('Relis la branche.'); expect(broken.text).not.toContain('Cassé.');
    expect(broken.warning).toMatch(/ne se lit plus.*autonmie/);
    rmSync(pathOf(reviewer));
    expect(sessionRoles({ session: 's1', role: 'relecteur', project: null })).toMatchObject({ text: expect.stringContaining('Relis la branche.'), warning: expect.stringMatching(/ne se lit plus/) });
  });
  it('tells the agent to stop when there is no text at all', () => {
    const r = sessionRoles({ session: 's2', role: 'relecteur', project: null });
    expect(r.text).toBeUndefined();
    expect(r.warning).toMatch(/« relecteur ».*[Aa]rrête-toi et dis-le/s);
  });
  it('finds the role of a session the daemon has not recorded yet by its kept text', () => {
    keepText('s3', 'Ton rôle : Relecteur.');
    expect(sessionRoles({ session: 's3', project: null }).text).toContain('Ton rôle : Relecteur.');
  });
  it('gives a session without a role the list only, never the project’s rules', () => {
    put(reviewer, REVIEWER); put({ kind: 'rules', project: 'berth' }, 'Commits sans portée.');
    put({ kind: 'role', role: 'teams' }, '---\nlabel: Teams\nquand: écrire un message\noutils: [codex]\nraison: connecteur Teams\n---\nx');
    const r = sessionRoles({ session: 's4', project: 'berth' });
    expect(r.text).toBeUndefined(); expect(r.warning).toBeUndefined();
    expect(r.list).toContain('- relecteur — quand : relire une branche\n');
    expect(r.list).toContain('- teams — quand : écrire un message — seulement sur codex (connecteur Teams)');
    expect(r.list).toContain('ledge start <rôle> -- "<mission>"');
    expect(r.list).not.toContain('Commits sans portée'); expect(r.list).not.toContain('role propose');
  });
  it('tells twenty roles at most, and nothing when there is none', () => {
    expect(sessionRoles({ session: 's5', project: null }).list).toBe('');
    for (let i = 10; i < 32; i++) put({ kind: 'role', role: `r${i}` }, REVIEWER);
    const list = sessionRoles({ session: 's5', project: null }).list;
    expect(list.match(/^- r\d+ /gm)).toHaveLength(20);
    expect(list).toContain('- et 2 autre(s) : `ledge role list`');
  });
});

describe('fitting a hook’s answer', () => {
  it('shrinks the parts that may, in order, and only as needed', () => {
    const parts = [{ text: 'a'.repeat(4000) }, { text: 'b'.repeat(4000), short: 'roles' }, { text: 'c'.repeat(3000), short: 'notes' }];
    expect(fitContext(parts, 20_000)).toHaveLength(11_002);
    expect(fitContext(parts)).toBe(`${'a'.repeat(4000)}\nroles\n${'c'.repeat(3000)}`);
    expect(fitContext(parts, 5000)).toBe(`${'a'.repeat(4000)}\nroles\nnotes`);
    // `late` gives way after the others, wherever it stands.
    expect(fitContext([{ text: 'a'.repeat(4000), short: 'tâches', late: 2 }, { text: 'd'.repeat(4000), short: 'routines', late: 1 }, { text: 'b'.repeat(4000), short: 'roles' }], 8200)).toBe(`${'a'.repeat(4000)}\n${'d'.repeat(4000)}\nroles`);
    expect(fitContext([{ text: 'a'.repeat(4000), short: 'tâches', late: 2 }, { text: 'd'.repeat(4000), short: 'routines', late: 1 }, { text: 'b'.repeat(4000), short: 'roles' }], 5000)).toBe(`${'a'.repeat(4000)}\nroutines\nroles`);
    expect(fitContext([{ text: 'a'.repeat(12_000) }, { text: '' }])).toHaveLength(12_000);
  });
});
