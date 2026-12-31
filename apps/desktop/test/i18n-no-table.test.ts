import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// The Atelier has no table any more: no text of the app speaks of one.
it.each(['fr', 'en'])('no visible text of %s.ts speaks of a table', lang => {
  const lines = readFileSync(resolve(process.cwd(), `src/i18n/${lang}.ts`), 'utf8').split('\n');
  const said = lines.filter(line => (line.match(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`[^`]*`/g) ?? []).some(text => /\btables?\b/i.test(text)));
  expect(said).toEqual([]);
});
