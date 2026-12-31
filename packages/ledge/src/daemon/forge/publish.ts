import type { ForgeAction, PrText } from '@ledge/protocol';
import { log } from '../../log.js';
import type { ForgeDesk } from './desk.js';
import { BRANCH, ForgeUnsure, isOwn, onLine, type ForgeReviewer, type ReviewView } from './review.js';
import type { ForgeRepo } from './run.js';
import { ForgeError, ForgeRefusal } from './types.js';

/**
 * Sends a review text by text (spec 2026-12-31-mr-pr, §6). Nothing goes twice: a text is marked on the disk before it goes and once it
 * went; one whose sending was not answered is looked for on the request before it is sent again. Nothing goes when the head has moved.
 */

/** How long a text whose sending was not answered is left alone when the request does not show it: the forge may still be taking it. */
export const UNSURE_WAIT_MS = 30_000;

export type Publish = Extract<ForgeAction, { kind: 'publish' }>;
export interface Publisher { publish(prId: string, action: Publish): Promise<{ command: string }> }

export function createPublisher(deps: {
  desk: ForgeDesk; now?: () => number;
  forge: { /** Where a request is, read by this machine or not. */ reviewOf(prId: string): Promise<{ repo: ForgeRepo; number: number; reviewer: ForgeReviewer }>;
    /** The request changed: what was read of it is old. */ touched(prId: string): void };
}): Publisher {
  const { desk, forge } = deps, now = deps.now ?? Date.now;
  const going = new Set<string>();

  /** The unsure texts the request shows become sent; gives the others. */
  async function settle(view: ReviewView, texts: readonly PrText[]): Promise<PrText[]> {
    const all = desk.texts(view.url);
    // What is on the forge is one text's only, but for a review that holds several general ones.
    const claimed = new Set(all.flatMap(t => (t.state === 'sent' && t.forgeId ? [t.forgeId] : [])));
    const left: PrText[] = [];
    for (const t of texts) {
      const since = all.find(x => x.id === t.id)?.sentAt ?? now();
      const own = view.own.filter(o => (o.shared || !claimed.has(o.id)) && isOwn(o, t, since));
      const found = own.find(o => onLine(o, t)) ?? own[0];
      if (!found) { left.push(t); continue; }
      claimed.add(found.id);
      await keep(view.url, [t.id], { state: 'sent', forgeId: found.id });
    }
    return left;
  }
  /** What already happened on the forge: told even when the disk refuses it, the file then saying « sending », read as unsure. */
  async function keep(url: string, ids: string[], change: Parameters<ForgeDesk['mark']>[2]): Promise<void> {
    await desk.mark(url, ids, change, true).catch(e => log(`forge desk: a sent text not kept: ${(e as Error).message}`));
  }

  /** Opens the request a text describes, with the owner's title and words. */
  async function open(url: string, repo: ForgeRepo, reviewer: ForgeReviewer, t: PrText): Promise<void> {
    if (t.at.kind !== 'request') return;
    const { branch, target, title } = t.at;
    await desk.mark(url, [t.id], { state: 'sending', sentAt: now() });
    try {
      if (!BRANCH.test(branch) || !BRANCH.test(target) || branch === target) throw new ForgeRefusal('invalid', 'not a branch to open a request from');
      await keep(url, [t.id], { state: 'sent', forgeId: await reviewer.open(repo, { branch, target, title: title.replace(/\s+/g, ' ').trim(), body: t.body }) });
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      await keep(url, [t.id], { state: e instanceof ForgeUnsure ? 'unsure' : 'failed', error });
      throw e instanceof ForgeUnsure ? new ForgeError('error', error) : e;
    }
  }

  async function send(repo: ForgeRepo, number: number, reviewer: ForgeReviewer, action: Publish): Promise<void> {
    const view = await reviewer.view(repo, number);
    if (view.headSha !== action.headSha) throw new ForgeRefusal('stale', 'the request has new commits since you saw it');
    if (!view.open) throw new ForgeRefusal('not_offered', 'the request is not open');
    if (view.blocked) throw new ForgeRefusal('not_offered', view.blocked);
    if (!view.verdicts.includes(action.verdict) && view.given !== action.verdict) throw new ForgeRefusal('not_offered', 'the forge does not offer you this verdict here');
    if (action.verdict === 'comment' && !action.texts.length) throw new ForgeRefusal('invalid', 'nothing to publish');
    const url = view.url, all = desk.texts(url);
    const named = [...new Set(action.texts)].map(id => all.find(t => t.id === id));
    if (named.some(t => !t || t.state === 'proposed' || t.state === 'dropped')) throw new ForgeRefusal('invalid', 'only the texts kept in the review can be published');
    let todo = (named as PrText[]).filter(t => t.state !== 'sent');
    if (todo.some(t => t.at.kind === 'line' && t.headSha !== action.headSha && t.state !== 'unsure')) throw new ForgeRefusal('stale', 'a line comment was written on another commit');
    const release = desk.hold(url, todo.map(t => t.id));
    try {
      const unsure = todo.filter(t => t.state === 'unsure' && t.at.kind !== 'request');
      const lost = unsure.length ? await settle(view, unsure) : [];
      if (lost.some(t => now() - (all.find(x => x.id === t.id)?.sentAt ?? 0) < UNSURE_WAIT_MS)) throw new ForgeRefusal('busy', 'the forge did not answer: the request does not show the text yet, try again in a moment');
      // Read again after a while and still not there: it did not go, and the owner may change it again.
      if (lost.length) await keep(url, lost.map(t => t.id), { state: 'failed', error: 'the forge did not take it' });
      if (lost.some(t => t.at.kind === 'line' && t.headSha !== action.headSha)) throw new ForgeRefusal('stale', 'a line comment was written on another commit');
      todo = todo.filter(t => t.state !== 'unsure' || t.at.kind === 'request' || lost.includes(t));
      let went = 0;
      const requests = todo.filter(t => t.at.kind === 'request');
      todo = todo.filter(t => t.at.kind !== 'request');
      /** The last commit, when it was read since the last call. */
      let head: string | undefined = view.headSha;
      for (const step of reviewer.steps(repo, number, view, todo, action.verdict)) {
        const texts = todo.filter(t => step.texts.includes(t.id));
        // A push may come while a review goes: nothing more is said of a commit that is no longer the last.
        const at: string | Error = head ?? await reviewer.head(repo, number).catch((e: unknown) => (e instanceof Error ? e : new Error(String(e))));
        head = undefined;
        if (at !== action.headSha) {
          const why = at instanceof Error ? at : new ForgeRefusal('stale', 'the request has new commits since you saw it');
          throw texts.length || !went ? why : new ForgeRefusal('verdict_failed', why.message);
        }
        // On the disk first: a daemon that stops from here on finds the text unsure, never kept.
        if (texts.length) await desk.mark(url, step.texts, { state: 'sending', sentAt: now() });
        try {
          const ids = await step.run();
          for (const t of texts) await keep(url, [t.id], { state: 'sent', forgeId: ids[t.id] });
        } catch (e) {
          const message = e instanceof Error ? e.message : String(e);
          if (e instanceof ForgeUnsure) {
            if (texts.length) await keep(url, step.texts, { state: 'unsure', error: message });
            const again = await reviewer.view(repo, number).catch(() => null);
            const missing = again && texts.length ? await settle(again, texts) : texts;
            // A call takes all its texts and its verdict, or nothing.
            if (again && !missing.length && (texts.length || again.given === action.verdict)) { head = again.headSha; went += texts.length; continue; }
          } else if (texts.length) await keep(url, step.texts, { state: 'failed', error: message });
          if (texts.length) throw e instanceof ForgeUnsure ? new ForgeError('error', message) : e;
          if (e instanceof ForgeRefusal && e.code === 'stale' && !went) throw e;
          throw new ForgeRefusal('verdict_failed', message);
        }
        went += texts.length;
      }
      // Last, as it names what the review says. One whose answer was lost is asked again: the forge has one open request for a branch.
      for (const t of requests) await open(url, repo, reviewer, t);
    } finally { release(); }
  }

  return {
    async publish(prId, action) {
      const { repo, number, reviewer } = await forge.reviewOf(prId);
      const key = `${repo.host}/${repo.path}#${number}`.toLowerCase();
      if (going.has(key)) throw new ForgeRefusal('busy', 'this review is already being published');
      going.add(key);
      try { await send(repo, number, reviewer, action); }
      finally { going.delete(key); forge.touched(prId); }
      return { command: `${repo.cli} api  # ${action.verdict}` };
    }
  };
}
