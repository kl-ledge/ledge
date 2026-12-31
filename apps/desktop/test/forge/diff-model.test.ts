import { describe, expect, it } from 'vitest';
import { diffRows, excerpt, rowOfLine } from '../../src/forge/diffModel';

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
    expect(excerpt(PATCH, 41)!.rows.map(r => r.text)).toEqual(['old', 'new']);
    expect(excerpt(PATCH, 99)).toBeNull();
  });
  it('a deleted line is found by its number before the change', () => {
    const rows = diffRows(PATCH);
    expect(rows[rowOfLine(rows, 11, '-b')]!.text).toBe('b');
    expect(rows[rowOfLine(rows, 11)]!.text).toBe('B');
    expect(rows[rowOfLine(rows, 40)]!.text).toBe('old');
  });
});
