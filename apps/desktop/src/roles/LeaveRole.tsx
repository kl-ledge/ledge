import { useState, type JSX } from 'react';
import type { DaemonClient } from '@ledge/fleet';
import { Button } from '@ledge/ui/ui/Button';
import { useI18n } from '../i18n/lang';
import { Modal } from '../shell/Modal';
import { draftBlocked, dropDraft, saveDraft } from './draft';

/** Asked when something leaves a role with unsaved changes: save, drop them, or stay. A save that is refused stays, and says why. */
export function LeaveRole({ client, notify, onClose, onLeave }: { client: DaemonClient; notify(text: string): void; onClose(): void; onLeave(): void }): JSX.Element {
  const { t } = useI18n();
  const r = t.settings.roles;
  const why = draftBlocked();
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    const a = await saveDraft(client);
    if (a && a.reason === undefined) { notify(r.saved); onLeave(); return; }
    notify(a?.code === 'stale' ? r.changedElsewhere : a?.reason ?? r.failed);
    onClose();
  };
  return (
    <Modal title={r.unsaved} onClose={onClose} role="alertdialog" className="confirm-modal">
      <div className="confirm-content" onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
        <p>{r.unsavedText}</p>
        {why && <p className="set-error">{why}</p>}
        <div className="confirm-actions">
          <Button autoFocus onClick={onClose}>{r.cancel}</Button>
          <Button disabled={saving} onClick={() => { dropDraft(); onLeave(); }}>{r.dontSave}</Button>
          <Button variant="primary" disabled={saving || why !== null} onClick={() => { void save(); }}>{r.save}</Button>
        </div>
      </div>
    </Modal>
  );
}
