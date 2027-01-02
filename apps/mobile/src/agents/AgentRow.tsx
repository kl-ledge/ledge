import type { CSSProperties, DOMAttributes, ReactNode } from 'react';
import type { PhoneSession, PhoneTask } from '@ledge/protocol';
import { copy } from '../copy';
import { ageLabel } from '../model/requests';
import { AgentAvatar } from '../ui/AgentAvatar';
import { Icon } from '../ui/icons';
import { AgentTitle } from '../ui/NameCut';
import { Others } from '../chat/Scripts';
import type { AgentView } from './standing';

/** « 3 min », « 2 h »; under a minute, « à l'instant ». */
const since = (iso: string, now: number): string => (now - Date.parse(iso) < 60_000 ? copy.home.now : ageLabel(iso, now));

/** « feat/panier » → « panier ». */
const shortBranch = (branch: string): string => branch.split('/').filter(Boolean).pop() ?? branch;

/** A decision whose session is no longer listed, in the same row as an agent who waits: who asked, since when, and the question. */
export function DecisionRow({ task, now, href, selected = false, stale = false }: { task: PhoneTask; now: number; href: string; selected?: boolean; stale?: boolean }) {
  return (
    <a href={href} aria-current={selected ? 'page' : undefined} data-standing="waiting" className={`agent-row ${stale ? 'opacity-60' : ''}`}>
      <AgentAvatar standing="waiting" tone="ask" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex items-baseline gap-2">
          <b className="min-w-0 truncate text-lead font-semibold">{task.giverName ?? copy.cards.decision}</b>
          <span className="sr-only">, {copy.home.state.waiting}, </span>
          <span className="ml-auto flex-none text-small whitespace-nowrap text-muted">{since(task.at, now)}</span>
        </span>
        <span className="line-clamp-3 text-body [overflow-wrap:anywhere] text-attention">{task.title}</span>
      </span>
    </a>
  );
}

/**
 * An agent in a list: its round, its name, since when, then what it waits for (three lines at most, in its colour) or its last
 * words (two lines) and what it does. The whole row is the link. `marks`: what follows the name.
 */
export function AgentRow({ session: s, view, now, href, selected = false, pressed = false, stale = false, note, marks, press }: {
  session: PhoneSession; view: AgentView; now: number; href: string;
  /** The one opened beside the list. */ selected?: boolean;
  /** Its actions are open. */ pressed?: boolean;
  /** The last known state, dimmed (offline). */ stale?: boolean;
  /** A passing state said instead of its words (« Fermeture… »). */ note?: string | undefined;
  marks?: ReactNode; press?: DOMAttributes<HTMLAnchorElement> & { style?: CSSProperties; 'data-reorder-row'?: string };
}) {
  const { standing, tone, text, doing, script } = view;
  const colour = standing === 'error' ? 'text-danger-fg' : tone === 'permission' ? 'text-primary' : tone === 'ask' ? 'text-attention' : 'text-muted';
  return (
    <a href={href} aria-current={selected ? 'page' : undefined} data-standing={standing} className={`agent-row ${stale ? 'opacity-60' : ''} ${pressed ? 'shadow-[inset_0_0_0_2px_var(--color-ring)]' : ''}`} {...press}>
      <AgentAvatar tool={s.tool} standing={standing} tone={tone} frozen={stale} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex items-baseline gap-2">
          <b className="min-w-0 truncate text-lead font-semibold"><AgentTitle session={s} /></b>
          {marks}
          {/* A row whose words already say its state does not say it twice. */}
          <span className="sr-only">, {!script && !text.startsWith(copy.home.state[standing]) && `${copy.home.state[standing]}, `}</span>
          {/* A script's own line says since when. */}
          {(!script || note) && <span className="ml-auto flex-none text-small whitespace-nowrap text-muted">{since(view.since, now)}</span>}
        </span>
        {note
          ? <span className="text-body text-attention">{note}</span>
          : <>
              {text && <span className={`text-body [overflow-wrap:anywhere] ${standing === 'waiting' ? 'line-clamp-3' : 'line-clamp-2'} ${colour}`}>{text}</span>}
              {doing && <span className="truncate text-small text-muted"><em className="font-semibold text-info not-italic">{doing.verb}</em>{doing.detail && <span className="ml-1.5"> {doing.detail}</span>}</span>}
              {script && <>
                <span className="text-small text-muted"><em className="font-semibold text-info not-italic">{copy.home.scripts.running}</em> · {since(view.since, now)}</span>
                <span className="flex min-w-0 gap-1.5 text-small text-muted"><span className="truncate">{script.label}</span><Others n={script.others} /></span>
              </>}
            </>}
        {/* In one project, what tells two agents apart. A seat's rig says where it works. */}
        {s.branch && !s.rig && <span className="flex min-w-0 items-center gap-1 text-small text-muted"><Icon name="branch" className="size-3.5 flex-none" /><span className="sr-only">{copy.detail.branch} </span><span className="truncate" title={s.branch}>{shortBranch(s.branch)}</span></span>}
      </span>
    </a>
  );
}
