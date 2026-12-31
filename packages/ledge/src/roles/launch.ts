// Which agent runs a role, and what it may do alone (spec 2026-12-31 §5.1, §5.2). The daemon decides, so the CLI and Desktop follow one rule.
import type { Autonomy, OmpApproval, RoleHead, Tool } from '@ledge/protocol';

export const TOOL_LABEL: Record<Tool, string> = { claude: 'Claude Code', codex: 'Codex', cursor: 'Cursor Agent', omp: 'OMP', agy: 'Antigravity' };
export type ToolWhy = 'asked' | 'role' | 'default' | 'launcher' | 'fallback';

const oneOf = (tools: readonly Tool[]): string => tools.map(t => TOOL_LABEL[t]).join(', ').replace(/, ([^,]*)$/, ' ou $1');

/**
 * The tool a role runs on: the one asked for, else the first of the role's own that is installed, else for a free role the default
 * agent, the launching session's, then Claude Code. A tool that cannot be taken is a refusal, never replaced in silence.
 */
export function chooseTool(o: { asked?: Tool | undefined; head: RoleHead; installed: readonly Tool[]; preferred?: Tool | undefined; launcher?: Tool | undefined }): { tool: Tool; why: ToolWhy } | { reason: string } {
  const { asked, head, installed } = o;
  const name = head.label ?? 'Ce rôle', own = head.outils?.length ? head.outils : undefined, why = head.raison ? ` (${head.raison})` : '';
  if (asked) {
    if (own && !own.includes(asked)) return { reason: `${name} ne tourne que sur ${oneOf(own)}${why}.` };
    return installed.includes(asked) ? { tool: asked, why: 'asked' } : { reason: `${TOOL_LABEL[asked]} n’est pas installé sur cette machine.` };
  }
  if (own) {
    const tool = own.find(t => installed.includes(t));
    return tool ? { tool, why: 'role' } : { reason: `${name} ne tourne que sur ${oneOf(own)}${why} : rien de cela n’est installé sur cette machine.` };
  }
  for (const [tool, from] of [[o.preferred, 'default'], [o.launcher, 'launcher'], ['claude', 'fallback']] as const) if (tool && installed.includes(tool)) return { tool, why: from };
  return { reason: `Claude Code n’est pas installé sur cette machine : un autre outil se choisit avec --tool${installed.length ? ` (${installed.join(', ')})` : ''}.` };
}

/** Each tool's own option for a level (checked against the `--help` of Claude Code 2.1.358, Codex 0.180.0, agy 1.6.7 and OMP 18.13.3). A
 *  level left out is one the tool cannot hold: Ledge never puts agy in a mode that asks, and Cursor Agent only has all or nothing. */
const LEVELS: Record<Tool, Partial<Record<Autonomy, { args: string[]; approval?: OmpApproval }>>> = {
  claude: { demander: { args: ['--permission-mode', 'manual'] }, modifs: { args: ['--permission-mode', 'acceptEdits'] }, auto: { args: ['--permission-mode', 'auto'] } },
  codex: { demander: { args: ['-a', 'on-request', '-s', 'read-only'] }, modifs: { args: ['-a', 'on-request', '-s', 'workspace-write'] }, auto: { args: ['-a', 'never', '-s', 'workspace-write'] } },
  agy: { modifs: { args: ['--mode', 'accept-edits'] }, auto: { args: ['--mode', 'auto'] } },
  cursor: { auto: { args: ['--force'] } },
  omp: { demander: { args: [], approval: 'always-ask' }, modifs: { args: [], approval: 'write' }, auto: { args: [], approval: 'yolo' } }
};

/** The options that give `tool` this autonomy; none asked, none given: the tool keeps its own setting. */
export function autonomyArgs(tool: Tool, a: Autonomy | undefined): { args: string[]; approval?: OmpApproval } | { reason: string } {
  if (!a) return { args: [] };
  return LEVELS[tool][a] ?? { reason: `${TOOL_LABEL[tool]} ne sait pas appliquer l’autonomie « ${a} ». Niveaux possibles : ${Object.keys(LEVELS[tool]).join(', ')}.` };
}
