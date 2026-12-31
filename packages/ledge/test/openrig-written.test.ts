import { describe, expect, it } from 'vitest';
import { createWritten, WRITTEN_MAX, type Written } from '../src/daemon/openrigWritten.js';

const w = (n: number, over: Partial<Written> = {}): Written => ({ at: new Date(Date.UTC(2026, 11, 31, 9, 0, n)).toISOString(), card: 'c1', row: 'r1', to: 'dev@team', text: `q${n}`, ...over });

describe('what the person wrote to a seat from a card', () => {
  it('is found by its card or by one of the card\'s rows, oldest first', async () => {
    const s = createWritten({ load: async () => null, save: async () => {} });
    await s.add(w(1));
    await s.add(w(2, { card: 'mission:m1', row: 'r9' }));
    await s.add(w(3, { card: 'other', row: 'r2' }));
    expect((await s.of('c1', new Set())).map(x => x.text)).toEqual(['q1']);
    expect((await s.of('mission:m1', new Set(['r2']))).map(x => x.text)).toEqual(['q2', 'q3']);
    expect(await s.of('none', new Set(['r7']))).toEqual([]);
  });

  it('is kept on disk, read back by a daemon that starts again, and only the latest are kept', async () => {
    let file: string | null = null;
    const io = { load: async () => file, save: async (t: string) => { file = t; } };
    const s = createWritten(io);
    for (let i = 0; i < WRITTEN_MAX + 5; i++) await s.add(w(i));
    const again = createWritten(io);
    const kept = await again.of('c1', new Set());
    expect(kept).toHaveLength(WRITTEN_MAX);
    expect(kept.at(-1)?.text).toBe(`q${WRITTEN_MAX + 4}`);
    expect(kept[0]?.text).toBe('q5');
  });

  it('a file that cannot be read, or entries of the wrong shape, are left out rather than failing the card', async () => {
    const bad = createWritten({ load: async () => '{not json', save: async () => {} });
    expect(await bad.of('c1', new Set())).toEqual([]);
    const mixed = createWritten({ load: async () => JSON.stringify({ v: 1, written: [w(1), { card: 'c1' }, 'x'] }), save: async () => {} });
    expect((await mixed.of('c1', new Set())).map(x => x.text)).toEqual(['q1']);
  });

  it('a write that fails still keeps what was written for this daemon\'s life', async () => {
    const s = createWritten({ load: async () => null, save: async () => { throw new Error('disk full'); } });
    await s.add(w(1));
    expect((await s.of('c1', new Set())).map(x => x.text)).toEqual(['q1']);
  });
});
