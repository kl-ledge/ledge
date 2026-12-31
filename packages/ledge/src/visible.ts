/** Characters that hide, reorder or break text (controls, bidirectional marks, zero widths, tags, lone surrogates). Newlines,
 *  tabs and one selector choosing how the visible character before it is drawn stay; a run of them could carry data. */
const HIDDEN = /(?!\t|\n|\uFE0E|\uFE0F)[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]|(?<![^\s\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}])(?:\uFE0E|\uFE0F)/gu;
/** Those characters shown as a visible mark, never passed raw. */
export const visible = (s: string): string =>
  s.replace(/\r\n/g, '\n').replace(HIDDEN, c => `[U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}]`);

/** Emoji joined into one picture (« 👩‍💻 »): their joiner hides nothing. */
const JOINED = /\p{Extended_Pictographic}[\uFE0F\p{Emoji_Modifier}]*(?:\u200D\p{Extended_Pictographic}[\uFE0F\p{Emoji_Modifier}]*)+/gu;
/** `visible` for a text people wrote: joined emoji stay whole. */
export function shown(s: string): string {
  let out = '', from = 0;
  for (const m of s.matchAll(JOINED)) { out += visible(s.slice(from, m.index)) + m[0]; from = m.index + m[0].length; }
  return out + visible(s.slice(from));
}
/** The first character of a text that a screen would not show, as « U+001B », or undefined. */
export function hiddenIn(s: string): string | undefined {
  const at = s.replace(/\r\n/g, '\n').replace(JOINED, '').match(HIDDEN)?.[0];
  return at === undefined ? undefined : `U+${at.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`;
}
