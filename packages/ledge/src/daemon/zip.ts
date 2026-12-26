import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';

/**
 * A deliberately narrow .zip reader and writer for packs (docs/mockups/ledge-packs-share.md, step 1). Only what a pack needs is
 * read: stored (0) and deflated (8) entries, on one disk, without ZIP64 or encryption, whose central directory and local headers
 * agree. Anything else is refused, never read "as best it can": a .zip comes from someone else.
 */

/** Why a .zip is refused; the message stays in the daemon's log, a front is only told `not_zip`. */
export class ZipError extends Error {
  constructor(message: string) { super(`zip: ${message}`); this.name = 'ZipError'; }
}

/** An entry as the central directory names it, checked against its local header. `size` is what it inflates to. */
export interface ZipEntry {
  name: string;
  dir: boolean;
  method: 0 | 8;
  size: number;
  compressed: number;
  crc: number;
  /** Where its local header, then its data, start in the archive. */
  header: number;
  data: number;
}

export interface ZipLimits {
  /** Entries in all, folders included. */
  entries: number;
  /** The comment after the central directory (bytes). */
  comment: number;
}

const EOCD = 0x06054b50, CENTRAL = 0x02014b50, LOCAL = 0x04034b50, DESCRIPTOR = 0x08074b50, ZIP64_LOCATOR = 0x07064b50;
/** General purpose flags a pack's .zip may carry: deflate's level (1, 2), sizes after the data (3), UTF-8 names (11). Encryption
 *  (0, 6), patched data (5) and the rest are refused. */
const FLAGS_ALLOWED = (1 << 1) | (1 << 2) | (1 << 3) | (1 << 11);
const S_IFMT = 0o170000, S_IFREG = 0o100000, S_IFDIR = 0o040000;
/** Host systems whose high external attributes are a Unix mode: Unix (3) and macOS (19). */
const UNIX_HOSTS = new Set([3, 19]);

/** A name that would leave the folder it is unpacked into, on Linux or on Windows. */
function unsafe(name: string): boolean {
  if (name === '' || name.includes('\\') || name.includes('\0') || name.startsWith('/') || /^[A-Za-z]:/.test(name)) return true;
  const parts = name.replace(/\/$/, '').split('/');
  return parts.some(p => p === '' || p === '.' || p === '..');
}

/** CP437 for names without the UTF-8 flag: only its ASCII half is kept as is; anything else cannot be a pack's file anyway. */
const decodeName = (bytes: Buffer, utf8: boolean): string => (utf8 ? bytes.toString('utf8') : bytes.toString('latin1'));

/** The central directory of `zip`, each entry checked against its local header. Throws `ZipError` on anything outside the format. */
export function readZipEntries(zip: Buffer, limits: ZipLimits): ZipEntry[] {
  if (zip.length < 22) throw new ZipError('too short');
  // The end record sits at the very end, after a comment of at most `limits.comment` bytes.
  let end = -1;
  for (let at = zip.length - 22; at >= Math.max(0, zip.length - 22 - limits.comment); at--) {
    if (zip.readUInt32LE(at) === EOCD && at + 22 + zip.readUInt16LE(at + 20) === zip.length) { end = at; break; }
  }
  if (end < 0) throw new ZipError('no end record');
  if (end >= 20 && zip.readUInt32LE(end - 20) === ZIP64_LOCATOR) throw new ZipError('zip64');
  const disk = zip.readUInt16LE(end + 4), cdDisk = zip.readUInt16LE(end + 6);
  const onDisk = zip.readUInt16LE(end + 8), total = zip.readUInt16LE(end + 10);
  const cdSize = zip.readUInt32LE(end + 12), cdOffset = zip.readUInt32LE(end + 16);
  if (disk !== 0 || cdDisk !== 0 || onDisk !== total) throw new ZipError('several disks');
  if (total === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) throw new ZipError('zip64');
  if (total > limits.entries) throw new ZipError('too many entries');
  if (cdOffset + cdSize !== end) throw new ZipError('central directory out of place');

  const entries: ZipEntry[] = [];
  const names = new Set<string>();
  let at = cdOffset;
  for (let i = 0; i < total; i++) {
    if (at + 46 > end || zip.readUInt32LE(at) !== CENTRAL) throw new ZipError('bad central header');
    const madeBy = zip.readUInt16LE(at + 4), flags = zip.readUInt16LE(at + 8), method = zip.readUInt16LE(at + 10);
    const crc = zip.readUInt32LE(at + 16), compressed = zip.readUInt32LE(at + 20), size = zip.readUInt32LE(at + 24);
    const nameLength = zip.readUInt16LE(at + 28), extraLength = zip.readUInt16LE(at + 30), commentLength = zip.readUInt16LE(at + 32);
    const startDisk = zip.readUInt16LE(at + 34), external = zip.readUInt32LE(at + 38), local = zip.readUInt32LE(at + 42);
    const next = at + 46 + nameLength + extraLength + commentLength;
    if (next > end) throw new ZipError('bad central header');
    if (flags & ~FLAGS_ALLOWED) throw new ZipError('flags');
    if (method !== 0 && method !== 8) throw new ZipError('method');
    if (startDisk !== 0) throw new ZipError('several disks');
    if (compressed === 0xffffffff || size === 0xffffffff || local === 0xffffffff || hasExtra(zip, at + 46 + nameLength, extraLength, 0x0001)) throw new ZipError('zip64');
    if (method === 0 && compressed !== size) throw new ZipError('stored sizes differ');
    const nameBytes = zip.subarray(at + 46, at + 46 + nameLength);
    const name = decodeName(nameBytes, (flags & (1 << 11)) !== 0);
    if (unsafe(name)) throw new ZipError('unsafe name');
    if (names.has(name)) throw new ZipError('duplicate entry');
    names.add(name);
    const dir = name.endsWith('/');
    if (UNIX_HOSTS.has(madeBy >> 8)) {
      const mode = external >>> 16, type = mode & S_IFMT;
      // A mode of 0 says nothing; a link, a device or a pipe is refused.
      if (mode !== 0 && type !== (dir ? S_IFDIR : S_IFREG)) throw new ZipError('not a plain file');
    }
    if (dir && (size !== 0 || compressed !== 0)) throw new ZipError('folder with data');
    entries.push({ name, dir, method, size, compressed, crc, header: local, data: localData(zip, local, { flags, method, crc, compressed, size, nameBytes }, cdOffset) });
    at = next;
  }
  if (at !== end) throw new ZipError('central directory size');
  // Entries may not share bytes: overlapping entries are how a small .zip unfolds into a huge one.
  const spans = entries.map(e => [e.header, e.data + e.compressed] as const).sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < spans.length; i++) if (spans[i]![0] < spans[i - 1]![1]) throw new ZipError('overlapping entries');
  return entries;
}

/** Whether the extra field block at `at` holds a field of id `id`; a block that does not parse is refused. */
function hasExtra(zip: Buffer, at: number, length: number, id: number): boolean {
  let p = at;
  while (p < at + length) {
    if (p + 4 > at + length) throw new ZipError('bad extra field');
    const fieldId = zip.readUInt16LE(p), fieldLength = zip.readUInt16LE(p + 2);
    if (p + 4 + fieldLength > at + length) throw new ZipError('bad extra field');
    if (fieldId === id) return true;
    p += 4 + fieldLength;
  }
  return false;
}

/** Checks the local header at `offset` against what the central directory says, and returns where the entry's data starts. */
function localData(zip: Buffer, offset: number, c: { flags: number; method: number; crc: number; compressed: number; size: number; nameBytes: Buffer }, cdOffset: number): number {
  if (offset + 30 > cdOffset || zip.readUInt32LE(offset) !== LOCAL) throw new ZipError('bad local header');
  const flags = zip.readUInt16LE(offset + 6), method = zip.readUInt16LE(offset + 8);
  const crc = zip.readUInt32LE(offset + 14), compressed = zip.readUInt32LE(offset + 18), size = zip.readUInt32LE(offset + 22);
  const nameLength = zip.readUInt16LE(offset + 26), extraLength = zip.readUInt16LE(offset + 28);
  if (flags !== c.flags || method !== c.method) throw new ZipError('local header differs');
  if (!zip.subarray(offset + 30, offset + 30 + nameLength).equals(c.nameBytes)) throw new ZipError('local name differs');
  if (hasExtra(zip, offset + 30 + nameLength, extraLength, 0x0001)) throw new ZipError('zip64');
  const data = offset + 30 + nameLength + extraLength;
  const after = data + c.compressed;
  const sizesAfter = (flags & (1 << 3)) !== 0;
  if (sizesAfter) {
    // The sizes follow the data: the local header holds zeros or the same values, and the descriptor must say the same.
    if (!((crc === 0 && compressed === 0 && size === 0) || (crc === c.crc && compressed === c.compressed && size === c.size))) throw new ZipError('local header differs');
    const p = after + (after + 4 <= cdOffset && zip.readUInt32LE(after) === DESCRIPTOR ? 4 : 0);
    if (p + 12 > cdOffset || zip.readUInt32LE(p) !== c.crc || zip.readUInt32LE(p + 4) !== c.compressed || zip.readUInt32LE(p + 8) !== c.size) throw new ZipError('descriptor differs');
  } else if (crc !== c.crc || compressed !== c.compressed || size !== c.size) throw new ZipError('local header differs');
  if (after > cdOffset) throw new ZipError('data out of place');
  return data;
}

/** The bytes of one entry, inflated no further than its announced size and checked against its CRC. */
export function readZipEntry(zip: Buffer, e: ZipEntry): Buffer {
  const raw = zip.subarray(e.data, e.data + e.compressed);
  let out: Buffer;
  if (e.method === 0) out = raw;
  else {
    try { out = inflateRawSync(raw, { maxOutputLength: Math.max(1, e.size) }); } catch { throw new ZipError('does not inflate to its size'); }
  }
  if (out.length !== e.size) throw new ZipError('does not inflate to its size');
  if (crc32(out) !== e.crc) throw new ZipError('crc');
  return out;
}

/** The MS-DOS date and time of `d`, as a .zip stores them. */
function dosTime(d: Date): { time: number; date: number } {
  return { time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date: (Math.max(0, d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() };
}

/** A .zip of `files`, each deflated when that makes it smaller. The names are kept as given (UTF-8), as plain files of mode 0644. */
export function writeZip(files: { name: string; data: Buffer }[], at = new Date()): Buffer {
  const { time, date } = dosTime(at);
  const locals: Buffer[] = [], centrals: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const deflated = deflateRawSync(f.data);
    const method = deflated.length < f.data.length ? 8 : 0;
    const body = method === 8 ? deflated : f.data;
    const crc = crc32(f.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(LOCAL, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(1 << 11, 6); local.writeUInt16LE(method, 8);
    local.writeUInt16LE(time, 10); local.writeUInt16LE(date, 12); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18); local.writeUInt32LE(f.data.length, 22); local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(CENTRAL, 0); central.writeUInt16LE((3 << 8) | 20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(1 << 11, 8);
    central.writeUInt16LE(method, 10); central.writeUInt16LE(time, 12); central.writeUInt16LE(date, 14); central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20); central.writeUInt32LE(f.data.length, 24); central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(((S_IFREG | 0o644) << 16) >>> 0, 38); central.writeUInt32LE(offset, 42);
    locals.push(local, name, body);
    centrals.push(central, name);
    offset += local.length + name.length + body.length;
  }
  const cd = Buffer.concat(centrals);
  const endRecord = Buffer.alloc(22);
  endRecord.writeUInt32LE(EOCD, 0); endRecord.writeUInt16LE(files.length, 8); endRecord.writeUInt16LE(files.length, 10);
  endRecord.writeUInt32LE(cd.length, 12); endRecord.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, endRecord]);
}
