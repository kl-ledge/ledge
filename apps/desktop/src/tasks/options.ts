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
const MARK = /^\s*(?:[-*•]|\d+[.)])\s+/;
const ADVICE = /(?:^|\s)((?:(?:ma|mon|my)\s+)?(?:recommandation|recommendation)\s*:\s*)/i;
const SUFFIX = /\s*\((?:recommandée?|conseillée?|recommended)\)$/i;
const plain = (text: string): Decision => ({ before: text, options: [], recommended: null, after: '' });
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** The text after the options: the option it advises, and what is left to read. Words that do not clearly name one option stay whole. */
function advice(rest: string, options: readonly string[]): { recommended: number | null; after: string } {
  const m = ADVICE.exec(rest);
  if (!m) return { recommended: null, after: rest.trim() };
  const lead = rest.slice(0, m.index).trim(), at = m.index + m[0].length - m[1]!.length;
  const said = rest.slice(at + m[1]!.length).trim(), whole = rest.slice(at).trim();
  const join = (s: string) => [lead, s].filter(Boolean).join('\n');
  const n = /^(\d+)(?!\d)\s*/.exec(said);
  if (n) {
    const i = Number(n[1]) - 1, tail = said.slice(n[0].length);
    if (!options[i] || /^(?:ou|or|et|and|[/&+-])(?=\s|\d)/i.test(tail)) return { recommended: null, after: join(whole) };
    return { recommended: i, after: join(tail === '' || /^[.,;:)—–]/.test(tail) ? capital(tail.replace(/^[.,;:)—–\s]+/, '')) : whole) };
  }
  const bare = (s: string) => s.replace(/\.$/, '').toLowerCase();
  const i = options.findIndex(o => bare(o) === bare(said));
  return i < 0 ? { recommended: null, after: join(whole) } : { recommended: i, after: lead };
}

function read(before: string, raw: readonly string[], rest: string): Decision {
  const marked = raw.findIndex(o => SUFFIX.test(o));
  const options = raw.map(o => o.replace(SUFFIX, ''));
  const said = advice(rest, options);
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
  const options = starts.map((s, i) => list.slice(s.from, starts[i + 1]?.at ?? end).trim());
  // A new line ends the last option: what follows is the agent's text again.
  const last = options.at(-1)!, cut = last.indexOf('\n');
  const more = cut < 0 ? '' : last.slice(cut + 1);
  options[options.length - 1] = (cut < 0 ? last : last.slice(0, cut)).trim().replace(/[.;]$/, '');
  if (options.some(o => o === '')) return null;
  return read(text.slice(0, head.index), options, [more, list.slice(end)].filter(x => x.trim()).join('\n'));
}

interface Run { from: number; to: number; options: string[] }
/** One option per line, marked as a list (the last one, when there are several), or a few short bare lines. */
function lines(text: string): Decision | null {
  const all = text.split('\n');
  let found: Run | null = null, run: Run | null = null;
  for (const [i, line] of all.entries()) {
    if (MARK.test(line)) {
      run ??= { from: i, to: i, options: [] };
      run.options.push(line.replace(MARK, '').trim()); run.to = i;
      if (run.options.length > 1) found = run;
    } else if (run && /^\s+\S/.test(line) && run.to === i - 1) { run.options.push(`${run.options.pop()} ${line.trim()}`); run.to = i; }
    else if (line.trim()) run = null;
  }
  if (found) {
    if (found.options.length > MAX) return null;
    return read(all.slice(0, found.from).join('\n').replace(/(?:^|\n)\s*options?\s*:\s*$/i, ''), found.options, all.slice(found.to + 1).join('\n'));
  }
  const bare = all.map(l => l.trim()).filter(Boolean);
  return bare.length > 1 && bare.length <= MAX && bare.every(l => l.length <= SHORT && !/[.?!:]$/.test(l)) ? read('', bare, '') : null;
}

/** The choices a question offers, and its text without them. What is not understood is text, whole: an aid, never the answer. */
export function readDecision(text: string | undefined): Decision {
  const all = (text ?? '').trim();
  return sentence(all) ?? lines(all) ?? plain(all);
}
