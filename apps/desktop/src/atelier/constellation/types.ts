import type { ReactNode } from 'react';
import type { Session } from '@ledge/protocol';
import type { SessionView } from '../../session/prefs';

/** What the board's one popup shows: an agent's chat (or its helper's), or what two agents wrote to each other. */
export type PopupTarget = { kind: 'agent'; id: string; helper?: string } | { kind: 'pair'; a: string; b: string };
/** Draws the session's own page, compact, inside the popup. */
export type RenderChat = (o: { session: Session; helper?: string; view: SessionView; onView(v: SessionView): void }) => ReactNode;
/** Draws what two sessions wrote to each other. `onCount`: how many messages it holds; `onMessage`: one of them's thread, on that message. */
export type RenderPair = (o: { a: Session; b: Session; onCount(n: number): void; onMessage(id: string, item?: string): void }) => ReactNode;
