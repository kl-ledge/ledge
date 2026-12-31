import { formatRole, parseRole } from '@ledge/protocol';

/** A line of two texts put in one column: kept, taken out, or brought in. */
export type DiffLine = readonly ['same' | 'del' | 'add', string];

/** Past this many comparisons the changed part is shown whole, out then in: a phone must not stall on a very long file. */
const MAX_CELLS = 1_000_000;

/** The lines of two texts, one column, as the mockup draws them: each line taken out above the one that takes its place. */
export function lineDiff(before: string | null, after: string): DiffLine[] {
  const a = before === null || before === '' ? [] : before.split('\n'), b = after.split('\n');
  let head = 0, tail = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const x = a.slice(head, a.length - tail), y = b.slice(head, b.length - tail);
  const out: DiffLine[] = a.slice(0, head).map(l => ['same', l] as const);
  const paired = (del: string[], add: string[]) => { for (let k = 0; k < Math.max(del.length, add.length); k++) { if (k < del.length) out.push(['del', del[k]!]); if (k < add.length) out.push(['add', add[k]!]); } };
  if (x.length * y.length > MAX_CELLS) paired(x, y);
  else {
    // The longest run of lines both keep, from each pair of positions.
    const w = y.length + 1, len = new Uint32Array((x.length + 1) * w);
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) len[i * w + j] = x[i] === y[j] ? len[(i + 1) * w + j + 1]! + 1 : Math.max(len[(i + 1) * w + j]!, len[i * w + j + 1]!);
    let i = 0, j = 0, del: string[] = [], add: string[] = [];
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) { paired(del, add); del = []; add = []; out.push(['same', x[i]!]); i++; j++; }
      else if (j >= y.length || (i < x.length && len[(i + 1) * w + j]! >= len[i * w + j + 1]!)) del.push(x[i++]!);
      else add.push(y[j++]!);
    }
    paired(del, add);
  }
  for (const l of a.slice(a.length - tail)) out.push(['same', l]);
  return out;
}

const SAID = new Set(['label', 'quand', 'outils', 'raison', 'autonomie', 'modeles']);
/** The lines of a file's head that Ledge reads and leaves aside (October's fields): the words do not say them, so the text does. */
function aside(source: string): string[] {
  const [first, ...rest] = source.replace(/^\uFEFF/, '').split(/\r?\n/);
  const end = rest.findIndex(l => l.trim() === '---');
  return first?.trim() !== '---' || end < 0 ? [] : rest.slice(0, end).filter(l => l.trim() !== '' && !SAID.has(l.split(':')[0]!.trim()));
}

/** What a proposal changes in the text of its file, as Desktop compares it: the owner accepts what they see, so nothing is left unsaid.
 *  A project's rules have no head, and one that does not read is compared as text. */
export function roleLines(before: string | null, source: string, kind: 'role' | 'complement' | 'rules'): DiffLine[] {
  const was = before === null ? null : parseRole(before), is = parseRole(source);
  if (kind === 'rules' || is.error || was?.error) return lineDiff(before, source);
  const lines = lineDiff(was && [...aside(before!), was.body].join('\n'), [...aside(source), is.body].join('\n'));
  // Neither a choice nor a line: the layout of the file changes, shown whole rather than nothing.
  return lines.every(l => l[0] === 'same') && was !== null && formatRole(was.head, '') === formatRole(is.head, '') ? lineDiff(before, source) : lines;
}

/** The lines shown: each change with two lines around it, null where unchanged ones are left out. */
export function shownLines(lines: readonly DiffLine[]): (DiffLine | null)[] {
  const near = lines.map((_, i) => lines.slice(Math.max(0, i - 2), i + 3).some(l => l[0] !== 'same'));
  return lines.flatMap((l, i) => (near[i] ? [l] : near[i - 1] || i === 0 ? [null] : []));
}
