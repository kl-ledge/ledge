import type { IssueWatch } from '@ledge/protocol';
import type { ForgeRun } from '../forge/run.js';
import { rowId } from '../seatForward.js';
import { askOf, briefOf, existing, oneLine, titleOf } from './brief.js';
import type { Outbox } from './outbox.js';
import type { Issue } from './reader.js';
import { authorPrs, findRelated, type Related } from './related.js';
import { issueRid, type Given, type IssueRig } from './rig.js';
import { instructions, type KeptEntry, type KeptWatch } from './state.js';

/** What is done with one issue: compose its brief, give it, or put a feature request to the owner. */

export interface WorkDeps {
  forge: ForgeRun; rig: IssueRig; outbox: Outbox; dir: string; checkoutOf: (origin: string) => string | undefined; now: () => number;
}

const about = (issue: Issue): Pick<KeptEntry, 'title' | 'author' | 'association'> =>
  ({ title: oneLine(issue.title), author: oneLine(issue.author), association: oneLine(issue.association) });
export const entryOf = (issue: Issue, status: KeptEntry['status'], now: number): KeptEntry =>
  ({ status, at: new Date(now).toISOString(), ...about(issue) });

/** Whether a label makes an issue a feature request, which is the owner's to pick. */
export const isFeature = (watch: IssueWatch, issue: Issue): boolean =>
  issue.labels.some(l => watch.featureLabels.some(f => l.toLowerCase().startsWith(f.toLowerCase())));

export function createWork(d: WorkDeps) {
  const relatedTo = (kept: KeptWatch, n: number): Promise<Related> => {
    const { origin } = kept.watch, checkout = kept.watch.checkout ?? d.checkoutOf(origin);
    return findRelated(d.forge, { origin, ...(checkout ? { checkout } : {}) }, n);
  };

  /** The brief a seat would receive. `chosen`: the owner picked this issue, as a feature or by hand. */
  async function compose(kept: KeptWatch, issue: Issue, o: { feature: boolean; chosen: boolean }): Promise<{ title: string; text: string; review: number[]; related: Related }> {
    const { origin } = kept.watch;
    const [related, texts] = await Promise.all([relatedTo(kept, issue.number), instructions(d.dir, origin)]);
    // The owner saw a feature's pull requests before picking it: only the rest turns into a review.
    const review = o.feature ? [] : authorPrs(related, issue);
    const text = briefOf({
      issue, origin, related, review, chosen: o.chosen, instructions: o.feature ? texts.feature : review.length ? texts.review : texts.bug
    });
    return { title: titleOf(issue), text, review: review.map(p => p.number), related };
  }

  /** What giving this issue would send, and the existing work; nothing is saved. `byHand`: the owner would give it now. */
  async function preview(kept: KeptWatch, issue: Issue, byHand: boolean): Promise<{ brief: { title: string; text: string }; related: string }> {
    const entry = kept.issues[issue.number], feature = entry?.feature === true || isFeature(kept.watch, issue);
    // A pass gives neither a feature nor a skipped issue unless the owner picks it.
    const { title, text, related } = await compose(kept, issue, { feature, chosen: byHand || feature || entry?.status === 'skipped' });
    return { brief: entry?.status === 'giving' && entry.brief ? entry.brief : { title, text }, related: existing(related) };
  }

  /** Gives issue `n`; undefined when nothing was sent. Its brief is saved first, and a retry sends those bytes: `issue` is
   *  needed only the first time. */
  async function give(kept: KeptWatch, n: number, issue: Issue | undefined, chosen: boolean, may: () => boolean): Promise<Given | undefined> {
    const { origin, seat } = kept.watch;
    let entry = kept.issues[n], brief = entry?.status === 'giving' ? entry.brief : undefined;
    if (!brief) {
      if (!issue) return undefined;
      const feature = entry?.feature === true || isFeature(kept.watch, issue);
      const { review, title, text } = await compose(kept, issue, { feature, chosen });
      // Kept, it would be sent as it is: one composed while the daemon stops may have had its search for existing work cut.
      if (!may()) return undefined;
      brief = { title, text };
      // Given by hand, it is no longer to ask, nor to tell as left out.
      const { asking: _, untold: __, ...known } = entry ?? {};
      entry = {
        ...known, ...entryOf(issue, 'giving', d.now()), qitem: rowId('ext:github-issues', issueRid(origin, n)), brief,
        ...(feature ? { feature: true } : {}), ...(review.length ? { review } : {})
      };
      kept.issues[n] = entry;
      d.outbox.save();
    }
    const sent = brief;
    const given = await d.outbox.send(may, () => d.rig.give(origin, n, seat, sent));
    if (given?.ok) settle(kept, n, given.qitem);
    return given;
  }

  /** Records that OpenRig holds issue `n`'s row. */
  function settle(kept: KeptWatch, n: number, qitem: string): void {
    const { brief: _, ...entry } = kept.issues[n]!;
    kept.issues[n] = { ...entry, status: 'given', at: new Date(d.now()).toISOString(), qitem };
    d.outbox.save();
  }

  /** Puts a feature request to the owner; undefined when nothing was sent. */
  async function ask(kept: KeptWatch, issue: Issue, may: () => boolean): Promise<Given | undefined> {
    const { origin } = kept.watch;
    const text = askOf({ issue, related: await relatedTo(kept, issue.number) });
    const asked = await d.outbox.send(may, () => d.rig.ask(origin, issue.number, text, issueUrl(origin, issue.number)));
    if (asked?.ok) {
      const { asking: _, ...entry } = kept.issues[issue.number]!;
      kept.issues[issue.number] = { ...entry, ask: asked.qitem };
      d.outbox.save();
    }
    return asked;
  }

  return { give, ask, settle, preview };
}

export const issuesUrl = (origin: string): string => `https://${origin}/issues`;
export const issueUrl = (origin: string, n: number): string => `${issuesUrl(origin)}/${n}`;
