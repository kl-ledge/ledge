import { useEffect, useLayoutEffect, useMemo, useRef, useState, type JSX, type ReactNode } from 'react';
import type { BackgroundCommand } from '@ledge/protocol';
import { Icon } from '@ledge/ui/ui/icons';
import { useI18n } from '../i18n/lang';
import { cls } from '../shell/cls';
import { SHELL_ICONS } from '../shell/icons';
import { CommandList } from './CommandsDock';
import { byUrgency, isUrgent, SubagentList, SubagentMark, type SubagentsDockProps } from './SubagentsDock';

/** Which list the line shows over the thread. */
export type WorkList = 'helpers' | 'commands';

export interface WorkLineProps extends Omit<SubagentsDockProps, 'hasPending' | 'detached' | 'activeHelperId'> {
  commands: readonly BackgroundCommand[];
  /** The page owns it: Escape closes the list before the chat. */
  open: WorkList | null;
  onOpen(next: WorkList | null): void;
}

const replyField = (line: HTMLElement | null): HTMLElement | null => line?.closest('.session-reply')?.querySelector<HTMLElement>('textarea') ?? null;

/** The list's tallest, its title included, and the least it keeps where a request card leaves no room. */
const LIST_MAX = 250, LIST_MIN = 90, LIST_GAP = 12;

/**
 * What runs under an agent in the Atelier's small chat (docs/mockups/petit-chat-travail, A): one line over the reply field that
 * counts its subagents and its background commands. A count opens its list over the thread, which keeps its place. A session's
 * tab has the room for the two trays (SubagentsDock, CommandsDock), whose rows these are.
 */
export function WorkLine({ helpers, commands, open, onOpen, onOpenHelper, ...rows }: WorkLineProps): JSX.Element {
  const { t } = useI18n();
  const td = t.session.subagentsDock, tc = t.session.commandsDock;
  const root = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(LIST_MAX);
  const sorted = useMemo(() => byUrgency(helpers), [helpers]);
  const approvals = sorted.filter(h => h.state === 'waiting_permission').length, urgent = sorted.filter(isUrgent).length;

  // The list goes up to the chat's header at most: the popup would cut the rest.
  useLayoutEffect(() => {
    const line = root.current, page = line?.closest('.session-page');
    if (!open || !line || !page) return;
    const measure = () => setRoom(Math.min(LIST_MAX, Math.max(LIST_MIN, line.getBoundingClientRect().top - page.getBoundingClientRect().top - LIST_GAP)));
    measure();
    // A request card that comes, or the chat resized, moves the line while its list is open.
    const seen = new ResizeObserver(measure);
    seen.observe(page);
    if (line.parentElement) seen.observe(line.parentElement);
    return () => seen.disconnect();
  }, [open]);
  // The focus was in the list that went: its count takes it, or the reply field when the count went too.
  const before = useRef(open);
  useLayoutEffect(() => {
    const was = before.current, page = root.current?.ownerDocument;
    before.current = open;
    if (was && !open && page?.activeElement === page?.body) (root.current?.querySelector<HTMLElement>(`[data-work="${was}"]`) ?? replyField(root.current))?.focus();
  }, [open]);
  useLayoutEffect(() => {
    const line = root.current, field = replyField(line);
    return () => { if (before.current && line?.contains(line.ownerDocument.activeElement)) field?.focus(); };
  }, []);
  useEffect(() => {
    const page = root.current?.ownerDocument;
    if (!open || !page) return;
    const down = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) onOpen(null); };
    page.addEventListener('pointerdown', down);
    return () => page.removeEventListener('pointerdown', down);
  }, [open, onOpen]);

  const chip = (list: WorkList, mark: ReactNode, label: string, tone?: string) => (
    <button type="button" className={cls('work-chip', tone)} data-work={list} aria-expanded={open === list} onClick={() => onOpen(open === list ? null : list)}>
      <span className="work-mark" aria-hidden="true">{mark}</span>
      <span className="work-label">{label}</span>
    </button>
  );
  return (
    <div ref={root} className="work-line" onBlur={e => { if (open && e.relatedTarget && !root.current?.contains(e.relatedTarget)) onOpen(null); }}>
      {sorted.length > 0 && chip('helpers', <SubagentMark state={sorted[0]!.state} offline={rows.offline} />,
        [td.count(sorted.length), approvals > 0 ? td.approvals(approvals) : urgent > 0 ? td.waiting(urgent) : null].filter(Boolean).join(', '),
        approvals > 0 ? 'is-approval' : urgent > 0 ? 'is-question' : undefined)}
      {commands.length > 0 && chip('commands', <Icon d={SHELL_ICONS.terminal} size={14} />, tc.count(commands.length), 'is-commands')}
      {open && (
        <div className={cls('work-list', open === 'commands' && 'cmd-dock')} role="region" aria-label={open === 'helpers' ? td.label : tc.label} style={{ maxHeight: room }}>
          <h3>{open === 'helpers' ? td.title : tc.label}</h3>
          {open === 'helpers' ? <SubagentList {...rows} helpers={sorted} activeHelperId={null} onOpenHelper={id => { onOpen(null); onOpenHelper(id); }} /> : <CommandList commands={commands} now={rows.now} />}
        </div>
      )}
    </div>
  );
}
