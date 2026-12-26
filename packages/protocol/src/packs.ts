import { z } from 'zod';
import { b64Max, ImageMimeSchema } from './attachments.js';

/** Packs: a folder of `~/.ledge/packs` holding images and one `pack.json`, which change Ledge's look. A pack never carries code. */

/** A pack's id is its folder's name. */
export const PACK_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
export const PackIdSchema = z.string().regex(PACK_ID);
/** An image is named by its file alone: no folder, so a manifest cannot point outside its pack. SVG and GIF are left out. */
export const PackFileSchema = z.string().max(100).regex(/^[A-Za-z0-9_][A-Za-z0-9._-]*\.(png|webp|jpe?g)$/i);

/** Encoded size of one image (its base64 fits a 4 MB frame) and of all of a pack's images together (bytes). */
export const PACK_IMAGE_MAX = 2_000_000;
export const PACK_TOTAL_MAX = 12_000_000;
/** The longest side of an image (pixels): a small file can still unfold into a huge picture. */
export const PACK_SIDE_MAX = 4_096;
export const PACK_MANIFEST_MAX = 64_000;
/** Folders read under `~/.ledge/packs`. */
export const PACKS_MAX = 50;

const HexSchema = z.string().regex(/^#[0-9a-f]{6}$/i);
/** The colours of one theme: `base` is the main background every surface is drawn from, `coral` the brand's colour. */
export const PackColorsSchema = z.object({ base: HexSchema, coral: HexSchema });
/** A tool's mascot: `rest` in every state, `working` in its place while the agent works; `backdrop` behind that agent's thread and
 *  terminal, in place of the surfaces' image. */
export const PackMascotSchema = z.object({ rest: PackFileSchema, working: PackFileSchema.optional(), backdrop: PackFileSchema.optional() });
export const PACK_FAMILY_MAX = 8;
/** One mascot for all of a tool's agents, or a family: each agent keeps the same member of it, picked from its id. */
const mascot = z.union([PackMascotSchema, z.array(PackMascotSchema).min(1).max(PACK_FAMILY_MAX)]).optional();
export const PACK_PROPS_MAX = 8;

/** Every single-image place a pack can fill, and what it is. The one list of them: the manifest, the images the daemon checks and the
 *  guide's own test (docs/guides/packs.md) come from it. A new place is a line here and the screen that draws it. */
export const PACK_SLOTS = {
  /** What stands for each tool where Ledge draws its logo: lists, tabs, the launch window. Square, read at 12 to 16 pixels. */
  icons: { claude: 'Claude Code', codex: 'Codex', cursor: 'Cursor Agent', omp: 'OMP', agy: 'Antigravity' },
  surfaces: { frame: 'around the panels, repeated', explorer: 'behind the list of projects', thread: 'behind a conversation', terminal: 'behind a terminal' },
  atelier: {
    floor: 'the ground under every table',
    clouds: 'drift over the ground, under the tables: the four edges must join',
    zone: 'a project\'s place, stretched with its agents, the corners kept',
    table: 'a project\'s table, stretched with its agents, the ends kept',
    plaque: 'the sign with a project\'s name and counts, the ends kept',
    note: 'the paper of an agent\'s sheet on the table',
    message: 'what flies from an agent to another with a message, drawn pointing right'
  }
} as const;
type Files<K extends string> = Record<K, z.ZodOptional<typeof PackFileSchema>>;
const files = <K extends string>(slots: Record<K, string>) =>
  z.object(Object.fromEntries(Object.keys(slots).map(k => [k, PackFileSchema.optional()])) as Files<K>);

/** The Atelier's scenery: its images, then `ink`, the colour of the text on `note`; `props`, what stands in the plants' place; `walls`
 *  and `chairs`, taken away by false. */
export const PackAtelierSchema = files(PACK_SLOTS.atelier).extend({
  ink: HexSchema.optional(), props: z.array(PackFileSchema).max(PACK_PROPS_MAX).optional(), walls: z.boolean().optional(), chairs: z.boolean().optional()
});

/** `pack.json`. Everything but the name is optional: what is missing keeps Ledge's own look. Keys this version does not know are dropped. */
export const PackManifestSchema = z.object({
  /** The format's version. */ ledgePack: z.literal(1),
  name: z.string().trim().min(1).max(40).regex(/^[^\p{Cc}\p{Cf}]*$/u),
  /** A theme without colours keeps Ledge's. */ palette: z.object({ dark: PackColorsSchema.optional(), light: PackColorsSchema.optional() }).optional(),
  mascots: z.object({ claude: mascot, codex: mascot, cursor: mascot, omp: mascot, agy: mascot }).optional(),
  icons: files(PACK_SLOTS.icons).optional(),
  surfaces: files(PACK_SLOTS.surfaces).optional(),
  atelier: PackAtelierSchema.optional()
});
export type PackManifest = z.infer<typeof PackManifestSchema>;

const imagesIn = (v: unknown): string[] =>
  typeof v === 'string' ? (PackFileSchema.safeParse(v).success ? [v] : []) : v && typeof v === 'object' ? Object.values(v).flatMap(imagesIn) : [];
/** The images a manifest names, each once: wherever they stand, so that a new place cannot be forgotten here. */
export const packFiles = ({ mascots, icons, surfaces, atelier }: PackManifest): string[] => [...new Set(imagesIn([mascots, icons, surfaces, atelier]))];

const luminance = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map(i => Number.parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** The interface's faintest text in each theme (skin.ts, `ink2`), without its tint. */
const FAINTEST = { dark: '#9b9b9b', light: '#696969' } as const;
/** The first background the interface's text could not be read on (WCAG's 4.5), as the manifest's field; undefined when all are fine. */
export function unreadableColour(m: Pick<PackManifest, 'palette'>): string | undefined {
  for (const theme of ['dark', 'light'] as const) {
    const base = m.palette?.[theme]?.base;
    if (base === undefined) continue;
    const text = luminance(FAINTEST[theme]) + 0.05, ground = luminance(base) + 0.05;
    if ((theme === 'dark' ? text / ground : ground / text) < 4.5) return `palette.${theme}.base`;
  }
  return undefined;
}

/** Why a pack cannot be worn; the front says it in its language. A front reads a code it does not know as `unreadable`. */
export const PACK_REASONS = ['bad_folder', 'no_manifest', 'bad_manifest', 'hard_to_read', 'newer', 'missing_image', 'not_image', 'image_too_large', 'image_too_wide', 'pack_too_large', 'unreadable',
  /** A .zip only: it holds a file that is neither an image nor `pack.json` (`where`: its name). */ 'extra_file',
  /** A .zip only: the file is not a .zip this version reads (a damaged one, ZIP64, encrypted, a link, an unknown method). */ 'not_zip'] as const;
export const PackReasonSchema = z.enum(PACK_REASONS).catch('unreadable');
export type PackReason = (typeof PACK_REASONS)[number];

/** One folder of `~/.ledge/packs`: a pack to wear, or why not. `where` is the image or the manifest's field at fault. */
export const PackEntrySchema = z.discriminatedUnion('ok', [
  /** `ignored`: the fields of `pack.json` Ledge does not know, most often a misspelling; the pack is worn without them. */
  z.object({ ok: z.literal(true), id: PackIdSchema, manifest: PackManifestSchema, ignored: z.array(z.string()).optional(),
    /** Where the pack came from, when Ledge installed it: `zip`, a .zip received. Absent, it exists only on this machine. */ from: z.enum(['zip']).optional().catch(undefined) }),
  z.object({ ok: z.literal(false), id: z.string(), reason: PackReasonSchema, where: z.string().optional() })
]);
export type PackEntry = z.infer<typeof PackEntrySchema>;

const rid = z.string().min(1).max(100);
/** A .zip being sent, named by its front. */
const UploadIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
/** An entry this version cannot read comes from a newer daemon: it is shown as such, and does not take the other packs away with it. */
const ListedEntrySchema = PackEntrySchema.catch((c): PackEntry => {
  const id = (c.input as { id?: unknown } | null)?.id;
  return { ok: false, id: typeof id === 'string' ? id : '', reason: 'newer' };
});

/** Local fronts only (the bridge to another machine drops them, `isPackMessage`). `packs.list` reads the folders again; `packs.image` gives one image its pack's manifest names, one per message
 *  because of the frame's size. */
export const PacksListSchema = z.object({ type: z.literal('packs.list'), rid });
export const PacksImageSchema = z.object({ type: z.literal('packs.image'), rid, pack: PackIdSchema, file: PackFileSchema,
  /** An inspected .zip's image instead of an installed pack's (`pack` is then its proposed id): its card before it is installed. */ upload: UploadIdSchema.optional() });
export const PacksListedSchema = z.object({ type: z.literal('packs.listed'), rid: z.string(), /** Where to put a pack. */ dir: z.string(), packs: z.array(ListedEntrySchema) });
/** `mime` and `data` (base64), or the `reason` there is no image. */
export const PacksImageResultSchema = z.object({ type: z.literal('packs.image.result'), rid: z.string(), mime: ImageMimeSchema.optional(), data: z.string().optional(), reason: PackReasonSchema.optional() });

/** A .zip travels to the daemon in parts (a frame holds 4 MB, a pack up to 12 MB of images): raw bytes per part, and in all. */
export const PACK_ZIP_PART = 2_500_000;
export const PACK_ZIP_MAX = 13_000_000;
/** The most images a manifest can name (every single place, every family member's three images, every prop): with `pack.json`,
 *  the most files a .zip may hold. */
export const PACK_IMAGES_MAX = Object.values(PACK_SLOTS.icons).length + Object.values(PACK_SLOTS.surfaces).length + Object.values(PACK_SLOTS.atelier).length
  + 5 * PACK_FAMILY_MAX * 3 + PACK_PROPS_MAX;

/** One refusal and the image, file or manifest field at fault. */
export const PackProblemSchema = z.object({ reason: PackReasonSchema, where: z.string().max(200).optional() });
export type PackProblem = z.infer<typeof PackProblemSchema>;
/** How a received pack stands against the installed one of the same folder name: none, a different pack, or the same bytes. */
export const PackSameSchema = z.enum(['none', 'different', 'identical']).catch('different');

/** Étape 1 « Fichier » (docs/mockups/ledge-packs-share.md), local fronts only like the rest of `packs.*`. A front sends them only to a
 *  daemon whose snapshot says `packsFile`.
 *  - `packs.upload`: one part of a .zip, base64, `part` counting from 0; each is answered `packs.uploaded` before the next is sent.
 *    One upload at a time per front: a new `upload` drops the one before.
 *  - `packs.inspect`: the parts are all there; the daemon checks the .zip as it checks a folder and answers `packs.inspected`.
 *    `file` is the .zip's name, for the pack's folder when the .zip has none.
 *  - `packs.install`: the inspected pack goes into `~/.ledge/packs`. When `same` was not `none`, `as` says how: `replace` the installed
 *    one, or `keep` both (the received one under `keep`'s id). An upload is dropped once installed, refused or forgotten.
 *  - `packs.export`: a pack of `~/.ledge/packs` as `<id>.zip` in the Downloads folder of the machine's user.
 *  - `packs.remove`: its folder is deleted. */
export const PacksUploadSchema = z.object({ type: z.literal('packs.upload'), rid, upload: UploadIdSchema, part: z.number().int().min(0).max(Math.ceil(PACK_ZIP_MAX / PACK_ZIP_PART)), data: z.string().min(1).max(b64Max(PACK_ZIP_PART)) });
export const PacksInspectSchema = z.object({ type: z.literal('packs.inspect'), rid, upload: UploadIdSchema, file: z.string().max(255).optional() });
export const PacksInstallSchema = z.object({ type: z.literal('packs.install'), rid, upload: UploadIdSchema, as: z.enum(['replace', 'keep']).optional() });
export const PacksExportSchema = z.object({ type: z.literal('packs.export'), rid, pack: PackIdSchema });
export const PacksRemoveSchema = z.object({ type: z.literal('packs.remove'), rid, pack: PackIdSchema });

/** A part is kept, or `reason` (`not_zip` when the .zip grows past `PACK_ZIP_MAX`, or a part comes out of order). */
export const PacksUploadedSchema = z.object({ type: z.literal('packs.uploaded'), rid: z.string(), upload: z.string(), part: z.number().int(), reason: PackReasonSchema.optional() });
/** What the received .zip holds. `problems` empty: it can be installed; otherwise every refusal found, up to 20. `id`: the folder it
 *  would take, `same` how it stands against an installed pack of that id, `keep` the free id « Garder les deux » would use. The
 *  manifest, its image count and their bytes are there when the manifest could be read. Its images are read with `packs.image` and
 *  `upload` until it is installed. */
export const PacksInspectedSchema = z.object({ type: z.literal('packs.inspected'), rid: z.string(), upload: z.string(),
  problems: z.array(PackProblemSchema).max(20).catch([{ reason: 'unreadable' }]),
  id: PackIdSchema.optional().catch(undefined), manifest: PackManifestSchema.optional().catch(undefined),
  images: z.number().int().min(0).optional(), bytes: z.number().int().min(0).optional(),
  same: PackSameSchema.optional(), keep: PackIdSchema.optional().catch(undefined), ignored: z.array(z.string()).optional() });
/** `id`: the folder the pack went into; or why not. */
export const PacksInstalledSchema = z.object({ type: z.literal('packs.installed'), rid: z.string(), id: PackIdSchema.optional(), reason: PackReasonSchema.optional(), where: z.string().optional() });
/** `file`: the .zip's name, `path` where it is on the daemon's machine; or why not (the pack is checked first). */
export const PacksExportedSchema = z.object({ type: z.literal('packs.exported'), rid: z.string(), file: z.string().optional(), path: z.string().optional(), reason: PackReasonSchema.optional(), where: z.string().optional() });
/** Without `reason`, the folder is gone. */
export const PacksRemovedSchema = z.object({ type: z.literal('packs.removed'), rid: z.string(), pack: z.string(), reason: PackReasonSchema.optional() });

/** The messages that stay between a daemon and the fronts of its own machine: a pack is worn by the front, whatever machine it shows. */
export const isPackMessage = (type: string): boolean => type.startsWith('packs.');
/** A snapshot without the daemon's offer of packs, for a front of another machine. */
export function withoutPacks<T extends { type: string; daemon?: { packs?: boolean; packsFile?: boolean } }>(msg: T): T {
  if (msg.type !== 'snapshot' || (msg.daemon?.packs === undefined && msg.daemon?.packsFile === undefined)) return msg;
  const { packs: _packs, packsFile: _packsFile, ...daemon } = msg.daemon;
  return { ...msg, daemon };
}
