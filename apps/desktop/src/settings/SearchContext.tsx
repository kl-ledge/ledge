import { createContext, useCallback, useContext, useLayoutEffect, useState, type JSX, type ReactNode } from 'react';
import { foundIn, hits, matches, type Indexed } from './search';

/** What is typed in « Chercher un réglage », '' without a search. */
export const SettingsSearch = createContext('');
/** The open section's settings as the search knows them, so the page keeps the very rows the nav counted. */
export const SectionIndex = createContext<readonly Indexed[]>([]);
/** Inside a card whose title matches, every row shows. */
const WholeCard = createContext(false);
/** Tells the card around that one of its rows shows; the answer takes it back. */
const CardRows = createContext<(() => () => void) | null>(null);

/** Whether a row shows under the search. `as` is the label the search knows it by, when the one on screen changes with time. */
export function useFound(label: string, hint?: ReactNode, as = label): boolean {
  const query = useContext(SettingsSearch);
  const index = useContext(SectionIndex);
  const whole = useContext(WholeCard);
  const known = index.filter(e => e.label === as);
  const found = query === '' || whole || (known.length > 0 ? known.some(e => hits(query, e)) : matches(query, label, typeof hint === 'string' ? hint : undefined));
  const register = useContext(CardRows);
  useLayoutEffect(() => (found ? register?.() : undefined), [found, register]);
  return found;
}

/** What is no setting (a preview, a note, a « Add » button): it leaves during a search, unless its whole card shows. */
export function NotSearched({ children }: { children: ReactNode }): JSX.Element | null {
  const query = useContext(SettingsSearch);
  return useContext(WholeCard) || query === '' ? <>{children}</> : null;
}

/** A setting drawn without `Row`. */
export function Found({ label, children }: { label: string; children: ReactNode }): JSX.Element | null {
  return useFound(label) ? <>{children}</> : null;
}

/** A text with what was searched marked in it. */
export function Marked({ children }: { children: string }): JSX.Element {
  const at = foundIn(useContext(SettingsSearch), children);
  return at ? <>{children.slice(0, at[0])}<mark>{children.slice(at[0], at[1])}</mark>{children.slice(at[1])}</> : <>{children}</>;
}

/** The search's side of a card: whether it is empty (none of its rows match), and what its rows need, for `CardScope`. */
export function useCardSearch(title: string | undefined): { empty: boolean; whole: boolean; register: () => () => void } {
  const query = useContext(SettingsSearch);
  const [shown, setShown] = useState(0);
  const register = useCallback(() => { setShown(n => n + 1); return () => setShown(n => n - 1); }, []);
  const index = useContext(SectionIndex);
  const whole = query !== '' && title !== undefined && (matches(query, title) || index.some(e => e.whole && e.card === title && hits(query, e)));
  return { empty: query !== '' && !whole && shown === 0, whole, register };
}

export function CardScope({ whole, register, children }: { whole: boolean; register: () => () => void; children: ReactNode }): JSX.Element {
  return <WholeCard.Provider value={whole}><CardRows.Provider value={register}>{children}</CardRows.Provider></WholeCard.Provider>;
}
