import { z } from 'zod';
import { MOCKUP_GIVERS_MAX, MOCKUP_SHOTS_MAX, MOCKUPS_MAX } from './mockups.js';

/**
 * Mockups on the phone (`daemon.mockups`, docs/contracts/mobile-rework-contract.md §2): a list whose files are named by opaque keys, then one
 * file at a time, in pieces the phone asks for one by one. No path crosses, either way.
 */

/** The largest page sent, once its own files are inside it. */
export const PHONE_MOCKUP_PAGE_MAX = 8 * 1024 * 1024;
/** The largest thumb sent: a mockup's own screenshot. */
export const PHONE_MOCKUP_THUMB_MAX = 1024 * 1024;
/** How many files one device may have open at once. */
export const PHONE_MOCKUPS_OPEN_MAX = 2;
/** An opened file nobody asks a piece of is freed after this. */
export const PHONE_MOCKUP_IDLE_MS = 60_000;
/** The bytes of one piece: in base64, with its message around it, it fills the largest padding tier (`PLAIN_MAX`) without passing it. */
export const PHONE_MOCKUP_PART_BYTES = 489_600;
const PARTS_MAX = Math.ceil(PHONE_MOCKUP_PAGE_MAX / PHONE_MOCKUP_PART_BYTES);

const rid = z.string().min(1).max(64);
/** 16 random bytes, base64url: a file as one device's channel knows it. */
export const PhoneMockupKeySchema = z.string().regex(/^[A-Za-z0-9_-]{22}$/);

export const PhoneMockupErrorSchema = z.enum(['gone', 'too_large', 'expired', 'busy', 'read_failed']);
export type PhoneMockupError = z.infer<typeof PhoneMockupErrorSchema>;
/** `unknown`: no such session or card here; `read_failed`: it could not be read. */
export const PhoneMockupsErrorSchema = z.enum(['unknown', 'read_failed']);

export const PhoneMockupSchema = z.object({
  key: PhoneMockupKeySchema,
  name: z.string().max(512),
  /** The page's own `<title>`, else its name without its extension. */ title: z.string().max(200),
  kind: z.enum(['html', 'png']).catch('html'),
  source: z.enum(['session', 'project', 'evidence']).catch('project'),
  /** `evidence`: the seat that gives it. */ by: z.string().max(200).optional(),
  /** `evidence`: what ties it to the question that names it, a digest of the row's evidence (which is a path). */ ref: z.string().max(64).optional(),
  /** `evidence`: every seat that gives this same file, each with its own `ref`, when there are several (`by` and `ref` above are the first). */
  givers: z.array(z.object({ by: z.string().max(200), ref: z.string().max(64) })).max(MOCKUP_GIVERS_MAX).optional().catch(undefined),
  at: z.string().datetime().optional().catch(undefined),
  /** No longer on the PC's disk: nothing to open. */ missing: z.literal(true).optional().catch(undefined),
  size: z.number().int().nonnegative().optional().catch(undefined),
  /** Its screenshots, the overview first. */
  shots: z.array(z.object({ key: PhoneMockupKeySchema, name: z.string().max(512) })).max(MOCKUP_SHOTS_MAX).optional().catch(undefined)
});
export type PhoneMockup = z.infer<typeof PhoneMockupSchema>;

/** Whose mockups: a session's, or a mission card's. */
export const PhoneMockupsOfSchema = z.union([z.object({ session: z.string().min(1).max(200) }).strict(), z.object({ card: z.string().min(1).max(200) }).strict()]);
export type PhoneMockupsOf = z.infer<typeof PhoneMockupsOfSchema>;

export const PhoneMockupClientSchemas = [
  z.object({ type: z.literal('mockups.list'), rid, of: PhoneMockupsOfSchema, all: z.literal(true).optional() }).strict(),
  /** `thumb`: the mockup's screenshot, or the PNG itself when it is small. */
  z.object({ type: z.literal('mockup.open'), rid, key: PhoneMockupKeySchema, as: z.enum(['page', 'thumb']) }).strict(),
  z.object({ type: z.literal('mockup.part'), rid, n: z.number().int().nonnegative().max(PARTS_MAX) }).strict(),
  z.object({ type: z.literal('mockup.close'), rid }).strict()
] as const;

/** Not strict: a phone reads what a newer PC adds. */
export const PhoneMockupServerSchemas = [
  z.object({ type: z.literal('mockups.listing'), rid, items: z.array(PhoneMockupSchema).max(MOCKUPS_MAX * 2), /** The mockups left out. */ more: z.number().int().nonnegative(),
    error: PhoneMockupsErrorSchema.optional().catch('read_failed') }),
  z.object({ type: z.literal('mockup.head'), rid, mime: z.string().max(100), size: z.number().int().positive().max(PHONE_MOCKUP_PAGE_MAX), parts: z.number().int().positive().max(PARTS_MAX),
    sha256: z.string().regex(/^[0-9a-f]{64}$/) }),
  z.object({ type: z.literal('mockup.data'), rid, n: z.number().int().nonnegative(), data: z.string().max(Math.ceil(PHONE_MOCKUP_PART_BYTES / 3) * 4).regex(/^[A-Za-z0-9+/]*={0,2}$/) }),
  z.object({ type: z.literal('mockup.failed'), rid, error: PhoneMockupErrorSchema.catch('read_failed') })
] as const;
