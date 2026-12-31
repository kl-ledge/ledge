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

/** What a comment keeps of its line, its sign included. */
export const CODE_MAX = 2000;
/** The row a comment on `line` is about: the line as it is after the change, else as it was before (a deleted line, which its own
 *  `code` tells). -1 when the patch no longer holds it, or holds another text there: an old comment keeps the number its line had. */
export function rowOfLine(rows: readonly DiffRow[], line: number, code?: string): number {
  const after = (r: DiffRow) => r.kind !== 'hunk' && r.kind !== 'del' && r.new === line;
  if (!code || !/^[-+ ]/.test(code)) return rows.findIndex(after);
  const text = code.slice(1).replace(/\r$/, ''), same = (r: DiffRow) => (code.length < CODE_MAX ? r.text === text : r.text.slice(0, CODE_MAX - 1) === code.slice(1));
  if (code[0] === '-') return rows.findIndex(r => r.kind === 'del' && r.old === line && same(r));
  const i = rows.findIndex(r => after(r) && same(r));
  // A comment left on the « before » side of an unchanged line has its number there.
  return i >= 0 || code[0] === '+' ? i : rows.findIndex(r => r.kind === 'same' && r.old === line && same(r));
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

/** The same rows side by side: what is before on the left, what is after on the right, by their index; a hunk's row spans both. */
export function splitRows(rows: readonly DiffRow[]): { left?: number; right?: number; hunk?: true }[] {
  const out: { left?: number; right?: number; hunk?: true }[] = [];
  for (let i = 0; i < rows.length;) {
    const kind = rows[i]!.kind;
    if (kind === 'hunk') { out.push({ left: i++, hunk: true }); continue; }
    if (kind === 'same') { out.push({ left: i, right: i++ }); continue; }
    const del: number[] = [], add: number[] = [];
    while (rows[i]?.kind === 'del') del.push(i++);
    while (rows[i]?.kind === 'add') add.push(i++);
    for (let j = 0; j < Math.max(del.length, add.length); j++) out.push({ ...(del[j] !== undefined ? { left: del[j] } : {}), ...(add[j] !== undefined ? { right: add[j] } : {}) });
  }
  return out;
}

/** A test, a translation or a lock file: what « Cacher tests et traductions » hides. */
export const isAux = (path: string): boolean => /(^|\/)(tests?|__tests__|__fixtures__|__snapshots__|e2e)\/|\.(test|spec)\.[^/]+$|(^|\/)(locales?|i18n|translations)\/|(^|\/)[^/]*(-lock\.(json|ya?ml)|\.lock|\.lockb)$/i.test(path);

const WORDS = /("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`[^`]*`)|\b(const|let|var|return|if|else|for|of|in|while|await|async|export|import|from|throw|new|function|try|except|raise|catch|finally|def|class|extends|implements|interface|enum|public|private|protected|static|final|void|self|this|with|pub|fn|use|impl|match|mut|type|not|and|or|null|undefined|None|true|false|True|False)\b/g;
export interface Paint { text: string; tone?: 'k' | 's' | 'c' }
/** A line's words, strings and comments, for their colours: a glance, whatever the language, never a real parse. */
export function paint(text: string): Paint[] {
  if (/^\s*(\/\/|#(?!\w+\s*[({:])|\*|\/\*|<!--)/.test(text)) return [{ text, tone: 'c' }];
  const out: Paint[] = [];
  let at = 0;
  for (const m of text.matchAll(WORDS)) {
    if (m.index > at) out.push({ text: text.slice(at, m.index) });
    out.push({ text: m[0], tone: m[1] !== undefined ? 's' : 'k' });
    at = m.index + m[0].length;
  }
  if (at < text.length || !out.length) out.push({ text: text.slice(at) });
  return out;
}
