import type { BoardCard, BoardIssue } from '@ledge/protocol';
import { oneLine, visible } from './brief.js';
import type { Issue } from './reader.js';
import type { KeptWatch } from './state.js';
import { issueUrl } from './work.js';

/** What the Missions board shows of the issue watches (docs/mockups/ledge-issue-cards.html): the issues given, by their queue row,
 *  and those kept because their team is stopped, which have no row yet. */
export interface IssueBoard { given: ReadonlyMap<string, { issue: BoardIssue; title?: string }>; held: BoardCard[];
  /** The text of each issue held, by its card. */ texts: ReadonlyMap<string, string> }

/** An issue ready to be given whose team is stopped, `since` when. */
export interface HeldIssue { number: number; title: string; author?: string; since: string; /** What it says, once read. */ text?: string }

/** The issue a question is about, from the tag its team gives it: `issue:43`, `issue-43`, or a mission named after the issue. */
export function askedIssue(tags: readonly string[]): number | undefined {
  for (const t of tags) {
    const n = /^(?:issue[:-]|mission:(?:[\w.-]*-)?issue-)(\d{1,9})$/.exec(t)?.[1];
    if (n) return Number(n);
  }
  return undefined;
}

const TITLE_MAX = 300, TEXT_MAX = 8000;
const cut = (s: string): string => (s.length <= TITLE_MAX ? s : `${s.slice(0, TITLE_MAX - 1).replace(/[\uD800-\uDBFF]$/, '')}…`);
const issueOf = (origin: string, number: number, author: string | undefined): BoardIssue =>
  ({ number, url: issueUrl(origin, number), ...(author ? { author: author.slice(0, 100) } : {}) });

/** The issues of `left` as the board shows them, each keeping the time it began to wait. */
export function heldIssues(kept: KeptWatch, left: number[], read: ReadonlyMap<number, Issue>, before: readonly HeldIssue[], now: string): HeldIssue[] {
  return left.map(number => {
    const issue = read.get(number), known = kept.issues[number];
    const author = issue?.author ?? known?.author;
    return {
      number, title: (issue && oneLine(issue.title)) || known?.title || `#${number}`, ...(author ? { author } : {}), ...(issue?.body.trim() ? { text: visible(issue.body).trim().slice(0, TEXT_MAX) } : {}),
      since: before.find(h => h.number === number)?.since ?? now
    };
  });
}

export function issueBoard(watches: ReadonlyArray<{ kept: KeptWatch; held: readonly HeldIssue[] }>): IssueBoard {
  const given = new Map<string, { issue: BoardIssue; title?: string }>(), held: BoardCard[] = [], texts = new Map<string, string>();
  for (const { kept, held: waiting } of watches) {
    const { origin, seat } = kept.watch;
    for (const [n, e] of Object.entries(kept.issues)) {
      if (e.status === 'given' && e.qitem) given.set(e.qitem, { issue: issueOf(origin, Number(n), e.author), ...(e.title ? { title: cut(e.title) } : {}) });
    }
    for (const h of waiting) {
      const id = `issue:${origin}#${h.number}`;
      if (h.text) texts.set(id, h.text);
      held.push({
        id, column: 'waiting', kind: 'held', since: h.since, title: cut(h.title), asks: [], updates: 0,
        holder: { seat }, lead: seat,
        issue: { ...issueOf(origin, h.number, h.author), held: kept.wake?.asked ? { wokenAt: kept.wake.at } : {} }
      });
    }
  }
  return { given, held, texts };
}
