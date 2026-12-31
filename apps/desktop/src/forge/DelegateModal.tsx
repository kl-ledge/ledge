import { useEffect, useId, useRef, useState, type JSX, type KeyboardEvent } from 'react';
import type { DaemonClient } from '@ledge/fleet';
import type { DaemonInfo, Project, PrThread, PullRequest } from '@ledge/protocol';
import { ProviderLogo } from '../ide/ProviderLogo';
import { useI18n } from '../i18n/lang';
import { launchKeys } from '../launch/send';
import { useAgentPick, type AgentChoice } from '../launch/useAgentPick';
import { Modal } from '../shell/Modal';
import { trapTab } from '../shell/trapTab';
import type { UsageGroup } from '../usage/model';
import { providerOf } from '../workspace/sessionTab';
import { firstName } from './names';
import type { PrAgent } from './PrPage';
import '../styles/forge.css';

/** What is asked of the daemon: a session there already, or a new one; `threads`, the ones it answers. */
export interface Delegation { session?: string; launch?: AgentChoice; kind: 'fix' | 'review'; threads: string[]; followUp: boolean; mergeAfter: boolean; prompt: string }
export interface DelegateModalProps {
  client: DaemonClient; /** This PC's. */ daemon: DaemonInfo | null; usage: { groups: readonly UsageGroup[]; threshold: number; now: number };
  /** The project its repository is filed in, for its roles and the model remembered there. */ project: Pick<Project, 'id' | 'name'> | null;
  pr: Pick<PullRequest, 'ref' | 'title' | 'repo' | 'branch' | 'target' | 'author' | 'me'> & Partial<Pick<PullRequest, 'forge'>>;
  kind: 'fix' | 'review'; /** The threads it is to answer: every open one, or `only` the one whose button was pressed. */ threads: readonly PrThread[]; only?: boolean;
  /** The job that fails, unless the code cannot be the cause. */ failedJob?: string; conflict?: boolean; /** Reviewed by the owner before, and changed since. */ again?: boolean;
  /** The session already on its branch. */ present: (PrAgent & { id: string }) | null; /** Its repository is on this PC. */ here: boolean;
  /** Who a session is, while it lives: a refusal may name the agent still in the copy. */ agentOf?(id: string): (PrAgent & { id: string }) | null;
  /** Rejects with the reason it was refused. */ onDelegate(d: Delegation): Promise<void>; onClose(): void;
}

/** « Confier à un agent » (docs/mockups/mr-pr/index.html): who, for one's own request where the corrections go, the instruction, ready
 *  and editable, and the merge afterwards. Refused, it stays open with the reason. */
export function DelegateModal({ client, daemon, usage, project, pr, kind, threads, only = false, failedJob, conflict = false, again = false, present: first, agentOf, here, onDelegate, onClose }: DelegateModalProps): JSX.Element {
  const { t } = useI18n();
  const d = t.forge.deleg, id = useId(), review = kind === 'review';
  // The agent found in the copy takes the place of the one first offered.
  const [inCopy, setInCopy] = useState<(PrAgent & { id: string }) | null>(null), present = inCopy ?? first;
  const [fresh, setFresh] = useState(first === null);
  const agent = useAgentPick({ client, daemon, project, usage, onChoose: () => setFresh(true) });
  const [followUp, setFollowUp] = useState(false);
  const [mergeAfter, setMergeAfter] = useState(false);
  const [prompt, setPrompt] = useState(() => {
    if (review) return again ? d.checkText(pr.ref) : d.reviewText(pr.ref);
    const one = threads[0];
    return [
      ...(conflict && !only ? [d.conflictText(pr.target)] : []),
      ...(only && one ? [d.threadText(firstName(one.comments[0]?.author ?? '?'), one.file && one.line !== undefined ? t.forge.fileLine(one.file.split('/').pop()!, one.line) : null)] : threads.length ? [d.threadsText(threads.length)] : []),
      ...(failedJob && !only ? [d.jobText(failedJob, pr.ref)] : [])
    ].join(' ');
  });
  const [state, setState] = useState<{ sending: boolean; refused?: string }>({ sending: false });
  const stop = fresh ? agent.stop : null, off = state.sending || stop !== null || !prompt.trim();
  const send = () => {
    if (off) return;
    setState({ sending: true });
    if (fresh) agent.remember();
    onDelegate({ ...(fresh || !present ? { launch: agent.choice } : { session: present.id }), kind, threads: threads.map(x => x.id), followUp: !review && followUp, mergeAfter: !review && mergeAfter, prompt: prompt.trim() })
      .then(onClose, (e: { code?: string; message?: string; session?: string } | undefined) => {
        const mr = t.forge.prKind[pr.forge ?? 'gitlab'], there = e?.session !== undefined ? agentOf?.(e.session) : null;
        if (there) { setInCopy(there); setFresh(false); }
        setState({ sending: false, refused: there ? d.inCopy(there.name, mr) : d.refused(mr, e?.code === 'busy' ? t.forge.busy : e?.message ?? '') });
      });
  };
  const said = stop ?? state.refused;
  const box = useRef<HTMLDivElement>(null), confirm = useRef<HTMLButtonElement>(null);
  // Disabled while it was sent, the button lost the keyboard: refused, the window takes it back, so that Escape reaches it.
  useEffect(() => { if (state.refused !== undefined && box.current && !box.current.contains(box.current.ownerDocument.activeElement)) confirm.current?.focus(); }, [state]);
  const keys = (e: KeyboardEvent) => {
    // An open list of agents takes Escape first.
    if (e.defaultPrevented || (e.key === 'Escape' && box.current?.querySelector('[aria-haspopup][aria-expanded="true"]'))) return;
    if (e.key === 'Escape') { e.stopPropagation(); if (!state.sending) onClose(); } else trapTab(e, box.current);
  };
  return (
    <div ref={box} className="prd-keys" onKeyDown={keys}>
    <Modal title={review ? (again ? d.check : t.forge.gesture.review) : d.title} onClose={onClose} className="prd-box">
      <form className="prd" onSubmit={e => { e.preventDefault(); send(); }} onKeyDown={launchKeys(send)}>
        <p className="prd-pr">{pr.ref} · {pr.title}</p>
        <div className="prd-who" role="radiogroup" aria-label={t.forge.agent}>
          {present && <label className="prd-opt"><input type="radio" name={`${id}-who`} checked={!fresh} onChange={() => setFresh(false)} /><ProviderLogo provider={present.provider} size={22} /><span><b>{present.name}</b><small>{inCopy ? d.copyOf(pr.repo.split('/').pop()!) : d.present}</small></span></label>}
          <div className="prd-opt new">
            <label><input type="radio" name={`${id}-who`} checked={fresh} onChange={() => setFresh(true)} /><ProviderLogo provider={providerOf(agent.tool)} size={22} /><span><b>{d.fresh}</b><small>{d.copyOf(pr.repo.split('/').pop()!)}</small></span></label>
            <span className="launch-modal prd-picks">{agent.buttons}</span>
          </div>
        </div>
        {fresh && !here && <p className="prd-note">{d.absent}</p>}
        {!review && threads.length > 0 && <div className="prd-where" role="radiogroup" aria-label={d.where}>
          {[false, true].map(next => <label key={String(next)}><input type="radio" name={`${id}-where`} checked={followUp === next} onChange={() => setFollowUp(next)} />{next ? d.next : d.inPlace}</label>)}
        </div>}
        <label className="prd-l">{d.prompt}<textarea rows={3} value={prompt} onChange={e => setPrompt(e.target.value)} /></label>
        {!review && <label className="prd-c"><input type="checkbox" checked={mergeAfter} onChange={e => setMergeAfter(e.target.checked)} />{d.mergeAfter}</label>}
        <p className="prd-note">{review ? d.reviewNote(pr.author ? firstName(pr.author) : null) : d.fixNote(followUp ? null : pr.branch)}</p>
        {said && <p className="prd-note bad" role="alert">{said}</p>}
        <div className="prd-foot"><button type="button" className="prs-btn l" onClick={onClose}>{t.forge.cancel}</button><button ref={confirm} type="submit" className="prs-btn l pri" disabled={off}>{t.forge.gesture.delegate}</button></div>
      </form>
    </Modal>
    </div>
  );
}
