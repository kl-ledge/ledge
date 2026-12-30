import type { APIRoute } from 'astro';
import { site } from '../config.ts';
import { localeList, pathOf, type PageKind } from '../i18n/index.ts';

const absolute = (path: string) => new URL(path, site.url).href;

const pages: PageKind[] = ['home', 'install'];

/** Lists each page in each language for search engines, with its language alternates, so they index them all and show the
 *  visitor the one in their language. */
export const GET: APIRoute = () => {
  const urls = pages.flatMap(page => {
    const alternates = localeList
      .map(l => `    <xhtml:link rel="alternate" hreflang="${l}" href="${absolute(pathOf(page, l))}"/>`)
      .join('\n');
    return localeList.map(l => `  <url>\n    <loc>${absolute(pathOf(page, l))}</loc>\n${alternates}\n  </url>`);
  }).join('\n');
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls}
</urlset>
`;
  return new Response(body, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
};
