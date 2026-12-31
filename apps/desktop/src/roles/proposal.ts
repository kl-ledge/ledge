import { formatRole, openDecision, parseRole, type Autonomy, type RoleFile, type RoleHead, type RoleProposal, type Task, type Tool } from '@ledge/protocol';
import type { Messages } from '../i18n/lang';
import { lineDiff } from '../openrig/roles/model';
import { fileOf } from './model';

/* What a session proposes about a role's text (spec §5.4), compared with the file as it is now: the owner accepts what they see. */
export type RoleTask = Task & { role: RoleProposal };
/** The proposals that wait for the owner. */
export const roleTasks = (tasks: readonly Task[]): RoleTask[] => tasks.filter((t): t is RoleTask => t.role !== undefined && openDecision(t));

export interface Changes {
  before: RoleFile | undefined;
  /** A role without a file yet: all of it is new. */ isNew: boolean;
  /** The file is not the one the proposal was made on. */ stale: boolean;
  /** The choices as a launch takes them: a complement's over its role's. */ was: RoleHead; is: RoleHead;
  lines: ReturnType<typeof lineDiff>;
}

export function changesOf(p: RoleProposal, files: readonly RoleFile[]): Changes {
  const before = fileOf(files, p.target);
  const at = { before, isNew: !before && p.target.kind === 'role', stale: p.base !== (before?.fingerprint ?? null) };
  const next = p.target.kind === 'rules' ? null : parseRole(p.source);
  // A head that does not read is compared as text, with the rest of its file.
  if (!next || next.error || (before && parseRole(before.source).error)) return { ...at, was: {}, is: {}, lines: diff(before?.source ?? '', p.source) };
  const role = p.target.kind === 'complement' ? fileOf(files, { kind: 'role', role: p.target.role })?.head : undefined;
  const was: RoleHead = { ...role, ...before?.head }, is: RoleHead = { ...role, ...next.head };
  const lines = diff([...aside(before?.source ?? ''), before?.body ?? ''].join('\n'), [...aside(p.source), next.body].join('\n'));
  // Neither a choice nor a line: the layout of the file changes, shown whole rather than nothing.
  // formatRole writes the fields in one order: moved ones are no choice either.
  const same = lines.every(l => l.op === ' ') && formatRole(was, '') === formatRole(is, '');
  return { ...at, was, is, lines: same ? diff(before?.source ?? '', p.source) : lines };
}
const KNOWN = new Set(['label', 'quand', 'outils', 'raison', 'autonomie', 'modeles']);
/** The lines of a file's head that Ledge reads and leaves aside (October's fields): the words do not say them, so the text does. */
function aside(source: string): string[] {
  const [first, ...rest] = source.replace(/^\uFEFF/, '').split(/\r?\n/);
  const end = rest.findIndex(l => l.trim() === '---');
  return first?.trim() !== '---' || end < 0 ? [] : rest.slice(0, end).filter(l => l.trim() !== '' && !KNOWN.has(l.split(':')[0]!.trim()));
}
/** Nothing before is no empty line taken away. */
const diff = (a: string, b: string): Changes['lines'] => (a === '' ? b.split('\n').map(text => ({ op: '+' as const, text })) : lineDiff(a, b));

const RANK: Record<Autonomy, number> = { demander: 0, modifs: 1, auto: 2 };
/** The choices that change, in words: before then after, or what a new role chooses. `wider`: it will ask less than before. */
export function headWords({ was, is, isNew }: Changes, r: Messages['settings']['roles'], tool: (t: Tool) => string): { text: string; wider: boolean }[] {
  const c = r.proposal;
  const models = (h: RoleHead) => Object.entries(h.modeles ?? {}).map(([t, m]) => c.field(tool(t as Tool), m)).join(', ');
  const fields: [string, (h: RoleHead) => string | undefined, string][] = [
    [r.name, h => h.label, c.noName], [r.when, h => h.quand, c.noWhen], [r.tool, h => h.outils?.map(tool).join(', '), r.anyTool], [c.reason, h => h.raison, c.noReason],
    [r.autonomy, h => h.autonomie && r.autonomies[h.autonomie][0], r.autonomies.tool[0]], [r.model, models, r.byDefault]
  ];
  return fields.flatMap(([name, say, none]) => {
    const [a, b] = [say(was) || none, say(is) || none];
    if (a === b) return [];
    // Without an autonomy of the role's, the agent's own setting may ask less than « Ask » or « Edits » did.
    const wider = name === r.autonomy && (is.autonomie ? RANK[is.autonomie] > (was.autonomie ? RANK[was.autonomie] : 0) : was.autonomie !== 'auto');
    return [{ text: c.field(name, isNew ? b : `${a} → ${b}`), wider }];
  });
}

/** The lines shown: each change with two lines around it, null where unchanged ones are left out. */
export function shownLines(lines: Changes['lines']): (Changes['lines'][number] | null)[] {
  const near = lines.map((_, i) => lines.slice(Math.max(0, i - 2), i + 3).some(l => l.op !== ' '));
  return lines.flatMap((l, i) => (near[i] ? [l] : near[i - 1] || i === 0 ? [null] : []));
}
