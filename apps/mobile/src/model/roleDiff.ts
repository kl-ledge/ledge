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
