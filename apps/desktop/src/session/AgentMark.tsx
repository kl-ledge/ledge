import type { JSX } from 'react';
import type { Session } from '@ledge/protocol';
import { ProviderLogo, providerOf } from '@ledge/ui/logos/ProviderLogo';
import { iconOf, mascotOf, usePack } from '@ledge/ui/pack';

/** An agent's small picture in the Atelier's popups: its provider's logo; with a pack, the pack's icon for its tool, else the mascot the board shows. */
export function AgentMark({ session, size }: { session: Pick<Session, 'id' | 'tool'>; size: number }): JSX.Element {
  const pack = usePack(), pet = iconOf(pack, session.tool) ? null : mascotOf(pack, session.tool, session.id, false);
  return pet ? <span className="logo"><img className="pack-icon" src={pet} width={size} height={size} style={{ objectFit: 'contain' }} alt="" /></span> : <ProviderLogo provider={providerOf(session.tool)} size={size} />;
}
