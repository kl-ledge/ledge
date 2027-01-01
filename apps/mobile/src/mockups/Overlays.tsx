import { useSyncExternalStore } from 'react';
import { useMockups } from './context';
import { Library } from './Library';
import { Reader } from './Reader';

const none = () => () => undefined;
const empty: readonly never[] = [];

/** The agent's mockups and the reader, over whatever screen opened them. */
export function MockupOverlays({ storage }: { storage?: Storage | undefined }) {
  const m = useMockups();
  const all = useSyncExternalStore(m?.layers.subscribe ?? none, () => m?.layers.all() ?? empty);
  if (!m) return null;
  return <>{all.map((l, i) => (l.kind === 'library' ? <Library key={i} m={m} sessionId={l.sessionId} top={i === all.length - 1} /> : <Reader key={i} m={m} layer={l} storage={storage} />))}</>;
}
