/**
 * What `ledge bridge` needs of the protocol, without its schemas: building them all costs a process about 35 MB, and one bridge
 * runs per link (`@ledge/protocol/light`). This module imports nothing; the package's index exports it too.
 */

export const PROTOCOL_PORT = 47831;

/** The live browser is this machine's only (lot 1): a `ledge bridge` and an SSH link carry none of its messages either way. */
export const isBrowserMessage = (type: string): boolean => type.startsWith('browser.');
/** A snapshot crossing a bridge or an SSH link: the peer's browsers are not offered, whatever its daemon can do. */
export function withoutBrowserLive<T extends { type: string; daemon?: { browserLive?: boolean; browserHand?: boolean } }>(msg: T): T {
  if (msg.type !== 'snapshot' || (!msg.daemon?.browserLive && !msg.daemon?.browserHand)) return msg;
  const { browserLive: _, browserHand: __, ...daemon } = msg.daemon;
  return { ...msg, daemon };
}

/** The messages that stay between a daemon and the fronts of its own machine: a pack is worn by the front, whatever machine it shows. */
export const isPackMessage = (type: string): boolean => type.startsWith('packs.');
/** A snapshot without the daemon's offer of packs, for a front of another machine. */
export function withoutPacks<T extends { type: string; daemon?: { packs?: boolean; packsFile?: boolean; packsGallery?: boolean; packsShare?: boolean } }>(msg: T): T {
  if (msg.type !== 'snapshot' || (msg.daemon?.packs === undefined && msg.daemon?.packsFile === undefined && msg.daemon?.packsGallery === undefined && msg.daemon?.packsShare === undefined)) return msg;
  const { packs: _packs, packsFile: _packsFile, packsGallery: _packsGallery, packsShare: _packsShare, ...daemon } = msg.daemon;
  return { ...msg, daemon };
}

/** A snapshot without the daemon's offer of issue watches, for a front of another machine: they are set on their own. */
export function withoutIssues<T extends { type: string; daemon?: { issues?: boolean } }>(msg: T): T {
  if (msg.type !== 'snapshot' || msg.daemon?.issues === undefined) return msg;
  const { issues: _, ...daemon } = msg.daemon;
  return { ...msg, daemon };
}

/** The frames of a link between two daemons: the types of `PeerFrameSchema` (a test keeps them equal). */
export const PEER_FRAME_TYPES = ['peer.hello', 'peer.welcome', 'peer.refused', 'peer.item', 'peer.ack', 'peer.directory', 'peer.tasks', 'peer.tasks.result'] as const;
