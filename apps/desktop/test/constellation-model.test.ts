import { describe, expect, it } from 'vitest';
import { fakeSession } from '@ledge/fleet/test/mockDaemon';
import type { Helper, Projects, Session, Task } from '@ledge/protocol';
import { sceneOf } from '../src/atelier/layout';
import { boardLinks } from '../src/atelier/constellation/links';
import { badgeOf, boardOf, drawnOf, seatsOf, tallyOf, type BoardZone } from '../src/atelier/constellation/model';
import { askersOf, type Askers } from '../src/tasks/requests';
import { planZone } from '../src/atelier/constellation/place';

const PROJECTS: Projects = { projects: ['ledge', 'pay'].map(id => ({ id, name: id, color: 'blue' as const, description: '', repos: [] })), rules: [] };
const at = (min: number) => new Date(Date.UTC(2026, 0, 5, 9, min)).toISOString();
const session = (id: string, extra: Partial<Session> = {}) => fakeSession(id, { name: id, cwd: '/w/ledge', state: 'idle', ...extra });
const projectIdOf = (s: Session) => PROJECTS.projects.find(p => s.cwd === `/w/${p.id}`)?.id ?? null;
interface Given { askers?: Askers; sessions?: readonly Session[]; helpers?: boolean; held?: Session; byRig?: boolean; seats?: ReadonlyMap<string, string> }
const board = (order: readonly Session[], o: Given = {}): BoardZone[] =>
  boardOf(sceneOf(order, PROJECTS, projectIdOf, 'all', o.byRig ?? true), {
    ...(o.askers ? { askers: o.askers } : {}), sessions: o.sessions ?? order, projectIdOf, helpers: o.helpers ?? false, projects: PROJECTS, ...(o.held ? { held: o.held } : {}), ...(o.seats ? { seats: o.seats } : {})
  });
const only = (s: Session, o: Given = {}) => board([s], o)[0]!.agents[0]!;
const seen = (zones: readonly BoardZone[]) => zones.map(z => `${z.key}:${z.agents.map(a => a.session.id).join(',')}`);
const task = (id: string, extra: Partial<Task>): Task => ({ id, title: id, giver: 'x', giverName: 'x', owner: 'a', ownerName: 'a', state: 'open', at: at(0), updatedAt: at(0), log: [], ...extra });

describe('the counts of the bar', () => {
  it('approvals and questions wait; an error, a start or a lost machine is in none; helpers are not counted', () => {
    const helper: Helper = { id: 'h', kind: 'Explore', task: 't', state: 'working' };
    const zones = board([
      session('a', { state: 'working', helpers: [helper, { ...helper, id: 'i' }] }), session('b', { state: 'waiting_permission' }), session('c', { state: 'waiting_input' }), session('d', { asks: true }),
      session('e', { cwd: '/w/pay' }), session('f', { state: 'error' }), session('g', { state: 'starting' }), session('h', { state: 'working', offline: true })
    ], { helpers: true });
    expect(tallyOf(zones)).toEqual({ work: 1, wait: 3, free: 1 });
  });

  it('back at work with its question unanswered, an agent is counted at work, as in its zone, and still waits', () => {
    expect(tallyOf(board([session('a', { state: 'working', asks: true })]))).toEqual({ work: 1, wait: 1, free: 0 });
  });
});

describe('a request put to the user', () => {
  const ask = (id: string, giver: string) => task(id, { giver, giverName: giver, owner: 'ledge', ownerName: 'Ledge' });
  const counts = (s: Partial<Session>, tasks = [ask('t', 'a')]) => tallyOf(board([session('a', s)], { askers: askersOf(tasks) }));
  const seenAs = (s: Partial<Session>) => { const a = only(session('a', s), { askers: askersOf([ask('t', 'a')]) }); return [a.state, badgeOf(a)]; };

  it('a free agent waits for the user instead, and is free again once answered', () => {
    expect(seenAs({})).toEqual(['question', 'question']);
    expect(counts({})).toEqual({ work: 0, wait: 1, free: 0 });
    expect(counts({}, [{ ...ask('t', 'a'), state: 'done' }])).toEqual({ work: 0, wait: 0, free: 1 });
  });

  it('counted once, with several requests, an approval or a question of its own beside', () => {
    expect(counts({}, [ask('t', 'a'), ask('u', 'a')]).wait).toBe(1);
    expect(counts({ asks: true }).wait).toBe(1);
    expect(counts({ state: 'waiting_permission' }).wait).toBe(1);
    expect(seenAs({ state: 'waiting_permission' })).toEqual(['approval', 'approval']);
  });

  it('follows the rule of a question asked: at work it stays at work and waits too; an error or a lost machine says itself', () => {
    expect(seenAs({ state: 'working' })).toEqual(['work', 'question']);
    expect(counts({ state: 'working' })).toEqual({ work: 1, wait: 1, free: 0 });
    expect(seenAs({ state: 'error' })).toEqual(['error', null]);
    expect(seenAs({ offline: true })).toEqual(['offline', null]);
  });
});

describe('state and badge', () => {
  it('reads each state as the bots do', () => {
    const states = (['starting', 'working', 'waiting_permission', 'waiting_input', 'idle', 'exited', 'error'] as const).map(state => only(session('a', { state })).state);
    expect(states).toEqual(['starting', 'work', 'approval', 'question', 'free', 'free', 'error']);
    expect(only(session('a', { state: 'waiting_permission', offline: true })).state).toBe('offline');
    expect(only(session('a', { helpers: [{ id: 'h', kind: 'Explore', task: 't', state: 'working' }] })).state).toBe('work');
  });

  it('an idle agent that asks is a question', () => {
    const a = only(session('a', { asks: true }));
    expect([a.state, badgeOf(a)]).toEqual(['question', 'question']);
  });

  it('a working one keeps the badge', () => {
    const a = only(session('a', { state: 'working', asks: true }));
    expect([a.state, badgeOf(a)]).toEqual(['work', 'question']);
    expect(badgeOf(only(session('a', { state: 'working' })))).toBeNull();
    expect(badgeOf(only(session('a', { state: 'waiting_permission', asks: true })))).toBe('approval');
    expect(badgeOf(only(session('a', { asks: true, offline: true })))).toBeNull();
  });
});

describe('a script left running', () => {
  const background = [{ id: 'c1', label: 'pnpm test:e2e', since: at(0) }];
  const states = (extra: Partial<Session>) => { const a = only(session('a', { background, ...extra })); return [a.state, a.scripts.length]; };

  it('its turn over, an agent is at work through it, and counted so', () => {
    expect(states({})).toEqual(['work', 1]);
    expect(tallyOf(board([session('a', { background }), session('b')]))).toEqual({ work: 1, wait: 0, free: 1 });
  });

  it('free again once it finished or was stopped (the daemon drops it), or once the session ended', () => {
    const { background: _gone, ...rest } = session('a', { background });
    expect(only(rest).state).toBe('free');
    expect(states({ background: [] })).toEqual(['free', 0]);
    expect(states({ state: 'exited' })).toEqual(['free', 0]);
  });

  it('what waits for the user, an error, a start or a lost machine comes first; in its turn it is plainly at work', () => {
    expect(states({ asks: true })).toEqual(['question', 0]);
    expect(states({ state: 'waiting_input' })).toEqual(['question', 0]);
    expect(states({ state: 'waiting_permission' })).toEqual(['approval', 0]);
    expect(states({ state: 'error' })).toEqual(['error', 0]);
    expect(states({ state: 'starting' })).toEqual(['starting', 0]);
    expect(states({ offline: true })).toEqual(['offline', 0]);
    expect(states({ state: 'working' })).toEqual(['work', 0]);
  });
});

describe('what an agent shows', () => {
  it('says what it is running now', () => {
    const running = [{ tool: 'Bash', label: 'pnpm test', since: at(0) }];
    expect(only(session('a', { state: 'working', running })).doing).toBe('pnpm test');
    expect(only(session('a', { running })).doing).toBeNull();
  });

  it('shows the helpers still at work, when asked to', () => {
    const helpers: Helper[] = [{ id: 'h1', kind: 'Explore', task: 't', state: 'working' }, { id: 'h2', kind: 'Explore', task: 't', state: 'exited' }];
    expect(only(session('a', { helpers }), { helpers: true }).helpers.map(h => h.id)).toEqual(['h1']);
    expect(only(session('a', { helpers })).helpers).toEqual([]);
  });
});

describe('zones', () => {
  it('the most populated first, « Sans projet » is last', () => {
    const none = ['n1', 'n2', 'n3'].map(id => session(id, { cwd: '/tmp' }));
    const zones = board([session('a'), session('p1', { cwd: '/w/pay' }), session('p2', { cwd: '/w/pay' }), ...none]);
    expect(seen(zones)).toEqual(['pay:p1,p2', 'ledge:a', 'none:n1,n2,n3']);
    expect(zones.map(z => z.project?.id ?? null)).toEqual(['pay', 'ledge', null]);
    expect(zones[2]!.agents[0]!.zone).toBe('none');
  });

  it('rigs grouping gives one zone per rig', () => {
    const seat = (id: string, rig: string) => session(id, { source: 'rig', rig: { seat: `${id}@${rig}`, name: rig } });
    const order = [session('a'), seat('x1', 'dev'), seat('x2', 'dev'), seat('y1', 'docs')];
    const zones = board(order);
    expect(seen(zones)).toEqual(['rig:dev:x1,x2', 'ledge:a', 'rig:docs:y1']);
    expect(zones[0]!.rig).toMatchObject({ kind: 'rig', name: 'dev', project: 'ledge' });
    expect(zones[1]!.rig).toBeUndefined();
    expect(seen(board(order, { byRig: false }))).toEqual(['ledge:a']);
  });
});

describe('the session read in the popup', () => {
  const a = session('a'), gone = session('b', { state: 'exited', exitedAt: at(30), archivedAt: at(30) });

  it('the session read in the popup stays when it ends', () => {
    expect(seen(board([a], { sessions: [a, gone], held: gone }))).toEqual(['ledge:a,b']);
    expect(seen(board([a], { sessions: [a, gone] }))).toEqual(['ledge:a']);
    expect(seen(board([a, gone], { held: gone }))).toEqual(['ledge:a,b']);
  });

  it('brings its zone back when it was alone there', () => {
    const zones = board([a], { held: { ...gone, cwd: '/w/pay' } });
    expect(seen(zones)).toEqual(['ledge:a', 'pay:b']);
    expect(zones[1]!.project?.name).toBe('pay');
    expect(seen(board([a], { held: { ...gone, cwd: '/tmp' } }))).toEqual(['ledge:a', 'none:b']);
    expect(seen(board([a], { held: { ...gone, rig: { seat: 'b@dev', name: 'dev' } } }))).toEqual(['ledge:a', 'rig:dev:b']);
  });

  it('is not added beside the session that took its seat', () => {
    const next = session('b2', { name: 'b', startedAt: at(40) });
    const zones = board([a, next], { sessions: [a, gone, next], held: gone });
    expect(seen(zones)).toEqual(['ledge:a,b2']);
    expect(zones[0]!.agents[1]!.seat).toBe('b');
  });
});

describe('seats', () => {
  const run = (id: string, from: number, to?: number) => session(id, { name: 'Otto', startedAt: at(from), ...(to === undefined ? {} : { state: 'exited' as const, exitedAt: at(to) }) });

  it('is the first session of the relay chain, itself without one', () => {
    const chain = [run('z1', 0, 1), run('y2', 2, 3), run('x3', 4)];
    expect(board([chain[2]!], { sessions: chain })[0]!.agents.map(a => a.seat)).toEqual(['z1']);
    expect(only(session('a')).seat).toBe('a');
  });

  it('follows a relief whose name changes, one circle while both sessions live', () => {
    const old = session('a', { name: 'Otto', startedAt: at(0) });
    const relief = session('b', { name: 'Nova', startedAt: at(5), relieves: { id: 'a', name: 'Otto', at: at(5) } });
    const zones = board([old, relief]);
    expect(zones[0]!.agents.map(x => [x.session.id, x.seat])).toEqual([['b', 'a']]);
  });

  /** Two boards in a row, the second told of the first one's seats: where each session stands on both. */
  const twice = (first: Given & { order: readonly Session[] }, then: Given & { order: readonly Session[] }) => {
    const was = board(first.order, first), now = board(then.order, { ...then, seats: seatsOf(was) });
    const seats = (z: BoardZone[]) => z[0]!.agents.map(a => a.seat);
    const plan = planZone(seats(was), () => 0), next = planZone(seats(now), () => 1, plan);
    const places = (z: BoardZone[], p: typeof plan) => Object.fromEntries(z[0]!.agents.map(a => [a.session.id, p.at.get(a.seat)]));
    return { was: places(was, plan), now: places(now, next), seats: Object.fromEntries(seatsOf(now)) };
  };
  const others = ['k1', 'k2', 'k3'].map(id => session(id));

  it("a relay keeps its seat's place", () => {
    const old = run('a', 0), ended = run('a', 0, 5), next = run('b', 6);
    const t = twice({ order: [...others, old] }, { order: [...others, next], sessions: [...others, ended, next] });
    expect([t.now.b, t.seats.b]).toEqual([t.was.a, 'a']);
  });

  it('a relief drawn on its own before it was known as one takes the seat it relieves', () => {
    const old = session('a', { startedAt: at(0) }), fresh = session('b', { startedAt: at(5) });
    const t = twice({ order: [old, fresh, ...others] }, { order: [old, { ...fresh, relieves: { id: 'a', name: 'a', at: at(5) } }, ...others] });
    expect([t.now.b, t.seats.b]).toEqual([t.was.a, 'a']);
  });

  it('keeps the seat when the first session of a relay is deleted', () => {
    const chain = [run('a', 0, 1), run('b', 2)];
    const t = twice({ order: [...others, chain[1]!], sessions: [...others, ...chain] }, { order: [...others, chain[1]!] });
    expect(t.now).toEqual(t.was);
    expect(t.seats.b).toBe('a');
    // Then relieved in turn, the seat goes on.
    const ended = run('b', 2, 3), next = run('c', 4);
    expect(seatsOf(board([next], { sessions: [ended, next], seats: new Map([['b', 'a']]) }))).toEqual(new Map([['c', 'a']]));
  });

  it('several deletions at once swap nobody', () => {
    const chains = ['Otto', 'Nova', 'Kit', 'Bix', 'Lu'].map((name, i) => [
      session(`old${i}`, { name, state: 'exited', startedAt: at(i), exitedAt: at(20) }), session(`new${9 - i}`, { name, startedAt: at(30 + i) })
    ] as const);
    const live = chains.map(c => c[1]);
    const t = twice({ order: live, sessions: chains.flat() }, { order: [...live].reverse() });
    expect(t.now).toEqual(t.was);
    expect(t.seats.new9).toBe('old0');
  });

  it('two chains never share a seat: the one whose shown session had it wins', () => {
    // `a` was relieved by `b`, then resumed: `b` still holds the seat named after `a`.
    const a = session('a', { startedAt: at(0), handover: { state: 'done', to: 'b', at: at(5) } }), b = session('b', { startedAt: at(5) });
    const seats = seatsOf(board([a, b], { seats: new Map([['b', 'a']]) }));
    expect(seats).toEqual(new Map([['a', 'a#2'], ['b', 'a']]));
    expect(seatsOf(board([a, b], { seats }))).toEqual(seats);
    // Both had it (a stale map): the first started keeps it.
    expect(seatsOf(board([b, a], { seats: new Map([['a', 'x'], ['b', 'x']]) }))).toEqual(new Map([['b', 'b'], ['a', 'x']]));
  });

  it('a live session whose relief died keeps its circle', () => {
    const old = session('a', { startedAt: at(0), handover: { state: 'launching', at: at(5) } });
    const relief = session('b', { startedAt: at(5), relieves: { id: 'a', name: 'a', at: at(5) }, state: 'exited', exitedAt: at(6) });
    expect(seatsOf(board([old, relief]))).toEqual(new Map([['a', 'a']]));
    // Both ended: the last one is drawn.
    expect(seatsOf(board([{ ...old, state: 'exited', exitedAt: at(7) }, relief]))).toEqual(new Map([['b', 'a']]));
  });

  it('a live predecessor drawn instead of its dead relief keeps its lines', () => {
    const old = session('a', { startedAt: at(0), handover: { state: 'launching', at: at(5) } });
    const relief = session('b', { startedAt: at(5), relieves: { id: 'a', name: 'a', at: at(5) }, state: 'exited', exitedAt: at(6) });
    const zones = board([old, relief, session('p')]);
    const drawn = drawnOf(zones);
    expect(drawn).toEqual(new Map([['a', 'a'], ['b', 'a'], ['p', 'p']]));
    // The daemon files the day's links under the relief.
    const links = boardLinks({ links: [{ a: 'b', b: 'p', n: 2, at: at(6) }], sessions: [old, relief], tasks: [], drawn, now: Date.parse(at(7)) });
    expect(links.map(l => [l.a, l.b, l.count])).toEqual([['a', 'p', 2]]);
  });

  it('a filtered view loses no hidden seat', () => {
    const a = session('a', { startedAt: at(0), handover: { state: 'done', to: 'b', at: at(5) } }), b = session('b', { startedAt: at(5) });
    const other = session('p', { cwd: '/w/pay' });
    const before = new Map([['b', 'a'], ['p', 'p']]);
    // Only `p` is shown: `b` keeps its seat in the map, and gets it back with the whole view.
    const hidden = seatsOf(board([other], { sessions: [b, other], seats: before }), before);
    expect(hidden).toEqual(before);
    expect(seatsOf(board([b, other], { seats: hidden }), hidden)).toEqual(before);
    // `a`, resumed while `b` is hidden, does not take the seat `b` holds.
    const resumed = seatsOf(board([a], { sessions: [a, b, other], seats: before }), before);
    expect(resumed).toEqual(new Map([...before, ['a', 'a#2']]));
  });

  it('a seat is held by one session in the merged map', () => {
    const old = run('a', 0), ended = run('a', 0, 5), next = run('b', 6);
    const first = seatsOf(board([old]));
    const second = seatsOf(board([next], { sessions: [ended, next], seats: first }), first);
    expect(second).toEqual(new Map([['b', 'a']]));
  });

  it('two live sessions of one name have a seat each', () => {
    expect(board([run('a', 0), run('b', 1)])[0]!.agents.map(x => x.seat)).toEqual(['a', 'b']);
  });
});
