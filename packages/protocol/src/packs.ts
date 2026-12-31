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
/** The longest side of a mascot's `moving` image: up to forty of them are kept ready to be drawn. */
export const PACK_MOVING_SIDE_MAX = 1_024;
export const PACK_MANIFEST_MAX = 64_000;
/** Folders read under `~/.ledge/packs`. */
export const PACKS_MAX = 50;

const HexSchema = z.string().regex(/^#[0-9a-f]{6}$/i);
/** The colours of one theme: `base` is the main background every surface is drawn from, `coral` the brand's colour. */
export const PackColorsSchema = z.object({ base: HexSchema, coral: HexSchema });
/** A tool's mascot: `rest` in every state, `working` in its place while the agent works; `backdrop` behind that agent's thread and
 *  terminal, in place of the surfaces' image; `moving` while an animation of the pack asks for it, drawn going to the right. */
export const PackMascotSchema = z.object({ rest: PackFileSchema, working: PackFileSchema.optional(), backdrop: PackFileSchema.optional(), moving: PackFileSchema.optional() });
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
    floor: 'the ground of the whole board',
    clouds: 'drift over the ground, under the projects: the four edges must join',
    zone: 'a project\'s place, stretched with its agents, the corners kept',
    table: 'no effect since Ledge 0.94, whose Atelier has no tables: accepted so that older packs stay valid',
    plaque: 'the sign with a project\'s name and counts, the ends kept',
    note: 'no effect since Ledge 0.94, whose Atelier has no sheets: accepted so that older packs stay valid',
    message: 'what flies from an agent to another with a message, drawn pointing right'
  }
} as const;
/** Images side by side in one strip, `frames` squares: played over the agent, or in place of the star of a first contact. */
export const PackEffectSchema = z.object({
  image: PackFileSchema, frames: z.number().int().min(2).max(24),
  /** Its side on the board; 120 when absent. */ size: z.number().min(16).max(320).optional(),
  /** When it starts, as a part of the movement; not read on `connect`. */ at: z.number().min(0).max(1).optional(),
  /** Played again until the movement ends. */ loop: z.boolean().optional()
});
export type PackEffect = z.infer<typeof PackEffectSchema>;

/** Where the agent is at one moment of a movement (`at`, 0 to 1), from its real place. What a step leaves out stays as the step before
 *  said. `x` is positive outwards, away from the middle of its zone. */
export const PackStepSchema = z.object({
  at: z.number().min(0).max(1), x: z.number().min(-400).max(400).optional(), y: z.number().min(-400).max(400).optional(),
  scale: z.number().min(0).max(3).optional(), rotate: z.number().min(-720).max(720).optional(), opacity: z.number().min(0).max(1).optional()
});
export type PackStep = z.infer<typeof PackStepSchema>;
const steps = z.array(PackStepSchema).min(1).max(12).superRefine((all, ctx) => {
  const late = all.findIndex((s, i) => i > 0 && s.at <= all[i - 1]!.at);
  if (late > 0) ctx.addIssue({ code: z.ZodIssueCode.custom, message: '`at` must increase', path: [late, 'at'] });
});
const duration = z.number().min(150).max(2_000).optional();
/** How an agent moves: a movement Ledge knows, among those that fit the moment, or steps. `duration`: 800 ms when absent. */
const move = <M extends 'walk' | 'hop' | 'flip' | 'fade'>(...named: [M, ...M[]]) =>
  z.object({ duration, moves: z.union([z.enum(named), steps]), /** The mascot's `moving` image meanwhile. */ image: z.literal('moving').optional(), effect: PackEffectSchema.optional() });
export interface PackMove { duration?: number | undefined; moves: 'walk' | 'hop' | 'flip' | 'fade' | PackStep[]; image?: 'moving' | undefined; effect?: PackEffect | undefined }

/** The Atelier's animations as a pack describes them; Ledge plays them, and its own where one is absent. */
export const PackAnimationsSchema = z.object({
  arrive: move('walk', 'hop', 'fade').optional(), leave: move('walk', 'hop', 'fade').optional(), relay: move('hop', 'flip', 'fade').optional(),
  /** Two agents that write to each other for the first time today: `effect` draws their line, `line` is its colour meanwhile. */
  connect: z.object({ duration, effect: PackEffectSchema.optional(), line: HexSchema.optional() }).optional()
});
export type PackAnimations = z.infer<typeof PackAnimationsSchema>;

type Files<K extends string> = Record<K, z.ZodOptional<typeof PackFileSchema>>;
const files = <K extends string>(slots: Record<K, string>) =>
  z.object(Object.fromEntries(Object.keys(slots).map(k => [k, PackFileSchema.optional()])) as Files<K>);

/** The Atelier's scenery: its images; `props`, what stands in the plants' place; `animations`, how its agents come, go, take over and
 *  meet. `ink`, `walls` and `chairs` are accepted from older packs, and have no effect. */
export const PackAtelierSchema = files(PACK_SLOTS.atelier).extend({
  ink: HexSchema.optional(), props: z.array(PackFileSchema).max(PACK_PROPS_MAX).optional(), walls: z.boolean().optional(), chairs: z.boolean().optional(),
  animations: PackAnimationsSchema.optional()
});

/** `pack.json`. Everything but the name is optional: what is missing keeps Ledge's own look. Keys this version does not know are dropped. */
export const PackManifestSchema = z.object({
  /** The format's version. */ ledgePack: z.literal(1),
  name: z.string().trim().min(1).max(40).regex(/^[^\p{Cc}\p{Cf}]*$/u),
  /** A theme without colours keeps Ledge's. */ palette: z.object({ dark: PackColorsSchema.optional(), light: PackColorsSchema.optional() }).optional(),
  mascots: z.object({ claude: mascot, codex: mascot, cursor: mascot, omp: mascot, agy: mascot }).optional(),
  icons: files(PACK_SLOTS.icons).optional(),
  surfaces: files(PACK_SLOTS.surfaces).optional(),
  atelier: PackAtelierSchema.optional(),
  /** A gallery pack's licence and author, which its robot writes into the accepted pack (decision 9 of the packs-share mockup): read so
   *  they are not reported as unknown fields, never written by Ledge, and a value this version does not read is dropped. */
  license: z.string().max(40).regex(/^[A-Za-z0-9.+-]+$/).optional().catch(undefined),
  author: z.string().max(40).regex(/^@[A-Za-z0-9-]{1,39}$/).optional().catch(undefined)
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
  /** A .zip only: the file is not a .zip this version reads (a damaged one, ZIP64, encrypted, a link, an unknown method). */ 'not_zip',
  /** A gallery pack only: its .zip did not come down whole, or is not the one the gallery's index names. */ 'download_failed'] as const;
export const PackReasonSchema = z.enum(PACK_REASONS).catch('unreadable');
export type PackReason = (typeof PACK_REASONS)[number];

/** One folder of `~/.ledge/packs`: a pack to wear, or why not. `where` is the image or the manifest's field at fault. */
export const PackEntrySchema = z.discriminatedUnion('ok', [
  /** `ignored`: the fields of `pack.json` Ledge does not know, most often a misspelling; the pack is worn without them. */
  z.object({ ok: z.literal(true), id: PackIdSchema, manifest: PackManifestSchema, ignored: z.array(z.string()).optional(),
    /** Where the pack came from, when Ledge installed it: `zip`, a .zip received; `gallery`, the gallery's pack `gallery` at its `version`
     *  (its folder may have another name: `<id>-2` beside a pack of this machine of the same name). Absent, it exists only on this machine. */
    from: z.enum(['zip', 'gallery']).optional().catch(undefined), gallery: PackIdSchema.optional().catch(undefined), version: z.number().int().min(1).optional().catch(undefined) }),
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
/** The most images a manifest can name (every single place, every family member's four images, every prop, every animation's strip): with `pack.json`,
 *  the most files a .zip may hold. */
export const PACK_IMAGES_MAX = Object.values(PACK_SLOTS.icons).length + Object.values(PACK_SLOTS.surfaces).length + Object.values(PACK_SLOTS.atelier).length
  + 5 * PACK_FAMILY_MAX * 4 + PACK_PROPS_MAX + Object.keys(PackAnimationsSchema.shape).length;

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

/** Étape 2 « Galerie » (docs/mockups/ledge-packs-share.md). The gallery is one GitHub repository: its name is said here only, and the
 *  daemon reads its files from `GALLERY_FILES`, never from an address its index gives. */
export const GALLERY_REPO = 'kl-ledge/ledge-packs';
export const GALLERY_URL = `https://github.com/${GALLERY_REPO}`;
export const GALLERY_FILES = `https://raw.githubusercontent.com/${GALLERY_REPO}/main/`;
export const GALLERY_INDEX = 'index.json';
/** The pack format this version reads (`ledgePack` in `pack.json`): a gallery pack asking for more says Ledge must be updated. */
export const PACK_FORMAT = 1;
/** The most packs a gallery index lists that are read, and the largest index and preview read. */
export const GALLERY_PACKS_MAX = 500;
export const GALLERY_INDEX_MAX = 2_000_000;
export const GALLERY_PREVIEW_MAX = 2_000_000;

/** A file of the gallery's repository: under `packs/<id>/`, one plain name, never a way out of it. */
export const GalleryPathSchema = z.string().max(120).regex(/^packs\/[a-z0-9][a-z0-9-]{0,39}\/[A-Za-z0-9_][A-Za-z0-9._-]*\.(zip|png|webp|jpe?g)$/).refine(p => !p.includes('..'));
export const GalleryThemeSchema = z.enum(['dark', 'light']);
/** One pack of the gallery's `index.json`, written by its robot. `version` counts its accepted versions; `ledgePack` is the format it
 *  needs. `zip` and `sha256` name the .zip the daemon downloads and checks; `previews` the Atelier wearing it, one per theme it colours.
 *  `author` is the GitHub account that sent it; `about` its one sentence; `issue` the gallery's request it came from. */
export const GalleryPackSchema = z.object({
  id: PackIdSchema, name: PackManifestSchema.shape.name, author: z.string().regex(/^@[A-Za-z0-9-]{1,39}$/),
  themes: z.array(z.unknown()).max(8).transform(t => [...new Set(t.flatMap(v => { const r = GalleryThemeSchema.safeParse(v); return r.success ? [r.data] : []; }))]).catch([]),
  images: z.number().int().min(0).max(PACK_IMAGES_MAX).catch(0), bytes: z.number().int().min(0).max(PACK_ZIP_MAX).catch(0),
  version: z.number().int().min(1), ledgePack: z.number().int().min(1),
  zip: GalleryPathSchema, sha256: z.string().regex(/^[0-9a-f]{64}$/),
  previews: z.object({ dark: GalleryPathSchema.optional().catch(undefined), light: GalleryPathSchema.optional().catch(undefined) }).catch({}),
  license: z.string().max(40).regex(/^[A-Za-z0-9.+-]+$/),
  added: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().catch(undefined), updated: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().catch(undefined),
  about: z.string().trim().max(200).regex(/^[^\p{Cc}\p{Cf}]*$/u).optional().catch(undefined),
  issue: z.number().int().min(1).optional().catch(undefined)
});
export type GalleryPack = z.infer<typeof GalleryPackSchema>;
/** The gallery's `index.json`. Keys this version does not know are dropped; a pack it cannot read is left out, the others stay. */
export const GalleryIndexSchema = z.object({
  gallery: z.number().int().min(1),
  packs: z.array(z.unknown()).transform(list => list.flatMap(p => { const r = GalleryPackSchema.safeParse(p); return r.success ? [r.data] : []; }).slice(0, GALLERY_PACKS_MAX))
});
export type GalleryIndex = z.infer<typeof GalleryIndexSchema>;

/** Local fronts only, sent to a daemon whose snapshot says `packsGallery`.
 *  - `packs.gallery`: the daemon reads the index on GitHub (through the user's proxy) and answers `packs.gallery.result`.
 *  - `packs.preview`: one of a gallery pack's previews, answered `packs.image.result` (one per message, for the frame's size).
 *  - `packs.download`: the daemon downloads the gallery pack's .zip, checks it is the index's (`sha256`) and checks it as any .zip,
 *    then installs it, answered `packs.installed`. A newer version replaces the folder that holds that gallery pack, whatever its
 *    name; a pack of this machine of the same name is kept, and the gallery's goes under a free name. */
export const PacksGallerySchema = z.object({ type: z.literal('packs.gallery'), rid });
export const PacksPreviewSchema = z.object({ type: z.literal('packs.preview'), rid, pack: PackIdSchema, theme: GalleryThemeSchema });
export const PacksDownloadSchema = z.object({ type: z.literal('packs.download'), rid, pack: PackIdSchema });
/** The gallery's packs, or `error`: `unreachable` (no answer from GitHub: offline, a proxy), `unreadable` (an answer that is no index). */
export const PacksGalleryResultSchema = z.object({ type: z.literal('packs.gallery.result'), rid: z.string(),
  packs: z.array(z.unknown()).transform(list => list.flatMap(p => { const r = GalleryPackSchema.safeParse(p); return r.success ? [r.data] : []; })).optional(),
  error: z.enum(['unreachable', 'unreadable']).catch('unreadable').optional() });

/** Étape 3 « Partage » (docs/mockups/ledge-packs-share.md), local fronts only, sent to a daemon whose snapshot says `packsShare`.
 *  `packs.share` checks a pack of `~/.ledge/packs` with today's rules and, unless `check`, writes it as `<id>.zip` in the Downloads
 *  folder as `packs.export` does; the front then opens the gallery's prefilled request (the form's fields are `pack` and `about`).
 *  `check` writes nothing: it is the share window's « Vérifié par Ledge » part. */
export const PacksShareSchema = z.object({ type: z.literal('packs.share'), rid, pack: PackIdSchema, check: z.boolean().optional() });
/** The pack as the gallery will get it: `images`, and `bytes` the size of its .zip; `file` and `path` the .zip written (not with
 *  `check`). Refused when `problems` is not empty (every refusal found, up to 20), or when `gallery`: the pack came from the gallery
 *  (installed from it, or its `pack.json` carries the gallery's author), so it is already there and only its author shares it.
 *  Nothing is written when refused. */
export const PacksSharedSchema = z.object({ type: z.literal('packs.shared'), rid: z.string(), pack: z.string(),
  problems: z.array(PackProblemSchema).max(20).catch([{ reason: 'unreadable' }]).optional(), gallery: z.boolean().optional(),
  images: z.number().int().min(0).optional(), bytes: z.number().int().min(0).optional(), file: z.string().optional(), path: z.string().optional() });

/** The messages that stay between a daemon and the fronts of its own machine: a pack is worn by the front, whatever machine it shows. */
export const isPackMessage = (type: string): boolean => type.startsWith('packs.');
/** A snapshot without the daemon's offer of packs, for a front of another machine. */
export function withoutPacks<T extends { type: string; daemon?: { packs?: boolean; packsFile?: boolean; packsGallery?: boolean; packsShare?: boolean } }>(msg: T): T {
  if (msg.type !== 'snapshot' || (msg.daemon?.packs === undefined && msg.daemon?.packsFile === undefined && msg.daemon?.packsGallery === undefined && msg.daemon?.packsShare === undefined)) return msg;
  const { packs: _packs, packsFile: _packsFile, packsGallery: _packsGallery, packsShare: _packsShare, ...daemon } = msg.daemon;
  return { ...msg, daemon };
}
