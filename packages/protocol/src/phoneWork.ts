import { z } from 'zod';
import { CardReportSchema, CardRequestSchema, CardTaskSchema, OpenRigBoardChangedSchema, OpenRigCardDetailSchema } from './openrig.js';
import { LINKS_MAX } from './links.js';

/**
 * What the phone and tablet rework adds between agents (`daemon.pairs`) and for the missions (`daemon.missions`):
 * docs/contracts/mobile-rework-contract.md, §3 and §4. What the phone sends is strict; what it receives is not, and a word of a newer
 * PC reads as a neutral one.
 */

/** The longest question a session row carries (§1). */
export const PHONE_ASKS_MAX = 400;
/** The most messages, and the most tasks, one pair's detail carries. */
export const PHONE_PAIR_ITEMS_MAX = 50;

const RidSchema = z.string().min(1).max(64);
const OpSchema = z.string().uuid();
const SessionIdSchema = z.string().min(1).max(100);
/** An id the phone made, the same for a retry. */
const OwnIdSchema = z.string().regex(/^[A-Za-z0-9-]{8,64}$/);
const WordsSchema = z.string().trim().min(1).max(8000);

/** The phone's messages, to spread in `PhoneClientMessageSchema`. */
export const PHONE_WORK_CLIENT = [
  /** The links between the agents, answered by `pairs.state`, then each change while the phone follows. */
  z.object({ type: z.literal('pairs.watch') }).strict(),
  /** What two agents wrote and gave each other. */
  z.object({ type: z.literal('pair.show'), rid: RidSchema, a: SessionIdSchema, b: SessionIdSchema }).strict(),
  /** Desktop's Missions board, answered by `missions.board`, then each change while the phone follows. */
  z.object({ type: z.literal('missions.watch') }).strict(),
  /** A card's detail. Reading it marks the card's news seen, as on Desktop. */
  z.object({ type: z.literal('mission.show'), rid: RidSchema, id: z.string().min(1).max(200) }).strict(),
  /** A request to the coordinator (Desktop's `openrig.request`); `id` is the phone's, the same for a retry. */
  z.object({ type: z.literal('mission.request'), op: OpSchema, id: OwnIdSchema, text: WordsSchema }).strict(),
  /** The person's words about a card (Desktop's `openrig.note`): said now to who has it (or to `to`), or new work for its holder.
   *  `noteId` is the phone's, the same for a retry, so that a relaunch makes one row. */
  z.object({ type: z.literal('mission.note'), op: OpSchema, card: z.string().min(1).max(200), mode: z.enum(['say_now', 'relaunch']),
    to: z.string().max(200).regex(/^[A-Za-z0-9][^@\s]*@[^@\s]+$/, 'not a seat').optional(), text: WordsSchema, noteId: OwnIdSchema }).strict()
] as const;

/** Two agents that wrote or gave each other work: `a < b`, `n` messages today, `at` the last one (the last task's change when `n` is 0),
 *  `open` the open tasks between them. */
export const PhonePairLinkSchema = z.object({ a: z.string(), b: z.string(), n: z.number().int().nonnegative(), at: z.string(), open: z.number().int().nonnegative() });
export type PhonePairLink = z.infer<typeof PhonePairLinkSchema>;

/** One message between the two; `cut`: the end of its text is missing. */
export const PhonePairMessageSchema = z.object({
  id: z.string(), from: z.string(), to: z.string(), at: z.string(), summary: z.string().optional(), text: z.string(), cut: z.literal(true).optional().catch(undefined)
});
export type PhonePairMessage = z.infer<typeof PhonePairMessageSchema>;

/** One task one of the two gave the other; `log` oldest first, `op` absent when its journal does not say it. */
export const PhonePairTaskSchema = z.object({
  id: z.string(), title: z.string(), giver: z.string(), giverName: z.string(), owner: z.string(), ownerName: z.string(),
  state: z.enum(['open', 'taken', 'done', 'refused', 'dropped']).catch('open'), text: z.string().optional(), result: z.string().optional(),
  at: z.string(), updatedAt: z.string(), log: z.array(z.object({ at: z.string(), op: z.string().optional(), by: z.string() })), cut: z.literal(true).optional().catch(undefined)
});
export type PhonePairTask = z.infer<typeof PhonePairTaskSchema>;

const board = OpenRigBoardChangedSchema.shape, detail = OpenRigCardDetailSchema.shape;

/** What the PC sends, to spread in `PhoneServerMessageSchema`. */
export const PHONE_WORK_SERVER = [
  z.object({ type: z.literal('pairs.state'), day: z.string(), links: z.array(PhonePairLinkSchema).max(LINKS_MAX),
    /** The oldest links are left out. */ partial: z.literal(true).optional().catch(undefined) }),
  /** Messages newest first; tasks, the open ones first. `more`: older ones are left out. */
  z.object({ type: z.literal('pair.detail'), rid: z.string(), messages: z.array(PhonePairMessageSchema).max(PHONE_PAIR_ITEMS_MAX), tasks: z.array(PhonePairTaskSchema).max(PHONE_PAIR_ITEMS_MAX),
    more: z.literal(true).optional().catch(undefined), error: z.enum(['unknown_session', 'unavailable']).optional().catch('unavailable') }),
  /** `cards` are read with `parseBoardCards`. `partial`: the board was read in part, or cards were left out to fit. */
  z.object({ type: z.literal('missions.board'), openrig: board.openrig, cards: board.cards, missions: board.missions, coordinator: board.coordinator.catch(undefined), partial: board.partial, readAt: board.readAt }),
  /** `seats`: the agents of the card, with the phone's session in that seat when there is one. `error`: `partial` when something is missing
   *  from what is shown, else why nothing is. */
  z.object({ type: z.literal('mission.detail'), rid: z.string(), id: z.string(), thread: detail.thread, tasks: z.array(CardTaskSchema), request: CardRequestSchema.optional(),
    reports: z.array(CardReportSchema), seats: z.array(z.object({ seat: z.string(), session: z.string().optional() })), 
    /** `evidenceKey`: an `evidence` proof's tie to the mockup it may be, equal to that one's `ref` in `mockups.listing`; its own `ref` is only words to show. */
    proofs: z.array(detail.proofs.element.extend({ evidenceKey: z.string().max(64).optional().catch(undefined) })), error: z.string().optional() }),
  /** The end of a `mission.request` or a `mission.note`, under its `op`; `error` is the daemon's word, as Desktop gets it. */
  z.object({ type: z.literal('mission.done'), op: OpSchema, ok: z.boolean(), error: z.string().optional(), message: z.string().optional() })
] as const;

type WorkServer = z.infer<(typeof PHONE_WORK_SERVER)[number]>;
export type PhonePairsState = Extract<WorkServer, { type: 'pairs.state' }>;
export type PhonePairDetail = Extract<WorkServer, { type: 'pair.detail' }>;
export type PhoneMissionsBoard = Extract<WorkServer, { type: 'missions.board' }>;
export type PhoneMissionDetail = Extract<WorkServer, { type: 'mission.detail' }>;
export type PhoneMissionDone = Extract<WorkServer, { type: 'mission.done' }>;
