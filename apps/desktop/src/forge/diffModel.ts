/** A request's diff as rows. Pure: no React. */

export interface DiffRow { kind: 'hunk' | 'add' | 'del' | 'same'; /** Its line number before and after the change. */ old?: number; new?: number; text: string }

/** A patch's rows with their line numbers. A hunk's row carries what the forge writes after its `@@` (the function it is in), or its
 *  first line's number alone; a header without numbers leaves its lines unnumbered. */
export function diffRows(patch: string): DiffRow[] {
  const out: DiffRow[] = [];
  let o: number | undefined, n: number | undefined;
  const lines = patch.replace(/\r/g, '').split('\n');
  if (lines.at(-1) === '') lines.pop();
  for (const l of lines) {
    if (l.startsWith('@@')) {
      const h = /^@@+ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@+ ?(.*)$/.exec(l);
      o = h ? Number(h[1]) : undefined; n = h ? Number(h[2]) : undefined;
      out.push({ kind: 'hunk', ...(n !== undefined ? { new: n } : {}), text: h ? h[3]!.trim() : l });
    } else if (l.startsWith('\\')) continue;
    else {
      const kind = l[0] === '+' ? 'add' : l[0] === '-' ? 'del' : 'same';
      out.push({ kind, ...(kind !== 'add' && o !== undefined ? { old: o } : {}), ...(kind !== 'del' && n !== undefined ? { new: n } : {}), text: l.slice(1) });
      if (kind !== 'add' && o !== undefined) o++;
      if (kind !== 'del' && n !== undefined) n++;
    }
  }
  return out;
}

/** The row a comment on `line` is about: the line as it is after the change, else as it was before (a deleted line, which its own
 *  `code` tells). -1 when the patch no longer holds it. */
export function rowOfLine(rows: readonly DiffRow[], line: number, code?: string): number {
  if (code?.startsWith('-')) { const i = rows.findIndex(r => r.kind === 'del' && r.old === line); if (i >= 0) return i; }
  const i = rows.findIndex(r => r.kind !== 'hunk' && r.kind !== 'del' && r.new === line);
  return i >= 0 ? i : rows.findIndex(r => r.kind === 'del' && r.old === line);
}

/** The lines around a comment: three before, two after, inside its hunk; `hit` is the commented one. */
export function excerpt(patch: string, line: number, code?: string): { rows: DiffRow[]; hit: number } | null {
  const rows = diffRows(patch), i = rowOfLine(rows, line, code);
  if (i < 0) return null;
  let from = i, to = i + 1;
  while (from > i - 3 && from > 0 && rows[from - 1]!.kind !== 'hunk') from--;
  while (to < i + 3 && to < rows.length && rows[to]!.kind !== 'hunk') to++;
  return { rows: rows.slice(from, to), hit: i - from };
}
