import { z } from 'zod';
import type { IssueEntry } from '@ledge/protocol';
import { oneLine } from './brief.js';

/** Reads the state of `issue-bot.mjs`, the script the issue watch replaces, so nothing it handled is handled again. */

const at = z.string().refine(s => Number.isFinite(Date.parse(s)));
const by = <T extends z.ZodTypeAny>(entry: T) => z.record(z.string().regex(/^[1-9]\d*$/), entry).default({});
const BotSchema = z.object({
  repo: z.string().min(1).max(200), baseline: z.number().int().nonnegative(),
  sent: by(z.object({
    at, answer: z.string().optional(), closed: z.boolean().optional(), feature: z.boolean().optional(), review: z.array(z.number().int().positive()).optional()
  })),
  skipped: by(z.object({ at, author: z.string().optional(), association: z.string().optional() })),
  features: by(z.object({ at }))
});

/** `raw`: the bot's state file, parsed or as text; `repo` is `owner/name`. One odd entry refuses the whole: left out, its issue
 *  would be given a second time. The reason names the place, never the content. */
export function importBot(raw: unknown): { ok: true; repo: string; baseline: number; issues: Record<string, IssueEntry> } | { ok: false; reason: string } {
  let state = raw;
  if (typeof raw === 'string') {
    try { state = JSON.parse(raw); } catch { return { ok: false, reason: 'L’état du bot n’est pas du JSON valide.' }; }
  }
  const read = BotSchema.safeParse(state);
  if (!read.success) return { ok: false, reason: `L’état du bot a une forme inattendue à ${oneLine(read.error.issues[0]?.path.join('.') ?? '') || 'la racine'}.` };
  const { repo, baseline, sent, skipped, features } = read.data, issues: Record<string, IssueEntry> = {};
  for (const [n, e] of Object.entries(skipped)) {
    issues[n] = { status: 'skipped', at: e.at, ...(e.author ? { author: oneLine(e.author) } : {}), ...(e.association ? { association: oneLine(e.association) } : {}) };
  }
  // The bot announced these: without `asking`, no pass puts them to the owner again.
  for (const [n, e] of Object.entries(features)) issues[n] = { status: 'proposed', at: e.at, feature: true };
  for (const [n, e] of Object.entries(sent)) {
    const qitem = /qitem-[\w-]+/.exec(e.answer ?? '')?.[0];
    issues[n] = {
      status: 'given', at: e.at, ...(qitem ? { qitem } : {}), ...(e.feature ? { feature: true } : {}),
      ...(e.review?.length ? { review: e.review } : {}), ...(e.closed ? { settled: true } : {})
    };
  }
  return { ok: true, repo, baseline, issues };
}
