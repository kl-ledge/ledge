import { homedir } from 'node:os';
import { resolve, sep, join } from 'node:path';
import type { Pending, Risk, RiskNote, RiskReason, Session } from '@ledge/protocol';

export interface RiskInput { kind: Pending['kind']; tool?: string; command?: string; text: string; cwd: string; source: Pending['source']; patch?: Pending['patch'] }
export interface RiskVerdict { risk: Risk; reason: RiskReason; note?: RiskNote }

/** Tools whose request text is a shell command. Codex's shell tool joins them only once a real capture is in `test/fixtures`. */
export const SHELL_TOOLS: ReadonlySet<string> = new Set(['Bash']);

const high = (reason: RiskReason, note?: RiskNote): RiskVerdict => ({ risk: 'high', reason, ...(note ? { note } : {}) });
const low = (reason: RiskReason): RiskVerdict => ({ risk: 'low', reason });

const inside = (cwd: string, p: string): boolean => {
  const root = resolve(cwd);
  const full = resolve(root, p);
  return full === root || full.startsWith(root + sep);
};

function isSensitive(cwd: string, p: string): boolean {
  if (p.includes('~')) return true;
  // Whatever the case: on a disk that ignores it, `.GIT` is `.git`.
  const full = resolve(cwd, p).toLowerCase();
  const segs = full.split(sep);
  if (segs.includes('.git') || segs.some(s => s.startsWith('.env'))) return true;
  const home = homedir().toLowerCase();
  return [join(home, '.ssh'), join(home, '.ledge')].some(d => full === d || full.startsWith(d + sep));
}

/** A worktree an agent keeps under its own folder: a project like another, whose path names that folder all the same. */
const AGENT_WORKTREE = /\/\.(claude|codex|cursor)\/worktrees\/[^/]+(?=\/)/g;
/** What decides what an agent, its hooks, its MCP servers or the CI may run: changing it gives rights away, in any folder. */
const SETTINGS = /\/(\.(claude|codex|cursor|gemini|agents|omp|husky|githooks|lefthook|github\/(workflows|actions))\/|\.(mcp|claude)\.json$|\.vscode\/tasks\.json$|\.gitlab-ci\.yml$|\.pre-commit-config\.ya?ml$|\.?lefthook(-local)?\.(ya?ml|toml|jsonc?)$)/i;
const isSettings = (cwd: string, p: string): boolean => SETTINGS.test(resolve(cwd, p).split(sep).join('/').replace(AGENT_WORKTREE, ''));

const PUSH = /\bgit\s+push\b/;
const DESTROYS = [/\brm\s+-\w*[rRf]/, /\bgit\s+reset\s+--hard\b/, /\bgit\s+clean\b/, /\bgit\s+branch\s+-D\b/, /\bgit\s+checkout\s+--\s/];
const DEPLOYS = [/\bdeploy\b/, /\bterraform\s+apply\b/, /\bkubectl\s+(apply|delete)\b/];
const PUBLISHES = /\b(npm|pnpm|yarn)\s+publish\b/;
const PIPES_TO_SHELL = /\b(curl|wget)\b[^\n]*\|\s*(sudo\s+)?(ba|z|da)?sh\b/;
/** Anything the shell could rewrite before the command runs (quotes, escapes, expansions, globs, braces, control characters) is out of reach of the word checks below. */
const SHELL_SYNTAX = /[;&|<>`'"\\$*?[\]{}\x00-\x1f\x7f]/;
const FORBIDDEN_FLAG = /^(--output|--hostname-bin|--ext-diff$|--textconv$|-c$|-exec$|-execdir$|-ok$|-okdir$|-delete$|-fprint|-fls$)/;
/** ripgrep runs a program for `--pre`/`--pre-glob`; other tools have harmless `--pre…` options such as git's `--pretty`. */
const RG_FORBIDDEN_FLAG = /^--pre/;
const READ_ONLY = new Set(['ls', 'pwd', 'cat', 'head', 'tail', 'wc', 'rg', 'grep', 'find']);
const GIT_READ_ONLY = new Set(['status', 'diff', 'log', 'show', 'rev-parse']);
const GIT_BRANCH_FLAGS = new Set(['-a', '-v', '--list', '--show-current']);
const SCRIPT_WORDS = new Set(['pnpm', 'npm', 'yarn', 'npx', 'node', 'make', 'cargo', 'go', 'bash', 'sh']);

function classifyShell(command: string, cwd: string): RiskVerdict {
  if (PUSH.test(command)) return high('pushes');
  if (DESTROYS.some(r => r.test(command))) return high('destroys');
  if (DEPLOYS.some(r => r.test(command))) return high('deploys');
  if (PUBLISHES.test(command)) return high('publishes');
  if (PIPES_TO_SHELL.test(command)) return high('pipes_to_shell');
  if (SHELL_SYNTAX.test(command)) return high('shell_syntax');
  const words = command.trim().split(/ +/).filter(Boolean);
  const first = words[0];
  if (!first || first.includes('=')) return high('unknown');
  const args = words.slice(1);
  const beforeDashes = args.includes('--') ? args.slice(0, args.indexOf('--')) : args;
  if (args.some(a => FORBIDDEN_FLAG.test(a)) || (first === 'rg' && beforeDashes.some(a => RG_FORBIDDEN_FLAG.test(a)))) return high('unsafe_flag');
  // After a bare `--` every word is an operand, even one that starts with a dash.
  const dd = args.indexOf('--');
  const bad = (v: string): boolean => v !== '' && (isSensitive(cwd, v) || !inside(cwd, v));
  const flagBad = (a: string): boolean => a.includes('/') || a.includes('~') || bad(a.slice(a.indexOf('=') + 1 || a.length));
  const checked = args.some((a, i) => dd !== -1 && i > dd ? a.startsWith('-') || bad(a) : a.startsWith('-') ? flagBad(a) : bad(a));
  if (checked) return high('sensitive_path');
  if (READ_ONLY.has(first)) return low('read_only_command');
  if (first === 'git') {
    const sub = args[0];
    if (sub && GIT_READ_ONLY.has(sub)) return low('read_only_command');
    if (sub === 'branch' && args.slice(1).every(a => GIT_BRANCH_FLAGS.has(a))) return low('read_only_command');
  }
  if (SCRIPT_WORDS.has(first) || first.startsWith('python') || first.startsWith('./')) return high('script');
  return high('unknown');
}

/** How much accepting a request blindly could do, by the conservative policy table: the first applicable rule wins. Pure. */
export function classify(input: RiskInput): RiskVerdict {
  const { kind, tool, text, cwd, command } = input;
  // An OMP dialog's text is never interpreted (it can be a tool approval, whatever its kind).
  if (input.source === 'rpc') return high('unknown');
  if (kind === 'question') return low('question');
  if (kind === 'plan') return high('plan');
  if (kind === 'diff') {
    // A file change read on screen (Codex's edit dialog, #302): its text is drawn (« Edit <path> », wrapped), never a list of paths,
    // so it is judged like any pane request.
    if (input.source === 'pane') return high('unknown');
    const t = text.trim();
    const paths = t === '' || t === 'patch' ? [] : t.split(', ').map(p => p.trim()).filter(Boolean);
    if (paths.length === 0 || paths.some(p => /[,\n\r]/.test(p))) return high('unknown');
    if (paths.some(p => isSensitive(cwd, p))) return high('sensitive_path');
    if (paths.some(p => !inside(cwd, p))) return high('writes_outside_folder');
    if (paths.some(p => isSettings(cwd, p))) return high('sensitive_path', 'settings');
    if (tool === 'apply_patch') {
      // Low only on the word of a hook that read the patch whole: none (an older hook, a request kept from before) is not that word.
      if (input.patch === 'moves') return high('destroys', 'moves');
      if (input.patch === 'deletes') return high('destroys');
      if (input.patch !== 'edits') return high('unknown', 'unread');
    }
    return low('edit_inside_folder');
  }
  if (kind !== 'permission') return high('unknown');
  if (tool === 'Read') {
    const p = text.trim();
    if (p === '') return high('unknown');
    if (isSensitive(cwd, p)) return high('sensitive_path');
    return inside(cwd, p) ? low('read_only_command') : high('unknown');
  }
  if (tool === 'WebFetch' || tool === 'WebSearch') return high('network');
  if (!tool || !SHELL_TOOLS.has(tool)) return high('unknown');
  return classifyShell(command ?? '', cwd);
}

/**
 * The shell command a request asks to run. A hook's text is the command itself (`tool_input.command`); a pane's text is
 * the dialog's dashed body, the command as drawn. Undefined when the request is no permission, or shows nothing. An OMP
 * (`rpc`) dialog's text is its prompt, never a command, so it stays high/unknown.
 */
export function commandOf(p: Pending): string | undefined {
  if (p.kind !== 'permission' || p.source === 'rpc') return undefined;
  if (p.source === 'hook' && !(p.tool && SHELL_TOOLS.has(p.tool))) return undefined;
  return p.text.trim() === '' ? undefined : p.text;
}

/**
 * The risk of the session's pending request, or undefined without one. A shell tool whose command cannot be read is
 * high/unknown. A pane request names no tool (the dialog's text cannot tell Bash from another dialog), so it stays high/unknown.
 */
export function riskOf(s: Session): RiskVerdict | undefined {
  const p = s.pending;
  if (!p) return undefined;
  const command = commandOf(p);
  return classify({ kind: p.kind, ...(p.tool ? { tool: p.tool } : {}), ...(command !== undefined ? { command } : {}), text: p.text, cwd: s.workdir ?? s.cwd, source: p.source, ...(p.patch ? { patch: p.patch } : {}) });
}
