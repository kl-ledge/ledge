import { z } from 'zod';
import { AutonomySchema, ToolSchema } from './session.js';

export { AutonomySchema, type Autonomy } from './session.js';

/** A role's id, its file name without `.md`: the only thing a path is ever built from. */
export const RoleIdSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/);
const RoleProjectSchema = z.string().min(1).max(200);
/** A whole file, head included, at most. */
export const ROLE_SOURCE_MAX = 8000;
export const ROLE_WHY_MAX = 500;

/** What a role message is about: a role, what a project adds to it, or a project's rules. */
export const RoleTargetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('role'), role: RoleIdSchema }),
  z.object({ kind: z.literal('complement'), role: RoleIdSchema, project: RoleProjectSchema }),
  z.object({ kind: z.literal('rules'), project: RoleProjectSchema })
]);
export type RoleTarget = z.infer<typeof RoleTargetSchema>;

/** A role file's front matter, with the names it has on disk. */
export const RoleHeadSchema = z.object({
  label: z.string().optional(), quand: z.string().optional(), outils: z.array(ToolSchema).optional(), raison: z.string().optional(),
  autonomie: AutonomySchema.optional(), modeles: z.record(ToolSchema, z.string()).optional()
});
export type RoleHead = z.infer<typeof RoleHeadSchema>;

/** The whole text an agent proposes for a file; `base` is the fingerprint of the one it read, null for a new file (spec §5.4). */
export const RoleProposalSchema = z.object({
  target: RoleTargetSchema, source: z.string().max(ROLE_SOURCE_MAX), why: z.string().trim().min(1).max(ROLE_WHY_MAX), base: z.string().max(100).nullable()
});
export type RoleProposal = z.infer<typeof RoleProposalSchema>;
