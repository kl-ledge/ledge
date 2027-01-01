import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, '../src/palette.css'), 'utf8');
const theme = readFileSync(resolve(__dirname, '../src/theme.ts'), 'utf8');
/** The variables of one theme's block. */
const block = (name: 'light' | 'dark'): Record<string, string> => {
  const at = css.indexOf(`:root[data-theme="${name}"] {`);
  return Object.fromEntries([...css.slice(at, css.indexOf('}', at)).matchAll(/--([\w-]+): (#[0-9a-f]{6})/g)].map(m => [m[1]!, m[2]!]));
};
/** The darker texts of a row opened beside its list, whose background is `muted`; a theme that gives none keeps its own. */
const onSelected = (name: 'light' | 'dark'): Record<string, string> => {
  const at = css.indexOf(`:root${name === 'light' ? ':not([data-theme="dark"])' : '[data-theme="dark"]'} .agent-row`);
  return at < 0 ? {} : Object.fromEntries([...css.slice(at, css.indexOf('}', at)).matchAll(/--([\w-]+): (#[0-9a-f]{6})/g)].map(m => [m[1]!, m[2]!]));
};
const light = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string): number => { const [x, y] = [light(a), light(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

describe.each(['light', 'dark'] as const)('the phone\'s own colours, %s', name => {
  const v = block(name);

  it('keep every text readable (4.5 to 1) on the page, a card and the side', () => {
    for (const fg of ['foreground', 'muted-foreground', 'danger-text', 'success', 'warning', 'info']) {
      for (const bg of ['background', 'card', 'sidebar']) expect(contrast(v[fg]!, v[bg]!), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(v['primary-foreground']!, v['primary']!)).toBeGreaterThanOrEqual(4.5);
  });

  it('keep them readable on a selected row, and leave room above the limit', () => {
    const row = { ...v, ...onSelected(name) };
    for (const fg of ['foreground', 'muted-foreground', 'primary', 'danger-text', 'success', 'warning', 'info']) expect(contrast(row[fg]!, v['muted']!), `${fg} on muted`).toBeGreaterThanOrEqual(4.8);
  });

  it('give the status bar the page\'s background', () => expect(theme).toContain(`${name}: '${v['background']}'`));
});
