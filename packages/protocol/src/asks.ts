/** Stands for what is not said to the reader (a code block, a code span, a URL): it ends in no `?` and holds no word. */
const OPAQUE = '∎';
const WORD = /(?<![\p{L}\p{N}_])(?:(?:tu|te|vous|toi|ton|ta|tes|votre|vos|je|you|your|should I|shall I|do I)(?![\p{L}\p{N}_])|[tj]['’](?=\p{L}))/iu;

/** A question is looked for in this much of the last paragraph's end: a `Stop` is judged while the daemon waits. */
const TAIL = 4000;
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

/**
 * Whether a reply ends with a question to the user: its last paragraph ends with `?` and addresses the reader. An estimate,
 * in French and English.
 */
export function asksUser(text: string): boolean {
  const last = withoutFences(text.replace(/\r\n/g, '\n')).trim().split(/\n[ \t]*\n/).at(-1)!;
  // A cut tail starts after its first blank: never on half a word or half a URL.
  const tail = last.length > TAIL ? last.slice(-TAIL).replace(/^\S*/, '') : last;
  const said = tail.replace(/(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)/g, OPAQUE).replace(/https?:\/\/[^\s)>\]]+/g, OPAQUE);
  // Stripped from the end by hand: an anchored `[…]+$` is quadratic on a long run that does not reach the end.
  let end = said.length;
  while (end > 0 && TRAILING.test(said[end - 1]!)) end--;
  return said[end - 1] === '?' && WORD.test(said.slice(0, end));
}
