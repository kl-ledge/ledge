import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Claude Code tool calls every path of `ledge hook` must report alike: the full hook, its short path, the native hook. */

export const ENV_KEYS = ['LEDGE_SESSION', 'OPENRIG_SESSION_NAME'] as const;

// A subagent's transcript folder with its description, which both paths read the same way.
const transcriptDir = mkdtempSync(join(tmpdir(), 'ledge-hook-fast-'));
const transcriptPath = join(transcriptDir, 'session.jsonl');
mkdirSync(join(transcriptDir, 'session', 'subagents'), { recursive: true });
writeFileSync(join(transcriptDir, 'session', 'subagents', 'agent-h1.meta.json'), JSON.stringify({ description: 'Look for the bug\nmore' }));

export const base = { session_id: 'conv-1', cwd: '/w/repo', transcript_path: transcriptPath, permission_mode: 'auto' };
export const CASES: Array<[string, string, Record<string, unknown>]> = [
  ['PreToolUse', 'a Bash about to run', { ...base, tool_name: 'Bash', tool_use_id: 't1', tool_input: { command: 'ls -la', description: 'list' } }],
  ['PreToolUse', 'an Edit with a long input, capped', { ...base, tool_name: 'Edit', tool_use_id: 't2', tool_input: { file_path: '/w/a.ts', old_string: 'x'.repeat(9000), new_string: 'y' } }],
  ['PreToolUse', 'a plan, capped like a reply', { ...base, tool_name: 'ExitPlanMode', tool_use_id: 't3', tool_input: { plan: `# Plan\n${'p'.repeat(10_000)}` } }],
  ['PreToolUse', 'an MCP tool without input', { ...base, tool_name: 'mcp__x__y', tool_use_id: 't4' }],
  ['PreToolUse', 'inside a subagent', { ...base, tool_name: 'Read', tool_use_id: 't5', agent_id: 'h1', tool_input: { file_path: '/w/b.ts' } }],
  ['PostToolUse', 'a Bash that printed', { ...base, tool_name: 'Bash', tool_use_id: 't6', tool_input: { command: 'echo hi' }, tool_response: { stdout: 'hi', stderr: 'warn' }, duration_ms: 42 }],
  ['PostToolUse', 'a Bash left in the background', { ...base, tool_name: 'Bash', tool_use_id: 't7', tool_input: { command: 'sleep 9' }, tool_response: { stdout: '', backgroundTaskId: 'bg-1' } }],
  ['PostToolUse', 'text blocks, a long output capped', { ...base, tool_name: 'mcp__x__y', tool_use_id: 't8', tool_response: [{ type: 'text', text: 'a'.repeat(30_000) }, { type: 'text', text: 'b' }] }],
  ['PostToolUse', 'inside a subagent, no permission mode of its own', { ...base, tool_name: 'Grep', tool_use_id: 't9', agent_id: 'h1', tool_response: 'found', duration_ms: 0 }],
  ['PostToolUse', 'no cwd, no transcript', { session_id: 'conv-2', tool_name: 'Write', tool_input: { file_path: '/w/c.ts', content: 'z' }, tool_response: { type: 'update' } }]
];
export const ENVS: Array<[string, Partial<Record<(typeof ENV_KEYS)[number], string>>]> = [
  ['a session Ledge launched', { LEDGE_SESSION: 'ledge-7' }],
  ['an OpenRig seat', { OPENRIG_SESSION_NAME: 'dev-back@ledge-dev' }],
  ['a seat Ledge launched', { LEDGE_SESSION: 'ledge-8', OPENRIG_SESSION_NAME: 'dev-front@ledge-dev' }]
];
