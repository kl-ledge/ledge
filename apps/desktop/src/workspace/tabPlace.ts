import { createContext, useContext } from 'react';

/** What a tab's content knows of its place. `active` = visible in the focused group: the only tab that may take a window-unique resource. */
export interface TabPlace {
  key: string; group: string; visible: boolean; active: boolean;
  /** False: it never takes an agent's screen that another view shows, even active (the Atelier's popup); « Afficher ici » does. */
  asks?: boolean;
}
/** null outside the IDE. */
export const TabPlaceContext = createContext<TabPlace | null>(null);
export function useTabPlace(): TabPlace | null { return useContext(TabPlaceContext); }
