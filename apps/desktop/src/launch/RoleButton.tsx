import { useState, type JSX } from 'react';
import { Icon } from '@ledge/ui/ui/icons';
import { useI18n } from '../i18n/lang';
import { ProviderLogo } from '../ide/ProviderLogo';
import { SHELL_ICONS } from '../shell/icons';
import { cls } from '../shell/cls';
import { Menu, MenuItem } from '../shell/Menu';
import { providerOf } from '../workspace/sessionTab';
import { MODEL_ICONS } from './ModelMenu';
import type { OfferedRole } from './role';

/** « Nouvelle session »'s role (docs/mockups/roles/refonte.html, tab 3): none at first; its menu says when each one is used, with the
 *  agents it imposes. */
export function RoleButton({ roles, failed, onOpen, problem, role, onPick }: {
  /** Null until they are read. */ roles: readonly OfferedRole[] | null; failed: boolean; onOpen(): void;
  /** Why a role cannot be launched, null when it can. */ problem(role: OfferedRole): string | null; role: OfferedRole | null; onPick(role: OfferedRole | null): void;
}): JSX.Element {
  const { t } = useI18n();
  const m = t.launch.modal;
  const [open, setOpen] = useState(false);
  const item = (r: OfferedRole | null) => {
    const on = r?.id === role?.id, why = r && problem(r);
    return (
      <MenuItem key={r?.id ?? ''} aria-current={on || undefined} className={cls(on && 'on', why && 'off')} disabled={!!why} title={why ? r.problem?.why : undefined} onSelect={() => onPick(r)}>
        <span className="tx">{r ? <><span>{r.label}</span> <span className="mut">{why ?? r.head.quand}</span></> : <span>{m.noRole}</span>}</span>
        {r?.head.outils?.map(x => <span key={x} className="lg" title={t.launch.tools[x][0]} aria-hidden="true"><ProviderLogo provider={providerOf(x)} size={15} /></span>)}
      </MenuItem>
    );
  };
  return (
    <Menu open={open} onOpenChange={o => { setOpen(o); if (o) onOpen(); }} label={m.role} className="launch-modal-menu" menuClassName="launch-modal-pop launch-modal-rows" flip
      trigger={tr => (
        <button type="button" className="launch-modal-pill" {...tr} title={role?.head.quand} aria-label={m.labelled(m.role, role?.label ?? m.noRole)}>
          <Icon d={SHELL_ICONS.role} size={15} /><span className={cls('nm', !role && 'mut')}>{role?.label ?? m.role}</span>
          <Icon d={MODEL_ICONS.down} size={13} />
        </button>
      )}>
      {item(null)}
      {!!roles?.length && <hr role="separator" />}
      {roles?.map(item)}
      {!roles && <p className="launch-modal-why" role="status">{failed ? m.rolesFailed : t.settings.roles.loading}</p>}
    </Menu>
  );
}
