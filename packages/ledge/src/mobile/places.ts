// The places of this PC in the words of agents (a report, a question, a task): a phone has no use for them, and they name its user.
// Agents write paths in many ways: this takes away what it recognises, it proves nothing of the rest.
import { homedir } from 'node:os';

const escaped = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** What goes on a path once it started. A name with spaces is read whole only between backslashes, where a sentence has none. */
const REST = String.raw`(?:(?:\\+[^\\/:*?"<>|\r\n\t\x60…]{1,100}(?=\\))*[\\/][^\s"'\x60<>|()[\]{},;*…]*)?`;
/** An account's folder name: with spaces before a backslash, or when its other words are capitalised too. */
const NAME = String.raw`(?:[^\\/:*?"<>|\r\n\t\x60…]{1,100}(?=\\)|[^\s\\/:"'\x60<>|()[\]{},;*…]{1,100}(?: \p{Lu}[^\s\\/:"'\x60<>|()[\]{},;*…]{0,100}){1,3}(?=[\\/])|[^\s\\/:"'\x60<>|()[\]{},;*…]{1,100})`;
/** Not inside a word or a relative path (`src/home/a.ts`), but a compiler's flag may be glued to it (`-I/home/…`). */
const LEFT = String.raw`(?:(?<![\w./\\~…-])|(?<=(?<![\w-])-[A-Za-z]))`;
/** The system's own roots. A route (`/fr/`), a URL or « and/or » starts with none. */
const ROOTS = ['home', 'root', 'Users', 'mnt', 'tmp', 'var', 'etc', 'opt', 'usr', 'run', 'srv', 'private', 'Volumes', 'media'];
/** Schemes whose address is a page or a repository, not a place of this PC. */
const WEB = /^(?:https?|wss?|git|ssh|ftp):/i;

/** What a path leaves: its last name, and the sentence's own punctuation; of an account's folder alone, nothing. */
function last(path: string, home = false): string {
  // Counted by hand: an anchored `[…]+$` is quadratic on a long run that does not end it.
  let end = path.length;
  while (end > 0 && '.:!?'.includes(path[end - 1]!)) end--;
  const user = home ? null : /[\\/](?:home|users)[\\/]+[^\\/]+/i.exec(path.slice(0, end));
  const name = path.slice(user ? user.index + user[0].length : 0, end).split(/[\\/]/).filter(Boolean).at(-1);
  return `${name === undefined ? '…' : `…/${name}`}${path.slice(end)}`;
}

/** The person's home folders, each as an agent may write it: this system's, and Windows' when the environment names it. */
export function homesOf(o: { home?: string; env?: NodeJS.ProcessEnv } = {}): string[] {
  const env = o.env ?? process.env, out = new Set([o.home ?? homedir()]);
  const windows = /(?:^|:)\/mnt\/([a-z])\/Users\/(?!(?:Public|Default|All Users)\/)([^/:]+)\//i.exec(env.PATH ?? '') ?? /^([a-z]):\\Users\\([^\\]+)/i.exec(env.USERPROFILE ?? '');
  if (windows) {
    const [, drive, name] = windows;
    for (const start of [`/mnt/${drive}/Users/`, `/${drive}/Users/`, `${drive}:/Users/`, `${drive}:\\Users\\`, `${drive}:\\\\Users\\\\`]) out.add(start + name);
  }
  return [...out].map(h => h.replace(/[\\/]+$/, '')).filter(h => h.length > 3);
}

/** What takes the places away from a text: the `homes` first, wherever they are, then every path that starts at a root of a system, or
 *  of one of the folders `roots`. A path relative to a project stays. */
export function maskOf(o: { homes: readonly string[]; roots: readonly string[] }): (text: string) => string {
  const any = (all: readonly string[]) => [...all].sort((a, b) => b.length - a.length).map(escaped).join('|');
  // A home at the root (`/root`) is also a folder's name or a word: it is read only where a path starts.
  const deep = o.homes.filter(h => /[\\/][^\\/]+[\\/]/.test(h)), shallow = o.homes.filter(h => !deep.includes(h));
  const starts = [...(deep.length ? [`(?:${any(deep)})`] : []), ...(shallow.length ? [`${LEFT}(?:${any(shallow)})`] : [])];
  const home = starts.length ? new RegExp(`(?:${starts.join('|')})(?![\\w-])${REST}`, 'giu') : null;
  // Claude Code names a project's folder by its path, each separator a hyphen.
  const slug = deep.length ? new RegExp(any(deep.map(h => h.replace(/[\\/.]/g, '-'))), 'gi') : null;
  const tops = any([...new Set([...ROOTS, ...o.roots.flatMap(r => /^\/([^/]+)/.exec(r)?.[1] ?? [])])]);
  const start = String.raw`(?:/(?:${tops})/|//wsl|/[a-z]/Users/|~/|[A-Za-z]:[\\/]|\\\\)`;
  const quoted = new RegExp(`"(?=${start})([^"\\n]{1,400})"|'(?=${start})([^'\\n]{1,400})'`, 'gu');
  const place = new RegExp([
    String.raw`(?<![\w+.-])[A-Za-z][\w+.-]{1,20}://[^\s"'\x60<>()]*`,
    `${LEFT}(?:${[
      String.raw`(?:/mnt/[a-z]|/[a-z]|//wsl[.$\w]{0,20}/[^/\s]{1,60})?/(?:home|Users)/+${NAME}`,
      String.raw`[A-Za-z]:[\\/]+[Uu]sers[\\/]+${NAME}`,
      String.raw`/(?:${tops})(?=/)`, '~(?=/)', String.raw`[A-Za-z]:(?=[\\/])`, String.raw`\\(?=\\+[\w$.-]{1,100}\\)`, String.raw`//wsl[.$\w]{0,20}(?=/)`
    ].join('|')})${REST}`
  ].join('|'), 'gu');
  return text => {
    let t = text.replace(quoted, (all: string, a?: string, b?: string) => `${all[0]}${last(a ?? b!)}${all[0]}`);
    if (home) t = t.replace(home, path => last(path.slice(o.homes.reduce((n, h) => (h.length > n && path.slice(0, h.length).toLowerCase() === h.toLowerCase() ? h.length : n), 0)), true));
    t = t.replace(place, path => (WEB.test(path) ? path : last(path)));
    return slug ? t.replace(slug, '…') : t;
  };
}

const homes = homesOf();
let mask = maskOf({ homes, roots: [] }), known = '';

/** The folders of the person's projects, from now on: their roots (`/workspace`, `/data`) are places too. */
export function knowPlaces(roots: readonly string[]): void {
  const key = JSON.stringify(roots);
  if (key !== known) { known = key; mask = maskOf({ homes, roots }); }
}

/** The text with each absolute path of this PC it recognises reduced to its last name (`/home/me/shop/a.md` → `…/a.md`). */
export const withoutPlaces = (text: string): string => mask(text);
