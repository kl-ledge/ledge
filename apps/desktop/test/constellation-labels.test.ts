import { describe, expect, it } from 'vitest';
import { detailAt, labelsOf, type Labelled } from '../src/atelier/constellation/labels';
import type { BoardAgent } from '../src/atelier/constellation/model';

const ZONE = { x: 0, w: 820 };
const one = (id: string, x: number, y: number, topic: string, o: { pet?: boolean; zone?: { x: number; w: number }; pending?: boolean } = {}): Labelled => ({
  agent: { session: { id, name: id, state: o.pending ? 'waiting_permission' : 'working' }, state: o.pending ? 'approval' : 'work', topic, helpers: [], scripts: [] } as unknown as BoardAgent,
  at: { x, y }, zone: o.zone ?? ZONE, line: null, pet: o.pet ?? false
});
const K = 1.6;
const rooms = (...all: Labelled[]) => all.map(l => labelsOf(all, K, 'topic').get(l.agent.session.id)!.room);

describe('the room of a topic from afar', () => {
  it('three levels', () => {
    expect([0.62, 0.61, 0.42, 0.41].map(detailAt)).toEqual(['all', 'topic', 'topic', 'name']);
  });

  it('none is given up close, nor under the last level', () => {
    const all = [one('Ada', 400, 150, 'Notifications')];
    expect(labelsOf(all, 1, 'all').get('Ada')!.room).toBeNull();
    expect(labelsOf(all, K, 'name').get('Ada')!.room).toBeNull();
  });

  it('alone, its text whole: a short word of wide letters is not cut', () => {
    expect(rooms(one('Ada', 400, 150, 'Compost'))[0]).toBeGreaterThanOrEqual(56);
  });

  it('side by side, two long ones share what is between them, and a short one leaves its rest to the other', () => {
    const long = 'Rendre la carte plus rapide sur téléphone';
    const [a, b] = rooms(one('Ada', 300, 150, long), one('Ben', 530, 150, long));
    expect(a).toBe(b);
    expect((a! / 2 + b! / 2) * K).toBeLessThan(230);
    const [c] = rooms(one('Ada', 300, 150, long), one('Ben', 530, 150, 'Essai'));
    expect(c).toBeGreaterThan(a!);
  });

  it('a topic with no room to say anything is not shown, rather than cut to a few letters', () => {
    expect(rooms(one('Ada', 45, 150, 'Rendre la carte plus rapide'))).toEqual([0]);
  });
});

describe('what a label takes', () => {
  it('the tag of an agent that waits is counted at its whole width, at every zoom', () => {
    // A short name, and no room for the topic: the tag is then the widest.
    for (const [detail, x] of [['all', 400], ['topic', 45], ['name', 400]] as const) {
      const { taken, badge } = labelsOf([one('Ada', x, 150, 'Rendre la carte plus rapide', { pending: true })], K, detail).get('Ada')!;
      const label = taken.at(-1) as { x0: number; x1: number; y0: number; y1: number };
      expect(label.x0, detail).toBeLessThanOrEqual(badge!.x0);
      expect(label.x1, detail).toBeGreaterThanOrEqual(badge!.x1);
      expect(label.y1, detail).toBeGreaterThanOrEqual(badge!.y1);
    }
  });
});
