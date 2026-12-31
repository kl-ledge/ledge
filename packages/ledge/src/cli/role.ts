// `ledge role` and `ledge start` (roles spec 2026-12-31 §5.2): the roles of this machine, read from their files, and a session
// launched with one. The daemon chooses the tool and launches; the command returns as soon as the session exists.
import { randomUUID } from 'node:crypto';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve, sep } from 'node:path';
import { LEDGE_GIVER, ModelIdSchema, RoleIdSchema, ROLE_SOURCE_MAX, ROLE_WHY_MAX, ToolSchema, type RoleLaunched, type RoleTarget, type Tool } from '@ledge/protocol';
import { connect, type Client } from '../client.js';
import { CODEX_HOOK_VAR } from '../spawn.js';
import { presentedKey } from '../auth.js';
import { readProjects } from '../daemon/projects.js';
import { resolveRole, rolesOf, roleText } from '../roles/assemble.js';
import { pathOf, readRoleFile, rolesHome } from '../roles/files.js';
import { roleProject } from '../roles/context.js';
import { daemonDown } from './action.js';

type Out = { line: string; code: number };

export const ROLE_USAGE = `ledge role list [--json]                        les rôles à lancer depuis ce dossier
ledge role show <rôle> [--source]               ce que reçoit une session de ce rôle ici ; --source : le fichier du rôle, à copier pour le corriger
ledge role propose <rôle> --file <chemin> --why "<raison>" [--project <projet>] [--new]
ledge role propose --instructions --project <projet> --file <chemin> --why "<raison>" [--new]
                                                proposer le nouveau texte entier d'un rôle, de ce qu'un projet y ajoute (--project), ou des règles d'un projet (l'utilisateur valide)`;
export const START_USAGE = `ledge start <rôle> [--tool <outil>] [--model <modèle>] [--name <nom>] [--cwd <dossier>] -- "<mission>"
                                                lancer une session avec ce rôle, sans l'attendre (outils : ${ToolSchema.options.join(', ')})`;
/** How long the launch may take: an OMP answers once it runs. A session's hook has its own, shorter. */
const START_MS = 30_000;

export async function runRole(args: string[], o: { cwd?: string; port?: number; env?: NodeJS.ProcessEnv } = {}): Promise<Out> {
  const [op, ...rest] = args;
  if (op === 'propose') return runPropose(args, o);
  const project = () => roleProject({ cwd: o.cwd ?? process.cwd() });
  if (op === 'list' && (!rest.length || (rest.length === 1 && rest[0] === '--json'))) {
    const { offered: roles, refused } = rolesOf(await project());
    if (rest.length) return { line: JSON.stringify([...roles, ...refused]), code: 0 };
    if (!roles.length && !refused.length) return { line: 'aucun rôle : ils se créent dans Ledge, Réglages › Rôles', code: 0 };
    const wide = (k: 'id' | 'label') => Math.max(...roles.map(r => r[k].length));
    const wrong = refused.length ? ['À corriger avant de pouvoir les lancer :', ...refused.map(r => `- ${r.id} : ${r.error}`)] : [];
    return { line: [...roles.map(r => `${r.id.padEnd(wide('id'))}  ${r.label.padEnd(wide('label'))}  ${r.quand}${r.tools ? `  · seulement ${r.tools.join(', ')}${r.raison ? ` (${r.raison})` : ''}` : ''}`), ...wrong].join('\n'), code: 0 };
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

interface ProposeArgs { role?: string; project?: string; file: string; why: string; fresh: boolean }
/** The arguments of `ledge role propose`, or `undefined` when they do not fit its usage. */
function proposeArgs([, ...args]: string[]): ProposeArgs | undefined {
  const o: Record<string, string> = {}, flags = new Set<string>(), roles: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === '--new' || a === '--instructions') flags.add(a);
    else if (a === '--file' || a === '--why' || a === '--project') { const v = args[++i]; if (!v?.trim() || o[a] !== undefined) return undefined; o[a] = v; }
    else roles.push(a);
  }
  const rules = flags.has('--instructions'), [role] = roles;
  if (rules ? roles.length || !o['--project'] : roles.length !== 1 || !RoleIdSchema.safeParse(role).success) return undefined;
  if (!o['--file'] || !o['--why'] || o['--why'].length > ROLE_WHY_MAX) return undefined;
  return { ...(role ? { role } : {}), ...(o['--project'] ? { project: o['--project'] } : {}), file: o['--file'], why: o['--why'], fresh: flags.has('--new') };
}

/** The proposed text. A hook reads it outside its agent's sandbox, so never one of Ledge's own files (its token is there). */
function proposedText(file: string): { source: string } | { error: string } {
  try {
    const path = realpathSync(file);
    if (path.startsWith(realpathSync(rolesHome()) + sep)) return { error: 'copie d\'abord le fichier hors du dossier de Ledge, et corrige ta copie' };
    const st = statSync(path);
    // A device or a pipe says it is empty and is read without end.
    if (!st.isFile()) return { error: `${file} n'est pas un fichier ordinaire` };
    if (st.size > ROLE_SOURCE_MAX * 4) return { error: `le fichier est trop long : ${ROLE_SOURCE_MAX} caractères au plus` };
    const source = readFileSync(path, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    return source.length > ROLE_SOURCE_MAX ? { error: `le fichier fait ${source.length} caractères, ${ROLE_SOURCE_MAX} au plus` } : { source };
  } catch (e) { return { error: `${file} ne se lit pas (${(e as NodeJS.ErrnoException).code ?? 'erreur'})` }; }
}

/** `ledge role propose` over a connected client, as session `by` with its key: a decision for the user, nothing written before their yes. */
export async function proposeOnClient(client: Client, args: string[], o: { by: string; cwd: string; ms: number; key?: string | undefined }): Promise<Out> {
  const a = proposeArgs(args);
  if (!a) return { line: ROLE_USAGE, code: 1 };
  // A project by its id, or by the name `ledge who` shows.
  const project = a.project === undefined ? undefined : readProjects().projects.find(p => p.id === a.project || p.name.toLowerCase() === a.project!.toLowerCase())?.id;
  if (a.project !== undefined && !project) return { line: `refusé : projet inconnu : ${a.project}`, code: 1 };
  const target: RoleTarget = a.role === undefined ? { kind: 'rules', project: project! } : project ? { kind: 'complement', role: a.role, project } : { kind: 'role', role: a.role };
  const text = proposedText(resolve(o.cwd, a.file));
  if ('error' in text) return { line: `refusé : ${text.error}`, code: 1 };
  const current = readRoleFile(target);
  if (current && a.fresh) return { line: `refusé : ce fichier existe déjà (${pathOf(target)}) : retire --new`, code: 1 };
  if (!current && !a.fresh) return { line: `refusé : ce fichier n'existe pas (${pathOf(target)}) : ajoute --new pour le créer`, code: 1 };
  try {
    client.send({ type: 'task.cmd', rid: randomUUID(), by: o.by, ...(o.key ? { key: o.key } : {}), op: 'give', to: LEDGE_GIVER, role: { target, source: text.source, why: a.why, base: current?.fingerprint ?? null } });
    const r = await client.next('task.result', o.ms);
    if (r.reason !== undefined) return { line: `refusé : ${r.reason}`, code: 1 };
    return { line: `proposition ${r.task!.id} posée à l'utilisateur : rien n'est écrit avant son « oui », sa réponse t'arrivera comme une tâche terminée`, code: 0 };
  } catch (e) { return { line: `pas de réponse de Ledge : ${(e as Error).message}`, code: 1 }; }
}

async function runPropose(args: string[], o: { cwd?: string; port?: number; env?: NodeJS.ProcessEnv }): Promise<Out> {
  if (!proposeArgs(args)) return { line: ROLE_USAGE, code: 1 };
  const env = o.env ?? process.env;
  const by = env[CODEX_HOOK_VAR] || env.LEDGE_SESSION;
  if (!by) return { line: 'ledge role propose ne marche que dans une session lancée par Ledge : corrige le rôle dans Ledge, Réglages › Rôles', code: 1 };
  let client;
  try { client = await connect({ port: o.port, timeoutMs: 4000 }); }
  catch { return { line: daemonDown(), code: 1 }; }
  try { return await proposeOnClient(client, args, { by, cwd: o.cwd ?? process.cwd(), ms: 4000, key: presentedKey(env) }); }
  finally { await client.close(); }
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
  const cwd = o.cwd === home || o.cwd.startsWith(home + sep) ? `~${o.cwd.slice(home.length)}` : o.cwd;
  const why = o.why ? WHY[o.why] : undefined;
  if (o.texts.length === 1 && o.texts[0] === 'role') return [o.name, o.label, `${o.tool}${why ? ` (${why})` : ''}`, cwd, 'rôle seul, aucune règle de projet sur cette machine'].join(' · ');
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
