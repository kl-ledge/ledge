/** What a question put to the user says, and what it lets them choose from. */
export interface Decision {
  /** The agent's words around its options. */
  before: string; after: string;
  /** None: the whole text is in `before`. */
  options: string[];
  /** The option it advises, by its place; null when it advises none, or not clearly one. */
  recommended: number | null;
}

const MAX = 8;
/** A line this long is a sentence to read, not an answer to pick. */
const SHORT = 80;
const MARK = /^\s*(?:[-*•]|(\d+)[.)])\s+/;
const ADVICE = /(?:^|\s)((?:(?:ma|mon|my)\s+)?(?:recommandation|recommendation)\s*:\s*|(?:je\s+(?:recommande|conseille)|i\s+(?:recommend|advise))\s+(?:l[’']option\s+|option\s+)?(?=\d))/i;
const SUFFIX = /\s*\((?:recommandée?|conseillée?|recommended)\)$/i;
/** What may follow the advised option's number: the end, a stop, or why. Anything else (« 2 jours ») may not be a choice. */
const AFTER = /^(?:$|[.,;:)—–](?!\d)|(?:car|parce|puisque|pour|because|since|as|for)(?![\p{L}]))/iu;
/** The end of a sentence, and the words before it that may not end one (« M. », « etc. », an initial). */
const STOP = /[.!?…]\s+(?=[\p{Lu}\d«“"(])/u;
const ABBREVIATION = /(?:^|[\s(’'])(?:\p{L}|mme|mlle|mr|mrs|ms|dr|st|ste|ex|cf|etc|vs|no|art|env|fig|vol)\.$/iu;
const plain = (text: string): Decision => ({ before: text, options: [], recommended: null, after: '' });
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** The text after the options (`numbers`: as written before them, null for a dash): the option it advises, and what is left to read. Words that do not clearly name one option stay whole. */
function advice(rest: string, options: readonly string[], numbers: readonly (number | null)[]): { recommended: number | null; after: string } {
  const m = ADVICE.exec(rest);
  // Two pieces of advice may not agree: both are read, none is followed.
  if (!m || ADVICE.test(rest.slice(m.index + m[0].length))) return { recommended: null, after: rest.trim() };
  const lead = rest.slice(0, m.index).trim(), at = m.index + m[0].length - m[1]!.length;
  const said = rest.slice(at + m[1]!.length).trim(), whole = rest.slice(at).trim();
  const join = (s: string) => [lead, s].filter(Boolean).join('\n');
  const n = /^(\d+)(?!\d)\s*/.exec(said);
  if (n) {
    const i = numbers.indexOf(Number(n[1])), tail = said.slice(n[0].length);
    if (i < 0 || numbers.lastIndexOf(Number(n[1])) !== i || !AFTER.test(tail)) return { recommended: null, after: join(whole) };
    return { recommended: i, after: join(tail === '' || /^[.,;:)—–]/.test(tail) ? capital(tail.replace(/^[.,;:)—–\s]+/, '')) : whole) };
  }
  const bare = (s: string) => s.replace(/\.$/, '').toLowerCase();
  const i = options.findIndex(o => bare(o) === bare(said));
  return i < 0 ? { recommended: null, after: join(whole) } : { recommended: i, after: lead };
}

function read(before: string, raw: readonly string[], numbers: readonly (number | null)[], rest: string): Decision {
  const marked = raw.findIndex(o => SUFFIX.test(o));
  const options = raw.map(o => o.replace(SUFFIX, ''));
  const said = advice(rest, options, numbers);
  return { before: before.trim(), options, recommended: said.recommended ?? (marked < 0 ? null : marked), after: said.after };
}

/** « Options : 1) … ; 2) … . Ma recommandation : 1. », in a sentence or over several lines. */
function sentence(text: string): Decision | null {
  const head = /(?:^|\s)options?\s*:\s*(?=1\))/i.exec(text);
  if (!head) return null;
  const list = text.slice(head.index + head[0].length);
  const end = ADVICE.exec(list)?.index ?? list.length;
  const starts: { at: number; from: number }[] = [{ at: 0, from: 2 }];
  for (let n = 2; ; n++) {
    const last = starts.at(-1)!;
    const m = new RegExp(`\\s*[;,.]?\\s+${n}\\)\\s*`).exec(list.slice(last.from, end));
    if (!m) break;
    starts.push({ at: last.from + m.index, from: last.from + m.index + m[0].length });
  }
  if (starts.length < 2 || starts.length > MAX) return null;
  // A number written twice (« voir le point 2) du doc ; 2) passer ») may not start a choice where it was read.
  if (starts.some((_, i) => list.slice(0, end).split(new RegExp(`(?<!\\d)${i + 1}\\)`)).length > 2)) return plain(text);
  const options = starts.map((s, i) => list.slice(s.from, starts[i + 1]?.at ?? end).trim());
  // A new line, or the end of its sentence, ends the last option: what follows is the agent's text again.
  const last = options.at(-1)!, line = last.split('\n', 1)[0]!, stop = STOP.exec(line);
  const final = line.slice(0, stop ? stop.index + 1 : undefined).trim(), more = last.slice(stop ? stop.index + 1 : line.length).trim();
  // « demander à M. Martin » has no end to be sure of: a wrong choice is worse than none.
  if (stop && ABBREVIATION.test(final)) return null;
  options[options.length - 1] = final.replace(/[.;]$/, '');
  if (options.some(o => o === '')) return null;
  return read(text.slice(0, head.index), options, options.map((_, i) => i + 1), [more, list.slice(end)].filter(x => x.trim()).join('\n'));
}

interface Run { from: number; to: number; options: string[]; numbers: (number | null)[] }
/** One option per line, marked as a list (the last one, when there are several), or a few short bare lines. */
function lines(text: string): Decision | null {
  const all = text.split('\n');
  let found: Run | null = null, run: Run | null = null;
  for (const [i, line] of all.entries()) {
    const mark = MARK.exec(line);
    if (mark) {
      run ??= { from: i, to: i, options: [], numbers: [] };
      run.options.push(line.slice(mark[0].length).trim()); run.numbers.push(mark[1] === undefined ? null : Number(mark[1])); run.to = i;
      if (run.options.length > 1) found = run;
    } else if (run && /^\s+\S/.test(line) && run.to === i - 1) { run.options.push(`${run.options.pop()} ${line.trim()}`); run.to = i; }
    else if (line.trim()) run = null;
  }
  if (found) {
    const written = found.numbers.filter(n => n !== null), kinds = new Set(written).size;
    // « 1. 1. 1. » is a list as Markdown is often written; « 1. 2. 2. » is not clearly one.
    if (found.options.length > MAX || (kinds > 1 && kinds < written.length)) return null;
    return read(all.slice(0, found.from).join('\n').replace(/(?:^|\n)\s*options?\s*:\s*$/i, ''), found.options, found.numbers, all.slice(found.to + 1).join('\n'));
  }
  const bare = all.map(l => l.trim()).filter(Boolean);
  return bare.length > 1 && bare.length <= MAX && bare.every(l => l.length <= SHORT && !/[.?!:]$/.test(l)) ? read('', bare, [], '') : null;
}

/** The choices a question offers, and its text without them. What is not understood is text, whole: an aid, never the answer. */
export function readDecision(text: string | undefined): Decision {
  const all = (text ?? '').trim();
  return sentence(all) ?? lines(all) ?? plain(all);
}
