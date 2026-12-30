import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { COORDINATOR_SEAT, RIG_CLOSED_STATES } from '@ledge/protocol';
import { redact } from '../forge/run.js';
import type { RigRun } from '../openrig.js';
import { answerOf } from '../openrigHuman.js';
import { failure, FORWARD_MS, rowId, type SeatForwarder } from '../seatForward.js';
import type { askOf, wakeOf } from './brief.js';

/**
 * Every call the issue watch makes to OpenRig's `rig`, with an argument list and never a shell. Nothing here throws: a `rig`
 * that cannot run or refuses answers `undefined`, `null`, `false` or a reason, in French since the owner reads it.
 */

const SENDER = 'github-issues';
const SOURCE = `${SENDER}@external`;
const OWNER_SEAT = 'ledge@external';
/** What the row ids are derived from, with each row's rid. */
const BY = `ext:${SENDER}`;
/** OpenRig's refusals of a create whose id it already holds, with another body or for another party. Read from the `error` of
 *  its JSON only: other output can quote the command, and so a stranger's title. */
const ROW_EXISTS = new Set<unknown>(['qitem_body_not_saved', 'qitem_id_reuse']);

/** The rid of an issue, from which its row id is made; `origin` is `github.com/owner/name`. */
export const issueRid = (origin: string, n: number): string => `${BY}:issue:${origin.split('/').slice(-2).join(':')}:${n}`;

const CLOSED = new Set<string>(RIG_CLOSED_STATES);
/** Whether a row is over, its work done or not. */
export const closedRow = (row: { state: string; pickup?: string }): boolean =>
  row.pickup === 'terminal' || CLOSED.has(row.state);
/** The closed states that say the work was done, or went on in another row. */
const DEALT_WITH = new Set(['done', 'handed-off']);

export type Given = { ok: true; qitem: string } | { ok: false; reason: string };

export interface IssueRig {
  /** The rig's nodes; undefined when unreadable. */
  nodes(rig: string): Promise<unknown>;
  give(origin: string, n: number, seat: string, brief: { title: string; text: string }): Promise<Given>;
  ask(origin: string, n: number, ask: ReturnType<typeof askOf>, url: string): Promise<Given>;
  /** null when the row cannot be read. */
  row(qitem: string): Promise<{ state: string; pickup?: string; seat?: string; answer?: 'do' | 'later' } | null>;
  /** Whether OpenRig has a row; undefined when it does not say. */
  holds(qitem: string): Promise<boolean | undefined>;
  /** `key` is unique per occurrence, so a retry after an unknown outcome is not told twice. */
  news(text: string, url: string, key: string): Promise<boolean>;
  wake(id: string, text: ReturnType<typeof wakeOf>): Promise<boolean>;
}

/** The JSON `rig` printed, which may follow a note; undefined when there is none. */
function json(stdout: string): unknown {
  const at = stdout.search(/[[{]/);
  if (at < 0) return undefined;
  try { return JSON.parse(stdout.slice(at)) as unknown; } catch { return undefined; }
}
const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null ? v as Record<string, unknown> : {});
const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

/** `tmp`: where the files given to `rig` are written, in a private folder removed after the call. */
export function createIssueRig(run: RigRun, forward: SeatForwarder, tmp: string = tmpdir()): IssueRig {
  /** One `rig queue create` under `id`, each entry of `files` given as a file; a row already there is a success. */
  async function create(destination: string, id: string, summary: string, files: Record<string, string>, more: string[] = []): Promise<Given> {
    let dir: string | undefined;
    try {
      dir = await mkdtemp(join(tmp, 'ledge-issues-'));
      const given: string[] = [];
      for (const [flag, content] of Object.entries(files)) {
        const path = join(dir, flag.slice(2));
        await writeFile(path, content, { mode: 0o600 });
        given.push(flag, path);
      }
      const r = await run(['queue', 'create', '--source', SOURCE, '--destination', destination, '--id', id, '--summary', summary, ...given, ...more, '--json'], FORWARD_MS);
      if (r.code === 0 || ROW_EXISTS.has(obj(json(r.stdout)).error)) return { ok: true, qitem: id };
      return { ok: false, reason: redact(failure(r)) };
    } catch (e) {
      return { ok: false, reason: redact(`fichier temporaire impossible (${(e as NodeJS.ErrnoException).code ?? (e as Error).message})`) };
    } finally {
      // A folder that cannot be removed does not undo what OpenRig took.
      if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  }

  const rig: IssueRig = {
    async nodes(name) {
      const r = await run(['ps', '--nodes', '--json', '--full', '--rig', name], FORWARD_MS);
      return r.code === 0 ? json(r.stdout) : undefined;
    },
    async give(origin, n, seat, brief) {
      const id = rowId(BY, issueRid(origin, n));
      const given = await forward.task(seat, { name: SENDER, source: SENDER }, brief.title, brief.text, id);
      if (given.ok) return { ok: true, qitem: given.qitem };
      if (!given.reused) return { ok: false, reason: redact(given.reason) };
      // The same id with another body for this seat is this issue already given, edited since.
      const row = await rig.row(id), there = row?.seat;
      if (row && (there === seat || (there && DEALT_WITH.has(row.state)))) return { ok: true, qitem: id };
      if (!row || !there) return { ok: false, reason: redact(`${given.reason} (ligne illisible)`) };
      const back = `remets ce siège (ledge issues edit ${origin} --to ${there})`;
      return { ok: false, reason: redact(CLOSED.has(row.state)
        ? `la ligne ${id}, donnée à ${there}, a été close sans que le travail soit fait (${row.state}) : ${back} et relance-le, ` +
          'ou clos cette ligne comme faite si l’issue est réglée'
        : `OpenRig garde la ligne ${id} pour ${there}, pas pour ${seat} : ${back}, ou clos la ligne ${id} comme faite si l’issue est réglée`) };
    },
    ask(origin, n, ask, url) {
      return create(OWNER_SEAT, rowId(BY, `ask:${issueRid(origin, n)}`), ask.summary,
        { '--body-file': ask.body, '--human-questions-file': JSON.stringify(ask.questions) }, ['--evidence-ref', url]);
    },
    async row(qitem) {
      const r = await run(['queue', 'show', qitem, '--json'], FORWARD_MS);
      const row = obj(r.code === 0 ? json(r.stdout) : undefined);
      const state = str(row.state);
      if (!state) return null;
      const pickup = str(obj(row.pickup).state), seat = str(row.destinationSession), said = answerOf(row.humanAnswers, 'issue');
      // « Plus tard » and words of the owner's own both leave the request for later.
      const answer = said ? (said.kind === 'option' && said.id === 'do' ? 'do' : 'later') : undefined;
      return { state, ...(pickup ? { pickup } : {}), ...(seat ? { seat } : {}), ...(answer ? { answer } : {}) };
    },
    async holds(qitem) {
      const r = await run(['queue', 'show', qitem, '--json'], FORWARD_MS);
      if (r.code !== 0) return obj(json(r.stdout)).error === 'qitem_not_found' ? false : undefined;
      return str(obj(json(r.stdout)).state) ? true : undefined;
    },
    async news(text, url, key) {
      const told = await create(OWNER_SEAT, rowId(BY, `news:${key}`), text.split('\n')[0]!, { '--body-file': text },
        ['--human-intent', 'update', '--evidence-ref', url]);
      return told.ok;
    },
    async wake(id, text) {
      return (await create(COORDINATOR_SEAT, id, text.summary, { '--body-file': text.body }, ['--tags', 'ledge-wake'])).ok;
    }
  };
  return rig;
}
