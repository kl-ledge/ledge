// The Atelier's layout lives in @ledge/ui (shared with the mobile app's Atelier, iPad lot 1): this module gives it Desktop's
// types (Session, Project, Projects) under the names Desktop imports.
import type { Project, Projects, Session } from '@ledge/protocol';
import * as shared from '@ledge/ui/atelier/layout';
import type { ProjectFilter } from '../nav/state';

export { sheetState, helperState } from '@ledge/ui/atelier/layout';
export type { RigRoomInfo } from '@ledge/ui/atelier/layout';
export type AtelierScene = shared.AtelierScene<Session, Project>;

/** A rig's room as a Project: no description, no repository; the kernel's violet, a rig's slate. */
const rigProject: shared.RigProject<Project> = ({ id, name, kind }) => ({ id, name, color: shared.rigColor(kind), description: '', repos: [] });

/** The rooms of the atelier (atelier rooms spec §3.1): a project with sessions has a room, which the board draws as a zone. */
export function sceneOf(order: readonly Session[], projects: Projects | null, projectIdOf: (s: Session) => string | null, filter: ProjectFilter, byRig = true): AtelierScene {
  return shared.sceneOf<Session, Project>(order, projects?.projects ?? null, projectIdOf, filter, byRig, rigProject);
}
