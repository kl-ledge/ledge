import { chmodSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { IssueEntrySchema, IssueWatchSchema, type IssueWatch, type IssueWatchView } from '@ledge/protocol';
import { forgeOf, redact } from '../forge/run.js';
import { jsonJournal, type Journal } from '../journal.js';

/** What the issue watch keeps on disk (`~/.ledge/issues.json`) and reads of the owner's instruction files. */

/** A problem raised at `at`, by key: `untold` until its news is known to be taken, `over` once it ended and that is still to be
 *  told. `cleared` is the text of that end, absent when an end needs no news. `issues` are those it is about, held for `cause`. */
const ToldSchema = z.record(z.string(), z.object({
  at: z.string(), cleared: z.string().optional(), text: z.string().optional(), untold: z.literal(true).optional(), over: z.string().optional(),
  issues: z.array(z.number().int().positive()).optional(), cause: z.string().optional()
}));
/** `asking`: the owner's decision is not known to be put yet. `untold`: the news of an issue skipped, or
 *  given and then gone from OpenRig, is not known to be taken. */
const KeptEntrySchema = IssueEntrySchema.extend({ asking: z.literal(true).optional(), untold: z.literal(true).optional() });
/** `floor`: every issue at or below it is settled, known from a complete read or left to the owner. It rises, and goes down
 *  only under an issue opened again. `wake` is the request to start a stopped rig, `asked` once OpenRig took it. A `removed`
 *  watch keeps its record, so adding it again gives nothing twice. */
const KeptWatchSchema = z.object({
  watch: IssueWatchSchema, baseline: z.number().int().nonnegative().optional(), floor: z.number().int().nonnegative().optional(),
  issues: z.record(z.string(), KeptEntrySchema), told: ToldSchema,
  wake: z.object({ id: z.string(), at: z.string(), asked: z.literal(true).optional() }).optional(), removed: z.literal(true).optional()
});
/** `watches` is keyed by origin; `told` holds the machine's own problems, which no watch owns. */
const KeptStateSchema = z.object({ v: z.literal(1), watches: z.record(z.string(), KeptWatchSchema), told: ToldSchema.optional() });
export type Told = z.infer<typeof ToldSchema>;
export type KeptEntry = z.infer<typeof KeptEntrySchema>;
export type KeptWatch = z.infer<typeof KeptWatchSchema>;
export type KeptState = z.infer<typeof KeptStateSchema>;

export type Loaded = { ok: true; state: KeptState } | { ok: false; error: string };

/** The file holds strangers' issue text and what the owner works on: it is theirs alone to read. */
const PRIVATE = 0o600;

/** Only a missing file is an empty state: one that cannot be read, or is half-written, is an error, since starting over would
 *  take a new baseline and drop the issues in between without a word. The owner reads the reason, so it is French and never
 *  quotes the file, which holds strangers' issue text. A file others could read is tightened. */
export function loadIssues(path: string): Loaded {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch (e) {
    const { code } = e as NodeJS.ErrnoException;
    if (code === 'ENOENT') return { ok: true, state: { v: 1, watches: {} } };
    return { ok: false, error: `lecture impossible (${code})` };
  }
  // Its rights are no reason to stop the watch.
  try { chmodSync(path, PRIVATE); } catch { /* the next write sets them */ }
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { ok: false, error: 'JSON invalide' }; }
  const read = KeptStateSchema.safeParse(raw);
  if (read.success) return { ok: true, state: read.data };
  return { ok: false, error: `forme inattendue à ${read.error.issues[0]?.path.join('.') || 'la racine'}` };
}

/** The writer of that file. A caller reads through `loadIssues` first and saves nothing when it failed. */
export function issuesJournal(path: string): Journal<KeptState> & { flush(): Promise<void> } {
  return jsonJournal<KeptState>(path, 'issues', raw => KeptStateSchema.safeParse(raw).data, { mode: PRIVATE });
}

/** A watch with the defaults of the spec (§5) for what `input` leaves out. */
export function newWatch(input: Partial<IssueWatch> & { origin: string; seat: string }): IssueWatch {
  const asked = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined));
  return IssueWatchSchema.parse({
    authors: 'collaborators', featureLabels: ['enhancement', 'feature'], graceMinutes: 15, perPass: 3, staleHours: 2,
    wake: 'coordinator', state: 'on', ...asked
  });
}

/** A GitHub repository as a watch names it, `github.com/owner/name`, from a remote URL or that form; null for anything else. */
export function normalOrigin(s: string): string | null {
  const remote = s.trim();
  const forge = forgeOf(/^github\.com\//i.test(remote) ? `https://${remote}` : remote);
  return forge?.host === 'github.com' && forge.path.split('/').length === 2 ? `${forge.host}/${forge.path}` : null;
}

/** The instructions Ledge ships, French because the daemon knows no language. The owner's files replace them. */
const DEFAULTS = {
  bug: [
    '1. Vérifie qu’aucun travail n’existe déjà pour l’issue #{number} ({url}) : PR, branches, worktrees, tâches en cours. S’il existe, repars de là ou signale-le.',
    '2. Reproduis le problème à partir de la branche principale, avec un test qui échoue quand c’est possible.',
    '3. Rapporte au propriétaire : reproduit ou non, la cause, le correctif proposé.',
    '4. Ne change rien avant son accord.'
  ].join('\n'),
  feature: [
    '1. Vérifie qu’aucun travail n’existe déjà pour l’issue #{number} ({url}) : PR, branches, worktrees, tâches en cours. S’il existe, repars de là ou signale-le.',
    '2. Lis l’issue et le code, puis découpe le travail en étapes.',
    '3. Rapporte au propriétaire le plan et les questions ouvertes.',
    '4. Ne change rien avant son accord.'
  ].join('\n'),
  review: [
    '1. Vérifie qu’aucun autre travail que {prs} n’existe pour l’issue #{number} ({url}) : PR, branches, worktrees, tâches en cours.',
    '2. Relis {prs} : le diff, ses tests, et si l’issue est vraiment réglée.',
    '3. Rapporte au propriétaire un verdict : à fusionner, ou les points à corriger.',
    '4. Ne change rien et ne publie rien sur GitHub avant son accord.'
  ].join('\n')
};

/** A watch's three instruction texts, from `<dir>/<owner>--<name>/`, `origin` being normalized. A missing file gives the
 *  default; so does an unreadable one, which `files` then says. */
export async function instructions(dir: string, origin: string): Promise<{ bug: string; feature: string; review: string; files: IssueWatchView['instructions'] }> {
  const [, owner, name] = origin.split('/');
  const read = async (kind: keyof typeof DEFAULTS): Promise<{ text: string; file: IssueWatchView['instructions'][number] }> => {
    const file = join(dir, `${owner}--${name}`, `${kind}.md`);
    try {
      return { text: await readFile(file, 'utf8'), file: { file, own: true } };
    } catch (e) {
      const missing = (e as NodeJS.ErrnoException).code === 'ENOENT';
      return { text: DEFAULTS[kind], file: { file, own: false, ...(missing ? {} : { error: redact((e as Error).message) }) } };
    }
  };
  const [bug, feature, review] = await Promise.all([read('bug'), read('feature'), read('review')]);
  return { bug: bug.text, feature: feature.text, review: review.text, files: [bug.file, feature.file, review.file] };
}
