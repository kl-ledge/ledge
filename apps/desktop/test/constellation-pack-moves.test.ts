import { describe, expect, it } from 'vitest';
import type { PackEffect, PackMove } from '@ledge/protocol';
import { alongFlight, besideMove, facing, keyframesOf, type Moment } from '../src/atelier/constellation/motion/packMoves';

const REST = { opacity: 1, transform: 'translate(0px, 0px) rotate(0deg) scale(1)' };
const FALL: PackMove = { moves: [{ at: 0, x: 40, y: -260, rotate: -25, opacity: 0 }, { at: 0.6, y: 0, opacity: 1 }, { at: 1, x: 400, scale: 3, opacity: 0 }] };
const effect = (extra: Partial<PackEffect> = {}): PackEffect => ({ image: 'blob:x', frames: 12, ...extra });

describe("a pack's movement", () => {
  it('arrival ends at rest whatever the pack says', () => {
    for (const m of [FALL, { moves: 'walk' }, { moves: 'hop' }, { moves: 'fade' }, { moves: [{ at: 1, x: 200 }] }] as PackMove[])
      expect(keyframesOf(m, 'arrive', 1).at(-1), JSON.stringify(m.moves)).toEqual({ offset: 1, ...REST });
  });
  it('an exit starts at rest, a relay does both', () => {
    for (const m of [FALL, { moves: 'walk' }, { moves: 'hop' }, { moves: 'fade' }] as PackMove[]) expect(keyframesOf(m, 'leave', 1)[0], JSON.stringify(m.moves)).toEqual({ offset: 0, ...REST });
    for (const m of [FALL, { moves: 'hop' }, { moves: 'fade' }] as PackMove[]) {
      const frames = keyframesOf(m, 'relay', 1);
      expect([frames[0], frames.at(-1)]).toEqual([{ offset: 0, ...REST }, { offset: 1, ...REST }]);
    }
  });
  it('x is mirrored on the left side', () => {
    const last = (side: 1 | -1) => keyframesOf(FALL, 'leave', side).at(-1)!.transform;
    expect([last(1), last(-1)]).toEqual(['translate(400px, 0px) rotate(0deg) scale(3)', 'translate(-400px, 0px) rotate(0deg) scale(3)']);
    expect(keyframesOf({ moves: 'walk' }, 'arrive', -1)[0]!.transform).toMatch(/^translate\(-210px/);
  });
  it('turns the other way with a moving image that is mirrored, so that its nose goes down on both sides', () => {
    const nose: PackMove = { moves: [{ at: 0, x: 100, rotate: 30 }, { at: 1, x: 100, rotate: 30 }], image: 'moving' };
    const turn = (moment: Moment, side: 1 | -1, shown: boolean) => /rotate\((.+?)deg/.exec(String(keyframesOf(nose, moment, side, shown).at(moment === 'arrive' ? 0 : -1)!.transform))![1];
    // Towards the right as drawn: out on the right, in from the left.
    expect([turn('leave', 1, true), turn('arrive', -1, true)]).toEqual(['30', '30']);
    expect([turn('leave', -1, true), turn('arrive', 1, true)]).toEqual(['-30', '-30']);
    // The mascot as it is, never mirrored, turns clockwise everywhere.
    expect((['arrive', 'leave'] as const).flatMap(m => [turn(m, 1, false), turn(m, -1, false)])).toEqual(['30', '30', '30', '30']);
  });
  it('covers the whole movement, in order, each step keeping what it does not say', () => {
    for (const moment of ['arrive', 'leave', 'relay'] as Moment[]) {
      const frames = keyframesOf({ moves: [{ at: 0.2, y: -50 }, { at: 0.5, opacity: 0.5 }] }, moment, 1), at = frames.map(f => f.offset as number);
      expect([at[0], at.at(-1)]).toEqual([0, 1]);
      expect(at.every((t, i) => i === 0 || t > at[i - 1]!)).toBe(true);
      expect(frames.find(f => f.offset === 0.5)).toEqual({ offset: 0.5, opacity: 0.5, transform: 'translate(0px, -50px) rotate(0deg) scale(1)' });
    }
  });
  it('turns the moving image the way the agent goes', () => {
    expect([facing('arrive', 1), facing('arrive', -1), facing('leave', 1), facing('leave', -1)]).toEqual([-1, 1, 1, -1]);
  });
});

describe("a pack's strip", () => {
  it('plays once from its moment, or in whole passes to the end of the movement', () => {
    expect(besideMove(effect({ at: 0.5 }), 900)).toEqual({ delay: 450, ms: 700, times: 1 });
    expect(besideMove(effect({ loop: true, at: 1 }), 2000)).toEqual({ delay: 2000, ms: 700, times: 1 });
  });
  it.each([[800, 0], [1000, 0], [2000, 0], [900, 0.2]])('repeated beside a movement of %i ms from %d, it is there until the end', (ms, at) => {
    const { delay, ms: pass, times } = besideMove(effect({ loop: true, at }), ms);
    expect(delay + pass * times).toBeCloseTo(ms);
    expect(Number.isInteger(times)).toBe(true);
  });
  it('is there all along the line it draws', () => {
    expect(alongFlight(effect(), 920)).toEqual({ delay: 0, ms: 920, times: 1 });
    expect(alongFlight(effect({ loop: true }), 1300)).toEqual({ delay: 0, ms: 650, times: 2 });
  });
});
