import { useCallback, useLayoutEffect, useMemo, useRef, type JSX, type RefObject } from 'react';
import { useLinks, type DaemonClient } from '@ledge/fleet';
import type { Session } from '@ledge/protocol';
import type { NavState } from '../nav/state';
import { PairPlace, SessionPlace } from '../session/lazy';
import type { SessionPrefs, SessionView } from '../session/prefs';
import type { WorkspaceProps } from '../session/Workspace';
import { Board, type BoardProps } from './constellation/Board';
import type { RenderChat, RenderPair } from './constellation/types';

/** What the popup's chat shows, for the shell's own keys (Ctrl + ²) and for the alerts, which a screen in front silences. */
export interface PopupChatNow { session: Session; helper?: string; view: SessionView; onView(v: SessionView): void }

/** What the session's page takes from the app, the same as in its tab. */
export interface ChatPage extends Pick<WorkspaceProps, 'client' | 'dispatch' | 'decisions' | 'waits' | 'memory' | 'notify' | 'tasksApi' | 'report'> {
  prefs: SessionPrefs; setPrefs(fn: (p: SessionPrefs) => SessionPrefs): void;
}

export interface AtelierTabProps extends Omit<BoardProps, 'links' | 'renderChat' | 'renderPair'> {
  client: DaemonClient;
  /** Keep the same object while nothing in it changes: the open chat is drawn again with it. */
  page: ChatPage;
  onRename(s: Session): void;
  onRevealCurrent(): void;
  /** « ± Modifications », or a file of the thread: the session's changes, on that file. */
  onChanges(s: Session, path?: string): void;
  onShell: NonNullable<WorkspaceProps['onShell']>;
  /** Filled with what the popup's chat shows, null without one. */
  reading: RefObject<PopupChatNow | null>;
}

/** The Atelier's tab: the constellation, whose popup shows the session's real page and does what its tab does. */
export function AtelierTab({ client, page, onRename, onRevealCurrent, onChanges, onShell, reading, ...board }: AtelierTabProps): JSX.Element {
  const links = useLinks(client);
  const { actions, machines, archived, nav } = board;
  const latest = useRef({ actions, onRename, onRevealCurrent, onChanges, onShell });
  latest.current = { actions, onRename, onRevealCurrent, onChanges, onShell };
  // The app makes these again at each of its renders. The page only reads whether a machine takes an action, which follows the machines and the archive.
  const steady = useMemo((): Pick<ChatProps, 'actions' | 'on'> => ({
    actions: {
      request: (kind, ids) => latest.current.actions.request(kind, ids), resume: id => latest.current.actions.resume(id), restore: id => latest.current.actions.restore(id),
      pending: null, confirm: () => latest.current.actions.confirm(), cancel: () => latest.current.actions.cancel(), allowed: id => latest.current.actions.allowed(id),
      adoptable: s => latest.current.actions.adoptable?.(s) ?? false, adopt: id => latest.current.actions.adopt?.(id)
    },
    on: {
      rename: s => latest.current.onRename(s), reveal: () => latest.current.onRevealCurrent(), changes: (s, path) => latest.current.onChanges(s, path), shell: (s, intro) => latest.current.onShell(s, intro)
    }
  }), [machines, archived]);
  const { helpers, paused } = nav;
  const renderChat = useCallback<RenderChat>(o => <PopupChat {...o} {...steady} page={page} helpers={helpers} paused={paused} reading={reading} />, [steady, page, helpers, paused, reading]);
  const renderPair = useCallback<RenderPair>(o => <PairPlace client={client} {...o} />, [client]);
  return <Board {...board} links={links} renderChat={renderChat} renderPair={renderPair} />;
}

interface ChatProps extends PopupChatNow {
  page: ChatPage; helpers: boolean; paused: boolean; reading: RefObject<PopupChatNow | null>;
  actions: WorkspaceProps['actions'];
  on: { rename(s: Session): void; reveal(): void; changes(s: Session, path?: string): void; shell: NonNullable<WorkspaceProps['onShell']> };
}

/** The session's page in the popup: a place and a view of its own, the rest of its preferences shared with the tabs. */
function PopupChat({ session, helper, view, onView, page: { prefs: shared, setPrefs: share, ...page }, helpers, paused, reading, actions, on }: ChatProps): JSX.Element {
  useLayoutEffect(() => {
    const now = { session, ...(helper !== undefined && { helper }), view, onView };
    reading.current = now;
    return () => { if (reading.current === now) reading.current = null; };
  }, [reading, session, helper, view, onView]);
  const { id } = session;
  const nav = useMemo((): NavState => ({ place: { kind: 'session', id, ...(helper !== undefined && { helper }), view: 'atelier', project: 'all' }, modal: null, helpers, paused }), [id, helper, helpers, paused]);
  const prefs = useMemo((): SessionPrefs => ({ ...shared, view, terminal: false }), [shared, view]);
  const setPrefs = useCallback((fn: (p: SessionPrefs) => SessionPrefs) => {
    const { view: next, terminal: _, ...rest } = fn(prefs);
    if (next !== prefs.view) onView(next);
    if ((Object.keys(rest) as (keyof typeof rest)[]).some(k => rest[k] !== prefs[k])) share(x => ({ ...x, ...rest }));
  }, [prefs, onView, share]);
  const onChanges = useCallback((path?: string) => on.changes(session, path), [on, session]);
  return <SessionPlace {...page} session={session} nav={nav} actions={actions} prefs={prefs} setPrefs={setPrefs} onRename={on.rename} onRevealCurrent={on.reveal} onChanges={onChanges} onShell={on.shell} compact />;
}
