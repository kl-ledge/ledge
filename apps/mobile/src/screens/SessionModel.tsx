import { useEffect, useState } from 'react';
import type { ModelRefusal, PhoneSession } from '@ledge/protocol';
import { copy } from '../copy';
import { isBusy, running, samePick, type Pick } from '../model/modelChoice';
import { useMobile, type MobileStore } from '../state/store';
import { Button } from '../ui/Button';
import { Sheet } from '../ui/Dialog';
import { MODEL_TITLE_ID, ModelSheet } from '../ui/ModelSheet';

const NONE: { models: never[]; error?: true } = { models: [] };

/** What a session picks when it has a change waiting: that one, else what it runs. */
const upNext = (s: PhoneSession): Pick => s.modelNext ? { model: s.modelNext.model ?? null, effort: s.modelNext.effort ?? null } : running(s);

/** Whether the phone can change this session's model: the PC knows how, and the session was launched by Ledge. */
export const available = (daemon: { models?: true } | null, s: PhoneSession): boolean => !!daemon?.models && s.canSwitch === true;

/** A late failure of the last change, in one line under the row; nothing without one. */
export function SessionModelNote({ store, session }: { store: MobileStore; session: PhoneSession }) {
  const { daemon, modelFailures } = useMobile(store);
  const reason: ModelRefusal | undefined = modelFailures[session.id];
  if (!available(daemon, session) || !reason) return null;
  return <p role="status" className="pb-2 text-meta text-attention">{copy.model.failedLine(copy.model.failed[reason])}</p>;
}

/** « Modèle et effort »: from a terminal's foot or « Plus d'actions ». */
export function ChangeSheet({ store, session, onClose }: { store: MobileStore; session: PhoneSession; onClose: () => void }) {
  const { models } = useMobile(store);
  const listing = models[session.tool] ?? NONE;
  const now = running(session);
  // The PC's list, asked when it is about to be read.
  useEffect(() => { store.requestModels(session.tool); }, [store, session.tool]);
  const [pick, setPick] = useState<Pick>(upNext(session));
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const send = async (to: Pick) => {
    setBusy(true);
    setRefused(null);
    const done = await store.changeModel(session.id, to.model, to.effort);
    setBusy(false);
    if (done.status === 'applied') { onClose(); return; }
    // Sent, with no answer the phone can trust: it may have been applied.
    if (done.status === 'expired') { setRefused(copy.model.uncertain); return; }
    const reason = done.status === 'rejected' ? done.reason : null;
    setRefused(reason && reason in copy.model.failed ? copy.model.failed[reason as ModelRefusal] : copy.model.notApplied);
  };
  const working = isBusy(session);
  return (
    <Sheet labelledBy={MODEL_TITLE_ID} onClose={onClose}>
      <ModelSheet
        tool={session.tool} models={listing.models} error={listing.error} current={now} pick={pick} onPick={setPick}
        note={working ? copy.model.noteWorking(session.name) : copy.model.noteIdle(session.name)}
        actions={
          <>
            {refused && <p role="alert" className="text-meta text-attention">{refused}</p>}
            {session.modelNext && <Button variant="outline" disabled={busy} onClick={() => void send(now)}>{copy.model.cancelPending}</Button>}
            <div className="flex gap-2">
              <Button variant="ghost" className="flex-1" onClick={onClose}>{copy.model.cancel}</Button>
              <Button variant="primary" className="flex-[2]" disabled={busy || samePick(pick, now)} onClick={() => void send(pick)}>{copy.model.apply}</Button>
            </div>
          </>
        }
      />
    </Sheet>
  );
}
