import { en } from './en.ts';
import { fr, type Catalogue } from './fr.ts';

export type { Catalogue };
export type Locale = 'fr' | 'en';
/** The two pages of the site: the one that shows Ledge and the one that installs it. */
export type PageKind = 'home' | 'install';

/** English is the default language and lives at the root; every other language has its own prefix. */
export const defaultLocale: Locale = 'en';

/** Puts the no-break spaces French typography asks for (inside « », before : ; ? !), so a quote or a colon never starts a
 *  line alone. The copy itself is written with plain spaces. */
function spaced<T>(copy: T): T {
  if (typeof copy === 'string') return copy.replace(/« /g, '«\u00a0').replace(/ »/g, '\u00a0»').replace(/ ([:;?!])(?=\s|$)/g, '\u00a0$1') as T;
  if (Array.isArray(copy)) return copy.map(item => spaced(item)) as T;
  if (typeof copy === 'object' && copy !== null) return Object.fromEntries(Object.entries(copy).map(([key, value]) => [key, spaced(value)])) as T;
  return copy;
}

/** What the page needs to know about a language besides its copy: the short code the switch shows, the name a screen
 *  reader announces (each in its own language, as a visitor looking for it would read it) and its Open Graph locale. */
export const locales: Record<Locale, { code: string; name: string; og: string; copy: Catalogue }> = {
  en: { code: 'EN', name: 'English', og: 'en_US', copy: en },
  fr: { code: 'FR', name: 'Français', og: 'fr_FR', copy: spaced(fr) }
};

const paths: Record<PageKind, Record<Locale, string>> = {
  home: { en: '/', fr: '/fr/' },
  install: { en: '/install/', fr: '/fr/installer/' }
};

/** The address of a page in a language. */
export const pathOf = (page: PageKind, locale: Locale): string => paths[page][locale];

export const localeList = Object.keys(locales) as Locale[];

const escapeHtml = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A command or a value shown in monospace inside a sentence; `tone` picks its colour (see `.code--*` in the stylesheet). */
export const code = (text: string, tone: 'amber' | 'ink' | 'amber-inline' = 'ink'): string =>
  `<code class="code code--${tone}">${escapeHtml(text)}</code>`;

/** Turns a catalogue string into safe HTML: the text is escaped, then each `{name}` hole receives the markup given for it.
 *  A hole with no markup is a mistake in the component, so it fails the build instead of printing braces. */
export function rich(text: string, holes: Record<string, string> = {}): string {
  return escapeHtml(text).replace(/\{(\w+)\}/g, (_, name: string) => {
    const html = holes[name];
    if (html === undefined) throw new Error(`No markup given for the hole {${name}} in “${text}”`);
    return html;
  });
}

/** Turns a sentence of the setup page into safe HTML: `code` between backquotes, and `[words](target)` as a link to the
 *  address `addresses` gives for that target. A target with no address is a mistake in the copy, so it fails the build. */
export function prose(text: string, addresses: Record<string, string>): string {
  return escapeHtml(text)
    .replace(/`([^`]+)`/g, '<code class="code code--amber-inline">$1</code>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, words: string, target: string) => {
      const href = addresses[target];
      if (href === undefined) throw new Error(`No address given for the link (${target}) in “${text}”`);
      return `<a href="${escapeHtml(href)}">${words}</a>`;
    });
}
