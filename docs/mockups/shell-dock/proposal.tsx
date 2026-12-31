import { useState, type JSX } from 'react';
import type { BackgroundCommand, Session } from '@ledge/protocol';
import { Icon } from '@ledge/ui/ui/icons';
import { SHELL_ICONS } from '../../../apps/desktop/src/shell/icons';
import { fmtDur } from '../../../apps/desktop/src/session/exchanges';

/* The proposal build.mjs swaps into the real Desktop: a « Commandes » tray above the reply field, in the subagents dock's look
   (docs/mockups/ledge-subagents-dock.html), for the commands Claude Code left running in the background (Session.background). */

const q = new URLSearchParams(location.search);
const en = q.get('lang') === 'en';
export const W = en
  ? { label: 'Background commands', title: 'Commands', running: (n: number) => `${n} in the background`, since: (t: string) => `running since ${t}` }
  : { label: 'Commandes en arrière-plan', title: 'Commandes', running: (n: number) => `${n} en arrière-plan`, since: (t: string) => `lancée à ${t}` };

export const commandsOf = (s: Pick<Session, 'background'>): BackgroundCommand[] => s.background ?? [];

const css = `
.session-reply > .sa-dock.cmd-dock.stacked { margin-bottom: 0; border-radius: 12px 12px 0 0; }
.session-reply > .sa-dock.cmd-dock.stacked + .sa-dock { border-radius: 0; border-top: 1px solid var(--at-line, var(--border)); margin-top: 0; }
.ide-reply.session-reply > .sa-dock.cmd-dock.stacked { margin-bottom: 0; }
.ide-reply.session-reply > .sa-dock.cmd-dock.stacked + .sa-dock { margin-top: 0; }
.cmd-dock .sa-ico, .cmd-dock .sa-row-mark { color: var(--info); }
.cmd-dock .sa-row { cursor: default; }
.cmd-dock .sa-row:hover { background: transparent; }
`;
if (!document.getElementById('cmd-dock-css')) {
  const el = document.createElement('style'); el.id = 'cmd-dock-css'; el.textContent = css; document.head.appendChild(el);
}

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString(en ? 'en-GB' : 'fr-FR', { hour: '2-digit', minute: '2-digit' });

/** The tray: a head (« Commandes · n en arrière-plan », folds like the subagents'), one row per command, newest last. */
export function CommandsDock({ session, stacked, detached, now }: { session: Session; stacked: boolean; detached: boolean; now: number }): JSX.Element | null {
  const [folded, setFolded] = useState(q.get('folded') === '1');
  const commands = commandsOf(session);
  if (commands.length === 0) return null;
  return (
    <div className={['sa-dock', 'cmd-dock', folded && 'folded', detached && 'detached', stacked && 'stacked'].filter(Boolean).join(' ')} role="region" aria-label={W.label}>
      <button type="button" className="sa-head" aria-expanded={!folded} onClick={() => setFolded(f => !f)}>
        <span className="sa-ico" aria-hidden="true"><Icon d={SHELL_ICONS.terminal} size={14} /></span>
        <strong>{W.title}</strong>
        <span className="sa-summary">
          <span className="sa-pill working">{W.running(commands.length)}</span>
          {folded && <span className="sa-folded-names">· {commands.map(c => c.label).join(', ')}</span>}
        </span>
        <span className="sa-chev" aria-hidden="true"><Icon d={SHELL_ICONS.chevronDown} size={13} /></span>
      </button>
      {!folded && (
        <ul className="sa-list">
          {commands.map(c => (
            <li key={c.id}>
              <div className="sa-row" title={`${c.label} · ${W.since(hhmm(c.since))}`}>
                <span className="sa-row-mark" aria-hidden="true"><Icon d={SHELL_ICONS.terminal} size={13} /></span>
                <span className="sa-row-act" style={{ color: 'var(--at-ink, var(--foreground))' }}>{c.label}</span>
                <span className="sa-row-time mono">{fmtDur(Math.max(0, now - Date.parse(c.since)), en ? 'en' : 'fr')}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
