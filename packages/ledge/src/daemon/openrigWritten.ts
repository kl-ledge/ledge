import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { renameRetry } from '../fs-retry.js';

/*
 * What the person wrote to a seat from a Missions card (« Écrire », docs/mockups/ledge-missions-answer.html, its send()). OpenRig keeps
 * no trace of a message typed into a seat's terminal, so the card's « Historique » would never show it: Ledge keeps each one it sent,
 * with the card, the row it was about and the seat, and gives it back in that card's thread. Kept on disk (`~/.ledge/openrig/
 * card-written.json`, 0600) so a daemon that starts again still shows it.
 */

/** At most this many are kept, the latest: a card's History reads a day or two of them, far fewer. */
export const WRITTEN_MAX = 500;

export interface Written {
  at: string;
  /** The card it was written from, as the front named it (a row's id or `mission:<id>`). */ card: string;
  /** The row it was about: the card's open row when it was sent. */ row: string;
  /** The seat it was sent to. */ to: string;
  /** The person's words alone, without the line telling the seat how to answer. */ text: string;
}

export interface WrittenDeps {
  /** The file kept; `load`/`save` replace it in tests. */ path?: string;
  load?: () => Promise<string | null>;
  save?: (text: string) => Promise<void>;
}
export interface WrittenStore {
  add(w: Written): Promise<void>;
  /** What was written from that card or about one of its rows, oldest first. */ of(card: string, rows: ReadonlySet<string>): Promise<Written[]>;
}

const isWritten = (v: unknown): v is Written => {
  const o = v as Record<string, unknown> | null;
  return !!o && typeof o === 'object' && ['at', 'card', 'row', 'to', 'text'].every(k => typeof o[k] === 'string');
};

function parse(text: string | null): Written[] {
  if (text === null) return [];
  try {
    const j = JSON.parse(text) as { written?: unknown };
    return Array.isArray(j.written) ? j.written.filter(isWritten) : [];
  } catch { return []; } // unreadable: the cards show the rest of their History
}

/** Writes the whole file anew and renames it over the old one, so a crash leaves the old or the new, never half. */
async function saveFile(path: string, text: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const tmp = `${path}.tmp`;
  await writeFile(tmp, text, { mode: 0o600 });
  await renameRetry(tmp, path);
}

export function createWritten(deps: WrittenDeps): WrittenStore {
  const load = deps.load ?? (() => (deps.path ? readFile(deps.path, 'utf8').catch(() => null) : Promise.resolve(null)));
  const save = deps.save ?? ((text: string) => (deps.path ? saveFile(deps.path, text) : Promise.resolve()));
  let all: Promise<Written[]> | undefined;
  // Writes go one after another, so two questions sent at once both end up in the file.
  let writing: Promise<void> = Promise.resolve();
  const loaded = () => (all ??= load().then(parse, () => []));
  return {
    async add(w) {
      const list = await loaded();
      list.push(w);
      if (list.length > WRITTEN_MAX) list.splice(0, list.length - WRITTEN_MAX);
      const text = JSON.stringify({ v: 1, written: list });
      // A write that fails loses the question for the next daemon only: this one keeps it in memory.
      writing = writing.then(() => save(text)).catch(() => {});
      await writing;
    },
    async of(card, rows) {
      return (await loaded()).filter(w => w.card === card || rows.has(w.row)).sort((a, b) => a.at.localeCompare(b.at));
    }
  };
}
