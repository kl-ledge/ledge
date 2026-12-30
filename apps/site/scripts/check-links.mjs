import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Reads the built site and names every internal link that leads nowhere: a page, a media file or an anchor. The build
// runs it last, so a setup guide can never be published with a dead link to another one.

/** Undoes the escapes Astro writes in an attribute. */
const unescape = text => text.replace(/&#38;|&amp;/g, '&').replace(/&#39;/g, '\'').replace(/&quot;|&#34;/g, '"');

/** Every dead internal link of the site built in `dir`, as `page: link`. `origin` is the site's own public address. */
export function deadLinks(dir, origin) {
  const pages = readdirSync(dir, { recursive: true }).map(String).filter(path => path.endsWith('.html')).sort();
  const ids = new Map();
  const idsOf = file => {
    if (!ids.has(file)) ids.set(file, new Set([...readFileSync(file, 'utf8').matchAll(/\sid="([^"]*)"/g)].map(m => unescape(m[1]))));
    return ids.get(file);
  };
  const dead = [];
  for (const page of pages) {
    const file = join(dir, page);
    for (const [, raw] of readFileSync(file, 'utf8').matchAll(/\s(?:href|src|poster)="([^"]*)"/g)) {
      const link = unescape(raw);
      const own = link.startsWith(`${origin}/`) ? link.slice(origin.length) : link;
      if (!own.startsWith('#') && (!own.startsWith('/') || own.startsWith('//'))) continue;
      const [address, anchor] = own.split('#');
      let target = address === '' ? file : join(dir, decodeURIComponent(address.split('?')[0]));
      if (existsSync(target) && statSync(target).isDirectory()) target = join(target, 'index.html');
      if (!existsSync(target) || (anchor && !idsOf(target).has(decodeURIComponent(anchor)))) dead.push(`${page}: ${link}`);
    }
  }
  return dead;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = resolve(import.meta.dirname, '../dist');
  const dead = deadLinks(dir, process.env.SITE_URL ?? 'https://kl-ledge.dev');
  for (const line of dead) console.error(line);
  if (dead.length > 0) { console.error(`${dead.length} dead link(s) in ${relative(process.cwd(), dir) || dir}`); process.exit(1); }
}
