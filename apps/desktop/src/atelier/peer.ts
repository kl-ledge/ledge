import { qualify, splitId } from '@ledge/fleet';
import { broadcastRecipient, parseBroadcastAddress, type Projects, type Session } from '@ledge/protocol';

/** The receiver's fleet id: `peer` is a raw daemon id, on the sender's machine. */
export const peerIdOf = (s: Session): string | undefined =>
  s.lastMessage?.peer === undefined ? undefined : qualify(splitId(s.id)?.machine ?? 'local', s.lastMessage.peer);

/** Everyone the session's last message went to, by fleet id: its peer, or each session its list or its project names on the sender's
 *  machine, as the daemon resolved it (broadcast.ts) a moment before. Empty when Ledge knows none of them. */
export function recipientsOf(s: Session, { sessions, projects, projectIdOf }: { sessions: readonly Session[]; projects: Projects | null; projectIdOf(s: Session): string | null }): string[] {
  const peer = peerIdOf(s);
  if (peer !== undefined) return [peer];
  const to = parseBroadcastAddress(s.lastMessage?.to ?? '');
  if (!to) return [];
  const machine = splitId(s.id)?.machine;
  const others = sessions.filter(x => x.id !== s.id && broadcastRecipient(x) && splitId(x.id)?.machine === machine);
  if ('names' in to) {
    const names = new Set(to.names.map(n => n.toLowerCase()));
    return others.filter(x => names.has(x.name.toLowerCase())).map(x => x.id);
  }
  const wanted = to.project.toLowerCase();
  const project = projects?.projects.find(p => p.name.toLowerCase() === wanted) ?? projects?.projects.find(p => p.id === to.project);
  return others.filter(x => (project ? projectIdOf(x) === project.id : x.repo?.toLowerCase() === wanted || x.project.toLowerCase() === wanted)).map(x => x.id);
}
