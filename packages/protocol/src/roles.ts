import { z } from 'zod';
import { ToolSchema, type Tool } from './session.js';
import { AutonomySchema, RoleHeadSchema, RoleIdSchema, RoleTargetSchema, ROLE_SOURCE_MAX, type Autonomy, type RoleHead } from './roleTypes.js';
import { ModelIdSchema } from './models.js';

export * from './roleTypes.js';

/** Role, complement and project rules, together, at most (spec §5.1): a hook's answer is cut past 10,000 characters. */
export const ROLE_TEXT_MAX = 5000;
/** The roles a session is told of; past it, `ledge role list`. */
export const ROLES_TOLD = 20;
/** The head's one-line fields: they are told to every session of the project. */
export const ROLE_LABEL_MAX = 60;
export const ROLE_LINE_MAX = 200;
/** The levels of autonomy each agent can hold: a launch with any other is refused, so a front says it before. */
export const TOOL_AUTONOMIES: Readonly<Record<Tool, readonly Autonomy[]>> = {
  claude: ['demander', 'modifs', 'auto'], codex: ['demander', 'modifs', 'auto'], agy: ['modifs', 'auto'], cursor: ['auto'], omp: ['demander', 'modifs', 'auto']
};

/** One file of `~/.ledge/roles` or `~/.ledge/projets`. `error`: why it cannot be launched; `old`: an October role, without `quand`,
 *  not offered; `orphan`: a complement whose role does not exist. A head this reader does not know is empty: `source` tells it all. */
export const RoleFileSchema = z.object({
  target: RoleTargetSchema, source: z.string(), fingerprint: z.string(), head: RoleHeadSchema.catch({}), body: z.string(), modifiedAt: z.string(),
  error: z.string().optional(), old: z.literal(true).optional(), orphan: z.literal(true).optional()
});
export type RoleFile = z.infer<typeof RoleFileSchema>;
export const RoleVersionSchema = z.object({ at: z.string(), by: z.string(), source: z.string() });
export type RoleVersion = z.infer<typeof RoleVersionSchema>;

const rid = z.string().min(1).max(100);
const base = z.string().max(100).nullable();
/** Local fronts only, but `role.list` and `role.launch`. Each is answered by `role.result`, `role.launch` by `role.launched`. `base` is the
 *  fingerprint of the file the change was made on, null for a file that did not exist: a file changed since is never overwritten. */
export const RoleListSchema = z.object({ type: z.literal('role.list'), rid, /** Routing by the fleet, removed before the message reaches the daemon. */ machineId: z.string().optional() });
export const RoleSaveSchema = z.object({ type: z.literal('role.save'), rid, target: RoleTargetSchema, source: z.string().max(ROLE_SOURCE_MAX), base });
export const RoleDeleteSchema = z.object({ type: z.literal('role.delete'), rid, target: RoleTargetSchema, base });
export const RoleHistorySchema = z.object({ type: z.literal('role.history'), rid, target: RoleTargetSchema });
/** The owner's answer to a proposal: `source` is their own text, written in place of the proposed one. */
export const RoleAnswerSchema = z.object({ type: z.literal('role.answer'), rid, task: z.string().min(1).max(40), choice: z.object({ yes: z.boolean(), source: z.string().max(ROLE_SOURCE_MAX).optional() }), base });
/** `ledge start <rôle>`: the daemon chooses the tool. `by`: the session that launches, whose tool is a fallback. */
export const RoleLaunchSchema = z.object({ type: z.literal('role.launch'), rid, role: RoleIdSchema, tool: ToolSchema.optional(), model: ModelIdSchema.optional(), name: z.string().optional(), cwd: z.string().min(1), prompt: z.string().optional(), by: z.string().min(1).optional() });
/** Desktop's default agent, sent to its local daemon when the owner chose one. */
export const ToolDefaultSchema = z.object({ type: z.literal('tool.default'), tool: ToolSchema });

/** `stale`: the file changed since `base` (`current` is it now, null once gone); `invalid`: the text cannot be saved. */
export const RoleResultSchema = z.object({
  type: z.literal('role.result'), rid: z.string(), reason: z.string().optional(), code: z.enum(['stale', 'invalid', 'unknown']).catch('unknown').optional(),
  files: z.array(RoleFileSchema).optional(), /** With `files`: the deleted ones whose history can bring them back. */ deleted: z.array(RoleTargetSchema).optional(), versions: z.array(RoleVersionSchema).optional(), current: RoleFileSchema.nullable().optional(),
  /** What came of an answer (the text its proposer is told). */ result: z.string().optional()
});
export type RoleResult = z.infer<typeof RoleResultSchema>;
/** `why`: how the tool was chosen (`asked`, `role`, `default`, `launcher`, `fallback`); `texts`: what the session was given. */
export const RoleLaunchedSchema = z.object({
  type: z.literal('role.launched'), rid: z.string(), reason: z.string().optional(), id: z.string().optional(), name: z.string().optional(), tool: ToolSchema.optional(),
  why: z.string().optional(), texts: z.array(z.enum(['role', 'complement', 'rules'])).optional()
});
export type RoleLaunched = z.infer<typeof RoleLaunchedSchema>;
/** A role, a complement or a project's rules changed: reload. */
export const RoleChangedSchema = z.object({ type: z.literal('role.changed') });

/** October's fields, read and left aside (spec §5.1 « Anciens fichiers »). */
const FORMER_FIELDS = new Set(['tool', 'model', 'effort', 'autonomy', 'worktree']);
const TEXT_FIELDS: Readonly<Record<string, number>> = { label: ROLE_LABEL_MAX, quand: ROLE_LINE_MAX, raison: ROLE_LINE_MAX };
const inner = (v: string, open: string, close: string): string[] | null => v.startsWith(open) && v.endsWith(close) && v.length > 1
  // A comma inside a model's own brackets (`claude-opus-4-8[effort=high,fast=true]`) does not part two entries.
  ? v.slice(1, -1).split(/,(?![^[\]]*\])/).map(x => x.trim()).filter(Boolean) : null;

/** Reads one front matter line into `head`; the error names the field. */
function readField(head: RoleHead, key: string, value: string): string | undefined {
  if (Object.hasOwn(TEXT_FIELDS, key)) {
    if (value.length > TEXT_FIELDS[key]!) return `« ${key} » dépasse ${TEXT_FIELDS[key]} caractères`;
    if (value) head[key as 'label' | 'quand' | 'raison'] = value;
    return undefined;
  }
  if (FORMER_FIELDS.has(key) || (!value && ['outils', 'autonomie', 'modeles'].includes(key))) return undefined;
  if (key === 'outils') {
    const names = inner(value, '[', ']');
    if (!names) return `« outils » s’écrit entre crochets : [${value}]`;
    const wrong = names.find(n => !ToolSchema.safeParse(n).success);
    if (wrong !== undefined) return `« outils » : « ${wrong} » n’est pas un outil (${ToolSchema.options.join(', ')})`;
    if (names.length) head.outils = [...new Set(names as Tool[])];
    return undefined;
  }
  if (key === 'autonomie') {
    const a = AutonomySchema.safeParse(value);
    if (!a.success) return `« autonomie » : « ${value} » n’existe pas (${AutonomySchema.options.join(', ')})`;
    head.autonomie = a.data;
    return undefined;
  }
  if (key === 'modeles') {
    const entries = inner(value, '{', '}');
    if (!entries) return '« modeles » s’écrit entre accolades : { claude: <modèle> }';
    const models: Partial<Record<Tool, string>> = {};
    for (const e of entries) {
      const at = e.indexOf(':'), tool = ToolSchema.safeParse(e.slice(0, at).trim()), model = ModelIdSchema.safeParse(e.slice(at + 1).trim());
      if (at < 0 || !tool.success) return `« modeles » : « ${at < 0 ? e : e.slice(0, at).trim()} » n’est pas un outil (${ToolSchema.options.join(', ')})`;
      if (!model.success) return `« modeles » : « ${e.slice(at + 1).trim()} » n’est pas un modèle`;
      models[tool.data] = model.data;
    }
    if (entries.length) head.modeles = models;
    return undefined;
  }
  return `champ inconnu : « ${key} »`;
}

/**
 * A role file's head and text: the format every part reads and writes (spec §5.1). Plain values, `[a, b]` and `{ k: v }`, nothing more of
 * YAML. A BOM and CRLF are read as plain lines. `error` names the first field at fault; the rest is read all the same.
 */
export function parseRole(source: string): { head: RoleHead; body: string; error?: string } {
  const text = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (!/^---[ \t]*(\n|$)/.test(text)) return { head: {}, body: text };
  const lines = text.split('\n');
  const end = lines.findIndex((l, i) => i > 0 && /^---[ \t]*$/.test(l));
  if (end < 0) return { head: {}, body: text, error: 'l’en-tête n’est pas fermé par une ligne « --- »' };
  const head: RoleHead = {}, seen = new Set<string>();
  let error: string | undefined;
  for (const line of lines.slice(1, end)) {
    if (!line.trim()) continue;
    const at = line.indexOf(':'), key = line.slice(0, at).trim();
    if (at < 0) error ??= `ligne illisible dans l’en-tête : « ${line.trim()} »`;
    else if (seen.has(key)) error ??= `« ${key} » est écrit deux fois`;
    else error ??= readField(head, key, line.slice(at + 1).trim());
    seen.add(key);
  }
  if (head.outils && !head.raison) error ??= '« outils » demande une « raison »';
  return { head, body: lines.slice(end + 1).join('\n'), ...(error ? { error } : {}) };
}

/** The file of a head and a text, as `parseRole` reads it back. A field left out is not written; a value stays on one line. */
export function formatRole(head: RoleHead, body: string): string {
  const line = (v: string) => v.replace(/\s*[\r\n]+\s*/g, ' ').trim();
  const fields = [
    ...(head.label ? [`label: ${line(head.label)}`] : []), ...(head.quand ? [`quand: ${line(head.quand)}`] : []),
    ...(head.outils?.length ? [`outils: [${head.outils.join(', ')}]`] : []), ...(head.raison ? [`raison: ${line(head.raison)}`] : []),
    ...(head.autonomie ? [`autonomie: ${head.autonomie}`] : []),
    ...(head.modeles && Object.keys(head.modeles).length ? [`modeles: { ${Object.entries(head.modeles).map(([t, m]) => `${t}: ${m}`).join(', ')} }`] : [])
  ];
  return fields.length || body.startsWith('---') ? `${['---', ...fields, '---'].join('\n')}\n${body}` : body;
}
