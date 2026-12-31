import { describe, expect, it } from 'vitest';
import { diffRows, excerpt, isAux, paint, rowOfLine, splitRows } from '../../src/forge/diffModel';

const PATCH = '@@ -10,4 +10,5 @@ export function total() {\n a\n-b\n+B\n+C\n d\n@@ -40 +41 @@\n-old\n+new\n\\ No newline at end of file\n';
describe('diffRows', () => {
  it('numbers each line before and after, across the hunks', () => {
    expect(diffRows(PATCH)).toEqual([
      { kind: 'hunk', new: 10, text: 'export function total() {' }, { kind: 'same', old: 10, new: 10, text: 'a' }, { kind: 'del', old: 11, text: 'b' }, { kind: 'add', new: 11, text: 'B' }, { kind: 'add', new: 12, text: 'C' },
      { kind: 'same', old: 12, new: 13, text: 'd' }, { kind: 'hunk', new: 41, text: '' }, { kind: 'del', old: 40, text: 'old' }, { kind: 'add', new: 41, text: 'new' }]);
  });
  it('an empty context line keeps its number; a header without numbers leaves its lines without', () => {
    expect(diffRows('@@ -1,2 +1,2 @@\n\n x')).toEqual([{ kind: 'hunk', new: 1, text: '' }, { kind: 'same', old: 1, new: 1, text: '' }, { kind: 'same', old: 2, new: 2, text: 'x' }]);
    expect(diffRows('@@ a.ts @@\n+x')).toEqual([{ kind: 'hunk', text: '@@ a.ts @@' }, { kind: 'add', text: 'x' }]);
  });
});
describe('the lines around a comment', () => {
  it('stay in its hunk, and point at the commented one', () => {
    expect(excerpt(PATCH, 13)).toMatchObject({ rows: [{ text: 'b' }, { text: 'B' }, { text: 'C' }, { text: 'd' }], hit: 3 });
    expect(excerpt(PATCH, 40, '-old')!.rows.map(r => r.text)).toEqual(['old', 'new']);
    expect(excerpt(PATCH, 99)).toBeNull();
  });
  it('a deleted line is found by its number before the change', () => {
    const rows = diffRows(PATCH);
    expect(rows[rowOfLine(rows, 11, '-b')]!.text).toBe('b');
    expect(rows[rowOfLine(rows, 11)]!.text).toBe('B');
    expect(rows[rowOfLine(rows, 40, '-old')]!.text).toBe('old');
    // An unchanged line, commented on its « before » side.
    const same = rows.find(r => r.kind === 'same' && r.old !== r.new)!;
    expect(rows[rowOfLine(rows, same.old!, ` ${same.text}`)]).toBe(same);
  });
  it('gives no line to an old comment whose line has changed since', () => {
    const rows = diffRows(PATCH);
    expect(rowOfLine(rows, 11, '+what it was')).toBe(-1);
    expect(rowOfLine(rows, 40)).toBe(-1);
  });
  it('finds a line longer than what a comment keeps of it', () => {
    const long = 'x'.repeat(3000), rows = diffRows(`@@ -1 +1 @@\n-old\n+${long}`);
    expect(rowOfLine(rows, 1, `+${long}`.slice(0, 2000))).toBe(2); expect(rowOfLine(rows, 1, `+${'x'.repeat(1000)}`)).toBe(-1);
    expect(excerpt(PATCH, 11, '+what it was')).toBeNull();
  });
});
describe('side by side', () => {
  it('holds the same lines as the unified view, each once, a removed one facing an added one', () => {
    const rows = diffRows(PATCH), pairs = splitRows(rows);
    expect([...new Set(pairs.flatMap(p => [p.left, p.right]).filter(i => i !== undefined))].sort((a, b) => a - b)).toEqual(rows.map((_, i) => i));
    expect(pairs.map(p => [p.left, p.right].map(i => (i === undefined ? null : rows[i]!.text)))).toEqual([['export function total() {', null], ['a', 'a'], ['b', 'B'], [null, 'C'], ['d', 'd'], ['', null], ['old', 'new']]);
  });
});
describe('what « Cacher tests et traductions » hides', () => {
  it('tests, translations and lock files, whatever the language', () => {
    for (const p of ['test/a.ts', 'src/a.test.tsx', 'a/__tests__/b.js', 'src/locales/fr.json', 'src/i18n/en.ts', 'pnpm-lock.yaml', 'package-lock.json', 'Cargo.lock', 'yarn.lock']) expect(isAux(p), p).toBe(true);
    for (const p of ['src/latest.ts', 'src/block.ts', 'src/lock.ts', 'src/contest/a.ts', 'src/specs.ts', 'locale.ts']) expect(isAux(p), p).toBe(false);
  });
});
describe('a line\'s colours', () => {
  it('words, strings and comments, the text left whole', () => {
    const tones = (s: string) => paint(s).filter(p => p.tone).map(p => [p.tone, p.text]);
    expect(tones("const a = 'x if y';")).toEqual([['k', 'const'], ['s', "'x if y'"]]);
    expect(tones('  // return null')).toEqual([['c', '  // return null']]);
    expect(tones('# a note')).toEqual([['c', '# a note']]);
    for (const s of ["const a = 'x'; b", '', 'return', "it's"]) expect(paint(s).map(p => p.text).join('')).toBe(s);
  });
});
