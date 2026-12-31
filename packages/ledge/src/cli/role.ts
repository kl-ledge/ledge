// `ledge role` and `ledge start` (roles spec 2026-12-31 §5.2): the roles of this machine, read from their files, and a session
// launched with one. The daemon chooses the tool and launches; the command returns as soon as the session exists.
import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { ModelIdSchema, RoleIdSchema, ToolSchema, type RoleLaunched, type Tool } from '@ledge/protocol';
import { connect, type Client } from '../client.js';
import { CODEX_HOOK_VAR } from '../spawn.js';
import { readProjects } from '../daemon/projects.js';
import { offeredRoles, resolveRole, roleText } from '../roles/assemble.js';
import { readRoleFile } from '../roles/files.js';
import { roleProject } from '../roles/context.js';
import { daemonDown } from './action.js';

type Out = { line: string; code: number };

export const ROLE_USAGE = `ledge role list [--json]                        les rôles à lancer depuis ce dossier
ledge role show <rôle> [--source]               ce que reçoit une session de ce rôle ici ; --source : le fichier du rôle, à copier pour le corriger`;
export const START_USAGE = `ledge start <rôle> [--tool <outil>] [--model <modèle>] [--name <nom>] [--cwd <dossier>] -- "<mission>"
                                                lancer une session avec ce rôle, sans l'attendre (outils : ${ToolSchema.options.join(', ')})`;
/** How long the launch may take: an OMP answers once it runs. A session's hook has its own, shorter. */
const START_MS = 30_000;

export async function runRole(args: string[], o: { cwd?: string } = {}): Promise<Out> {
  const [op, ...rest] = args;
  const project = () => roleProject({ cwd: o.cwd ?? process.cwd() });
  if (op === 'list' && (!rest.length || (rest.length === 1 && rest[0] === '--json'))) {
    const roles = offeredRoles(await project());
    if (rest.length) return { line: JSON.stringify(roles), code: 0 };
    if (!roles.length) return { line: 'aucun rôle : ils se créent dans Ledge, Réglages › Rôles', code: 0 };
    const wide = (k: 'id' | 'label') => Math.max(...roles.map(r => r[k].length));
    return { line: roles.map(r => `${r.id.padEnd(wide('id'))}  ${r.label.padEnd(wide('label'))}  ${r.quand}${r.tools ? `  · seulement ${r.tools.join(', ')}${r.raison ? ` (${r.raison})` : ''}` : ''}`).join('\n'), code: 0 };
  }
  const source = rest.includes('--source'); const [role, ...more] = rest.filter(a => a !== '--source');
  if (op === 'show' && role && !more.length) {
    const file = source && RoleIdSchema.safeParse(role).success ? readRoleFile({ kind: 'role', role }) : undefined;
    if (file) return { line: file.source.trimEnd(), code: 0 };
    const r = resolveRole(role, await project());
    return 'error' in r ? { line: r.error, code: 1 } : { line: source ? `« ${role} » n'a pas de fichier général : il n'existe que dans ce projet` : roleText(r.parts, r.head.label ?? role), code: source ? 1 : 0 };
  }
  return { line: ROLE_USAGE, code: args.length ? 1 : 0 };
}

export interface StartArgs { role: string; prompt: string; tool?: Tool; model?: string; name?: string; cwd?: string }
/** The arguments of `ledge start`, or `undefined` when they do not fit its usage: the mission is one word list after `--`, never guessed. */
export function startArgs(args: string[]): StartArgs | undefined {
  const cut = args.indexOf('--');
  const [role, ...flags] = cut < 0 ? [] : args.slice(0, cut);
  const [mission, ...more] = args.slice(cut + 1);
  if (!role || !RoleIdSchema.safeParse(role).success || !mission?.trim() || more.length || flags.length % 2) return undefined;
  const o: Record<string, string> = {};
  for (let i = 0; i < flags.length; i += 2) {
    const [flag, value] = [flags[i]!, flags[i + 1]!];
    if (!['--tool', '--model', '--name', '--cwd'].includes(flag) || !value.trim() || o[flag] !== undefined) return undefined;
    o[flag] = value;
  }
  const tool = o['--tool'] === undefined ? undefined : ToolSchema.safeParse(o['--tool']);
  if (tool?.success === false || (o['--model'] !== undefined && !ModelIdSchema.safeParse(o['--model']).success)) return undefined;
  return { role, prompt: mission, ...(tool ? { tool: tool.data } : {}), ...(o['--model'] ? { model: o['--model'] } : {}), ...(o['--name'] ? { name: o['--name'] } : {}), ...(o['--cwd'] ? { cwd: o['--cwd'] } : {}) };
}

const WHY: Readonly<Record<string, string>> = { asked: 'demandé', role: 'imposé par le rôle', default: 'agent par défaut', launcher: 'comme toi', fallback: 'par défaut' };
const TEXT = { role: 'rôle', complement: 'complément', rules: 'règles' } as const;
/** « Rex · Relecteur · codex (demandé) · ~/x · rôle et règles de Berth ». A reason a newer daemon invents is left out. */
export function startLine(o: { name: string; label: string; tool: Tool; why?: string; cwd: string; project?: string; texts: NonNullable<RoleLaunched['texts']> }): string {
  const home = homedir();
  const cwd = o.cwd === home || o.cwd.startsWith(`${home}/`) ? `~${o.cwd.slice(home.length)}` : o.cwd;
  const why = o.why ? WHY[o.why] : undefined;
  const texts = o.texts.map(t => TEXT[t]).join(', ').replace(/, ([^,]*)$/, ' et $1');
  return [o.name, o.label, `${o.tool}${why ? ` (${why})` : ''}`, cwd, `${texts}${o.project && o.texts.some(t => t !== 'role') ? ` ${/^[aeiouy]/i.test(o.project.normalize('NFD')) ? 'd’' : 'de '}${o.project}` : ''}`].filter(Boolean).join(' · ');
}

/** `ledge start` over a connected client: from the hook of a sandboxed agent, or from `runStart`. `by`: the session that launches. */
export async function startOnClient(client: Client, args: string[], o: { by?: string | undefined; cwd: string; ms: number }): Promise<Out> {
  const a = startArgs(args);
  if (!a) return { line: START_USAGE, code: 1 };
  const cwd = resolve(o.cwd, a.cwd ?? '.');
  const rid = randomUUID(), end = Date.now() + o.ms;
  try {
    client.send({ type: 'role.launch', rid, ...a, cwd, ...(o.by ? { by: o.by } : {}) });
    let r: RoleLaunched;
    do r = await client.next('role.launched', Math.max(1, end - Date.now())); while (r.rid !== rid);
    if (r.reason !== undefined || !r.name || !r.tool) return { line: `refusé : ${r.reason ?? 'raison inconnue'}`, code: 1 };
    const id = await roleProject({ cwd });
    const project = id ? readProjects().projects.find(p => p.id === id)?.name ?? id : undefined;
    const role = resolveRole(a.role, id);
    return { line: startLine({ name: r.name, label: 'error' in role ? a.role : role.head.label ?? a.role, tool: r.tool, ...(r.why ? { why: r.why } : {}), cwd, ...(project ? { project } : {}), texts: r.texts ?? [] }), code: 0 };
  } catch (e) {
    return { line: `pas de réponse de Ledge : ${(e as Error).message} ; la session est peut-être lancée, vérifie avec ledge who avant de recommencer`, code: 1 };
  }
}

export async function runStart(args: string[], o: { port?: number; env?: NodeJS.ProcessEnv; cwd?: string; timeoutMs?: number } = {}): Promise<Out> {
  if (!startArgs(args)) return { line: START_USAGE, code: args.length ? 1 : 0 };
  const env = o.env ?? process.env;
  let client;
  try { client = await connect({ port: o.port, timeoutMs: 4000 }); }
  catch { return { line: daemonDown(), code: 1 }; }
  try { return await startOnClient(client, args, { by: env[CODEX_HOOK_VAR] || env.LEDGE_SESSION, cwd: o.cwd ?? process.cwd(), ms: o.timeoutMs ?? START_MS }); }
  finally { await client.close(); }
}
