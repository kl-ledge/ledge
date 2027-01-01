import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { heirOf } from '../../src/atelier/heir';
import { DetailHeader } from '../../src/ui/kit/Controls';
import { cutName, NameCut, twoLines } from '../../src/ui/NameCut';
import { session } from '../model/fixtures';

describe('a long name', () => {
  it('takes two lines on the map, parted at a hyphen or a space; a short one or a single word stays on one', () => {
    expect(twoLines('Constructeur-Atelier')).toEqual(['Constructeur-', 'Atelier']);
    expect(twoLines('Constructeur-du-panier')).toEqual(['Constructeur-', 'du-panier']);
    expect(twoLines('Relecture des textes')).toEqual(['Relecture ', 'des textes']);
    expect(twoLines('Otto')).toBeNull();
    expect(twoLines('Administrateurs')).toBeNull();
    expect(twoLines('Constructeur-')).toBeNull();
  });
  it('without room is cut in its middle: its end, which tells it apart, stays', () => {
    expect(cutName('Constructeur-de-la-page-Daemon')).toEqual(['Constructeur-de-la-page-', 'Daemon']);
    expect(cutName('Administrationgenerale')).toEqual(['Administrationge', 'nerale']);
    expect(cutName('a-Anticonstitutionnellement')).toEqual(['a-Anticonstitutionnel', 'lement']);
  });
  it('is one text for a reader, cut or not', () => {
    for (const name of ['Otto', 'Constructeur-Daemon', 'Fin-']) expect(render(<h1><NameCut name={name} /></h1>).container).toHaveTextContent(new RegExp(`^${name}$`));
  });
});

it('a detail screen cuts a long name in its middle, and its branch gives way before it', () => {
  const { container } = render(<DetailHeader back={null} name="Constructeur-Atelier" sub="boutique · feat/panier" />);
  expect([...container.querySelectorAll('b [data-cut]')].map(e => e.getAttribute('data-cut'))).toEqual(['Constructeur-', 'Atelier']);
});

describe('the agent that holds a seat now', () => {
  const of = (...list: ReturnType<typeof session>[]) => new Map(list.map(s => [s.id, s]));
  const rex = session('rex', { relieves: { id: 'otto', name: 'Otto', at: '2026-10-20T08:00:00.000Z' } });
  it('is the one that relieved it, or that relieved that one, the first still listed or not', () => {
    expect(heirOf(of(session('otto')), 'otto')).toBe('otto');
    expect(heirOf(of(session('otto', { state: 'exited' }), rex), 'otto')).toBe('rex');
    expect(heirOf(of(rex, session('zoe', { relieves: { id: 'rex', name: 'Rex', at: '2026-10-20T08:00:00.000Z' } })), 'otto')).toBe('zoe');
  });
  it('is the last to have relieved it, when two did, in whatever order they come', () => {
    const late = session('ada', { relieves: { id: 'otto', name: 'Otto', at: '2026-10-20T09:00:00.000Z' } });
    expect(heirOf(of(rex, late), 'otto')).toBe('ada');
    expect(heirOf(of(late, rex), 'otto')).toBe('ada');
  });
  it('is itself again once resumed, and when the chain comes back on itself', () => {
    expect(heirOf(of(session('otto', { state: 'idle', handover: { state: 'done', toName: 'Rex' } }), rex), 'otto')).toBe('otto');
    expect(heirOf(of(rex, session('otto', { relieves: { id: 'rex', name: 'Rex', at: '2026-10-20T08:00:00.000Z' } })), 'otto')).toBe('otto');
  });
});
