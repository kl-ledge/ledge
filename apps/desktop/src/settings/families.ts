import type { SectionId } from '../nav/state';

/** The groups the Settings nav shows its sections in (docs/mockups/roles/refonte.html, tab 1). */
export type FamilyId = 'display' | 'alerts' | 'agents' | 'devices' | 'input' | 'ledge';

export interface Family { /** Null for General, which stands alone at the top without a title. */ id: FamilyId | null; sections: readonly SectionId[] }

export const FAMILIES: readonly Family[] = [
  { id: null, sections: ['general'] },
  { id: 'display', sections: ['appearance', 'workspace', 'island'] },
  { id: 'alerts', sections: ['notifications', 'sounds'] },
  { id: 'agents', sections: ['projects', 'roles', 'notes', 'openrig'] },
  { id: 'devices', sections: ['machines', 'mobile'] },
  { id: 'input', sections: ['dictation', 'shortcuts'] },
  { id: 'ledge', sections: ['about'] }
];

/** The families with the sections `shows` keeps; one left empty goes, title included. */
export function shownFamilies(shows: (id: SectionId) => boolean): readonly Family[] {
  return FAMILIES.map(f => ({ ...f, sections: f.sections.filter(shows) })).filter(f => f.sections.length > 0);
}
