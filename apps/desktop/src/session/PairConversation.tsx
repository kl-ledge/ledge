import { useEffect, useMemo, type JSX } from 'react';
import { splitId, type DaemonClient } from '@ledge/fleet';
import type { Session, ThreadItem } from '@ledge/protocol';
import { ConversationTab } from './ConversationTab';
import { peerKey } from './exchanges';
import { remoteOf } from './remote';
import { useConversations } from './useConversations';
import { useThread } from './useThread';

export interface PairConversationProps {
  client: DaemonClient;
  a: Session; b: Session;
  /** How many messages it holds, each time that changes. */
  onCount(n: number): void;
  /** One of the two sessions' thread, on that message. */
  onMessage(id: string, item?: string): void;
}

/** `b` as `a`'s thread names it: its raw id on the same machine, else the address its messages came with. */
function keyIn(items: readonly ThreadItem[] | undefined, a: Session, b: Session): string {
  const own = splitId(a.id)?.machine ?? 'local', its = splitId(b.id), raw = its?.id ?? b.id;
  if ((its?.machine ?? 'local') === own) return raw;
  for (const i of items ?? []) {
    if ((i.kind === 'sent' || i.kind === 'received') && remoteOf(i.kind === 'sent' ? i.to : i.from)?.name === b.name) return peerKey(i);
  }
  return raw;
}

/** What two sessions wrote to each other, merged from both threads as the « Conversation » tab does, without its head. */
export function PairConversation({ client, a, b, onCount, onMessage }: PairConversationProps): JSX.Element {
  const items = useThread(client, a);
  const key = keyIn(items, a, b);
  const keys = useMemo(() => [key], [key]);
  const view = useConversations(client, a, items, keys, key).get(key)!;
  const count = view.bubbles.length;
  useEffect(() => onCount(count), [count, onCount]);
  const reading = items === undefined && a.offline !== true;
  return <ConversationTab self={a} view={reading ? { ...view, loading: true } : view} head={false} onLight={item => onMessage(a.id, item)} onOpenPeer={item => onMessage(view.peer?.id ?? b.id, item)} />;
}
