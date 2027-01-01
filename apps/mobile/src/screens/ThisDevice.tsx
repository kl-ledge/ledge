import { useState, type ReactNode } from 'react';
import { DEVICE_NAME_MAX } from '@ledge/protocol';
import { copy, locale } from '../copy';
import type { PinnedPc } from '../link/keys';
import { defaultDeviceName } from '../link/label';
import { useMobile, type MobileStore } from '../state/store';
import { Button } from '../ui/Button';
import { Sheet } from '../ui/Dialog';
import { FIELD } from '../ui/field';
import { LINK_BUTTON, SettingRow, SettingsBox, SettingsTitle } from '../settings/kit';

const D = copy.connection.device;

/** This device's name as the PC shows it, or the one it would give itself until the PC says. */
export const ownName = (name: string | undefined): string =>
  name ?? defaultDeviceName(globalThis.navigator?.userAgent ?? '', globalThis.navigator?.maxTouchPoints ?? 0);

/**
 * « Cet appareil » (docs/mockups/mobile-multi-device.html, part 3): its kind, its name, when it was linked, and « Renommer »,
 * which asks the PC through the sealed channel. Shown once the PC says which device this is (an older PC does not).
 */
export function ThisDevice({ store, pinned, children }: { store: MobileStore; pinned: PinnedPc | null; /** Its passkey's rows, under its name. */ children?: ReactNode }) {
  const state = useMobile(store);
  const [editing, setEditing] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const device = state.device;
  if (!device?.id && device?.confirm === undefined) return null;
  const name = ownName(device.name);
  const linked = pinned ? new Date(pinned.pinnedAt).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' }) : null;
  const draft = editing?.trim() ?? '';
  const save = () => {
    if (!draft || draft.length > DEVICE_NAME_MAX) return;
    if (store.renameDevice(draft) === null) { setFailed(true); return; }
    setFailed(false);
    setEditing(null);
  };
  return (
    <section aria-labelledby="device-title" className="flex flex-col gap-3.5">
      <SettingsTitle id="device-title">{D.title}</SettingsTitle>
      <SettingsBox>
        {device.id && (
          <SettingRow label={name} hint={linked ? D.linkedOn(linked) : undefined}>
            {() => <button type="button" aria-label={D.renameLabel(name)} onClick={() => { setFailed(false); setEditing(name); }} className={LINK_BUTTON}>{D.rename}</button>}
          </SettingRow>
        )}
        {children}
      </SettingsBox>
      {failed && <p role="status" className="px-1 text-small text-danger-fg">{D.failed}</p>}
      {editing !== null && (
        <Sheet labelledBy="rename-title" onClose={() => setEditing(null)}>
          <h2 id="rename-title" className="text-heading leading-[1.3] font-semibold tracking-[-.5px]">{D.sheetTitle}</h2>
          <p className="text-body text-muted">{D.sheetBody}</p>
          <form className="flex flex-col gap-4" onSubmit={e => { e.preventDefault(); save(); }}>
            <label className="flex flex-col gap-1.5">
              <span className="sr-only">{D.field}</span>
              <input className={FIELD} value={editing} maxLength={DEVICE_NAME_MAX} autoFocus aria-describedby="rename-count" onChange={e => setEditing(e.target.value)} />
              <span id="rename-count" className="self-end text-meta text-muted">{editing.length}/{DEVICE_NAME_MAX}</span>
            </label>
            <div className="flex flex-wrap gap-2">
              <Button variant="ghost" className="flex-1" onClick={() => setEditing(null)}>{D.cancel}</Button>
              <Button variant="primary" type="submit" className="flex-[2]" disabled={!draft}>{D.save}</Button>
            </div>
          </form>
        </Sheet>
      )}
    </section>
  );
}
