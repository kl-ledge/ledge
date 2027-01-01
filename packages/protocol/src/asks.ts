/** Stands for what is not said to the reader (a code block, a code span, a URL): it ends in no `?` and holds no word. */
const OPAQUE = '∎';
const WORD = /(?<![\p{L}\p{N}_])(?:(?:tu|te|vous|toi|ton|ta|tes|votre|vos|je|you|your|should I|shall I|do I)(?![\p{L}\p{N}_])|[tj]['’](?=\p{L}))/iu;

/** The most `questionPart` keeps: a question is looked for in this much of the last paragraph's end: a `Stop` is judged while the daemon waits. */
export const QUESTION_MAX = 4000;
/** What opens a list's item, a quote's line or a heading. */
const ITEM = /^\s*(?:[-*+>]|\d+[.)]|#+)\s+/;
const TRAILING = /[\s*_`»")]/;

/** The text with each fenced code block, closed or not, as one opaque line. */
function withoutFences(text: string): string {
  const out: string[] = [];
  let fence: string | undefined;
  for (const line of text.split('\n')) {
    const mark = /^\s*(`{3,}(?=[^`]*$)|~{3,})/.exec(line)?.[1];
    if (!fence) { out.push(mark ? OPAQUE : line); fence = mark; }
    else if (mark?.startsWith(fence) && line.trim() === mark) fence = undefined;
  }
  return out.join('\n');
}

/** The reply's last paragraph, no longer than `QUESTION_MAX`. */
function lastParagraph(text: string): string {
  const last = withoutFences(text.replace(/\r\n/g, '\n')).trim().split(/\n[ \t]*\n/).at(-1)!;
  // A cut tail starts after its first blank: never on half a word or half a URL.
  return last.length > QUESTION_MAX ? last.slice(-QUESTION_MAX).replace(/^\S*/, '') : last;
}

/**
 * Whether a reply ends with a question to the user: its last paragraph ends with `?` and addresses the reader. An estimate,
 * in French and English.
 */
export function asksUser(text: string): boolean {
  const tail = lastParagraph(text);
  const said = tail.replace(/(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)/g, OPAQUE).replace(/https?:\/\/[^\s)>\]]+/g, OPAQUE);
  // Stripped from the end by hand: an anchored `[…]+$` is quadratic on a long run that does not reach the end.
  let end = said.length;
  while (end > 0 && TRAILING.test(said[end - 1]!)) end--;
  return said[end - 1] === '?' && WORD.test(said.slice(0, end));
}

/** What a reply that asks the user something is kept by: its last paragraph, where `lastQuestion` reads the same question. Null when it asks nothing. */
export const questionPart = (text: string): string | null => (asksUser(text) ? lastParagraph(text) : null);

/** The lines without those of a Markdown table, which is never what is asked; the last line, which asks, is none of them. */
function withoutTables(lines: string[]): string[] {
  const row = new Set<number>();
  lines.forEach((line, at) => {
    if (!/^[\s:|-]+$/.test(line) || !line.includes('|') || !line.includes('-')) return;
    for (let i = at - 1; i < lines.length - 1 && (i <= at || lines[i]!.includes('|')); i++) row.add(i);
  });
  return lines.map((line, i) => (row.has(i) ? '' : line));
}

/** A sentence without its emphasis: a code span is kept as written, and so is a name between underscores (`__init__`). */
const withoutMarkup = (text: string): string => text.split(/(`+[^`]*`+)/).map((part, i) => (i % 2 ? part.replace(/`/g, '')
  : part.replace(/[*`]/g, '').replace(/(?<!\S)(__[a-z0-9]+(?:_[a-z0-9]+)*__)(?![\w])|(?<![^\s(])_+|(?<!\s)_+(?![^\s.,?!)])/g, (_all, name?: string) => name ?? ''))).join('');

/**
 * The question `asksUser` saw, alone and without its markup, for a row that has room for a line or two: the reply's last sentence, with
 * those before it back to the one that speaks to the reader. Past `max` characters its beginning gives way. Null when the reply asks nothing.
 */
export function lastQuestion(text: string, max: number): string | null {
  if (!asksUser(text)) return null;
  // A list's items are sentences of their own, and so is the line under them; any other line break only wraps one.
  let item = false;
  const lines = withoutTables(lastParagraph(text).split('\n')).map(line => {
    if (line === '') { item = true; return ''; }
    const bare = line.replace(ITEM, ''), starts = item || bare !== line;
    item = bare !== line;
    return `${starts ? '\n' : ' '}${bare}`;
  });
  const plain = withoutMarkup(lines.join(''));
  const sentences = plain.split(/(?<=[.!?…:][)»"]*)\s+(?=[^\s?!»:;])|\n/).map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
  let from = sentences.length - 1;
  while (from > 0 && !WORD.test(sentences[from]!)) from--;
  const question = sentences.slice(from).join(' ');
  return question.length <= max ? question : `…${question.slice(-(max - 1)).replace(/^[\udc00-\udfff]/, '')}`;
}
