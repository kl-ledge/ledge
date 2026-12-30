/** Stands for what is not said to the reader (a code block, a code span, a URL): it ends in no `?` and holds no word. */
const OPAQUE = '∎';
const WORD = /(?<![\p{L}\p{N}_])(?:(?:tu|vous|toi|ton|ta|tes|votre|vos|je|you|your|should I|shall I|do I)(?![\p{L}\p{N}_])|[tj]['’](?=\p{L}))/iu;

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
  const said = last.replace(/(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)/g, OPAQUE).replace(/https?:\/\/[^\s)>\]]+/g, OPAQUE).replace(/[\s*_`»")]+$/u, '');
  return said.endsWith('?') && WORD.test(said);
}
