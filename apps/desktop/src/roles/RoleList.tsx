import type { JSX, ReactNode } from 'react';
import type { Project, RoleFile, RoleTarget } from '@ledge/protocol';
import { Icon, ICONS } from '@ledge/ui/ui/icons';
import { useI18n } from '../i18n/lang';
import type { RoleSpot } from '../nav/state';
import { ProjectSwatch } from '../projects/ProjectSwatch';
import { Marked, useFound } from '../settings/SearchContext';
import { Card } from '../settings/controls';
import { fileOf, ownRole, roleName, targetKey } from './model';
import { changesOf, type RoleTask } from './proposal';
import { ToolLogo } from './RoleProps';

export const ROLE_ICON = ['M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z', 'M4 21c0-4 3.6-6 8-6s8 2 8 6'];
const TEXT_ICON = ['M6 3h9l3 3v15H6z', 'M9 9h6', 'M9 13h6'];

/** A line that opens a role, a project's rules or what a project adds. */
export function RoleRow({ label, hint, icon = ROLE_ICON, tag, bad, onOpen }: { label: string; hint: string; icon?: readonly string[]; tag?: ReactNode; bad?: boolean; onOpen(): void }): JSX.Element | null {
  if (!useFound(label, hint)) return null;
  return (
    <button type="button" className="role-row" onClick={onOpen}>
      <Icon d={icon} size={16} />
      <span className="set-copy"><span className="set-label"><Marked>{label}</Marked></span>{' '}{hint && <span className={bad ? 'set-error' : 'set-hint'}><Marked>{hint}</Marked></span>}</span>
      {tag}<Icon d={ICONS.chevronRight.d} size={14} />
    </button>
  );
}

/** Settings › Rôles: « Partout », a block per project, then what is to be read again and what was deleted. */
export function RoleList({ files, proposals, deleted, projects, onOpen }: { files: readonly RoleFile[]; proposals: readonly RoleTask[]; deleted: readonly RoleTarget[]; projects: readonly Project[]; onOpen(at: RoleSpot): void }): JSX.Element {
  const { t } = useI18n();
  const r = t.settings.roles;
  const row = (f: RoleFile, label: string, hint: string) => (
    <RoleRow key={targetKey(f.target)} label={label} hint={f.error ?? hint} bad={f.error !== undefined} onOpen={() => onOpen(f.target)}
      tag={!f.error && !!f.head.outils?.length && <span className="set-tag role-tools">{f.head.outils.map(x => <ToolLogo key={x} tool={x} />)}{f.head.outils.map(x => t.launch.tools[x][0]).join(', ')}</span>} />
  );
  const idOf = (f: RoleFile) => (f.target as { role: string }).role;
  const general = files.filter(f => f.target.kind === 'role' && !f.old);
  const old = files.filter(f => f.old);
  // A project taken out of Ledge keeps its files: its texts are still there to read.
  const ids = [...new Set([...projects.map(p => p.id), ...files.flatMap(f => ('project' in f.target ? [f.target.project] : []))])];
  const first = (body: string) => body.trim().split('\n')[0] ?? '';
  const c = r.proposal;
  const waiting = [...new Map(proposals.map(p => [targetKey(p.role.target), proposals.filter(x => targetKey(x.role.target) === targetKey(p.role.target))])).values()];
  const proposed = (all: readonly RoleTask[]) => {
    const { role, giverName } = all[0]!;
    const at = role.target, ch = changesOf(role, files);
    const project = 'project' in at ? projects.find(p => p.id === at.project)?.name ?? at.project : '';
    const name = at.kind === 'rules' ? r.rulesOf(project) : at.kind === 'complement' ? r.alsoIn(roleName(files, at.role, at.project), project) : ch.is.label ?? roleName(files, at.role);
    const lines = Math.max(ch.lines.filter(l => l.op === '+').length, ch.lines.filter(l => l.op === '-').length);
    return <RoleRow key={targetKey(at)} label={name} hint={all.length > 1 ? '' : ch.isNew ? c.hintNew(giverName) : lines ? c.hintLines(giverName, lines) : c.hintHead(giverName)} icon={at.kind === 'rules' ? TEXT_ICON : ROLE_ICON}
      tag={<span className="set-tag warn">{c.count(all.length)}</span>} onOpen={() => onOpen(at)} />;
  };
  return (
    <>
      {waiting.length > 0 && <Card title={c.toReview}>{waiting.map(proposed)}</Card>}
      <Card title={r.everywhere}>
        {general.map(f => row(f, f.head.label ?? idOf(f), f.head.quand ?? ''))}
        {general.length === 0 && <p className="set-hint role-none">{r.none}</p>}
      </Card>
      {ids.map(id => {
        const p = projects.find(x => x.id === id);
        const rules = fileOf(files, { kind: 'rules', project: id });
        const lines = rules?.body.split('\n').filter(l => l.trim()).length ?? 0;
        return (
          <Card key={id} title={p?.name ?? id} mark={<ProjectSwatch project={p ?? null} />}>
            <RoleRow label={r.rules} icon={TEXT_ICON} hint={rules?.error ?? (lines ? r.rulesCount(lines) : r.noRules)} bad={rules?.error !== undefined} onOpen={() => onOpen({ kind: 'rules', project: id })} />
            {files.filter(f => f.target.kind === 'complement' && f.target.project === id).map(f => (ownRole(f.head, f.target, files) ? row(f, f.head.label!, f.head.quand!) : row(f, r.also(roleName(files, idOf(f), id)), first(f.body))))}
          </Card>
        );
      })}
      {old.length > 0 && <Card title={r.old} hint={r.oldHint}>{old.map(f => row(f, f.head.label ?? idOf(f), first(f.body)))}</Card>}
      {deleted.length > 0 && (
        <Card title={r.deleted} hint={r.deletedHint}>
          {deleted.map(d => {
            const at = 'project' in d ? projects.find(p => p.id === d.project)?.name ?? d.project : '';
            return <RoleRow key={targetKey(d)} label={d.kind === 'rules' ? r.rulesOf(at) : d.role} hint={d.kind === 'complement' ? r.inProject(at) : ''} icon={d.kind === 'rules' ? TEXT_ICON : ROLE_ICON} onOpen={() => onOpen(d)} />;
          })}
        </Card>
      )}
    </>
  );
}
