import { useEffect, useRef, useState, type JSX } from 'react';
import type { Fleet, FleetPullRequest } from '@ledge/fleet';
import type { PrDetail } from '@ledge/protocol';
import { launchOf } from './delegation';
import { DelegateModal, type DelegateModalProps } from './DelegateModal';

export interface DelegateProps extends Pick<DelegateModalProps, 'client' | 'daemon' | 'usage' | 'project' | 'kind' | 'present' | 'agentOf' | 'onClose'> {
  fleet: Pick<Fleet, 'prDetail' | 'delegate'>; pr: FleetPullRequest;
  /** The thread whose button was pressed; without it, every open one. */ threadId?: string;
  /** Already read by its page; without it, it is read first. */ detail?: PrDetail;
  /** Handed over: its page shows what follows. */ onDone(): void;
  /** It was read: the window is there. */ onRead?(detail: PrDetail): void;
  /** It could not be read, and why. */ onFailed(why: string): void;
}

/** Hands a request to an agent: reads what is to correct on it, then asks with « Confier à un agent ». */
export function Delegate({ fleet, pr, kind, threadId, detail: given, present, onClose, onDone, onRead, onFailed, ...rest }: DelegateProps): JSX.Element | null {
  const [detail, setDetail] = useState(given ?? null);
  const failed = useRef(onFailed), read = useRef(onRead); failed.current = onFailed; read.current = onRead;
  useEffect(() => {
    if (given) return;
    let live = true;
    fleet.prDetail(pr.id, pr.machineId).then(d => { if (live) { setDetail(d); read.current?.(d); } }, (e: { message?: string }) => { if (live) failed.current(e?.message ?? ''); });
    return () => { live = false; };
  }, [fleet, pr.id, pr.machineId, given]);
  if (!detail) return null;
  const threads = kind === 'review' ? [] : detail.threads.filter(x => (threadId ? x.id === threadId : x.resolvable && !x.resolved));
  const failedJob = kind === 'fix' && pr.pipeline === 'fail' && !pr.failed?.infra ? pr.failed?.job ?? detail.jobs.find(j => j.status === 'fail')?.name : undefined;
  return <DelegateModal {...rest} pr={pr} kind={kind} threads={threads} only={threadId !== undefined} failedJob={failedJob} conflict={kind === 'fix' && pr.conflict === true} again={kind === 'review' && detail.sinceMe !== undefined}
    present={present} here={detail.here !== false} onClose={onClose}
    onDelegate={async ({ launch, session, ...ask }) => {
      await fleet.delegate({ prId: pr.id, ...(session !== undefined ? { session } : {}), ...(launch ? { launch: launchOf(launch) } : {}), ...ask });
      onDone();
    }} />;
}
