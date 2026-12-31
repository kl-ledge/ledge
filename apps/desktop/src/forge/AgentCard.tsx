import type { JSX } from 'react';
import type { Mandate } from '@ledge/protocol';
import { ProviderLogo } from '../ide/ProviderLogo';
import { useI18n } from '../i18n/lang';
import { providerOf } from '../workspace/sessionTab';
import { isWorking } from './factText';
import type { PrAgent } from './PrPage';

/** Who has the request (docs/mockups/mr-pr/index.html, « Agent »): the agent it was handed to and how that goes, else the session on its
 *  branch, with « Ouvrir » while that session is there. */
export function AgentCard({ agent, mandate, kind, onOpen }: { agent: PrAgent | null; mandate: Mandate | null; /** « MR » or « PR ». */ kind: string; onOpen(): void }): JSX.Element {
  const { t } = useI18n();
  const f = t.forge, m = mandate;
  // Once it is over, another session on the branch is what counts.
  const handed = m && (isWorking(m) || !agent || agent.id === undefined || agent.id === m.session);
  const name = handed ? m.name ?? (agent && agent.id === m.session ? agent.name : f.deleg.fresh) : agent?.name;
  const provider = handed && m.tool ? providerOf(m.tool) : agent?.provider;
  const end = m?.mergeAfter?.state === 'cancelled' && m.mergeAfter.reason !== 'owner' ? f.mergeGivenUp(f.givenUp[m.mergeAfter.reason ?? ''] ?? f.lacking.forge('Ledge')) : null;
  return (
    <section className="prp-cd"><h2 className="prp-h">{f.agent}</h2><div className="prp-in">
      {name === undefined ? <small>{f.noAgent}</small> : <div className="prp-rw">
        {provider && <ProviderLogo provider={provider} size={22} />}
        <span><b>{name}</b><small className={handed && (m.state === 'failed' || m.state === 'stopped') ? 'bad' : undefined}>{handed ? (m.state === 'failed' ? f.deleg.refused(kind, m.error ?? '') : f.mandate[m.state]) : f.onBranch}</small></span>
        {agent && (!handed || agent.id === m.session) && <button type="button" className="prs-btn" onClick={onOpen}>{f.gesture.open}</button>}
      </div>}
      {end && <small className="bad fin">{end}</small>}
    </div></section>
  );
}
