import type { JSX } from 'react';
import type { Session } from '@ledge/protocol';
import { ProviderLogo, providerOf } from '@ledge/ui/logos/ProviderLogo';

/** An agent's small picture in the Atelier's popups: its provider's logo, or the pack's icon for its tool. Never the mascot the board shows: it cannot be read this small. */
export const AgentMark = ({ session, size }: { session: Pick<Session, 'tool'>; size: number }): JSX.Element => <ProviderLogo provider={providerOf(session.tool)} size={size} />;
