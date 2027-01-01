import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { activeHelpers } from '../../src/model/sessions';
import { LONG_PRESS_MS } from '../../src/screens/longPress';
import { Home } from '../../src/agents/Home';
import { session } from '../model/fixtures';
import { snapshot } from '../state/helpers';
import { setup } from './setup';

// jsdom has no PointerEvent: without one the finger's position would be lost.
if (!('PointerEvent' in globalThis)) (globalThis as { PointerEvent?: unknown }).PointerEvent = class extends MouseEvent {};

afterEach(() => { vi.useRealTimers(); location.hash = ''; });

function page() {
  const t = setup();
  t.deliver(snapshot([
    session('tom', { name: 'Tom', tool: 'omp', project: 'skyline' }),
    session('front', { name: 'dev-front', project: 'ledge', state: 'waiting_input', rig: { name: 'ledge-dev', role: 'dev.front' } })
  ]));
  render(<Home store={t.store} />);
  return t;
}

describe('finished sub-agents (#47)', () => {
  it('the « +n » counts the ones at work: a finished one and one stopped by an interrupt are left out', () => {
    const s = session('ops', { name: 'Ops', helpers: [
      ...Array.from({ length: 12 }, (_, i) => ({ id: `d${i}`, kind: 'Explore', task: 't', state: 'exited' as const, finishedAt: '2026-11-27T10:00:00.000Z' })),
      { id: 'stop', kind: 'Explore', task: 't', state: 'idle' as const }, { id: 'live', kind: 'Plan', task: 't', state: 'waiting_permission' as const }] });
    expect(activeHelpers(s)).toBe(1);
  });
});

describe('the long press (§8)', () => {
  const press = (el: HTMLElement) => {
    fireEvent.pointerDown(el, { button: 0, clientX: 10, clientY: 10 });
    act(() => { vi.advanceTimersByTime(LONG_PRESS_MS); });
    fireEvent.pointerUp(el);
    // The click the lift sends is cancelled: the seat's link does not also open the thread.
    expect(fireEvent.click(el)).toBe(false);
  };

  it('on a rig\'s seat: its actions, led by « Ouvrir le fil » and « Ouvrir le terminal », its seat named; the tap that ends it opens nothing', () => {
    vi.useFakeTimers();
    location.hash = '#/sessions';
    page();
    const seat = within(screen.getByRole('region', { name: 'Rig ledge-dev' })).getByRole('link');
    press(seat);
    expect(location.hash).toBe('#/sessions');
    const sheet = screen.getByRole('dialog');
    expect(within(sheet).getByRole('heading')).toHaveTextContent('dev-frontsiège dev.front · ledge-dev');
    expect(within(sheet).getAllByRole('button').slice(0, 3).map(b => b.textContent)).toEqual(['Ouvrir le fil', 'Ouvrir le terminal de dev-front', expect.stringContaining('Modèle et effort')]);
    expect(within(sheet).queryByText(/Redémarrer/)).toBeNull();
    expect(seat.className).toContain('shadow-');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Ouvrir le terminal de dev-front' }));
    expect(location.hash).toBe('#/terminal/front');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('on a row of the list too, a session out of a rig named by its project; a short tap still opens the thread', () => {
    vi.useFakeTimers();
    page();
    const row = within(screen.getByRole('region', { name: 'skyline' })).getAllByRole('link')[0]!;
    fireEvent.pointerDown(row, { button: 0, clientX: 10, clientY: 10 });
    act(() => { vi.advanceTimersByTime(LONG_PRESS_MS - 100); });
    fireEvent.pointerUp(row);
    expect(fireEvent.click(row)).toBe(true);
    expect(screen.queryByRole('dialog')).toBeNull();
    press(row);
    expect(within(screen.getByRole('dialog')).getByRole('heading')).toHaveTextContent(/^OMTomskyline$/);
    fireEvent.click(screen.getByRole('button', { name: 'Ouvrir le fil' }));
    expect(location.hash).toBe('#/thread/tom');
  });

  it('a finger that moves scrolls, and opens nothing', () => {
    vi.useFakeTimers();
    page();
    const row = within(screen.getByRole('region', { name: 'skyline' })).getAllByRole('link')[0]!;
    fireEvent.pointerDown(row, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(row, { clientX: 10, clientY: 40 });
    act(() => { vi.advanceTimersByTime(LONG_PRESS_MS); });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
