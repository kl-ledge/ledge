import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PhoneProject, PhoneSession } from '@ledge/protocol';
import { homeGroups, type HomeGroup } from '../../src/agents/groups';
import { useOrder } from '../../src/agents/useOrder';
import { LONG_PRESS_MS, useLiftDrag } from '../../src/screens/longPress';
import { session, T } from '../model/fixtures';
import { setup } from '../screens/setup';

// What happens when the PC speaks while a finger holds a row: the one held is the one moved, or nothing is.
afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks(); vi.useRealTimers(); });

const project = (id: string): PhoneProject => ({ id, name: id, color: 'blue' });
const IDS = ['ada', 'bob', 'cleo', 'dan'];
const agent = (id: string, extra: Partial<PhoneSession> = {}) => session(id, { project: 'shop', projectId: 'shop', ...extra });

function hook(projects = ['shop']) {
  const t = setup();
  const sessions = vi.spyOn(t.store, 'orderSessions').mockResolvedValue({ status: 'applied' } as never);
  const orders = vi.spyOn(t.store, 'orderProjects').mockResolvedValue({ status: 'applied' } as never);
  const kept = (ps: string[]) => ({ projects: ps.map(project), order: { shop: IDS } });
  const h = renderHook(({ ps }: { ps: string[] }) => useOrder(t.store, kept(ps), false), { initialProps: { ps: projects } });
  const groups = (list: PhoneSession[], ps = projects): HomeGroup[] => homeGroups(list, { now: Date.parse(T), projects: ps.map(project), kept: kept(ps) });
  /** The rows on screen, 100 px each, as the hook measures them. */
  const paint = (gs: HomeGroup[]) => {
    document.body.innerHTML = gs.map(g => `<section data-reorder-section="${g.id}">${g.rows.map(r => `<a data-reorder-row="${r.session.id}"></a>`).join('')}</section>`).join('');
    const line = (el: Element, top: number) => { el.getBoundingClientRect = () => ({ top, height: 100 }) as DOMRect; };
    [...document.querySelectorAll('[data-reorder-row]')].forEach((el, i) => line(el, i * 100));
    [...document.querySelectorAll('[data-reorder-section]')].forEach((el, i) => line(el, i * 100));
  };
  const row = (g: HomeGroup, id: string) => h.result.current.rowDrag(g, g.rows.findIndex(r => r.session.id === id));
  return { h, groups, paint, row, sessions, orders };
}

describe('a row held while the PC speaks', () => {
  const lift = (to: number) => {
    const o = hook();
    const [before] = o.groups(IDS.map(id => agent(id)));
    o.paint([before!]);
    act(() => o.row(before!, 'bob').onLift(150));
    act(() => o.row(before!, 'bob').onDrag(to));
    return o;
  };

  it('another one starts working meanwhile: the one held is the one moved, where it was dropped', () => {
    const o = lift(260);
    const [now] = o.groups([agent('ada'), agent('bob'), agent('cleo'), agent('dan', { state: 'working' })]);
    act(() => o.row(now!, 'bob').onDrop());
    expect(o.sessions).toHaveBeenCalledWith('shop', ['ada', 'cleo', 'bob', 'dan']);
  });

  it('the one before it leaves the state: its place follows the row it was dropped after', () => {
    const o = lift(360);
    const [now] = o.groups([agent('ada', { state: 'working' }), agent('bob'), agent('cleo'), agent('dan')]);
    act(() => o.row(now!, 'bob').onDrop());
    expect(o.sessions).toHaveBeenCalledWith('shop', ['ada', 'cleo', 'dan', 'bob']);
  });

  it('the one held changes state, or the row it was dropped on does: nothing moves', () => {
    for (const changed of ['bob', 'cleo']) {
      const o = lift(260);
      const [now] = o.groups(IDS.map(id => agent(id, id === changed ? { state: 'working' } : {})));
      act(() => o.row(now!, 'bob').onDrop());
      expect(o.sessions, changed).not.toHaveBeenCalled();
      expect(o.h.result.current.lift).toBeNull();
      o.h.unmount();
    }
  });

  it('a project: one appears above meanwhile, the one held still lands after the one it was dropped on', () => {
    const o = hook(['a', 'b', 'c']);
    const list = (ps: string[]) => o.groups(ps.map(p => session(p, { project: p, projectId: p })), ps);
    const before = list(['a', 'b', 'c']);
    o.paint(before);
    act(() => o.h.result.current.projectDrag(before, before[0]!).onLift(50));
    act(() => o.h.result.current.projectDrag(before, before[0]!).onDrag(160));
    o.h.rerender({ ps: ['new', 'a', 'b', 'c'] });
    const now = list(['new', 'a', 'b', 'c']);
    act(() => o.h.result.current.projectDrag(now, now[1]!).onDrop());
    expect(o.orders).toHaveBeenCalledWith(['new', 'b', 'a', 'c']);
  });

  it('a row taken off the screen while held lets go of it', () => {
    vi.useFakeTimers();
    const cancel = vi.fn();
    const Held = () => <p {...useLiftDrag({ onLong: () => {}, onCancel: cancel })}>x</p>;
    const view = render(<Held />);
    fireEvent.pointerDown(screen.getByText('x'), { button: 0, clientX: 1, clientY: 1 });
    act(() => { vi.advanceTimersByTime(LONG_PRESS_MS); });
    view.unmount();
    expect(cancel).toHaveBeenCalledTimes(1);
  });
});
