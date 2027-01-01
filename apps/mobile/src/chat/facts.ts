import type { PhoneHarnessUsage, PhoneProject, PhoneSession } from '@ledge/protocol';
import { copy } from '../copy';
import { projectName } from '../model/sessions';
import { footLimit, indicators, tokenCount } from '../model/usage';
import { windowLabel } from '../ui/Limits';

export interface Fact { label: string; value: string; tone: '' | 'amber' | 'red' }

/** What the PC knows of a session and its chat does not show: « Plus d'actions » says it. What is not known is not there. */
export function factsOf(s: PhoneSession, { now, threshold, usage, usageAlert, fresh, projects = [] }: { /** The PC's. */ projects?: readonly PhoneProject[]; now: number; threshold: number; usage: readonly PhoneHarnessUsage[] | null; usageAlert: number | null; fresh: boolean }): Fact[] {
  const F = copy.chat.facts;
  const { context } = indicators(s, now, threshold);
  const limit = footLimit(s.tool, usage, usageAlert, now, fresh);
  const facts: Fact[] = [];
  if (context) facts.push({ label: F.context, value: `${copy.chat.percent(context.pct)} · ${tokenCount(s.context!.used)} / ${tokenCount(s.context!.window)}`, tone: context.near ? 'amber' : '' });
  if (s.branch) facts.push({ label: F.branch, value: s.branch, tone: '' });
  facts.push({ label: s.branch ? F.project : F.folder, value: s.branch ? projectName(s, projects) : s.project, tone: '' });
  if (limit) facts.push({ label: F.limit(copy.limits.harnessShort[limit.harness] ?? limit.harness, windowLabel(limit.window)), value: copy.chat.percent(limit.window.pct), tone: limit.tone });
  return facts;
}
