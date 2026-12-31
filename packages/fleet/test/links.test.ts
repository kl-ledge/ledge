import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type { ServerMessage, SessionLink } from '@ledge/protocol';
import { createFleetClient } from '../src/fleet';
import { useLinks } from '../src/links';
import { LOCAL_MACHINE } from '../src/machines';
import type { DaemonClient, DaemonStatus } from '../src/client';
import { fakeSession } from './mockDaemon';

const remote = { id: 'server', label: 'dev-server', url: 'ws://127.0.0.1:47832', ssh: 'dev-server' };
function peer() {
  let onMsg = (_: ServerMessage) => {}; let onSt = (_: DaemonStatus) => {}; let status: DaemonStatus = 'connecting';
  const client: DaemonClient = { connect() {}, close() {}, send() {}, status: () => status, onMessage(fn) { onMsg = fn; return () => {}; }, onStatus(fn) { onSt = fn; return () => {}; } };
  return { client, set(s: DaemonStatus) { status = s; onSt(s); }, emit(m: ServerMessage) { onMsg(m); } };
}
const snap = (sshAlias?: string): ServerMessage => ({ type: 'snapshot', ...(sshAlias ? { sshAlias } : {}), sessions: [fakeSession('a'), fakeSession('b')], recents: [], daemon: { version: '0.4.0', install: 'npm', systemd: true } });
const link = (a: string, b: string, n = 1): SessionLink => ({ a, b, n, at: '2026-12-30T10:00:00.000Z' });
const links = (...list: SessionLink[]): ServerMessage => ({ type: 'links', day: '2026-12-30', links: list });

function setup() {
  const local = peer(), server = peer();
  const api = createFleetClient([LOCAL_MACHINE, remote], o => o.url === LOCAL_MACHINE.url ? local.client : server.client, { keepStale: true });
  const got: ServerMessage[] = []; api.onMessage(m => got.push(m)); api.connect();
  const up = () => { local.set('open'); local.emit(snap()); server.set('open'); server.emit(snap(remote.ssh)); };
  up();
  return { api, local, server, got, links: () => api.fleet!.links() };
}
beforeEach(() => localStorage.clear());

describe('fleet links', () => {
  it('qualifies both ends', () => {
    const f = setup();
    f.local.emit(links(link('a', 'b', 3)));
    expect(f.links()).toEqual([link('local:a', 'local:b', 3)]);
    // Never relayed: the fronts read them from the fleet.
    expect(f.got.filter(m => m.type === 'links')).toEqual([]);
  });
  it('restores the string order that qualifying an id may break', () => {
    const f = setup();
    // `@` sorts after `0`, but its encoding `%40` sorts before it.
    f.server.emit(links(link('x0', 'x@')));
    expect(f.links()).toEqual([link('server:x%40', 'server:x0')]);
  });
  it('joins two machines', () => {
    const f = setup();
    f.local.emit(links(link('a', 'b')));
    f.server.emit(links(link('a', 'b', 2)));
    expect(f.links()).toEqual([link('local:a', 'local:b'), link('server:a', 'server:b', 2)]);
  });
  it('drops a machine that disconnects, even one whose sessions stay on screen', () => {
    const f = setup();
    f.local.emit(links(link('a', 'b'))); f.server.emit(links(link('a', 'b', 2)));
    f.server.set('unreachable');
    expect(f.links()).toEqual([link('local:a', 'local:b')]);
    expect(f.api.fleet!.machines().find(m => m.id === 'server')?.status).toBe('unreachable');
    f.local.set('unreachable');
    expect(f.links()).toBeNull();
  });
  it('drops a machine disabled in the list', () => {
    const f = setup();
    f.local.emit(links(link('a', 'b'))); f.server.emit(links(link('a', 'b', 2)));
    f.api.fleet!.configure([LOCAL_MACHINE, { ...remote, disabled: true }]);
    expect(f.links()).toEqual([link('local:a', 'local:b')]);
  });
  it('null with older daemons', () => {
    const f = setup();
    expect(f.links()).toBeNull();
    f.server.emit(links());
    expect(f.links()).toEqual([]);
    // Its daemon reconnects after a downgrade: nothing of before is kept.
    f.server.set('unreachable'); f.server.set('open'); f.server.emit(snap(remote.ssh));
    expect(f.links()).toBeNull();
  });
  it('same array when a snapshot repeats the same links', () => {
    const f = setup();
    f.local.emit(links(link('a', 'b')));
    const first = f.links();
    let told = 0; f.api.fleet!.subscribe(() => told++);
    f.local.emit(links(link('a', 'b')));
    expect(told).toBe(0);
    f.local.emit(snap()); f.local.emit(links(link('a', 'b')));
    expect(f.links()).toBe(first);
    f.local.emit(links(link('a', 'b', 2)));
    expect(f.links()).not.toBe(first);
  });
  it('useLinks follows the fleet, null without one', () => {
    const f = setup();
    const { result } = renderHook(() => useLinks(f.api));
    expect(result.current).toBeNull();
    act(() => f.local.emit(links(link('a', 'b'))));
    expect(result.current).toEqual([link('local:a', 'local:b')]);
    expect(renderHook(() => useLinks(peer().client)).result.current).toBeNull();
  });
});
