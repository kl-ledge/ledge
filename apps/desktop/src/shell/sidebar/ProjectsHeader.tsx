import { useId, useRef, useState, type JSX, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react';
import { Icon, ICONS } from '@ledge/ui/ui/icons';
import { useI18n } from '../../i18n/lang';
import { SHELL_ICONS } from '../icons';
import { Menu, MenuCheck, MenuItem } from '../Menu';
import { BRANCH_ICON } from './branchIcon';
import type { SidebarPrefs } from './prefs';

const VIEW_ICON = ['M4 7h9', 'M17 7h3', 'M15 4.5v5', 'M4 17h3', 'M11 17h9', 'M9 14.5v5'];

/** H, B and D: what the list shows and how. They answer in the tree, from the header and from the box that takes the tree's place. */
export function viewKeys(e: ReactKeyboardEvent, toggle: (key: keyof SidebarPrefs) => void): void {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const pref = ({ h: 'hideDone', b: 'byBranch', d: 'dense' } as const)[e.key.toLowerCase()];
  if (!pref) return;
  e.preventDefault(); e.stopPropagation();
  toggle(pref);
}

/** The head of the Projects view (docs/mockups/sidebar-projets/index.html, A): its title with « Affichage », then « Nouvelle session ». */
export function ProjectsHeader(p: {
  prefs: SidebarPrefs; onToggle(key: keyof SidebarPrefs): void;
  /** How many projects have no live agent, which « Masquer ce qui est fini » keeps out of the list. */
  quietProjects: number;
  /** Without any project nor session there is nothing to show another way: no « Affichage ». */
  empty: boolean;
  onFoldAll(): void; onUnfoldAll(): void; onManage(): void; onLaunch(): void;
}): JSX.Element {
  const { t } = useI18n();
  const v = t.side.view;
  const noteId = useId();
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const button = useRef<HTMLElement>(null);
  const check = (key: keyof SidebarPrefs, label: string, letter: string, icon: readonly string[], note?: string) => (
    <MenuCheck checked={p.prefs[key]} aria-label={label} aria-describedby={note ? noteId : undefined} aria-keyshortcuts={letter} title={`${label} (${letter})`} onSelect={() => p.onToggle(key)}>
      <Icon d={icon} size={14} /><span>{label}{note && <small id={noteId}>{note}</small>}</span><i className="st-switch" aria-hidden="true" />
    </MenuCheck>
  );
  return (
    <>
      <div className="st-head" onKeyDown={e => viewKeys(e, p.onToggle)}>
        <span>{t.side.projects}</span>
        {!p.empty && (
          <Menu open={at !== null} at={at ?? { x: 0, y: 0 }} label={v.label} className="st-view" menuClassName="session-menu st-view-menu"
            onOpenChange={open => {
              const r = button.current?.getBoundingClientRect();
              setAt(open && r ? { x: r.left, y: r.bottom + 4 } : null);
            }}
            trigger={({ ref, ...trigger }) => (
              <button type="button" {...trigger} ref={el => { (ref as RefObject<HTMLButtonElement | null>).current = el; button.current = el; }}
                className="st-icon" aria-label={v.label} title={v.label}><Icon d={VIEW_ICON} size={14} /></button>
            )}>
            {check('hideDone', v.hideDone, 'H', ICONS.eye.d, v.hides(p.quietProjects))}
            {check('byBranch', v.byBranch, 'B', BRANCH_ICON)}
            {check('dense', v.dense, 'D', SHELL_ICONS.densityTight)}
            <hr />
            <MenuItem onSelect={p.onFoldAll}><span><Icon d={SHELL_ICONS.foldAll} size={14} />{v.foldAll}</span></MenuItem>
            <MenuItem onSelect={p.onUnfoldAll}><span><Icon d={[]} size={14} />{v.unfoldAll}</span></MenuItem>
            <hr />
            <MenuItem onSelect={p.onManage}><span><Icon d={ICONS.folder.d} size={14} />{v.manage}</span></MenuItem>
          </Menu>
        )}
      </div>
      <button type="button" className="st-new" aria-keyshortcuts="Control+N" onClick={p.onLaunch}>
        <Icon d={ICONS.plus.d} size={14} /><span>{t.side.newSession}</span><kbd aria-hidden="true">Ctrl N</kbd>
      </button>
    </>
  );
}
