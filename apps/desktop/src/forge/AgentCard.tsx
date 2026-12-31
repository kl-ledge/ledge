import type { JSX } from 'react';
import type { Mandate } from '@ledge/protocol';
import { ProviderLogo } from '../ide/ProviderLogo';
import { useI18n } from '../i18n/lang';
import { providerOf } from '../workspace/sessionTab';
import { isWorking } from './factText';
import type { PrAgent } from './PrPage';

/** Who has the request (docs/mockups/mr-pr/index.html, « Agent »): the agent it was handed to and how that goes, else the session on its
 *  branch, with « Ouvrir » while that session is there. */
export function AgentCard({ agent, mandate, kind, host, onOpen, onCancelMerge }: { agent: PrAgent | null; mandate: Mandate | null; /** « MR » or « PR ». */ kind: string; /** « GitLab » or « GitHub ». */ host: string; onOpen(): void; /** Gives up the merge that waits, when nothing else on the page does; null while it is being given up. */ onCancelMerge?: (() => void) | null }): JSX.Element {
  const { t } = useI18n();
  const f = t.forge, m = mandate;
  // Once it is over, another session on the branch is what counts.
  const handed = m && (isWorking(m) || !agent || agent.id === undefined || agent.id === m.session);
  const name = handed ? m.name ?? (agent && agent.id === m.session ? agent.name : f.deleg.fresh) : agent?.name;
  const provider = handed && m.tool ? providerOf(m.tool) : agent?.provider;
  // Who is on the branch now does not hide how the last hand-over ended badly.
  const lost = m && !handed ? (m.state === 'failed' ? f.deleg.refused(kind, m.error ?? '') : m.state === 'stopped' ? `${m.name ?? f.deleg.fresh} ${f.mandate.stopped}` : null) : null;
  const why = m?.mergeAfter?.state === 'cancelled' ? m.mergeAfter.reason ?? '' : 'owner';
  const end = why === 'forge' ? f.mergeUnsure(host) : why !== 'owner' ? f.mergeGivenUp(f.givenUp[why] ?? '') : null;
  return (
    <section className="prp-cd"><h2 className="prp-h">{f.agent}</h2><div className="prp-in">
      {name === undefined ? <small>{f.noAgent}</small> : <div className="prp-rw">
        {provider && <ProviderLogo provider={provider} size={22} />}
        <span><b>{name}</b><small className={handed && (m.state === 'failed' || m.state === 'stopped') ? 'bad' : undefined}>{handed ? (m.state === 'failed' ? f.deleg.refused(kind, m.error ?? '') : isWorking(m) && agent?.waits && agent.id === m.session ? f.waitsForYou : f.mandate[m.state]) : f.onBranch}</small></span>
        {agent && (!handed || agent.id === m.session) && <button type="button" className="prs-btn" onClick={onOpen}>{f.gesture.open}</button>}
      </div>}
      {lost && <small className="bad fin">{lost}</small>}
      {onCancelMerge !== undefined && m?.mergeAfter?.state === 'waiting' && <div className="prp-then"><small>{f.mergeThen}</small><button type="button" className="prs-btn q" aria-label={f.cancelMerge} disabled={!onCancelMerge} onClick={() => onCancelMerge?.()}>{f.giveUp}</button></div>}
      {end && <small className="bad fin">{end}</small>}
      {m?.kept && <small className="fin" title={m.kept.path}>{f.copyKept}</small>}
    </div></section>
  );
}
