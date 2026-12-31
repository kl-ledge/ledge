import { splitId, type FleetPullRequest } from '@ledge/fleet';
import type { ForgeDelegate, Mandate, Session } from '@ledge/protocol';
import type { AgentChoice } from '../launch/useAgentPick';

/** The session offered first for a request: the agent it was handed to while its session lives (it has its own copy, on no branch), else
 *  one of this PC on its branch. */
export function presentOn(pr: Pick<FleetPullRequest, 'sessions'>, mandate: Mandate | null, sessions: readonly Session[]): Session | null {
  const here = (id: string) => (splitId(id)?.machine === 'local' ? sessions.find(s => s.id === id) : undefined);
  return [...(mandate?.session ? [mandate.session] : []), ...pr.sessions].map(here).find((s): s is Session => !!s) ?? null;
}

/** The new agent as the daemon is asked for it. */
export const launchOf = (c: AgentChoice): NonNullable<ForgeDelegate['launch']> => ({ tool: c.tool, ...(c.model !== undefined ? { model: c.model } : {}), ...(c.effort !== undefined ? { effort: c.effort } : {}),
  ...(c.approval !== undefined ? { approval: c.approval } : {}), ...(c.role !== undefined ? { role: c.role } : {}), ...(c.toolFromRole ? { toolFromRole: true } : {}), ...(c.ownModel ? { ownModel: true } : {}) });
