import { lstat, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { PACK_ZIP_MAX, type PackProblem, type ServerMessage } from '@ledge/protocol';
import { failure, freeId, installStaged, packImage, samePack, unpackZip } from './packs.js';

type Uploaded = Extract<ServerMessage, { type: 'packs.uploaded' }>;
type Inspected = Extract<ServerMessage, { type: 'packs.inspected' }>;
type Installed = Extract<ServerMessage, { type: 'packs.installed' }>;
type ImageResult = Awaited<ReturnType<typeof packImage>>;

/** One front's .zip: its parts while they arrive, then the folder it was unpacked and checked in. */
interface Upload {
  upload: string;
  parts: Buffer[];
  bytes: number;
  timer: NodeJS.Timeout;
  /** Unpacked and accepted: the folder holding `<id>/`, until it is installed or dropped. */
  staged?: { dir: string; id: string };
}

export interface PackUploadsOptions {
  /** Where uploads are unpacked: never `~/.ledge/packs` itself, on the same disk so that an accepted pack only moves. */
  root: string;
  packs: () => string;
  /** An upload left without a word for this long is dropped, its files with it. */
  idleMs?: number;
  log?: (line: string) => void;
}

/**
 * The .zip uploads of the local fronts (docs/mockups/ledge-packs-share.md, step 1), one per front: `owner` is the front's reply
 * function, as for the board's watchers. An upload's files are removed once it is installed, refused, replaced by another, left
 * idle, or when its front goes away; `clear` removes what a previous daemon left.
 */
export function createPackUploads(o: PackUploadsOptions) {
  const idleMs = o.idleMs ?? 10 * 60_000;
  const log = o.log ?? (() => {});
  const uploads = new Map<object, Upload>();

  /** Forgets the front's upload; resolves once its files are gone. */
  async function drop(owner: object): Promise<void> {
    const u = uploads.get(owner);
    if (u) await forget(owner, u);
  }
  /** Forgets `u`, and only it: when the front started another upload meanwhile, that one stays. */
  async function forget(owner: object, u: Upload): Promise<void> {
    if (uploads.get(owner) === u) uploads.delete(owner);
    clearTimeout(u.timer);
    if (u.staged) await rm(u.staged.dir, { recursive: true, force: true }).catch(e => log(`packs: an upload's folder stays: ${(e as Error).message}`));
  }
  const idle = (owner: object) => { const t = setTimeout(() => void drop(owner), idleMs); t.unref(); return t; };
  const current = (owner: object, upload: string): Upload | undefined => {
    const u = uploads.get(owner);
    return u?.upload === upload ? u : undefined;
  };

  return {
    /** Keeps one part; a part out of order, or a .zip past `PACK_ZIP_MAX`, drops the upload. */
    async part(owner: object, m: { rid: string; upload: string; part: number; data: string }): Promise<Uploaded> {
      const refuse = async (): Promise<Uploaded> => { await drop(owner); return { type: 'packs.uploaded', rid: m.rid, upload: m.upload, part: m.part, reason: 'not_zip' }; };
      let u = current(owner, m.upload);
      if (!u || u.staged) {
        if (m.part !== 0) return refuse();
        await drop(owner);
        u = { upload: m.upload, parts: [], bytes: 0, timer: idle(owner) };
        uploads.set(owner, u);
      }
      if (m.part !== u.parts.length) return refuse();
      const data = Buffer.from(m.data, 'base64');
      if (u.bytes + data.length > PACK_ZIP_MAX) return refuse();
      u.parts.push(data);
      u.bytes += data.length;
      clearTimeout(u.timer);
      u.timer = idle(owner);
      return { type: 'packs.uploaded', rid: m.rid, upload: m.upload, part: m.part };
    },

    /** Unpacks and checks the upload. Accepted, it stays for `image` and `install`; refused, it is dropped. */
    async inspect(owner: object, m: { rid: string; upload: string; file?: string }): Promise<Inspected> {
      const u = current(owner, m.upload);
      const answer = (rest: Omit<Inspected, 'type' | 'rid' | 'upload'>): Inspected => ({ type: 'packs.inspected', rid: m.rid, upload: m.upload, ...rest });
      if (!u || u.staged || u.parts.length === 0) { await drop(owner); return answer({ problems: [{ reason: 'not_zip' }] }); }
      const zip = Buffer.concat(u.parts);
      u.parts = [];
      await mkdir(o.root, { recursive: true, mode: 0o700 });
      const dir = await mkdtemp(join(o.root, 'zip-'));
      u.staged = { dir, id: '' };
      try {
        const found = await unpackZip(zip, dir, m.file, log);
        // The front may have gone, or started another upload, while this one was checked.
        if (uploads.get(owner) !== u) { await forget(owner, u); return answer({ problems: [{ reason: 'not_zip' }] }); }
        const { id, problems, manifest, ignored, images, bytes } = found;
        const facts = { ...(id ? { id } : {}), ...(manifest ? { manifest, images, bytes } : {}), ...(ignored ? { ignored } : {}) };
        if (problems.length || !id) { await forget(owner, u); return answer({ ...facts, problems: problems.length ? problems : [{ reason: 'unreadable' }] }); }
        u.staged = { dir, id };
        const installed = join(o.packs(), id);
        const taken = await samePack(installed, join(dir, id)) ? 'identical' as const
          : await lstat(installed).then(() => 'different' as const, () => 'none' as const);
        return answer({ ...facts, problems: [], same: taken, ...(taken === 'none' ? {} : { keep: await freeId(o.packs(), id) }) });
      } catch (e) {
        log(`packs.inspect failed: ${(e as Error).message}`);
        await forget(owner, u);
        return answer({ problems: [failure(e)] });
      }
    },

    /** An image of the accepted upload, for its card before it is installed; undefined when there is none. */
    async image(owner: object, upload: string, pack: string, file: string): Promise<ImageResult | undefined> {
      const staged = current(owner, upload)?.staged;
      if (!staged?.id || staged.id !== pack) return undefined;
      return packImage(staged.dir, pack, file);
    },

    /** Moves the accepted upload into the packs, then drops it whatever happens. */
    async install(owner: object, m: { rid: string; upload: string; as?: 'replace' | 'keep' }): Promise<Installed> {
      const u = current(owner, m.upload), staged = u?.staged;
      if (!u || !staged?.id) { await drop(owner); return { type: 'packs.installed', rid: m.rid, reason: 'not_zip' }; }
      let answer: Installed;
      try {
        answer = { type: 'packs.installed', rid: m.rid, id: await installStaged(staged.dir, staged.id, o.packs(), m.as) };
      } catch (e) {
        const p: PackProblem = failure(e);
        if (p.reason === 'unreadable') log(`packs.install failed: ${(e as Error).message}`);
        answer = { type: 'packs.installed', rid: m.rid, reason: p.reason, ...(p.where ? { where: p.where } : {}) };
      }
      await forget(owner, u);
      return answer;
    },

    drop,
    /** Removes every upload's files, a previous daemon's included. */
    async clear(): Promise<void> {
      await Promise.all([...uploads.keys()].map(drop));
      await rm(o.root, { recursive: true, force: true });
    }
  };
}
