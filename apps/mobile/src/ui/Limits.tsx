import { useId, type JSX } from 'react';
import type { PhoneHarnessUsage, UsageHarness, UsageWindow } from '@ledge/protocol';
import { GEMINI_WASHES, HARNESS_PROVIDER, PROVIDER_MARKS } from '@ledge/ui/logos/providers';
import { copy, locale } from '../copy';
import { resetIsDate, shownUsage, span, USAGE_SHOWN_MS, usageTone } from '../model/usage';

/** A harness's logo: its provider's own mark (Claude's spark in its orange, Gemini's in its colours; OpenAI's and Cursor's follow the text colour). */
export function HarnessLogo({ harness, size = 14 }: { harness: UsageHarness; size?: number }): JSX.Element {
  const grad = `agy-${useId().replace(/:/g, '')}`;
  const { d, fill, rule } = PROVIDER_MARKS[HARNESS_PROVIDER[harness]];
  if (harness === 'agy') {
    return (
      <svg className="harness-agy inline-block flex-none" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
        <defs>
          {GEMINI_WASHES.map((w, i) => (
            <linearGradient key={i} id={`${grad}-g${i}`} gradientUnits="userSpaceOnUse" x1={w.x1} y1={w.y1} x2={w.x2} y2={w.y2}>
              <stop stopColor={w.color} /><stop offset={w.end} stopColor={w.color} stopOpacity="0" />
            </linearGradient>
          ))}
        </defs>
        <path d={d} fill={fill} />
        {GEMINI_WASHES.map((_, i) => <path key={i} d={d} fill={`url(#${grad}-g${i})`} />)}
      </svg>
    );
  }
  return <svg className={`harness-${harness} inline-block flex-none`} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path d={d} fill={fill} fillRule={rule} /></svg>;
}

/** A window's label: « 5 h », « Semaine », « Mois », a model, or a pool (« Cursor », « Autres », « Claude/GPT 5 h », « Claude/GPT sem. »). */
export function windowLabel(w: UsageWindow): string {
  const P = copy.limits;
  switch (w.kind) {
    case 'five_hour': return P.five;
    case 'seven_day': return P.week;
    case 'month': return P.month;
    case 'pool':
      if (w.pool === 'third_party_5h') return P.poolThird5;
      if (w.pool === 'third_party_week') return P.poolThirdWeek;
      return w.pool === 'other' ? P.poolOther : P.poolCursor;
    default: return P.model(w.model ?? '');
  }
}

/** Inside Antigravity CLI's grouped list, the third-party rows sit under their own sub-header and read « 5 h » / « Semaine ». */
function agyRowLabel(w: UsageWindow): string {
  const P = copy.limits;
  if (w.kind === 'pool') {
    if (w.pool === 'third_party_5h') return P.five;
    if (w.pool === 'third_party_week') return P.week;
  }
  return windowLabel(w);
}

const TONE_BG = { '': '', amber: 'bg-attention', red: 'bg-approval' } as const;
export const TONE_TEXT = { '': '', amber: 'text-attention', red: 'text-approval' } as const;

/** The gauge of a window: neutral under the PC's threshold, amber past it, red once reached. */
export function UsageGauge({ pct, alert }: { pct: number; alert: number | null }): JSX.Element {
  const tone = usageTone(pct, alert);
  return (
    <span className="block h-1.5 overflow-hidden rounded-[3px]" style={{ background: 'var(--u-track)' }}>
      <span className={`block h-full rounded-[3px] ${TONE_BG[tone]}`} style={{ width: `${Math.min(100, pct)}%`, ...(tone ? {} : { background: 'var(--u-gauge)' }) }} />
    </span>
  );
}

/** When a window starts again, said whole: « reprend à 14:30 », « reprend lundi à 09:00 », a week or more away « reprend le 1 déc. à 13:43 ». */
function resets(iso: string, now: number): string {
  const S = copy.settings;
  const d = new Date(iso);
  const time = d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  if (resetIsDate(iso, now)) return S.resetsOn(d.toLocaleDateString(locale, { day: 'numeric', month: 'short' }), time);
  return d.toDateString() === new Date(now).toDateString() ? S.resetsAt(time) : S.resetsDay(d.toLocaleDateString(locale, { weekday: 'long' }), time);
}

/** A window: its name and when it starts again, its percent on the right, its gauge under them. */
function Row({ label, w, now, alert }: { label: string; w: UsageWindow; now: number; alert: number | null }) {
  return (
    <div className="flex flex-col gap-2 py-2">
      <div className="flex flex-wrap items-baseline gap-x-2 text-body">
        <span>{label}</span>{' '}
        {w.resetsAt && <small className="text-small text-muted">{resets(w.resetsAt, now)}</small>}{' '}
        <b className={`ml-auto font-semibold tabular-nums ${TONE_TEXT[usageTone(w.pct, alert)]}`}>{copy.percent(w.pct)}</b>
      </div>
      <UsageGauge pct={w.pct} alert={alert} />
    </div>
  );
}

/** The limits of Réglages › Usage, a box per harness: its logo and name, then each window's percent and reset; reading, expired, old
 *  or unreachable say so. Nothing when the PC gives no limits. */
export function Limits({ usage: given, now, alert, fresh = true }: { usage: readonly PhoneHarnessUsage[]; now: number; alert: number | null; fresh?: boolean }): JSX.Element | null {
  const P = copy.limits;
  const usage = shownUsage(given, now, fresh);
  if (!usage.length) return null;
  const freshRead = (i: number) => given[i]!.readAt !== null && now - Date.parse(given[i]!.readAt!) <= USAGE_SHOWN_MS;
  // « Non lue »: Cursor answered without the limit (status ok, no window); the values' age is judged on the given reading.
  const unread = (i: number) => given[i]!.harness === 'cursor' && given[i]!.status === 'ok' && given[i]!.windows.length === 0 && freshRead(i);
  // PAYG: Antigravity CLI answered ok with no fixed quota windows; the values' age is judged on the given reading.
  const agyNoQuota = (i: number) => given[i]!.harness === 'agy' && given[i]!.status === 'ok' && given[i]!.windows.length === 0 && freshRead(i);
  return (
    <div role="group" aria-label={P.limitsLabel} className="flex flex-col gap-3.5">
      {usage.map((h, i) => {
        const age = h.readAt ? span(now - Date.parse(h.readAt)) : null;
        const dim = h.status === 'stale' || h.status === 'unreachable';
        const agyGrouped = h.harness === 'agy' && h.windows.some(w => w.kind === 'pool');
        const gemini = agyGrouped ? h.windows.filter(w => w.kind !== 'pool') : [];
        const third = agyGrouped ? h.windows.filter(w => w.kind === 'pool') : [];
        return (
          <div key={h.harness} data-harness={h.harness} className="flex flex-col rounded-card bg-surface px-4 py-3">
            <h3 className="mb-1 flex items-center gap-2.5 text-base font-semibold"><HarnessLogo harness={h.harness} size={20} />{P.harness[h.harness] ?? h.harness}</h3>
            {h.status === 'loading' && <p className="py-1 text-small text-muted">{P.loading}</p>}
            {h.status === 'expired' && <p className="py-1 text-small text-attention">{P.notOnPc(P.harness[h.harness] ?? h.harness)}</p>}
            {h.status === 'ok' && unread(i) && <p className="py-1 text-small text-muted">{P.unread}</p>}
            {h.status === 'ok' && agyNoQuota(i) && <p className="py-1 text-small text-muted">{P.agyNoQuota}</p>}
            {h.status !== 'loading' && h.status !== 'expired' && h.windows.length > 0 && (
              <div className={dim ? 'opacity-50' : undefined}>
                {agyGrouped ? (
                  <>
                    {gemini.length > 0 && (
                      <>
                        <div className="mt-1.5 text-small font-medium text-muted">{P.grpGemini}</div>
                        {gemini.map(w => <Row key={`${w.kind}:${w.model ?? w.pool ?? ''}`} label={windowLabel(w)} w={w} now={now} alert={alert} />)}
                      </>
                    )}
                    <div className="mt-1.5 text-small font-medium text-muted">{P.grpThird}</div>
                    {third.map(w => <Row key={`${w.kind}:${w.model ?? w.pool ?? ''}`} label={agyRowLabel(w)} w={w} now={now} alert={alert} />)}
                  </>
                ) : h.windows.map(w => <Row key={`${w.kind}:${w.model ?? w.pool ?? ''}`} label={windowLabel(w)} w={w} now={now} alert={alert} />)}
              </div>
            )}
            {h.status === 'stale' && age && <p className="py-1 text-small text-attention">{P.stale(age)}</p>}
            {h.status === 'unreachable' && <p className="py-1 text-small text-attention">{age ? P.unreach(age) : P.unreachNever}</p>}
          </div>
        );
      })}
    </div>
  );
}
