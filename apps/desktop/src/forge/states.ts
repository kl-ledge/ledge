/**
 * The MR and PR states v27 does not draw (docs/mockups/ledge-ide-prs-states.html, validated by jde on 2026-11-09): what a
 * machine's forges and daemon let the view show, and the conditions of a merge. Pure: no React, no fleet.
 */
import type { FleetForgeStatus, FleetPullRequest } from '@ledge/fleet';
import { sectionOf, type PipeStatus, type PrComment, type PrDetail } from '@ledge/protocol';

/** How a machine's requests can be read and acted on: its daemon answers and serves them, is down (the local one) or offline
 *  (another machine), or is too old to serve them (no `daemon.forge`). */
export type MachineReach = 'ok' | 'daemonDown' | 'offline' | 'outdated';
export interface MachineLike { id: string; status: 'connecting' | 'open' | 'unreachable'; daemon?: { forge?: boolean } }

export function reachOf(m: MachineLike | undefined): MachineReach {
  if (!m || m.status !== 'open') return m?.id === 'local' || !m ? 'daemonDown' : 'offline';
  return m.daemon && !m.daemon.forge ? 'outdated' : 'ok';
}

/** One line at the head of the view (states 1, 3, 4): a forge that cannot be read on a machine, or a machine whose requests are
 *  as last read (offline, daemon down) or never read (too old). */
export type ForgeLine =
  | { kind: 'missing'; machine: string; forge: FleetForgeStatus['forge']; host: string }
  | { kind: 'unauthenticated'; machine: string; forge: FleetForgeStatus['forge']; host: string }
  | { kind: 'error'; machine: string; forge: FleetForgeStatus['forge']; host: string; since: string; retryAt?: string; readAt?: string; message?: string }
  | { kind: 'offline' | 'daemonDown'; machine: string; at: number | null }
  | { kind: 'outdated'; machine: string };

/** The lines of the view's head: each machine that is not reachable (once), then each forge not `ok` on a reachable machine. */
export function forgeLines(forges: readonly FleetForgeStatus[], machines: readonly MachineLike[], readAt: (machine: string) => number | null): ForgeLine[] {
  const out: ForgeLine[] = [];
  const reach = new Map(machines.map(m => [m.id, reachOf(m)]));
  for (const m of machines) {
    const r = reach.get(m.id)!;
    if (r === 'outdated') out.push({ kind: 'outdated', machine: m.id });
    // Offline or down: said only when something was read from it before (its requests stay, dimmed).
    else if (r !== 'ok' && readAt(m.id) !== null) out.push({ kind: r, machine: m.id, at: readAt(m.id) });
  }
  for (const f of forges) {
    if (reach.get(f.machineId) !== 'ok' || f.status === 'ok') continue;
    if (f.status === 'error') out.push({ kind: 'error', machine: f.machineId, forge: f.forge, host: f.host, since: f.since ?? f.at, ...(f.retryAt ? { retryAt: f.retryAt } : {}), ...(f.readAt ? { readAt: f.readAt } : {}), ...(f.message ? { message: f.message } : {}) });
    else out.push({ kind: f.status, machine: f.machineId, forge: f.forge, host: f.host });
  }
  return out;
}

/** The CLI of a forge, and the exact command that signs it in to `host` (state 1: copied, never run by Ledge). */
export const cliOf = (forge: FleetForgeStatus['forge']): 'gh' | 'glab' => (forge === 'github' ? 'gh' : 'glab');
export const loginCommand = (forge: FleetForgeStatus['forge'], host: string): string => `${cliOf(forge)} auth login --hostname ${host}`;

/** Whether no forge at all can be read now (state 10's second text). */
export const noForgeReadable = (forges: readonly FleetForgeStatus[]): boolean => forges.length > 0 && forges.every(f => f.status !== 'ok');

/** What a merge needs (the page's « Pour fusionner »), met or not. */
export type MergeCondition =
  | { ok: true; key: 'approvals' | 'noApprovalNeeded' | 'pipeline' | 'noCi' | 'noConflict' | 'notDraft' }
  | { ok: false; key: 'draft' | 'not_open' | 'conflict' | 'pipeline_not_started' }
  | { ok: false; key: 'pipeline'; state: PipeStatus }
  | { ok: false; key: 'approvals'; missing: number }
  | { ok: false; key: 'changes_requested'; who: string[] }
  /** The forge refuses it for a reason of its own, by its code when it gives one. */
  | { ok: false; key: 'blocked'; reason?: string }
  /** A code this front does not know: shown as is (the contract). */
  | { ok: false; key: 'raw'; code: string };

const KNOWN = new Set(['draft', 'not_open', 'approvals', 'changes_requested', 'pipeline', 'pipeline_not_started', 'conflict', 'forge']);
/** The conditions of a merge, always in the same order: the approvals, the pipeline, the conflicts, the draft, then what else stops it.
 *  The daemon's codes decide; the pipeline's own state names its reason (`none` reaches the front only for a repository without any
 *  CI). An older daemon does not tell the conflicts: nothing is claimed about them. */
export function mergeConditions(pr: Pick<FleetPullRequest, 'pipeline' | 'approvals' | 'state' | 'conflict' | 'blocked'>, detail: Pick<PrDetail, 'mergeBlockers' | 'reviewers'>): MergeCondition[] {
  const b = new Set(detail.mergeBlockers);
  const out: MergeCondition[] = [];
  if (b.has('not_open')) out.push({ ok: false, key: 'not_open' });
  if (b.has('approvals')) out.push({ ok: false, key: 'approvals', missing: Math.max(1, (pr.approvals.required ?? 0) - pr.approvals.given) });
  else out.push({ ok: true, key: pr.approvals.required || pr.approvals.given ? 'approvals' : 'noApprovalNeeded' });
  if (b.has('changes_requested')) out.push({ ok: false, key: 'changes_requested', who: detail.reviewers.filter(r => r.state === 'changes').map(r => r.name) });
  if (b.has('pipeline_not_started')) out.push({ ok: false, key: 'pipeline_not_started' });
  else if (b.has('pipeline') || (pr.pipeline !== 'ok' && pr.pipeline !== 'none')) out.push({ ok: false, key: 'pipeline', state: pr.pipeline });
  else out.push({ ok: true, key: pr.pipeline === 'none' ? 'noCi' : 'pipeline' });
  if (b.has('conflict') || pr.conflict) out.push({ ok: false, key: 'conflict' });
  else if (pr.conflict === false) out.push({ ok: true, key: 'noConflict' });
  out.push(b.has('draft') || pr.state === 'draft' ? { ok: false, key: 'draft' } : { ok: true, key: 'notDraft' });
  if (b.has('forge')) out.push({ ok: false, key: 'blocked', ...(pr.blocked ? { reason: pr.blocked } : {}) });
  for (const code of b) if (!KNOWN.has(code)) out.push({ ok: false, key: 'raw', code });
  return out;
}

/** Mergeable now: every condition met. */
export const canMerge = (c: readonly MergeCondition[]): boolean => c.every(x => x.ok);

/** The filter of « MR et PR »: the active ones or all, one repository ('' for every one) and a search, kept while the window lives (App holds it). */
export interface PrsFilter { show: 'active' | 'all'; repo: string; q: string }
export const NO_PRS_FILTER: PrsFilter = { show: 'active', repo: '', q: '' };
const fold = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
/** Whether a request is in the filter's repository and holds its search: ref, title (and so its ticket), branch, author, repository; accents and case aside. */
export const matchesPr = (p: Pick<FleetPullRequest, 'repo' | 'ref' | 'title' | 'branch' | 'author'>, f: Pick<PrsFilter, 'repo' | 'q'>): boolean =>
  (!f.repo || p.repo === f.repo) && fold(`${p.ref} ${p.title} ${p.branch} ${p.author ?? ''} ${p.repo}`).includes(fold(f.q.trim()));

/** The ticket a request names in its title, else in its branch (« SHOP-142 »). */
export const ticketOf = (p: Pick<FleetPullRequest, 'title' | 'branch'>): string | undefined => {
  const at = /(?<![A-Za-z0-9])[A-Z][A-Z0-9]+-\d+(?![A-Za-z0-9])/;
  return at.exec(p.title)?.[0] ?? at.exec(p.branch)?.[0];
};
/** The other requests of its ticket, the last moved first. */
export function sameTicket<T extends Pick<FleetPullRequest, 'id' | 'url' | 'title' | 'branch' | 'updatedAt'>>(pr: T, all: readonly T[]): T[] {
  const ticket = ticketOf(pr);
  return ticket ? all.filter(p => p.id !== pr.id && p.url !== pr.url && ticketOf(p) === ticket).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) : [];
}

/** An opinion written in a comment (« Review verdict: APPROVE »), as review agents leave them. It is not an approval. */
export const opinionOf = (body: string): 'for' | 'changes' | null => {
  const m = /Review verdict:\s*\**\s*([A-Z_]+)/.exec(body);
  return m ? (m[1]!.startsWith('APPROVE') ? 'for' : 'changes') : null;
};
/** The last opinion each person wrote. */
export function opinionsOf(comments: readonly PrComment[]): Array<{ author: string; opinion: 'for' | 'changes' }> {
  const last = new Map<string, 'for' | 'changes'>();
  for (const c of [...comments].sort((a, b) => a.at.localeCompare(b.at))) { const o = opinionOf(c.body); if (o) last.set(c.author, o); }
  return [...last].map(([author, opinion]) => ({ author, opinion }));
}

export type PrTab = 'thread' | 'changes' | 'pipeline' | 'commits';
/** The tab a request opens on: its changes when the user reviews it, its pipeline when it failed, else what is said on it. */
export const firstTab = (pr: Pick<FleetPullRequest, 'roles' | 'pipeline'>): PrTab => (sectionOf(pr) === 'review' ? 'changes' : pr.pipeline === 'fail' ? 'pipeline' : 'thread');
