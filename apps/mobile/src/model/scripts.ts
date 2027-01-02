import { backgroundOf, type BackgroundCommand, type PhoneSession } from '@ledge/protocol';

type Of = Pick<PhoneSession, 'state' | 'helpers' | 'background'>;

/** The scripts its agent left running in the background, the newest first (docs/mockups/ledge-shell-dock.md, « Commandes » on the PC):
 *  none once the session has ended. Claude Code only, the one that reports them. */
export const scriptsOf = (s: Of): BackgroundCommand[] => [...(backgroundOf(s)?.commands ?? [])].reverse();

/** The same for an agent whose turn is over: it can be written to, but it is not idle. */
export const restingScripts = (s: Of): BackgroundCommand[] => (s.state === 'idle' ? scriptsOf(s) : []);
