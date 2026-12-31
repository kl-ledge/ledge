import { describe, expect, it } from 'vitest';
import { TOOL_AUTONOMIES, type Autonomy, type RoleHead, type Tool } from '@ledge/protocol';
import { autonomyArgs, chooseTool } from '../src/roles/launch.js';

const teams: RoleHead = { label: 'Messager Teams', quand: 'q', outils: ['codex'], raison: 'besoin du connecteur Teams' };
const free: RoleHead = { label: 'Relecteur', quand: 'q' };

describe('choosing a role’s tool', () => {
  it('takes the tool asked for when the role allows it', () => {
    expect(chooseTool({ asked: 'codex', head: teams, installed: ['claude', 'codex'] })).toEqual({ tool: 'codex', why: 'asked' });
    expect(chooseTool({ asked: 'omp', head: free, installed: ['omp'], preferred: 'claude' })).toEqual({ tool: 'omp', why: 'asked' });
  });
  it('refuses a tool the role forbids, or one that is not here', () => {
    expect(chooseTool({ asked: 'claude', head: teams, installed: ['claude', 'codex'] })).toEqual({ reason: 'Messager Teams ne tourne que sur Codex (besoin du connecteur Teams).' });
    expect(chooseTool({ asked: 'agy', head: { ...teams, outils: ['codex', 'claude'] }, installed: ['agy'] })).toEqual({ reason: 'Messager Teams ne tourne que sur Codex ou Claude Code (besoin du connecteur Teams).' });
    expect(chooseTool({ asked: 'codex', head: free, installed: ['claude'] })).toEqual({ reason: expect.stringMatching(/Codex.*installé/) });
  });
  it('takes the first tool of the role that is here, whatever the default agent', () => {
    expect(chooseTool({ head: { ...teams, outils: ['codex', 'claude'] }, installed: ['claude'], preferred: 'omp' })).toEqual({ tool: 'claude', why: 'role' });
    expect(chooseTool({ head: { ...teams, outils: ['codex', 'omp'] }, installed: ['claude'], preferred: 'claude' })).toEqual({ reason: expect.stringMatching(/Messager Teams.*Codex ou OMP.*besoin du connecteur Teams/) });
  });
  it('gives a free role the default agent, then the launcher’s, then Claude Code', () => {
    const installed: Tool[] = ['claude', 'codex', 'omp'];
    expect(chooseTool({ head: free, installed, preferred: 'omp', launcher: 'codex' })).toEqual({ tool: 'omp', why: 'default' });
    expect(chooseTool({ head: free, installed, preferred: 'agy', launcher: 'codex' })).toEqual({ tool: 'codex', why: 'launcher' });
    expect(chooseTool({ head: free, installed })).toEqual({ tool: 'claude', why: 'fallback' });
    expect(chooseTool({ head: free, installed: ['codex'] })).toEqual({ reason: expect.stringContaining('Claude Code') });
  });
});

describe('autonomy', () => {
  const table: Record<Tool, Record<Autonomy, unknown>> = {
    claude: { demander: { args: ['--permission-mode', 'manual'] }, modifs: { args: ['--permission-mode', 'acceptEdits'] }, auto: { args: ['--permission-mode', 'auto'] } },
    codex: { demander: { args: ['-a', 'on-request', '-s', 'read-only'] }, modifs: { args: ['-a', 'on-request', '-s', 'workspace-write'] }, auto: { args: ['-a', 'never', '-s', 'workspace-write'] } },
    agy: { demander: { reason: expect.stringMatching(/Antigravity.*demander.*modifs, auto/) }, modifs: { args: ['--mode', 'accept-edits'] }, auto: { args: ['--mode', 'auto'] } },
    cursor: { demander: { reason: expect.stringMatching(/Cursor Agent.*demander.*auto/) }, modifs: { reason: expect.stringMatching(/Cursor Agent.*modifs.*auto/) }, auto: { args: ['--force'] } },
    omp: { demander: { args: [], approval: 'always-ask' }, modifs: { args: [], approval: 'write' }, auto: { args: [], approval: 'yolo' } }
  };
  it('becomes each tool’s own option, or a refusal that lists the levels it takes', () => {
    for (const [tool, levels] of Object.entries(table)) for (const [a, want] of Object.entries(levels)) expect(autonomyArgs(tool as Tool, a as Autonomy), `${tool} ${a}`).toEqual(want);
  });
  it('says to the fronts the levels each tool takes', () => {
    for (const [tool, levels] of Object.entries(table)) expect(Object.keys(levels).filter(a => 'args' in (levels[a as Autonomy] as object)), tool).toEqual([...TOOL_AUTONOMIES[tool as Tool]]);
  });
  it('adds nothing when the role says nothing', () => {
    for (const tool of Object.keys(table)) expect(autonomyArgs(tool as Tool, undefined)).toEqual({ args: [] });
  });
});
