import { memo, useState, type JSX } from 'react';
import type { BackgroundCommand } from '@ledge/protocol';
import { Icon } from '@ledge/ui/ui/icons';
import { useI18n } from '../i18n/lang';
import { cls } from '../shell/cls';
import { SHELL_ICONS } from '../shell/icons';
import { clock, fmtDur } from './exchanges';

export interface CommandsDockProps {
  /** The commands the agent left running in the background, oldest first (commandsOf); non-empty when rendered. */
  commands: readonly BackgroundCommand[];
  /** The subagents' tray sits under it: both make one block, this one on top. */
  stacked: boolean;
  /** As the subagents' tray: it cannot dock onto the field (a request card above it, a queue, offline, read-only). */
  detached: boolean;
  now: number;
}

/** The commands, a row each: the tray's list, and the small chat's (WorkLine). */
export function CommandList({ commands, now }: Pick<CommandsDockProps, 'commands' | 'now'>): JSX.Element {
  const { t, lang } = useI18n();
  const tc = t.session.commandsDock;
  return (
    <ul className="sa-list">
      {commands.map(c => (
        <li key={c.id}>
          <div className="sa-row" data-dock-command={c.id} title={`${c.label} · ${tc.since(clock(c.since))}`}>
            <span className="sa-row-mark" aria-hidden="true"><Icon d={SHELL_ICONS.terminal} size={13} /></span>
            <span className="sa-row-act">{c.label}</span>
            <span className="sa-row-time mono">{fmtDur(Math.max(0, now - Date.parse(c.since)), lang)}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}

/**
 * The « Commandes » tray above the reply field (docs/mockups/ledge-shell-dock.md, approved 2026-12-31): the commands Claude Code
 * left running in the background, in the subagents tray's look. Ledge knows only their start and their end, so a row has no
 * spinner, only the time since it was launched; it leaves when its command ends. A row does nothing on a click: its tooltip
 * says the rest.
 */
export const CommandsDock = memo(function CommandsDock({ commands, stacked, detached, now }: CommandsDockProps): JSX.Element | null {
  const { t } = useI18n();
  const tc = t.session.commandsDock;
  const [folded, setFolded] = useState(false);
  if (commands.length === 0) return null;
  return (
    <div className={cls('sa-dock', 'cmd-dock', folded && 'folded', detached && 'detached', stacked && 'stacked')} role="region" aria-label={tc.label}>
      <button type="button" className="sa-head" aria-expanded={!folded} onClick={() => setFolded(f => !f)}>
        <span className="sa-ico" aria-hidden="true"><Icon d={SHELL_ICONS.terminal} size={14} /></span>
        <strong>{tc.title}</strong>
        <span className="sa-summary">
          <span className="sa-pill working">{tc.running(commands.length)}</span>
          {folded && <span className="sa-folded-names">· {commands.map(c => c.label).join(', ')}</span>}
        </span>
        <span className="sa-chev" aria-hidden="true"><Icon d={SHELL_ICONS.chevronDown} size={13} /></span>
      </button>
      {!folded && (
        <CommandList commands={commands} now={now} />
      )}
    </div>
  );
});
