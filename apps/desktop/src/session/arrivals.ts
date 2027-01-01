import type { ReceivedItem, ThreadItem } from '@ledge/protocol';
import { groupable, groupJobs, readCards, type ChatCard, type JobLine } from '@ledge/ui/thread/cards';
import type { Exchange } from './exchanges';

/** What an exchange opens with, read from its prompt (@ledge/ui/thread/cards); null: the person's own words, or a subagent's task. */
export function promptCards(p: Exchange['prompt'], text = p?.text ?? ''): ChatCard[] | null {
  if (!p || p.from !== 'you') return null;
  return readCards({ kind: 'prompt', id: p.id, at: '', turn: 0, text, ...(p.typed ? { typed: p.typed } : {}), ...(p.brief ? { brief: p.brief } : {}) });
}

/** The messages a prompt carried, when it is nothing else: Claude Code hands some over wrapped as a paste, which the daemon
 *  does not read. They become what they are, so they join their conversation like the others. */
export function messagesIn(p: Extract<ThreadItem, { kind: 'prompt' }>, peerOf: (name: string) => string | undefined): ReceivedItem[] | null {
  const cards = readCards(p);
  if (!cards?.length || !cards.every(c => c.type === 'message')) return null;
  return cards.map((c, i) => receivedOf(c as MessageBubble, i === 0 ? p.id : `${p.id}-${i}`, p.at, p.turn, peerOf((c as MessageBubble).from)));
}

export type MessageBubble = Extract<ChatCard, { type: 'message' }>;
/** A message read in a prompt, as the daemon hands over the others. */
export function receivedOf(c: MessageBubble, id: string, at: string, turn: number, peer?: string): ReceivedItem {
  const to = c.toProject ? `(à tout le projet ${c.toProject}) ` : c.to ? `(à ${c.to.join(', ')}) ` : '';
  return { kind: 'received', id, at, turn, from: c.from, ...(peer ? { peer } : {}), text: to + c.text };
}

/** An exchange, with the commands that ended well in the exchanges right before it, in which nothing else happened. */
export type Shown = Exchange & { before?: { id: string; jobs: (JobLine & { name: string })[] } };
/** Commands that end well one after the other, with nothing said nor done between, show as one line (docs/mockups/chat-cards).
 *  The first unread one starts a line of its own, so « Nouveau » keeps its place. */
export function groupedJobs(xs: readonly Exchange[], unread: string | null): Shown[] {
  const out: Shown[] = [];
  let held: Shown | null = null;
  for (const x of xs) {
    const cards = x.openers.length === 0 && !x.prompt?.images?.length ? promptCards(x.prompt) : null;
    const jobs = cards?.length && cards.every(groupable) ? (cards as (JobLine & { name: string })[]) : null;
    if (held && (!jobs || x.prompt!.id === unread)) { out.push(held); held = null; }
    const before: Shown['before'] = held ? { id: held.before?.id ?? held.prompt!.id, jobs: [...(held.before?.jobs ?? []), ...(promptCards(held.prompt) as (JobLine & { name: string })[])] } : undefined;
    const next: Shown = before ? { ...x, before } : x;
    if (jobs && x.segments.length === 0) held = next;
    else { out.push(next); held = null; }
  }
  if (held) out.push(held);
  return out;
}

/** An exchange's cards, its successful commands in a row as one. */
export function cardsOf(x: Shown, text?: string): ChatCard[] | null {
  const own = promptCards(x.prompt, text);
  if (!own) return null;
  const out: ChatCard[] = [];
  let run: (JobLine & { name: string })[] = [...(x.before?.jobs ?? [])];
  const flush = () => { if (run.length) out.push(groupJobs(run)); run = []; };
  for (const c of own) { if (groupable(c)) run.push(c); else { flush(); out.push(c); } }
  flush();
  return out;
}
