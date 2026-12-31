import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef } from 'react';
import { LangProvider } from '../src/i18n/lang';
import { RequestsPill } from '../src/shell/sidebar/RequestsPill';

// jsdom lays nothing out: the rows' places are given here, in a list 300 px high.
const box = (top: number, height: number) => ({ top, height, bottom: top + height, left: 0, right: 200, width: 200, x: 0, y: top, toJSON: () => ({}) });
function List({ rows }: { rows: { top: number; waits?: number }[] }) {
  const list = useRef<HTMLDivElement>(null);
  return (
    <>
      <div ref={el => { list.current = el; if (el) el.getBoundingClientRect = () => box(100, 300); }}>
        {rows.map(r => <div key={r.top} data-waits={r.waits} ref={el => { if (el) { el.getBoundingClientRect = () => box(r.top, 46); el.scrollIntoView = () => scrolled(r.top); } }}><button type="button" data-tree-key={r.top}>{r.top}</button></div>)}
      </div>
      <RequestsPill list={list} />
    </>
  );
}
const scrolled = vi.fn();
const show = (rows: { top: number; waits?: number }[]) => render(<LangProvider lang="en"><List rows={rows} /></LangProvider>);
const pill = () => screen.queryByRole('button', { name: /request/ });

afterEach(() => { cleanup(); scrolled.mockClear(); });

describe('« ↓ 2 requests »', () => {
  it('nothing out of view: no pill, not for a row that waits for nothing either', () => {
    show([{ top: 120, waits: 1 }, { top: 700 }]);
    expect(pill()).toBeNull();
  });
  it('the ones below first, a folded project counting for its own; a click brings the nearest into view and focuses it', async () => {
    show([{ top: 20, waits: 1 }, { top: 450, waits: 2 }, { top: 700, waits: 1 }]);
    expect(pill()).toHaveTextContent('↓ 3 requests');
    expect(pill()).toHaveAccessibleName('3 requests further down the list');
    await userEvent.click(pill()!);
    expect(scrolled.mock.calls).toEqual([[450]]);
    expect(screen.getByRole('button', { name: '450' })).toHaveFocus();
  });
  it('else the ones above, nearest last', async () => {
    show([{ top: -300, waits: 1 }, { top: 40, waits: 1 }, { top: 200, waits: 1 }]);
    expect(pill()).toHaveTextContent('↑ 2 requests');
    await userEvent.click(pill()!);
    expect(scrolled.mock.calls).toEqual([[40]]);
  });
});
