import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CONTEXT_NEAR, CONTEXT_NEAR_MAX, CONTEXT_NEAR_MIN, DEFAULT_DEVICE_PREFS, type DevicePrefs, type MutableNotification } from '@ledge/protocol';
import { copy, locale } from '../copy';
import { setReducedMotion, useReducedMotion } from '../motion';
import { useMobile, type MobileStore } from '../state/store';
import { SettingRow, SettingsBox, SettingsNote, SettingsTitle, ValueRow } from '../settings/kit';
import { Switch } from '../ui/Switch';
import { useNow } from '../useNow';

const S = copy.settings;
/** A button of a row, 44 px high, on the box's own colour. */
const PICK = 'inline-flex min-h-11 flex-1 items-center justify-center rounded-control border border-input px-3 text-body font-medium whitespace-nowrap active:bg-raised disabled:opacity-45';
/** « Contexte max »: 50 % to 95 %, by 5, as the desktop offers it. */
export const NEARS = Array.from({ length: Math.round((CONTEXT_NEAR_MAX - CONTEXT_NEAR_MIN) * 20) + 1 }, (_, i) => Math.round((CONTEXT_NEAR_MIN + i * 0.05) * 100));
// « Le point de Ledge » and « Réponse de Ledge » left with the chat (#40, docs/mockups/ledge-remove-chat-p2.html, card 8); their
// prefs stay in the device's settings, read and ignored, so an older phone is not refused (D12).
const KINDS = ['decision'] as const satisfies readonly MutableNotification[];

/** When a pause of `kind` started at `at` ends: in an hour, in four, or tomorrow at 8:00 (local time). */
export function pauseEnd(kind: 'hour' | 'four' | 'morning', at: Date): Date {
  if (kind === 'hour') return new Date(at.getTime() + 3_600_000);
  if (kind === 'four') return new Date(at.getTime() + 4 * 3_600_000);
  const d = new Date(at);
  d.setDate(d.getDate() + 1);
  d.setHours(8, 0, 0, 0);
  return d;
}

/** The end of a pause as the user reads it: its time, « demain » before it when it is not today. */
export function shownUntil(until: Date, now: Date): string {
  const time = until.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  if (until.toDateString() === now.toDateString()) return time;
  const tomorrow = new Date(now); tomorrow.setDate(tomorrow.getDate() + 1);
  return until.toDateString() === tomorrow.toDateString() ? S.tomorrow(time) : `${until.toLocaleDateString(locale, { day: 'numeric', month: 'short' })} ${time}`;
}

/**
 * This device's settings as the controls show them: the last change sent while one waits (so a second change builds on the
 * first), else the PC's. A change the PC does not take is said once, and the controls go back to the PC's.
 */
function usePrefs(store: MobileStore) {
  const state = useMobile(store);
  const [pending, setPending] = useState<DevicePrefs | null>(null);
  const [failed, setFailed] = useState(false);
  const last = useRef(0);
  const live = useRef(true);
  useEffect(() => () => { live.current = false; }, []);
  const prefs = pending ?? state.device?.prefs ?? DEFAULT_DEVICE_PREFS;
  const send = (next: DevicePrefs) => {
    const turn = ++last.current;
    setPending(next); setFailed(false);
    void store.setDevicePrefs(next).then(r => {
      if (!live.current || turn !== last.current) return;
      setPending(null);
      if (r.status !== 'applied') setFailed(true);
    });
  };
  return { prefs, send, failed, fresh: state.fresh };
}

/**
 * Réglages › Notifications: the device's own switch (`children`, a row), then, once it is on, which kinds come to this device, and
 * a pause of them all. Only the switch for an older PC.
 */
export function NotificationPrefs({ store, children }: { store: MobileStore; children?: ReactNode }) {
  const state = useMobile(store);
  const p = usePrefs(store);
  const now = useNow();
  const { prefs } = p;
  const on = !!state.daemon?.settings && !!state.device?.prefs && state.device.push === 'on';
  if (!on && !children) return null;
  const until = prefs.quietUntil !== null ? new Date(prefs.quietUntil) : null;
  const paused = until !== null && until.getTime() > now;
  const pause = (kind: 'hour' | 'four' | 'morning') => p.send({ ...prefs, quietUntil: pauseEnd(kind, new Date(now)).toISOString() });
  return (
    <>
      <SettingsTitle id="notify-here">{S.here}</SettingsTitle>
      <SettingsBox>
        {children}
        {on && KINDS.map(k => (
          <SettingRow key={k} label={S.notify[k]} hint={S.notify[`${k}Hint`]}>
            {d => <Switch on={prefs.notify[k]} label={S.notify[k]} describedBy={d} disabled={!p.fresh} onChange={next => p.send({ ...prefs, notify: { ...prefs.notify, [k]: next } })} />}
          </SettingRow>
        ))}
      </SettingsBox>
      {on && <>
        <SettingsTitle id="notify-pause">{S.pause}</SettingsTitle>
        <SettingsBox>
          <div className="flex flex-col gap-3 px-4 py-3.5">
            {/* Always there, so a pause that starts is announced. */}
            <p role="status" className={`text-small ${paused ? 'text-attention' : 'text-muted'}`}>{paused ? S.pausedUntil(shownUntil(until, new Date(now))) : S.pauseHint}</p>
            <div className="flex flex-wrap gap-2">
              {paused
                ? <button type="button" disabled={!p.fresh} onClick={() => p.send({ ...prefs, quietUntil: null })} className={PICK}>{S.resume}</button>
                : (['hour', 'four', 'morning'] as const).map(k => (
                  <button key={k} type="button" aria-label={S.pauseLabel[k]} disabled={!p.fresh} onClick={() => pause(k)} className={PICK}>{S.pauseFor[k]}</button>
                ))}
            </div>
          </div>
        </SettingsBox>
      </>}
      {p.failed && <p role="alert" className="px-1 text-small text-danger-fg">{S.failed}</p>}
    </>
  );
}

/** « Contexte max », the PC's threshold, shared with every front; on Réglages › Usage. Nothing from an older PC. */
export function LedgePrefs({ store }: { store: MobileStore }) {
  const state = useMobile(store);
  const [near, setNear] = useState<number | null>(null);
  const [nearFailed, setNearFailed] = useState(false);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  if (!state.daemon?.settings || !state.device?.prefs) return null;
  const shownNear = Math.round((near ?? state.device.contextNear ?? CONTEXT_NEAR) * 100);
  const chooseNear = (pct: number) => {
    setNear(pct / 100); setNearFailed(false);
    void store.setContextNear(pct / 100).then(r => {
      if (!live.current) return;
      setNear(null);
      if (r.status !== 'applied') setNearFailed(true);
    });
  };
  return (
    <>
      <SettingsBox>
        <SettingRow label={S.context} hint={S.contextHint}>
          {d => (
            <select className="min-h-11 flex-none rounded-[11px] border border-input bg-sidebar px-3 text-base text-fg disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-info" aria-label={S.context} aria-describedby={d} disabled={!state.fresh || near !== null} value={shownNear} onChange={e => chooseNear(Number(e.target.value))}>
              {NEARS.map(n => <option key={n} value={n}>{copy.percent(n)}</option>)}
            </select>
          )}
        </SettingRow>
      </SettingsBox>
      {!state.fresh && <SettingsNote>{S.offline}</SettingsNote>}
      {nearFailed && <p role="alert" className="px-1 text-small text-danger-fg">{S.failed}</p>}
    </>
  );
}

/** « Réduire les animations »: this device's own, kept in the browser. */
export function MotionRow() {
  const reduced = useReducedMotion();
  return (
    <SettingRow label={S.motion} hint={S.motionHint}>
      {d => <Switch on={reduced} label={S.motion} describedBy={d} onChange={setReducedMotion} />}
    </SettingRow>
  );
}

/** « Réglé sur le PC »: what a device sees but never changes, by design (a phone does not widen its own rights). */
export function ManagedOnPc({ store }: { store: MobileStore }) {
  const daemon = useMobile(store).daemon;
  return (
    <section aria-labelledby="managed-title" className="flex flex-col gap-3.5">
      <SettingsTitle id="managed-title">{S.managed}</SettingsTitle>
      {daemon?.terminal && <SettingsBox><ValueRow label={S.terminal} value={daemon.terminalInput ? S.allowed : S.notAllowed} /></SettingsBox>}
      <SettingsNote>{S.managedBody}</SettingsNote>
    </section>
  );
}
