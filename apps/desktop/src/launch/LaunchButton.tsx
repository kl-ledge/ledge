import { useState, type JSX } from 'react';
import { Button } from '@ledge/ui/ui/Button';
import { Icon, ICONS } from '@ledge/ui/ui/icons';
import { Kbd } from '@ledge/ui/ui/Kbd';
import { useI18n } from '../i18n/lang';
import { Menu, MenuItem } from '../shell/Menu';
import { MODEL_ICONS } from './ModelMenu';

/** Where a launched session opens: the active group, or a new one on the right. 'stay': nowhere, the Atelier in front shows it. */
export type LaunchWhere = 'active' | 'right' | 'stay';

/** « Lancer », named after where the session opens, and the arrow that changes it for this session (docs/mockups/roles/refonte.html, tab 3).
 *  `stay`: launched from the Atelier, staying there is offered too. `disabled` is said, not enforced: a click tells what is missing. */
export function LaunchButton(p: { stay: boolean; where: LaunchWhere; onWhere(where: LaunchWhere): void; busy: boolean; disabled: boolean }): JSX.Element {
  const { t } = useI18n();
  const m = t.launch.modal;
  const [open, setOpen] = useState(false);
  return (
    <span className="launch-modal-split">
      <Button variant="primary" type="submit" aria-disabled={p.disabled || p.busy}>
        <span>{p.busy ? t.launch.launching : p.where === 'right' ? m.launchRight : m.launch}</span>{' '}<Kbd accent>{m.launchKeys}</Kbd>
      </Button>
      <Menu open={open} onOpenChange={setOpen} label={m.whereToOpen} className="launch-modal-menu" menuClassName="launch-modal-pop launch-modal-where"
        trigger={tr => <Button variant="primary" {...tr} title={m.whereToOpen} aria-label={m.whereToOpen}><Icon d={MODEL_ICONS.down} size={14} /></Button>}>
        {([...(p.stay ? ['stay' as const] : []), 'active', 'right'] as const).map(w => (
          <MenuItem key={w} aria-current={w === p.where || undefined} onSelect={() => p.onWhere(w)}>
            {w === 'stay' ? m.launchStay : w === 'active' ? m.launchActive : m.launchRight}{w === p.where && <Icon d={ICONS.check.d} size={14} />}
          </MenuItem>
        ))}
      </Menu>
    </span>
  );
}
