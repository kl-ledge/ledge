import { useState } from 'react';
import { copy } from '../copy';
import { disablePush, enablePush, pushSupport, type EnableResult } from '../push/subscribe';
import { href, navigate } from '../router';
import { useMobile, type MobileStore } from '../state/store';
import { SettingRow } from '../settings/kit';
import { Button } from '../ui/Button';
import { Notice } from '../ui/Notice';
import { OUTLINE, PRIMARY } from '../ui/Board';
import { Switch } from '../ui/Switch';

const N = copy.notifications;

const failure = (r: EnableResult): string | null =>
  r === 'denied' ? N.denied : r === 'unsupported' ? N.unsupported : r === 'unavailable' ? N.noPush : r === 'failed' ? N.failed : null;

/** Turning notifications on or off, and what went wrong. Nothing for a PC that does not say (`device.push` absent). */
function useNotifications(store: MobileStore, fetchImpl?: typeof fetch) {
  const push = useMobile(store).device?.push;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // The permission is asked inside the tap: `enablePush` calls it before anything is awaited.
  const enable = async (): Promise<EnableResult> => {
    if (busy) return 'failed';
    setBusy(true);
    setProblem(null);
    const r = await enablePush(store, fetchImpl);
    setBusy(false);
    setProblem(failure(r));
    return r;
  };
  const disable = async () => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    await disablePush(store);
    setBusy(false);
  };
  return { push, busy, problem, enable, disable };
}

/** The first row of Réglages › Notifications: this device's own switch, and what stands in its way. */
export function NotificationsRow({ store, fetchImpl }: { store: MobileStore; fetchImpl?: typeof fetch }) {
  const n = useNotifications(store, fetchImpl);
  if (!n.push) return null;
  const S = copy.settings;
  const on = n.push === 'on';
  const hint = n.push === 'unavailable' ? N.noPush : n.push === 'stale' ? N.stale : on ? S.notify.always : undefined;
  return (
    <SettingRow label={S.notifications} hint={hint} below={<>
      {n.push === 'stale' && <Button size="sm" className="self-start" disabled={n.busy} onClick={() => { void n.enable(); }}>{N.enable}</Button>}
      {n.problem && <Notice title={n.problem} tone="warning" role="alert" />}
    </>}>
      {d => n.push !== 'unavailable' && <Switch on={on} label={S.notifications} describedBy={d} disabled={n.busy} onChange={next => { void (next ? n.enable() : n.disable()); }} />}
    </SettingRow>
  );
}

/** Whether the step is worth showing: the PC can push, nothing is on yet, and this browser can. */
export const offersNotifications = (push: 'on' | 'off' | 'stale' | 'unavailable' | undefined): boolean =>
  (push === 'off' || push === 'stale') && pushSupport() !== 'unsupported';

/** The step after « Protéger les accords »: « Être prévenu quand un agent attend », then the way to the inbox. */
export function NotifyStep({ store, onDone, fetchImpl, body = N.body }: { store: MobileStore; onDone: () => void; fetchImpl?: typeof fetch; /** After a recovery: the reinstall switched them off. */ body?: string }) {
  const n = useNotifications(store, fetchImpl);
  const fresh = useMobile(store).fresh;
  const go = () => {
    void n.enable().then(r => { if (r === 'on') { navigate({ name: 'sessions' }); onDone(); } });
  };
  return (
    <>
      <section aria-labelledby="notify-title" className="flex flex-col gap-3 rounded-card bg-surface p-4">
        <h2 id="notify-title" className="text-title leading-[1.35] font-semibold">{N.title}</h2>
        <p className="text-body leading-[1.6] text-muted">{body}</p>
        {n.problem && <Notice title={n.problem} tone="warning" role="alert" />}
        <button type="button" disabled={n.busy || !fresh} onClick={go} className={PRIMARY}>{n.busy ? N.working : fresh ? N.enable : N.waiting}</button>
      </section>
      <a href={href({ name: 'sessions' })} onClick={onDone} className={OUTLINE}>{N.later}</a>
    </>
  );
}
