import type { ReactNode, Ref } from 'react';
import type { PhoneSession, PhoneTask } from '@ledge/protocol';
import { viewOf } from '../agents/standing';
import { copy } from '../copy';
import { ageLabel } from '../model/requests';
import { HarnessLogo } from '../ui/Limits';
import { RuntimeTag } from '../ui/kit/marks';
import { AgentTitle } from '../ui/NameCut';

const LIVE = ['waiting', 'working', 'error', 'free'] as const;
/** The states of an agent at the longest of their first hour, one over the other and never seen: `useHeadRoom` keeps their room. */
const Longest = ({ since }: { since: string }) => (
  <span data-longest="" aria-hidden="true">{LIVE.map(s => <span key={s}><em data-said={copy.home.state[s]} /><i data-said={` ${since}`} /></span>)}</span>
);

/**
 * A chat's head: back, the tool's logo, the name and, on one line under it, how the agent stands and since when, in the home's own
 * words. `actions`: what follows, on the right (the agent's mockups, « Plus d'actions », the panel's buttons). `fresh`: false, it is
 * the last known state, and loses its colour.
 */
export function ChatHead({ session, decision, now, fresh, back, actions, ref }: {
  session: PhoneSession; /** The one it put to Ledge that is still open. */ decision: PhoneTask | undefined; now: number; fresh: boolean; back: ReactNode; actions: ReactNode; ref?: Ref<HTMLElement>;
}) {
  const view = viewOf(session, now, decision);
  const hour = copy.chat.since(copy.cards.age.min(59));
  const colour = !fresh ? 'text-muted' : view.standing === 'error' ? 'text-danger-fg' : view.standing === 'waiting' ? (view.tone === 'permission' ? 'text-primary' : 'text-attention')
    : view.standing === 'working' ? 'text-info' : 'text-ok';
  const recent = now - Date.parse(view.since) < 60_000;
  return (
    <header ref={ref} className="chat-head bleed">
      {back}
      <span className="chat-logo" role="img" aria-label={copy.tools[session.tool]}>{session.tool === 'omp' ? <RuntimeTag tool="omp" /> : <HarnessLogo harness={session.tool} size={26} />}</span>
      <div data-words="" className="min-w-0 flex-1">
        <h1 className="truncate text-title leading-[1.4375rem] font-semibold"><AgentTitle session={session} /></h1>
        {view.standing === 'ended'
          ? <p className="chat-state"><span>{view.text}</span><Longest since={hour} /></p>
          : <p className="chat-state"><span><em className={colour}>{copy.home.state[view.standing]}</em> {recent ? copy.home.now : copy.chat.since(ageLabel(view.since, now))}</span><Longest since={hour} /></p>}
      </div>
      {actions}
    </header>
  );
}
