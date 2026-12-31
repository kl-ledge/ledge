import { describe, expect, it } from 'vitest';
import { detailAt, labelsOf, type Labelled } from '../src/atelier/constellation/labels';
import type { BoardAgent } from '../src/atelier/constellation/model';

const one = (id: string, x: number, y: number, o: { line?: string; pending?: boolean } = {}): Labelled => ({
  agent: { session: { id, name: id, state: o.pending ? 'waiting_permission' : 'working' }, state: o.pending ? 'approval' : 'work', helpers: [], scripts: [] } as unknown as BoardAgent,
  at: { x, y }, line: o.line ?? null, pet: false
});
const K = 1.6;
const box = (l: Labelled, k: number, detail: 'all' | 'name') => labelsOf([l], k, detail).get(l.agent.session.id)!.taken.at(-1) as { x0: number; x1: number; y0: number; y1: number };

describe('what a label takes', () => {
  it('two levels', () => {
    expect([0.42, 0.41].map(detailAt)).toEqual(['all', 'name']);
  });

  it('its name and its state up close, its name alone from afar', () => {
    const ada = one('Ada', 400, 150, { line: 'Available for 12 min' }), bare = one('Ada', 400, 150);
    const near = box(ada, 1, 'all'), name = box(bare, 1, 'all');
    expect(near.y1 - near.y0).toBe(name.y1 - name.y0 + 18);
    expect(near.x1 - near.x0).toBeGreaterThan(name.x1 - name.x0);
    expect(box(ada, K, 'name')).toEqual(box(bare, K, 'name'));
  });

  it('the tag of an agent that waits is counted at its whole width, at every zoom', () => {
    for (const detail of ['all', 'name'] as const) {
      const { taken, badge } = labelsOf([one('Ada', 400, 150, { pending: true })], K, detail).get('Ada')!;
      const label = taken.at(-1) as { x0: number; x1: number; y0: number; y1: number };
      expect(label.x0, detail).toBeLessThanOrEqual(badge!.x0);
      expect(label.x1, detail).toBeGreaterThanOrEqual(badge!.x1);
      expect(label.y1, detail).toBeGreaterThanOrEqual(badge!.y1);
    }
  });
});
