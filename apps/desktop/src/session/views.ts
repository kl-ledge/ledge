import { SHELL_ICONS } from '../shell/icons';
import type { SessionView } from './prefs';

/** The two views of a session and their icons, wherever one is chosen: its page, the Atelier's popup, the settings. */
export const SESSION_VIEWS: ReadonlyArray<{ view: SessionView; icon: readonly string[] }> = [{ view: 'thread', icon: SHELL_ICONS.thread }, { view: 'terminal', icon: SHELL_ICONS.terminal }];
