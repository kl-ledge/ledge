import { memo, useEffect, useRef, useState, type Dispatch, type SetStateAction, type JSX, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent, type ReactNode, type DragEvent } from 'react';
import { contextShare, liveHelpers, SESSION_LABEL_MAX, type Helper, type Projects, type Session } from '@ledge/protocol';
import { Icon, ICONS } from '@ledge/ui/ui/icons';
import { splitId } from '@ledge/fleet';
import type { Filing } from '../../atelier/filing';
import { useI18n } from '../../i18n/lang';
import { spanOf } from '../../list/time';
import { taskOf } from '../../nav/agents';
import { ProjectSwatch } from '../../projects/ProjectSwatch';
import { RigTag } from '../../openrig/RigTag';
import { cls } from '../cls';
import { ROUTINE_ICONS } from '../../routines/icons';
import { SHELL_ICONS } from '../icons';
import { ProviderLogo } from '../../ide/ProviderLogo';
import { providerOf } from '../../workspace/sessionTab';
import { kidsAtWork, newestCommand, restingWithWork } from '../../session/background';
import { AutoMark } from '../SessionBot';
import { useReorder, type OrderWriter } from './useReorder';
import type { MenuTarget } from '../../manage/useContextMenu';
import { isMenuKey, menuPoint } from './menuPoint';
import { BRANCH_ICON } from './branchIcon';
import { branchOf, treeItems, type ProjectGroup } from './model';
import type { SidebarPrefs } from './prefs';
import { viewKeys } from './ProjectsHeader';
import { RequestsPill } from './RequestsPill';
import type { RemoteProjectActions } from '../../fleet/useRemoteProjectActions';
import { asksUser, NO_ASKERS, type Askers } from '../../tasks/requests';
import { SessionName } from '@ledge/ui/ui/SessionName';

/** A branch in words: its name, and that it is a linked worktree's. */
const branchTip = (t: ReturnType<typeof useI18n>['t'], branch: string, worktree: boolean): string => (worktree ? `${t.side.branchTag(branch)} · ${t.side.wt}` : t.side.branchTag(branch));

/** The machine a session runs on, when it is not this one (issue #160, mockup ledge-same-repo-machines, card 1): its name from
 *  Settings › Machines, a filled dot while it is connected and a hollow one once it dropped. Sessions on this machine have none. */
export function MachineTag({ session }: { session: Session }): JSX.Element | null {
  const { t } = useI18n();
  const machine = splitId(session.id)?.machine ?? session.machineId ?? 'local';
  if (machine === 'local') return null;
  const name = session.machineName ?? machine;
  const tip = session.offline ? t.side.machineTag.off(name) : `${t.side.machineTag.tip(name)} · ${session.workdir ?? session.cwd}`;
  return <span className={cls('st-mtag', session.offline && 'off')} title={tip}><i />{name}</span>;
}

/** The machine a project lives on, when it is another machine's (#160 follow-up, docs/mockups/ledge-remote-projects.html, card 1):
 *  the same mark, after its name. This PC's projects have none. */
export function ProjectMachineTag({ label }: { label: string }): JSX.Element {
  const { t } = useI18n();
  return <span className="st-mtag" title={t.side.machineTag.project(label)}><i />{label}</span>;
}

/** Under another machine's project on the same repository as one of this PC's (card 3): « Réunir dans … » or « Garder les deux ». */
function SameRepoOffer({ remote, id, target, name, origin, ready }: { remote: RemoteProjectActions; id: string; target: string; name: string; origin?: string | undefined; ready: boolean }): JSX.Element {
  const { t } = useI18n();
  const r = t.side.remote;
  return (
    <div className="st-offer" role="group" aria-label={r.sameRepo(name)}>
      <p>{r.sameRepo(name)}</p>
      {origin && <small>{origin}</small>}
      <div className="st-offer-acts">
        <button type="button" className="st-offer-go" disabled={!ready} aria-disabled={!ready || undefined} onClick={() => remote.bringIn(id, target)}>{r.merge(name)}</button>
        <button type="button" className="st-offer-no" disabled={!ready} aria-disabled={!ready || undefined} onClick={() => remote.keepBoth(id, target)}>{r.keepBoth}</button>
      </div>
    </div>
  );
}

/** A row the keyboard walks: Left folds it (or goes to its parent), Right unfolds it. `session` is set only for a principal. */
interface Nav { toggle?: () => void; open?: boolean; parent?: string; session?: Session; target?: MenuTarget }

/** A session's nickname as a field, in place (docs/mockups/ledge-sidebar-names.html, card 2, v2): its name stays shown in brackets,
 *  the nickname selected at first (empty, « Surnom de Otto » greyed, when it has none). Enter or a click elsewhere keeps it, an emptied
 *  field removes it, Escape leaves it as it was. Nothing is refused, a nickname being only shown; the keys stay in the field (the
 *  tree's own E, Delete, H… would act on the row). */
export function RenameField({ session, outdated, onDone }: { session: Session; outdated: string | null; onDone(label: string | null): void }): JSX.Element {
  const { t } = useI18n();
  const r = t.side.rename;
  const [value, setValue] = useState(session.label ?? '');
  const touched = useRef(false);
  const field = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => { field.current?.focus(); field.current?.select(); }, []);
  // Given elsewhere meanwhile (another window, the phone): the field follows as long as nothing was typed in it.
  useEffect(() => { if (!touched.current) setValue(session.label ?? ''); }, [session.label]);
  const finish = (label: string | null) => { if (done.current) return; done.current = true; onDone(label); };
  const keep = () => {
    const label = value.trim().slice(0, SESSION_LABEL_MAX);
    finish(outdated || label === (session.label ?? '') ? null : label);
  };
  return (
    <div className="st-main st-renaming">
      <strong><input ref={field} className={cls('st-rename', outdated && 'bad')} value={value} maxLength={SESSION_LABEL_MAX} spellCheck={false} autoComplete="off"
        placeholder={r.placeholder(session.name)} aria-label={r.placeholder(session.name)} aria-invalid={outdated ? true : undefined} aria-describedby={`rename-${session.id}`}
        onChange={e => { touched.current = true; setValue(e.target.value); }}
        onBlur={keep}
        onContextMenu={e => e.stopPropagation()}
        onKeyDown={e => {
          e.stopPropagation();
          if (e.key === 'Enter') { e.preventDefault(); if (!outdated) keep(); }
          else if (e.key === 'Escape') { e.preventDefault(); finish(null); }
        }} /><span className="sn-name">({session.name})</span></strong>
      {outdated ? <span id={`rename-${session.id}`} className="st-rename-err" role="alert">{outdated}</span>
        : <span id={`rename-${session.id}`} className="st-rename-hint"><kbd>↵</kbd> {r.keep} · <kbd>{r.escKey}</kbd> {r.cancel}</span>}
    </div>
  );
}

/** A project's fold key (« Sans projet »: `p:none`); a branch's is `p:<id>:<branch>`. */
export const projectKey = (id: string | null): string => `p:${id ?? 'none'}`;

const branchKey = (pkey: string, branch: string | null): string => `${pkey}:${branch}`;

function helperNeeds(s: Session, h: Helper): boolean {
  if (s.offline) return false;
  if (s.pending?.helperId === h.id) return true;
  return h.state === 'waiting_permission' || h.state === 'waiting_input' || h.state === 'error';
}

function placeOf(groups: readonly ProjectGroup[], id: string): { session: Session; pkey: string; bkey: string } | null {
  for (const g of groups) {
    const session = g.sessions.find(s => s.id === id);
    if (session) return { session, pkey: projectKey(g.id), bkey: branchKey(projectKey(g.id), branchOf(session)) };
  }
  return null;
}

/** The session itself waits for the person: an authorisation, an answer, or an error to look at. */
const waits = (s: Session): boolean => !s.offline && (s.state === 'waiting_permission' || s.state === 'waiting_input' || s.state === 'error');
/** A request is on this session's row (`asked`: one it put to the user), its own or a sub-agent's: what « ↓ 2 demandes » counts. */
const asks = (s: Session, asked: boolean): boolean => asked || waits(s) || liveHelpers(s).some(h => helperNeeds(s, h));

const flip = (set: ReadonlySet<string>, put: (n: Set<string>) => void, k: string) => {
  const n = new Set(set);
  if (n.has(k)) n.delete(k); else n.add(k);
  put(n);
};

/** « 12 min » / « 1 h » / « 3 d », or the list's « just now ». Same units as the List. */
function shortWhen(iso: string, units: { min: string; h: string; d: string }, nowLabel: string): string {
  const span = spanOf(Date.now() - (Date.parse(iso) || 0));
  return span === 'now' ? nowLabel : `${span.n} ${units[span.unit]}`;
}

/** A session that ended: with the eye pressed, it hides behind « N terminées » until that row is opened. */
const isEnded = (s: Session): boolean => s.state === 'exited';

/** What a row does, the same object for the tree's whole life: it reads the tree's latest props and reorder state when called,
 *  so a row whose session did not change keeps equal props and is not drawn again (#126). */
interface RowApi {
  open(e: MouseEvent<HTMLElement>, s: Session, helper?: Helper): void;
  menu(id: string, e: MouseEvent<HTMLElement>): void;
  flipKids(id: string): void;
  renamed(label: string | null, treeKey: string): void;
  clock(s: Session): void;
  terminal(s: Session): void;
  archive(id: string): void;
  dragStart(e: DragEvent<HTMLElement>, id: string): void;
  dragEnd(): void;
  dragOver(e: DragEvent<HTMLElement>, id: string): void;
  drop(e: DragEvent<HTMLElement>, id: string): void;
}

/** An agent's row (a principal, or one of its subagents with `helper`). Memo: a daemon push redraws only the rows whose session,
 *  place or state in the tree changed, where it redrew all of them (#126). `when` is its « 12 min », worked out by the tree
 *  on each of its renders, so the row is drawn again the moment its own label changes, as when the tree drew every row. */
const AgentRow = memo(function AgentRow({ s, helper, level, treeKey, selected, picked, editing, open, tabIndex, canDrag, lifted, mark, branch, near, clockTip, when, asked, api }: {
  s: Session; helper: Helper | undefined; level: number; treeKey: string; selected: boolean; picked: boolean;
  editing: { session: Session; outdated: string | null } | null; open: boolean; tabIndex: number; canDrag: boolean; lifted: boolean;
  mark: 'before' | 'after' | null;
  /** Its branch, when it is written after its name: no heading says it, and it is not the repository's usual one. */
  branch: string | null; near: number | undefined; clockTip: string | undefined; when: string;
  /** It put a request to the user, answered in its chat. */
  asked: boolean; api: RowApi;
}): JSX.Element {
  const { t } = useI18n();
  const subs = helper ? [] : liveHelpers(s);
  const name = helper ? helper.kind : s.name;
  const task = helper ? helper.task : taskOf(s);
  const own = !helper && waits(s);
  const waiting = helper ? helperNeeds(s, helper) : own || asked;
  // Issue #1: an available session with work in the background (its ring, its tip), the subagents at work, its newest command.
  const bg = helper ? undefined : restingWithWork(s);
  const atWork = helper ? 0 : kidsAtWork(s);
  const cmd = helper || s.offline || isEnded(s) ? undefined : newestCommand(s.background ?? []);
  const bgTip = !bg ? undefined : bg.subagents > 0 ? t.side.bgTip.kids(bg.subagents) : bg.commands.length ? t.side.bgTip.command(bg.commands.at(-1)!.label) : undefined;
  const timeClass = s.offline ? undefined : helper
    ? (helper.state === 'waiting_permission' ? 't-approval' : helper.state === 'waiting_input' ? 't-question' : helper.state === 'error' ? 't-error' : undefined)
    : (s.state === 'waiting_permission' ? 't-approval' : s.state === 'waiting_input' ? 't-question' : s.state === 'error' ? 't-error' : asked ? 't-question' : undefined);
  const clock = clockTip ? { tip: clockTip, onClick: () => api.clock(s) } : null;
  const working = !s.offline && !waiting && (helper ?? s).state === 'working';
  const tip = [branch && branchTip(t, branch, !!s.worktree), bgTip].filter(Boolean).join(' · ') || undefined;
  return (
      <div role="treeitem" aria-level={level} aria-expanded={subs.length > 0 ? open : undefined}
        aria-selected={selected} aria-current={selected ? 'true' : undefined} data-waits={!helper && asks(s, asked) ? 1 : undefined}
        className={cls('st-row st-agent', (selected || !!editing) && 'sel', !helper && picked && 'picked', !helper && isEnded(s) && 'done', s.offline && 'off', !!helper && 'helper',
          !helper && canDrag && 'st-grab', lifted && 'st-lifted', mark && `st-mark-${mark}`)}
        {...(!helper && canDrag && !editing ? {
          draggable: true,
          onDragStart: (e: DragEvent<HTMLElement>) => api.dragStart(e, s.id),
          onDragEnd: () => api.dragEnd(),
          onDragOver: (e: DragEvent<HTMLElement>) => api.dragOver(e, s.id),
          onDrop: (e: DragEvent<HTMLElement>) => api.drop(e, s.id)
        } : {})}
        onContextMenu={helper ? undefined : e => api.menu(s.id, e)}>
        {!helper && <span className="st-bot"><ProviderLogo provider={providerOf(s.tool)} size={14} />{bg && <span className="st-bg-ring" aria-hidden="true" />}</span>}
        {/* No « Name, » label: boot() and the title bar find the atelier seat with /^Name,/. */}
        {editing ? <RenameField session={s} outdated={editing.outdated} onDone={label => api.renamed(label, treeKey)} /> :
        <button type="button" className="st-main" data-tree-key={treeKey} tabIndex={tabIndex} title={tip} onClick={e => api.open(e, s, helper)}>
          <span className="st-line">
            <span className="st-names"><strong className="st-aname">{helper ? name : <SessionName session={s} />}</strong>{branch && <span className="st-on">{branch}</span>}</span>
            {!helper && <><RoutineClock of={clock} /><AutoMark session={s} /><RigTag session={s} /><MachineTag session={s} />{near !== undefined && <CtxSignal session={s} near={near} />}</>}
          </span>
          {task && <span className="st-topic">{task}</span>}
          {cmd && <span className="st-bgcmd"><Icon d={SHELL_ICONS.terminal} size={11} /><span>{cmd.label} · {t.side.background}{cmd.others > 0 ? ` +${cmd.others}` : ''}</span></span>}
        </button>}
        <span className="st-end">
          {subs.length > 0 && (
            <button type="button" tabIndex={-1} className={cls('st-kids', atWork > 0 && 'on')} aria-label={open ? t.side.foldKids(name) : t.side.unfoldKids(name)}
              title={atWork > 0 ? t.side.kidsWorking(subs.length, atWork) : t.side.kids(subs.length)} onClick={e => { e.currentTarget.blur(); api.flipKids(s.id); }}>
              {subs.length}<Turn open={open} size={9} />
            </button>
          )}
          <span className={cls('st-time', waiting && timeClass)}>{waiting && !helper ? <span className={own ? 'at-tag' : 'st-asks'}>{!own ? t.decision.waits : t.side.waitTag[s.state === 'waiting_permission' ? 'approval' : s.state === 'waiting_input' ? 'question' : 'error']}</span>
            : working ? <i className="st-ring" role="img" aria-label={t.side.tallyWork} title={t.side.tallyWork} /> : s.offline ? t.side.offline : when}</span>
        </span>
        <span className="st-acts">
          <button type="button" tabIndex={-1} aria-label={t.side.terminalOne(name)} title="Terminal · T" onClick={() => api.terminal(s)}><Icon d={SHELL_ICONS.terminal} size={13} /></button>
          {!helper && <button type="button" tabIndex={-1} aria-label={t.side.archiveOne(s.name)} title={`${t.manage.menu.archive} · E`} onClick={() => api.archive(s.id)}><Icon d={SHELL_ICONS.archive} size={13} /></button>}
          {!helper && <button type="button" tabIndex={-1} aria-label={t.side.manageOne(s.name)} aria-haspopup="menu" title={t.manage.menu.more} onClick={e => api.menu(s.id, e)}><Icon d={[]} fill={SHELL_ICONS.dots} size={13} /></button>}
        </span>
      </div>
  );
});

const CTX_GAUGE = ['M12 14l4-4', 'M3.3 19a10 10 0 1 1 17.4 0'];
/** A session past « Contexte max »: « 88 % », amber, its context in the title. Nothing below it. */
function CtxSignal({ session, near }: { session: Session; near: number }) {
  const { t } = useI18n();
  // #40 D10 (design-ux, 11/27 18:24Z, track a): a failed handover turns the ◔ red, without a label, so the session's name stays
  // whole; its reason on hover, the full text in the session page's strip.
  if (session.handover?.state === 'failed') return <span className="st-ctx failed" title={session.handover.reason ?? t.handover.state.failed} aria-label={t.handover.state.failed}><Icon d={CTX_GAUGE} size={11} /></span>;
  const share = contextShare(session.context);
  if (share === undefined || share < near) return null;
  const pct = Math.round(share * 100);
  return <span className="st-ctx" title={t.handover.gauge(pct)}>{pct} %</span>;
}

/** A routine's clock after a session's name (card 12): a click shows the Routines view and the routine's page, without opening
 *  the session (the row's own click). Inside the row's button, so it answers the mouse; the keyboard reaches routines in their view. */
export function RoutineClock({ of }: { of: { tip: string; onClick(): void } | null | undefined }): JSX.Element | null {
  if (!of) return null;
  return (
    <span className="rtn-clock" title={of.tip} aria-label={of.tip} role="img" data-routine-clock
      onClick={e => { e.stopPropagation(); e.preventDefault(); of.onClick(); }}><Icon d={ROUTINE_ICONS.clock} size={12} /></span>
  );
}

/** The chevron of a row that folds, turned while it is open: a sign, the row's own button does it. */
function Turn({ open, size }: { open: boolean; size: number }): JSX.Element {
  return <span className={cls('st-turn', open && 'open')} aria-hidden="true"><Icon d={ICONS.chevronRight.d} size={size} /></span>;
}

/**
 * The sidebar's projects (docs/superpowers/specs/2026-12-31-sidebar-projects-design.md): a project folds, its sessions in the person's
 * order, those that share a branch under its heading when the tree is grouped, then « N terminées » while « Masquer ce qui est fini »
 * is on. `children` follow in the same scrolled list.
 */
export function Tree(p: {
  groups: ProjectGroup[];
  /** « Contexte max »: past it a row says its context, compactly (docs/mockups/ledge-harness-usage.html, « ◔ 88 % »). */
  near?: number;
  /** The sessions that put a request to the user, answered in their chat. */
  askers?: Askers;
  /** What is folded (projects and branches, by `projectKey`): held by the sidebar, so its menus fold too. */
  closed: ReadonlySet<string>;
  onClosed: Dispatch<SetStateAction<Set<string>>>;
  sessions: readonly Session[];
  projects: Projects | null;
  /** Projects of other machines (#160 follow-up, option A): their mark, and « Réunir » under one on a repository this PC has. */
  remote?: RemoteProjectActions | undefined;
  /** The local daemon is connected: « Réunir » and « Garder les deux » write to it, off without it. */
  remoteReady?: boolean;
  /** A project just taken over from another machine: its row ringed a moment. */
  fresh?: string | null;
  current: string | null;
  filter: string;
  hideDone: boolean;
  /** Some session is in the projects' tree, shown or not: without any, its box says so. */
  anySession: boolean;
  dense: boolean;
  /** A branch several sessions of a project share gets a heading; false: each session has its own after its name. */
  byBranch: boolean;
  filing: Filing;
  revealCurrent: number;
  onOpen(id: string, helper?: string): void;
  onLaunch(project?: string): void;
  /** The sessions picked with Ctrl/⌘ + click, to write to them together; a plain click still opens. No `onPick`, no picking. */
  picked: ReadonlySet<string>;
  onPick?(id: string): void;
  /** The IDE: Ctrl/⌘ + click opens the session in a group on the right; picking moves to Shift + click. */
  onOpenRight?(id: string): void;
  /** A row's menu (right click, its « … », the menu key): what it is on, where, and the control the focus goes back to. */
  onMenu(target: MenuTarget, at: { x: number; y: number }, opener: HTMLElement | null): void;
  onArchive(ids: string[]): void;
  onDelete(ids: string[]): void;
  /** F2 on a principal's row: its nickname becomes a field in place, as the menu's « Renommer F2 » (a finished or offline session is refused there). */
  onRename(s: Session): void;
  /** The session whose nickname is a field now (docs/mockups/ledge-sidebar-names.html, card 2), and why it cannot be given one when
   *  its machine's Ledge is too old; `onRenamed` gets the new nickname (empty: none), or null for « leave it as it was ». */
  renaming?: { session: Session; outdated: string | null } | null;
  /** True when the focus went back where the rename was asked; false: the row takes it. */
  onRenamed?(label: string | null): boolean;
  onTerminal(s: Session): void;
  /** « Affichage »'s settings, by H, B and D. */
  onToggle(key: keyof SidebarPrefs): void;
  /** The small clock on a session a routine wakes (routines mockup, card 12): its tooltip and its click; null for none. */
  clock?(s: Session): { tip: string; onClick(): void } | null;
  /** Issue #16: putting projects and sessions in order (drag, Alt+↑ / Alt+↓ / Alt+Début, the menus). None: nothing moves. */
  reorder?: { write?: OrderWriter; all(project: string | null): readonly Session[]; notify(text: string): void };
  children?: ReactNode;
}): JSX.Element {
  const { t } = useI18n();
  // What the tree shows of a project: every session, or while the finished ones are hidden, the others and those it opened.
  const shownIn = (s: Session, project: string | null) => !p.hideDone || !isEnded(s) || s.id === p.current || kept.has(s.id) || shown.has(projectKey(project));
  const ro = useReorder({ groups: p.groups, byBranch: p.byBranch, projects: p.projects, all: project => p.reorder?.all(project) ?? [], ...(p.reorder?.write ? { write: p.reorder.write } : {}), notify: text => p.reorder?.notify(text), active: !!p.reorder, shown: shownIn });
  const canDrag = !!p.reorder?.write;
  /** After a move by the keyboard, the row keeps the focus once the daemon's broadcast redraws the tree. */
  const keepFocus = (key: string) => requestAnimationFrame(() => requestAnimationFrame(() => {
    [...(treeRef.current?.querySelectorAll<HTMLElement>('[data-tree-key]') ?? [])].find(x => x.dataset.treeKey === key)?.focus();
  }));
  /** Before or after `el`'s middle: where a drop by the pointer lands. */
  const half = (e: DragEvent<HTMLElement>) => { const r = e.currentTarget.getBoundingClientRect(); return e.clientY > r.top + r.height / 2; };
  const { closed, onClosed: setClosed } = p;
  const [shown, setShown] = useState<Set<string>>(() => new Set());
  /** The finished sessions opened since the last H: their rows stay once another one is open, so the list does not jump. */
  const [kept, setKept] = useState<ReadonlySet<string>>(() => new Set());
  const [kids, setKids] = useState<Set<string>>(() => new Set());
  const treeRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const nav = useRef(new Map<string, Nav>());
  const latest = useRef(p);
  latest.current = p;
  nav.current = new Map();
  // The rows' actions read the tree as it is when they run (its props, the reorder's mark), through `live`: one object for the
  // tree's whole life, so it never makes a row draw again.
  const live = useRef({ p, ro, kids, menuOn: (_t: MenuTarget, _e: MouseEvent<HTMLElement>) => {}, keepFocus, half });
  const api = useRef<RowApi>({
    open: (e, s, helper) => {
      const q = live.current.p, mod = e.ctrlKey || e.metaKey;
      if (!helper && q.onOpenRight && mod) q.onOpenRight(s.id);
      else if (!helper && q.onPick && (q.onOpenRight ? e.shiftKey : mod)) q.onPick(s.id);
      else if (helper) q.onOpen(s.id, helper.id); else q.onOpen(s.id);
    },
    menu: (id, e) => live.current.menuOn({ kind: 'session', id }, e),
    flipKids: id => flip(live.current.kids, setKids, id),
    renamed: (label, treeKey) => { if (!live.current.p.onRenamed?.(label)) live.current.keepFocus(treeKey); },
    clock: s => live.current.p.clock?.(s)?.onClick(),
    terminal: s => live.current.p.onTerminal(s),
    archive: id => live.current.p.onArchive([id]),
    dragStart: (e, id) => { e.dataTransfer.setData('text/plain', id); e.dataTransfer.effectAllowed = 'move'; live.current.ro.setDragged({ kind: 'session', id }); },
    dragEnd: () => { const r = live.current.ro; r.setDragged(null); r.setMark(null); r.setFileOver(null); },
    dragOver: (e, id) => {
      const r = live.current.ro;
      if (!r.accepts('session', id)) { if (r.mark) r.setMark(null); return; }
      e.preventDefault(); e.dataTransfer.dropEffect = 'move';
      const mark = r.markBy(id, live.current.half(e));
      if (r.mark?.id !== mark.id || r.mark.after !== mark.after) r.setMark(mark);
    },
    drop: (e, id) => { const r = live.current.ro; if (!r.accepts('session', id) || !r.mark) return; e.preventDefault(); r.drop(r.mark); }
  }).current;

  const reveal = (key: string) => {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const el = [...document.querySelectorAll<HTMLElement>('.st [data-tree-key]')].find(x => x.dataset.treeKey === key);
      el?.scrollIntoView?.({ block: 'nearest' });
    }));
  };
  const openTo = (id: string, kidsToo: boolean) => {
    if (!latest.current.sessions.some(s => s.id === id)) return;
    const found = placeOf(latest.current.groups, id);
    if (!found) return;
    setClosed(c => { const n = new Set(c); n.delete(found.pkey); n.delete(found.bkey); return n; });
    if (isEnded(found.session)) setKept(k => new Set(k).add(id));
    if (kidsToo && liveHelpers(found.session).length > 0) {
      const s = found.session;
      setKids(k => {
        const n = new Set(k);
        if (liveHelpers(s).some(h => helperNeeds(s, h))) n.delete(s.id); else n.add(s.id);
        return n;
      });
    }
    reveal(id);
  };
  useEffect(() => { if (p.current) openTo(p.current, false); }, [p.current]);
  useEffect(() => { if (p.revealCurrent && p.current) openTo(p.current, true); }, [p.revealCurrent]);
  // A rename asked from the session page or the atelier: its row is unfolded into view, so the field has a place to open.
  useEffect(() => { if (p.renaming) openTo(p.renaming.session.id, false); }, [p.renaming?.session.id]);
  // H hides every ended session again, the ones « N finished » showed included, but not the open one.
  useEffect(() => {
    if (!p.hideDone) return;
    setShown(new Set());
    setKept(new Set());
    if (p.current) openTo(p.current, false);
  }, [p.hideDone]);

  // The tree's only tab stop: the open session, the folded heading that holds it, or the first project when none is open.
  const askers = p.askers ?? NO_ASKERS;
  const place = p.current ? placeOf(p.groups, p.current) : null;
  const itemsOf = (g: ProjectGroup) => treeItems(g.sessions.filter(s => shownIn(s, g.id)), p.byBranch && g.id !== null);
  const tabKey = !place ? (p.groups[0] ? projectKey(p.groups[0].id) : '')
    : closed.has(place.pkey) ? place.pkey
    : closed.has(place.bkey) && p.groups.some(g => projectKey(g.id) === place.pkey && itemsOf(g).some(i => i.branch !== null && i.sessions.some(s => s.id === p.current))) ? place.bkey
    : p.current!;
  const tabOf = (key: string) => key === tabKey ? 0 : -1;

  const menuOn = (target: MenuTarget, e: MouseEvent<HTMLElement>) => {
    e.preventDefault();
    const el = e.currentTarget;
    p.onMenu(target, menuPoint(e, el), el.querySelector<HTMLElement>('[data-tree-key]') ?? el);
  };

  const onTreeKey = (e: ReactKeyboardEvent) => {
    const el = e.target instanceof HTMLElement ? e.target.closest<HTMLElement>('[data-tree-key]') : null;
    // Issue #16: Alt+↑ / Alt+↓ move the row one place within its group, Alt+Début puts it first.
    if (el && e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'Home')) {
      const t0 = nav.current.get(el.dataset.treeKey!)?.target;
      const how = e.key === 'ArrowUp' ? 'up' : e.key === 'ArrowDown' ? 'down' : 'top';
      if (t0 && (t0.kind === 'session' || t0.kind === 'project')) {
        e.preventDefault(); e.stopPropagation();
        ro.controller.move(t0.kind, t0.id, how);
        keepFocus(el.dataset.treeKey!);
      }
      return;
    }
    if (!el || e.ctrlKey || e.metaKey || e.altKey) return;
    const n = nav.current.get(el.dataset.treeKey!);
    const items = [...(treeRef.current?.querySelectorAll<HTMLElement>('[data-tree-key]') ?? [])];
    const focusKey = (k: string | undefined) => items.find(x => x.dataset.treeKey === k)?.focus();
    const i = items.indexOf(el);
    const k = e.key.toLowerCase();
    let done = true;
    if (e.key === 'ArrowDown') items[Math.min(items.length - 1, i + 1)]?.focus();
    else if (e.key === 'ArrowUp') items[Math.max(0, i - 1)]?.focus();
    else if (e.key === 'ArrowLeft') { if (n?.toggle && n.open) n.toggle(); else focusKey(n?.parent); }
    else if (e.key === 'ArrowRight') { if (n?.toggle && !n.open) n.toggle(); else items[i + 1]?.focus(); }
    else if (isMenuKey(e)) { if (n?.target) p.onMenu(n.target, menuPoint(e, el), el); }
    else if (k === 'e') { if (n?.session) p.onArchive([n.session.id]); }
    else if (e.key === 'Delete') { if (n?.session) p.onDelete([n.session.id]); }
    else if (e.key === 'F2') { if (n?.session) p.onRename(n.session); }
    else if (k === 'j' || k === 'k') { /* the atelier walks with these; the tree keeps them */ }
    else { viewKeys(e, p.onToggle); done = false; }
    if (done) { e.preventDefault(); e.stopPropagation(); }
  };

  live.current = { p, ro, kids, menuOn, keepFocus, half };

  const agentRows = (s: Session, level: number, parentKey: string, branch: string | null, mark: 'before' | 'after' | null, helper?: Helper): ReactNode[] => {
    // Issue #47: a finished subagent leaves the tree (the session's thread keeps it).
    const subs = helper ? [] : liveHelpers(s);
    const auto = subs.some(h => helperNeeds(s, h));
    const open = subs.length > 0 && auto !== kids.has(s.id);
    const toggle = subs.length > 0 ? () => flip(kids, setKids, s.id) : undefined;
    const treeKey = helper ? `${s.id}:${helper.id}` : s.id;
    if (!helper) nav.current.set(s.id, { toggle, open, parent: parentKey, session: s, target: { kind: 'session', id: s.id } });
    else nav.current.set(treeKey, { parent: s.id });
    const selected = !helper && p.current === s.id;
    const editing = !helper && p.renaming?.session.id === s.id ? p.renaming : null;
    const row = (
      <AgentRow key={treeKey} s={s} asked={!helper && asksUser(s, askers)} helper={helper} level={level} treeKey={treeKey} selected={selected} picked={!helper && p.picked.has(s.id)}
        editing={editing} open={open} tabIndex={tabOf(treeKey)} canDrag={canDrag} lifted={ro.dragged?.kind === 'session' && ro.dragged.id === s.id}
        mark={mark} branch={branch} near={p.near} clockTip={helper ? undefined : p.clock?.(s)?.tip} when={shortWhen(s.lastActivityAt, t.list.when.units, t.list.when.now)} api={api} />
    );
    return [row, ...(open ? subs.flatMap(h => agentRows(s, level + 1, s.id, null, null, h)) : [])];
  };
  /** The drop's line by session `id`, where the dragged one would land. */
  const markOf = (id: string): 'before' | 'after' | null => (ro.mark?.id === id ? (ro.mark.after ? 'after' : 'before') : null);

  /** A branch several sessions share: its heading, then them. A session dragged from outside steps over the whole block, so its line is
   *  before the heading or after the last row. */
  const blockRows = (g: ProjectGroup, pkey: string, branch: string, list: readonly Session[]): ReactNode[] => {
    const bkey = branchKey(pkey, branch);
    const open = !closed.has(bkey);
    const toggle = () => flip(closed, setClosed, bkey);
    const first = list[0]!, last = list.at(-1)!;
    const within = ro.dragged?.kind === 'session' && list.some(s => s.id === ro.dragged!.id);
    const mark = within ? null : markOf(first.id);
    const waiting = open ? 0 : list.filter(s => asks(s, asksUser(s, askers))).length;
    nav.current.set(bkey, { toggle, open, parent: pkey });
    return [
      <div key={bkey} role="treeitem" aria-level={2} aria-expanded={open} data-waits={waiting || undefined}
        className={cls('st-row st-branch', mark === 'before' && 'st-mark-before', mark === 'after' && !open && 'st-mark-after')}
        onDragOver={e => {
          if (!ro.accepts('session', first.id)) return;
          e.preventDefault(); e.dataTransfer.dropEffect = 'move';
          const next = ro.markBy(first.id, false, true);
          if (ro.mark?.id !== next.id || ro.mark.after !== next.after) ro.setMark(next);
        }}
        onDrop={e => { if (ro.accepts('session', first.id) && ro.mark) { e.preventDefault(); ro.drop(ro.mark); } }}>
        <button type="button" className="st-main" data-tree-key={bkey} tabIndex={tabOf(bkey)} title={branchTip(t, branch, list.some(s => s.worktree))} onClick={toggle}>
          <Icon d={BRANCH_ICON} size={12} /><span className="st-bname">{branch}</span>{!open && <span className="st-count">{list.length}</span>}
        </button>
        <span className="st-acts">
          <button type="button" tabIndex={-1} aria-label={t.side.terminalOne(branch)} title="Terminal" onClick={() => p.onTerminal(first)}><Icon d={SHELL_ICONS.terminal} size={13} /></button>
          <button type="button" tabIndex={-1} aria-label={t.side.newOn(branch)} title={t.side.newOn(branch)} onClick={() => p.onLaunch(g.id ?? undefined)}><Icon d={ICONS.plus.d} size={13} /></button>
        </span>
      </div>,
      ...(open ? list.flatMap(s => agentRows(s, 3, bkey, null, within ? markOf(s.id) : mark === 'after' && s === last ? 'after' : null)) : [])
    ];
  };

  const sessionRows = (g: ProjectGroup, pkey: string): ReactNode[] => {
    const rows = itemsOf(g).flatMap(i => (i.branch !== null ? blockRows(g, pkey, i.branch, i.sessions) : agentRows(i.sessions[0]!, 2, pkey, branchOf(i.sessions[0]!), markOf(i.sessions[0]!.id))));
    const hidden = g.sessions.filter(s => !shownIn(s, g.id)).length;
    // Once shown, the finished ones stay until H hides them all again: no « Hide finished » link. Archiving stays per session.
    if (hidden > 0) {
      const moreKey = `${pkey}:more`;
      nav.current.set(moreKey, { parent: pkey });
      rows.push(
        <div key={moreKey} className="st-row st-more">
          <button type="button" data-tree-key={moreKey} tabIndex={tabOf(moreKey)} aria-expanded={false} onClick={() => flip(shown, setShown, pkey)}>
            {t.side.moreDone(hidden)}
          </button>
        </div>
      );
    }
    return rows;
  };

  const tally = (g: ProjectGroup) => {
    let need = 0, work = 0, off = 0, done = 0, bg = 0;
    for (const s of g.sessions) {
      if (s.offline) off++;
      else if (isEnded(s)) done++;
      else if (waits(s) || asksUser(s, askers)) need++;
      else if (s.state === 'working') work++;
      else if (restingWithWork(s)) bg++;
      if (s.offline) continue;
      for (const h of s.helpers ?? []) {
        if (helperNeeds(s, h)) need++;
        else if (h.state === 'working') work++;
      }
    }
    return [
      { n: need, c: 't-need', label: t.side.tallyNeed },
      { n: work, c: 't-work', label: t.side.tallyWork },
      { n: bg, c: 't-bg', label: t.side.tallyBackground },
      { n: off, c: 't-off', label: t.side.tallyOff },
      { n: p.hideDone ? 0 : done, c: 't-done', label: t.side.tallyDone }
    ].filter(x => x.n > 0);
  };

  const rows: ReactNode[] = [];
  // #16 review C2: « after » a project lands below its sessions, so its line is drawn there: before the next project's row, or at the
  // end of the tree for the last one, never between a project's heading and its first session.
  const projectMark = ro.dragged?.kind === 'project' ? ro.mark : null;
  const projectIds = p.groups.map(g => g.id);
  // « Sans projet » (null, always last) takes the line before it too: a project dropped after the last one lands above it.
  const lineBefore = (gid: string | null): boolean => {
    if (!projectMark) return false;
    if (gid !== null && projectMark.id === gid && !projectMark.after) return true;
    const i = projectIds.indexOf(gid);
    return i > 0 && projectMark.after && projectIds[i - 1] === projectMark.id;
  };
  // The tree's end only when nothing follows the last project.
  const lastProject = projectIds.at(-1) ?? null;
  for (const g of p.groups) {
    const label = g.id === null ? t.side.unassigned : g.name;
    const pkey = projectKey(g.id);
    const sessions = g.sessions;
    const has = sessions.length > 0;
    const open = has && !closed.has(pkey);
    const toggle = has ? () => flip(closed, setClosed, pkey) : undefined;
    const project = g.id ? p.projects?.projects.find(x => x.id === g.id) ?? null : null;
    const remoteOf = g.id ? p.remote?.of(g.id) ?? null : null;
    const sameAs = remoteOf ? p.remote!.sameAs(g.id!) : null;
    const sameName = sameAs ? p.projects?.projects.find(x => x.id === sameAs)?.name ?? null : null;
    const offer = sameAs && sameName ? <SameRepoOffer key={`${pkey}:offer`} remote={p.remote!} id={g.id!} target={sameAs} name={sameName} ready={p.remoteReady ?? false}
      origin={remoteOf!.project.repos.find(r => !r.auto && r.origin)?.origin} /> : null;
    const target: MenuTarget = g.id ? { kind: 'project', id: g.id } : { kind: 'unassigned' };
    nav.current.set(pkey, { toggle, open, target });
    // Issue #16: a project row moves among the projects (drag, the keys); a session from another project dropped on it is filed
    // there (« Ranger dans… », 1A); its own project's row takes no session.
    const gid = g.id;
    const ownSession = ro.dragged?.kind === 'session' && sessions.some(x => x.id === ro.dragged!.id);
    // A session of the tree over another project (1A), or one the Atelier carries (the filing's own, which finds this row by its `data-project`).
    const draggedSession = ro.dragged?.kind === 'session' ? p.sessions.find(x => x.id === ro.dragged!.id) ?? null : null;
    const filingHere = gid !== null && ((draggedSession && ro.fileOver === gid) || (p.filing.over === gid && !!p.filing.dragging));
    const filedName = draggedSession?.name ?? p.filing.dragging?.name ?? '';
    const dnd = gid ? {
      ...(canDrag ? {
        draggable: true,
        onDragStart: (e: DragEvent<HTMLElement>) => { e.dataTransfer.setData('text/plain', gid); e.dataTransfer.effectAllowed = 'move'; ro.setDragged({ kind: 'project', id: gid }); },
        onDragEnd: () => { ro.setDragged(null); ro.setMark(null); }
      } : {}),
      onDragOver: (e: DragEvent<HTMLElement>) => {
        if (ro.dragged?.kind === 'project') {
          if (!ro.accepts('project', gid)) return;
          e.preventDefault(); e.dataTransfer.dropEffect = 'move';
          const after = half(e); if (ro.mark?.id !== gid || ro.mark.after !== after) ro.setMark({ id: gid, after });
        } else if (draggedSession) {
          if (ro.mark) ro.setMark(null);
          // Another machine's project takes only its own sessions (design-ux, qitem-20261221194014): no « Lâcher pour ranger ».
          if (ownSession || !p.filing.canFile(draggedSession, gid)) return;
          e.preventDefault(); e.dataTransfer.dropEffect = 'move';
          if (ro.fileOver !== gid) ro.setFileOver(gid);
        }
      },
      onDragLeave: (e: DragEvent<HTMLElement>) => {
        if (draggedSession && !e.currentTarget.contains(e.relatedTarget as Node | null) && ro.fileOver === gid) ro.setFileOver(null);
      },
      onDrop: (e: DragEvent<HTMLElement>) => {
        if (ro.dragged?.kind === 'project') { if (ro.accepts('project', gid) && ro.mark) { e.preventDefault(); ro.drop(ro.mark); } }
        else if (draggedSession) { if (!ownSession && p.filing.canFile(draggedSession, gid)) { e.preventDefault(); p.filing.file(draggedSession, gid); } ro.setDragged(null); ro.setFileOver(null); }
      }
    } : {};
    const waiting = open ? 0 : sessions.filter(s => asks(s, asksUser(s, askers))).length;
    const counts = tally(g);
    rows.push(
      <div key={pkey} role="treeitem" aria-level={1} aria-expanded={has ? open : undefined} data-project={gid ?? undefined} data-waits={waiting || undefined}
        className={cls('st-row st-project', p.filter === (g.id ?? 'none') && !p.current && 'sel', filingHere && 'drop-over',
          gid !== null && canDrag && 'st-grab', ro.dragged?.kind === 'project' && ro.dragged.id === gid && 'st-lifted',
          lineBefore(gid) && 'st-mark-before', gid !== null && p.fresh === gid && 'st-fresh')}
        {...dnd} onContextMenu={e => menuOn(target, e)}>
        {filingHere && <span className="st-drop-tip" role="status">{t.side.reorder.fileInto(filedName, label)}</span>}
        <button type="button" className="st-main" data-tree-key={pkey} tabIndex={tabOf(pkey)} title={g.repo} onClick={toggle}>
          <ProjectSwatch project={project} /><strong>{label}</strong>{remoteOf && <ProjectMachineTag label={remoteOf.label} />}{has && <Turn open={open} size={11} />}
        </button>
        {/* A click on them unfolds the project too. Open, its rows say it; the narrow rail, which has no rows, still shows what waits. */}
        {counts.length > 0 && <span className="st-tally" hidden={open} onClick={toggle}>{counts.map(x => <span key={x.c} className={x.c} title={`${x.n} ${x.label}`}><i />{x.n}</span>)}</span>}
        <button type="button" className="st-add" tabIndex={-1} aria-label={g.id ? t.side.newHere(label) : t.side.newLoose} title={g.id ? t.side.newHere(label) : t.side.newLoose} onClick={() => p.onLaunch(g.id ?? undefined)}><Icon d={ICONS.plus.d} size={14} /></button>
      </div>
    );
    if (open) rows.push(...sessionRows(g, pkey));
    if (offer) rows.push(offer);
  }

  const empty = !p.anySession
    ? <div className="st-empty" role="status" onKeyDown={e => viewKeys(e, p.onToggle)}><strong>{t.side.empty.sessions}</strong><p>{t.side.empty.sessionsBody}</p></div>
    // Sessions, but none live while the finished ones are hidden: the box shows them again.
    : (
      <div className="st-empty" role="status" onKeyDown={e => viewKeys(e, p.onToggle)}>
        <strong>{t.side.empty.noActive}</strong>
        <p>{t.side.empty.noActiveBody}</p>
        <button type="button" className="st-empty-btn" onClick={() => p.onToggle('hideDone')}>{t.side.empty.showAll}</button>
      </div>
    );

  return (
    <div className="st-list">
      <div ref={listRef} className="st-scroll">
        {p.groups.length === 0 ? empty : (
          <div ref={treeRef} role="tree" aria-label={t.side.tree} className={cls('st-tree', p.dense && 'st-dense')} onKeyDown={onTreeKey}>{rows}{projectMark?.after && projectMark.id === lastProject && <div className="st-mark-end" aria-hidden="true" />}</div>
        )}
        {p.children}
      </div>
      <RequestsPill list={listRef} />
      {/* Issue #16: « Ida est maintenant 1re sur 3 dans feat/ide-shell. », for screen readers. */}
      {p.reorder && <div className="visually-hidden st-said" aria-live="polite" aria-atomic="true">{ro.said}</div>}
    </div>
  );
}
