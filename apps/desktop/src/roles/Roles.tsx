import { useContext, type JSX } from 'react';
import { Button } from '@ledge/ui/ui/Button';
import { useI18n } from '../i18n/lang';
import type { RoleSpot } from '../nav/state';
import { SettingsSearch } from '../settings/SearchContext';
import type { SettingsContext } from '../settings/SettingsPage';
import '../styles/roles.css';
import { RoleList } from './RoleList';
import { RolePage } from './RolePage';
import { targetKey } from './model';
import { roleTasks } from './proposal';
import { useRoles } from './useRoles';

/** « Nouveau rôle », beside the section's title: only where this machine's Ledge has roles. */
export function NewRole({ ctx }: { ctx: SettingsContext }): JSX.Element | null {
  const { t } = useI18n();
  const local = ctx.machines.find(m => m.id === 'local');
  if (!local?.ready || !local.daemon?.roles) return null;
  return <Button variant="primary" size="sm" onClick={() => ctx.dispatch({ type: 'settings', section: 'roles', role: 'new' })}>{t.settings.roles.new}</Button>;
}

/** Settings › Rôles (docs/mockups/roles/refonte.html, tab 2; roles spec §5.6): the list, or the role `at`. A search shows the list. */
export function Roles({ ctx, at }: { ctx: SettingsContext; at?: RoleSpot | undefined }): JSX.Element {
  const { t } = useI18n();
  const r = t.settings.roles;
  const roles = useRoles(ctx.client, ctx.machines);
  const searched = useContext(SettingsSearch) !== '';
  const local = ctx.machines.find(m => m.id === 'local');
  const { status } = roles;
  if (at !== undefined && !searched && status === 'ready') return <RolePage key={at === 'new' ? 'new' : targetKey(at)} ctx={ctx} roles={roles} at={at} />;
  return (
    <>
      {!searched && <p className="role-machine">{r.machine(local?.label ?? 'Local')}</p>}
      {status === 'loading' && <p className="set-hint" role="status">{r.loading}</p>}
      {status === 'failed' && <p className="set-error" role="alert">{r.failed}</p>}
      {status === 'outdated' && <p className="set-hint" role="status">{r.outdated}</p>}
      {status === 'ready' && <RoleList files={roles.files} proposals={roleTasks(ctx.tasks?.tasks ?? [])} deleted={roles.deleted} projects={ctx.projects?.projects ?? []} onOpen={role => ctx.dispatch({ type: 'settings', section: 'roles', role })} />}
    </>
  );
}
