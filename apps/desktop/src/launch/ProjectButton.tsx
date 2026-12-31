import { useState, type JSX } from 'react';
import type { Project } from '@ledge/protocol';
import { Icon, ICONS } from '@ledge/ui/ui/icons';
import { useI18n } from '../i18n/lang';
import { tilde } from '../openrig/roles/model';
import { ProjectSwatch } from '../projects/ProjectSwatch';
import { cls } from '../shell/cls';
import { Menu, MenuItem } from '../shell/Menu';
import type { ProjectRow } from './modalModel';
import { MODEL_ICONS } from './ModelMenu';

/** « Nouvelle session »'s project (docs/mockups/roles/refonte.html, tab 3): its colour, its name and the branch the session works on;
 *  its menu holds every project's folders, an offline machine's disabled, and « Nouveau projet ». */
export function ProjectButton(p: {
  rows: readonly ProjectRow[]; row: ProjectRow | undefined; branch: string | null; projects: readonly Pick<Project, 'id' | 'color'>[];
  onPick(row: ProjectRow): void; onNewProject(): void;
}): JSX.Element {
  const { t } = useI18n();
  const m = t.launch.modal;
  const [open, setOpen] = useState(false);
  const { row, branch } = p;
  const swatch = (id: string | undefined) => <ProjectSwatch project={p.projects.find(x => x.id === id) ?? null} />;
  const name = row?.projectName ?? m.noFolder;
  return (
    <Menu open={open} onOpenChange={setOpen} label={m.project} className="launch-modal-menu" menuClassName="launch-modal-pop launch-modal-rows" flip
      trigger={tr => (
        <button type="button" className="launch-modal-pill" {...tr} title={row ? `${tilde(row.path)} · ${row.machineLabel}` : undefined}
          aria-label={m.labelled(m.project, branch ? `${name} ⎇ ${branch}` : name)}>
          {swatch(row?.project)}<span className="nm">{name}</span>{branch && <> <span className="mut br">⎇ {branch}</span></>}
          <Icon d={MODEL_ICONS.down} size={13} />
        </button>
      )}>
      {p.rows.map(r => (
        <MenuItem key={r.key} disabled={!r.up} aria-current={r === row || undefined} className={cls(r === row && 'on')} onSelect={() => p.onPick(r)}>
          {swatch(r.project)}
          <span className="tx"><span>{r.projectName}</span> <span className="mut">{tilde(r.path)} · {r.machineLabel}{r === row && branch ? ` · ⎇ ${branch}` : ''}</span></span>
          {!r.up ? <small>{m.offline}</small> : r === row && <Icon d={ICONS.check.d} size={14} />}
        </MenuItem>
      ))}
      {p.rows.length > 0 && <hr role="separator" />}
      <MenuItem onSelect={p.onNewProject}><Icon d={ICONS.plus.d} size={14} />{t.launch.newProject}</MenuItem>
    </Menu>
  );
}
