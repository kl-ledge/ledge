import { describe, it, expect } from 'vitest';
import { NAMES, namesInUse, openName, pickName } from '../src/names.js';

describe('names', () => {
  it('has 64 unique short names', () => {
    expect(NAMES.length).toBe(64);
    expect(new Set(NAMES).size).toBe(64);
    for (const n of NAMES) expect(n.length).toBeLessThanOrEqual(5);
  });
  it('picks the first free name in list order', () => {
    expect(pickName([])).toBe(NAMES[0]);
    expect(pickName([NAMES[0]!, NAMES[1]!])).toBe(NAMES[2]);
  });
  it('honours a preferred name, capitalised', () => {
    expect(pickName(['Otto'], 'otto')).toBe('Otto-2');
    expect(pickName([], 'zed')).toBe('Zed');
  });
  it('treats a blank preferred name as no preference', () => {
    expect(pickName([], '   ')).toBe(NAMES[0]);
    expect(pickName([NAMES[0]!], '')).toBe(NAMES[1]);
    expect(pickName([], '  zed  ')).toBe('Zed');
  });
  it('suffixes when all 64 are taken', () => {
    expect(pickName(NAMES)).toBe(NAMES[0] + '-2');
  });
  it('a numbered session holds the base name, so the next automatic name is the next free one', () => {
    expect(pickName(['Otto-2', 'Otto-3'])).toBe('Pim');
    expect(pickName(['Otto', 'Otto-2'], 'otto')).toBe('Otto-3');
    // The exact name stays available for the session that already has it. A fresh launch drops the suggestion.
    expect(pickName(['Otto-2'], 'Otto')).toBe('Otto');
    expect(openName(['Otto-2'], 'Otto')).toBeUndefined();
    expect(openName(['Otto'], 'otto')).toBe('otto');
  });
  it('holds a name while the session is running and releases it once archived or ended', () => {
    expect(namesInUse([
      { name: 'Otto', state: 'working' },
      { name: 'Pim', state: 'exited' },
      { name: 'Nova', state: 'idle', archivedAt: '2026-11-07T00:00:00.000Z' }
    ])).toEqual(['Otto']);
  });
});
