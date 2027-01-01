// A mockup's page made whole for the phone: its own relative images, styles and scripts go inside it as `data:` addresses, each read through
// the checks of the local mockup server. Nothing is fetched from the network. This is no sanitizer: what keeps the page's code harmless is the
// frame it is shown in (@ledge/protocol mockupFrame.ts).
import { constants } from 'node:fs';
import { lstat, open, readlink, realpath, type FileHandle } from 'node:fs/promises';
import { dirname, relative, resolve, sep } from 'node:path';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { servedFile, type ServedRoot } from '../daemon/mockups.js';

/** The page, or its files once inside it, pass the limit. */
export class MockupTooLarge extends Error {}
export class MockupGone extends Error {}

/** Style sheets importing one another, this deep at most. */
const CSS_DEPTH = 5;
/** The files of its own a page may name, each time it names one; past it, the page is too large. */
const ADDRESSES_MAX = 2000;
/** A style or an image list longer than this is left as it is, and an address longer than `ADDRESS_MAX` is no file's. */
const ATTR_MAX = 1_048_576;
const ADDRESS_MAX = 2048;
/** The daemon does nothing else meanwhile: a page is worked on for so long at once. */
const TURN_MS = 10;
const READ_BYTES = 1_048_576;
/** Addresses a browser opens a connection for before any request: an address on the network in them goes. */
const EARLY = new Set(['preconnect', 'dns-prefetch', 'prefetch', 'prerender', 'preload', 'modulepreload']);
const RAW = new Map(['script', 'style', 'textarea', 'title', 'xmp'].map(n => [n, new RegExp(`</${n}`, 'gi')]));
/** The attributes read here. */
const NAMES = new Set(['style', 'srcset', 'rel', 'href', 'xlink:href', 'src', 'poster']);

/** What a place in the page may hold: a file of another type stays out, whatever its address says. */
type Want = 'image' | 'css' | 'script' | 'image or font';
const fits = (type: string, want: Want): boolean => (want === 'css' ? type.startsWith('text/css') : want === 'script' ? type.startsWith('text/javascript')
  : type.startsWith('image/') || (want === 'image or font' && type.startsWith('font/')));
const hidden = (root: string, file: string): boolean => relative(root, file).split(sep).some(n => n.startsWith('.'));

/** Opens a file `servedFile` allowed, and makes sure it is still the one at that path, with no link on the way: it may have been replaced
 *  between the check and the opening. Whoever calls closes it. */
export async function openServed(real: string): Promise<{ file: FileHandle; size: number }> {
  const file = await open(real, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const st = await file.stat({ bigint: true });
    if (!st.isFile()) throw new MockupGone();
    if (process.platform === 'linux') {
      // The system's own word on what was opened, in one step.
      if (await readlink(`/proc/self/fd/${file.fd}`) !== real) throw new MockupGone();
    } else {
      if (await realpath(real) !== real) throw new MockupGone();
      const now = await lstat(real, { bigint: true });
      if (now.dev !== st.dev || now.ino !== st.ino) throw new MockupGone();
    }
    return { file, size: Number(st.size) };
  } catch (e) { await file.close(); throw e; }
}

/** Reads such a file, never past `max` bytes: its size is judged before any room is made for it. */
export async function readServed(real: string, max: number, signal?: AbortSignal): Promise<Buffer> {
  const { file, size } = await openServed(real);
  try {
    if (size > max) throw new MockupTooLarge();
    const buf = Buffer.alloc(size);
    let at = 0;
    while (at < size) {
      signal?.throwIfAborted();
      const { bytesRead } = await file.read(buf, at, Math.min(READ_BYTES, size - at), at);
      if (!bytesRead) break;
      at += bytesRead;
    }
    return buf.subarray(0, at);
  } finally { await file.close(); }
}

const ENTITIES: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' };
export const unescapeHtml = (s: string): string => s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(amp|quot|apos|lt|gt));/gi, (all, dec?: string, hex?: string, name?: string) => {
  if (name) return ENTITIES[name.toLowerCase()]!;
  const n = dec ? Number(dec) : parseInt(hex!, 16);
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
});
const escapeAttr = (s: string): string => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

interface Attr { /** As written, without its quotes. */ raw: string; /** The value's place, quotes included. */ start: number; end: number }
/** Where `re`, a `g` expression, first matches from `i`, else the end. */
const find = (re: RegExp, s: string, i: number): number => { re.lastIndex = i; return re.exec(s)?.index ?? s.length; };

/**
 * `file`: the page, already allowed by `servedFile` as `real`. Throws `MockupTooLarge` past `max` bytes, everything counted, and the
 * signal's reason once it is aborted. Its files are read one at a time.
 */
export async function wholePage(at: ServedRoot, file: string, real: string, max: number, signal?: AbortSignal): Promise<Buffer> {
  let since = performance.now();
  /** Lets the daemon do the rest of its work. */
  const breathe = async (): Promise<void> => { await nextTurn(); signal?.throwIfAborted(); since = performance.now(); };
  const late = (): boolean => performance.now() - since > TURN_MS;

  const html = (await readServed(real, max, signal)).toString('utf8').replace(/^\ufeff/, '');
  const realRoot = await realpath(at.root);
  let used = Buffer.byteLength(html), addresses = 0;
  const take = (n: number): void => { used += n; if (used > max) throw new MockupTooLarge(); };

  /** The file an address of the page names, or null when it is not one of the page's own: another site, an absolute path, outside the folder. */
  const local = (url: string, dir: string): string | null => {
    if (at.file || url.length > ADDRESS_MAX) return null;
    const raw = url.trim().replace(/[\t\n\r]/g, '').replace(/[?#].*$/s, '');
    if (!raw || /^[a-z][a-z0-9+.-]*:/i.test(raw) || /^[\\/]/.test(raw)) return null;
    let path: string;
    try { path = decodeURIComponent(raw); } catch { return null; }
    if (/[\0\\]/.test(path)) return null;
    const abs = resolve(dir, path);
    return abs.startsWith(at.root + sep) && !hidden(at.root, abs) ? abs : null;
  };
  const embed = async (url: string, dir: string, want: Want, sheets: readonly string[] = []): Promise<string | null> => {
    const path = local(url, dir);
    if (!path) return null;
    if (++addresses > ADDRESSES_MAX) throw new MockupTooLarge();
    signal?.throwIfAborted();
    const got = await servedFile(at, path);
    if (got === 413) throw new MockupTooLarge();
    // A link's own name says nothing of what it leads to, here too.
    if (got === 404 || !fits(got.type, want) || hidden(realRoot, got.file)) return null;
    const css = want === 'css';
    if (css && (sheets.length >= CSS_DEPTH || sheets.includes(got.file))) return null;
    let body: Buffer;
    try { body = await readServed(got.file, Math.max(0, Math.floor((max - used) * 3 / 4)), signal); }
    catch (e) { if (e instanceof MockupTooLarge || signal?.aborted) throw e; return null; }
    if (css) {
      // Its own files count while it is made, then once, inside it.
      const before = used;
      take(body.length);
      body = Buffer.from(await sheet(body.toString('utf8'), dirname(path), [...sheets, got.file]));
      used = before;
    }
    const type = got.type.replace(/\s/g, '');
    take(Math.ceil(body.length / 3) * 4 + type.length + 13);
    return `data:${type};base64,${body.toString('base64')}`;
  };
  /** A style sheet, or a `style` attribute, with the files it names inside it. A long address (a `data:` one already) is left as it is. */
  const sheet = async (css: string, dir: string, sheets: readonly string[] = []): Promise<string> => {
    const out: string[] = [], word = /@import\s{1,20}|url\(\s{0,20}/gi;
    const quoted = /"([^"\n]{1,2048})"|'([^'\n]{1,2048})'/y, inside = /(?:"([^"\n]{1,2048})"|'([^'\n]{1,2048})'|([^()"'\s]{1,2048}))\s{0,20}\)/y;
    let last = 0, imports = -1;
    for (let m = word.exec(css); m; m = word.exec(css)) {
      if (late()) await breathe();
      const end = word.lastIndex, rule = m[0][0] === '@', re = rule ? quoted : inside;
      const want: Want = rule || imports === m.index ? 'css' : 'image or font';
      if (rule) imports = end;
      re.lastIndex = end;
      const arg = re.exec(css);
      if (!arg) continue;
      word.lastIndex = re.lastIndex;
      const data = await embed(arg[1] ?? arg[2] ?? arg[3] ?? '', dir, want, sheets);
      if (!data) continue;
      out.push(css.slice(last, rule ? end : m.index), `url("${data}")`);
      last = word.lastIndex;
    }
    return out.join('') + css.slice(last);
  };
  const srcset = async (value: string, dir: string): Promise<string | null> => {
    const out: string[] = [], comma = /,\s/g;
    let changed = false;
    for (let i = 0; i < value.length;) {
      if (late()) await breathe();
      const end = find(comma, value, i), one = value.slice(i, end).trim(), space = one.search(/\s/);
      const url = space < 0 ? one : one.slice(0, space), data = await embed(url, dir, 'image');
      if (data) changed = true;
      out.push((data ?? url) + (space < 0 ? '' : one.slice(space)));
      i = end + 2;
    }
    return changed ? out.join(', ') : null;
  };

  /** The attributes of a tag from `i` that are read here, the first of each name as in a browser, and where the tag ends. */
  const gap = /[^\s/]/g, nameEnd = /[\s=>/]/g, solid = /\S/g, bareEnd = /[\s>]/g;
  const attrsAt = async (i: number): Promise<{ attrs: Map<string, Attr>; end: number }> => {
    const attrs = new Map<string, Attr>();
    for (i = find(gap, html, i); i < html.length && html[i] !== '>'; i = find(gap, html, i)) {
      if (late()) await breathe();
      const from = i;
      i = find(nameEnd, html, i + 1);
      const eq = find(solid, html, i);
      if (html[eq] !== '=') { i = Math.max(i, eq); continue; }
      const start = find(solid, html, eq + 1), q = html[start];
      // `<a b=>`: no value, and the tag ends there.
      if (q === '>' || q === undefined) { i = start; continue; }
      const mark = q === '"' || q === "'", close = mark ? html.indexOf(q, start + 1) : find(bareEnd, html, start), stop = close < 0 ? html.length : close;
      const end = mark && close >= 0 ? close + 1 : stop, name = i - from > 16 ? '' : html.slice(from, i).toLowerCase();
      if (NAMES.has(name) && !attrs.has(name)) attrs.set(name, { raw: html.slice(mark ? start + 1 : start, stop), start, end });
      i = end;
    }
    return { attrs, end: Math.min(i + 1, html.length) };
  };
  /** What goes in place of an attribute's value, or null to leave it. */
  const inPlace = async (tag: string, name: string, a: Attr, link: { early: boolean; want?: Want } | null, dir: string): Promise<string | null> => {
    if (link?.early && name === 'href') return '';
    if (a.raw.length > ATTR_MAX) return null;
    if (name === 'style') { const css = unescapeHtml(a.raw), whole = await sheet(css, dir); return whole === css ? null : whole; }
    if (name === 'srcset') return tag === 'img' || tag === 'source' ? srcset(unescapeHtml(a.raw), dir) : null;
    const want: Want | undefined = name === 'src' ? (tag === 'script' ? 'script' : tag === 'img' || tag === 'input' ? 'image' : undefined)
      : name === 'poster' ? (tag === 'video' ? 'image' : undefined) : name === 'rel' ? undefined
        : tag === 'image' ? 'image' : name === 'href' ? link?.want : undefined;
    return want ? embed(unescapeHtml(a.raw), dir, want) : null;
  };
  const linkOf = (rel: Attr | undefined): { early: boolean; want?: Want } => {
    if (!rel) return { early: false };
    // Too long to be read: nobody writes one for a style sheet.
    if (rel.raw.length > ADDRESS_MAX) return { early: true };
    const words = unescapeHtml(rel.raw).toLowerCase().split(/\s+/);
    return { early: words.some(w => EARLY.has(w)), ...(words.includes('stylesheet') ? { want: 'css' as const } : words.includes('icon') ? { want: 'image' as const } : {}) };
  };

  const dir = dirname(file), out: string[] = [], tag = /[a-z][^\s/>]{0,63}/iy;
  let last = 0;
  const put = (start: number, end: number, text: string): void => { out.push(html.slice(last, start), text); last = end; };
  for (let i = html.indexOf('<'); i >= 0; i = html.indexOf('<', i)) {
    if (late()) await breathe();
    if (html.startsWith('<!--', i)) { const end = html.indexOf('-->', i + 4); if (end < 0) break; i = end + 3; continue; }
    tag.lastIndex = i + 1;
    const name = tag.exec(html)?.[0].toLowerCase();
    if (!name) { i++; continue; }
    const { attrs, end } = await attrsAt(i + 1 + name.length);
    const link = name === 'link' ? linkOf(attrs.get('rel')) : null;
    for (const [n, a] of attrs) { const next = await inPlace(name, n, a, link, dir); if (next !== null) put(a.start, a.end, `"${escapeAttr(next)}"`); }
    i = end;
    const close = RAW.get(name);
    if (!close) continue;
    const stop = find(close, html, i);
    if (name === 'style') { const css = html.slice(i, stop), whole = await sheet(css, dir); if (whole !== css) put(i, stop, whole); }
    i = stop;
  }
  const whole = Buffer.from(out.join('') + html.slice(last));
  if (whole.length > max) throw new MockupTooLarge();
  return whole;
}
