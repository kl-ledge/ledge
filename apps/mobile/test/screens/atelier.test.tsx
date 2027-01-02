// The Atelier (rework of 2027-01-01): its route, what the store keeps of the PC's projects, its map, and what a tap on an agent or on
// a link opens, on a phone and on a tablet.
import { forgetTabs } from '../../src/shell/tabs';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PhoneProject, PhoneServerMessage, PhoneSession } from '@ledge/protocol';
import { forgetMap } from '../../src/atelier/Atelier';
import { copy } from '../../src/copy';
import { href, parseRoute } from '../../src/router';
import { App } from '../../src/App';
import { meStub } from './app-setup';
import { createStore } from '../../src/state/store';
import { pending, session } from '../model/fixtures';
import { fakeLink, MemoryStorage, snapshot } from '../state/helpers';
import { LONG_PRESS_MS } from '../../src/screens/longPress';
import { READ_MS } from '../../src/state/pairs';
import { answerWork, fakeWork, type FakeWork } from '../fakeWork';
import { setup } from './setup';

// jsdom has no PointerEvent: without one the finger's position would be lost.
if (!('PointerEvent' in globalThis)) (globalThis as { PointerEvent?: unknown }).PointerEvent = class extends MouseEvent {};

const projects: PhoneProject[] = [{ id: 'ledge', name: 'Ledge', color: 'blue' }, { id: 'website', name: 'Website', color: 'green' }];
/** A PC with the Atelier: `daemon.atelier` and its projects. */
const atelier = (sessions: PhoneSession[], list: PhoneProject[] = projects): PhoneServerMessage => {
  const m = snapshot(sessions);
  return m.type === 'snapshot' ? { ...m, daemon: { ...m.daemon, atelier: true, broadcast: true }, projects: list } : m;
};
const sessions = [
  session('otto', { name: 'Otto', projectId: 'ledge', project: 'ledge', topic: 'Préparer la 0.42', state: 'waiting_permission', pending: pending() }),
  session('nova', { name: 'Nova', projectId: 'ledge', project: 'ledge', topic: 'Reconnexion SSH', state: 'working', helpers: [{ id: 'n1', kind: 'Explore', task: 'Lire le code SSH', state: 'working' }] as PhoneSession['helpers'] }),
  session('luna', { name: 'Luna', projectId: 'website', project: 'website', topic: 'Page d’accueil', state: 'waiting_input' }),
  session('mia', { name: 'Mia', tool: 'omp', project: 'ledge', projectId: 'ledge', state: 'idle', rig: { name: 'dev-omp', role: 'design.maquettiste' } }),
  session('kit', { name: 'Kit', project: 'proxy-essais', topic: 'Essais du proxy' }),
  // An id the PC no longer lists (a project just removed): « Sans projet ».
  session('old', { name: 'Old', project: 'gone', projectId: 'removed', topic: 'Ancien projet' })
];

/** A tablet on its side, or a phone. */
const wide = (on: boolean) => { globalThis.innerWidth = on ? 1096 : 390; globalThis.matchMedia = ((q: string) => ({ matches: on, media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof matchMedia; };
beforeEach(() => { forgetMap(); });
afterEach(() => { wide(false); vi.useRealTimers(); });

describe('the Atelier route', () => {
  it('is `#/atelier`, and `#/atelier/<id>` with a session open in its panel', () => {
    expect(parseRoute('#/atelier')).toEqual({ name: 'atelier' });
    expect(parseRoute('#/atelier/a%2Fb')).toEqual({ name: 'atelier', sessionId: 'a/b' });
    expect(href({ name: 'atelier' })).toBe('#/atelier');
    expect(href({ name: 'atelier', sessionId: 'a/b' })).toBe('#/atelier/a%2Fb');
    expect(parseRoute('#/atelier/otto/request/p%201')).toEqual({ name: 'atelier', sessionId: 'otto', requestKey: 'p 1' });
    expect(href({ name: 'atelier', sessionId: 'otto', requestKey: 'p 1' })).toBe('#/atelier/otto/request/p%201');
  });
});

describe('an agent at rest whose script still runs', () => {
  it('stays at work on the map, with how long the script has run, and is counted so', () => {
    const since = new Date(Date.now() - 4 * 60_000).toISOString();
    open({ list: [session('ada', { name: 'Ada', projectId: 'ledge', background: [{ id: 'b', label: 'Suite complète', since }] }), session('bo', { name: 'Bo', projectId: 'ledge' })] });
    const ada = screen.getByRole('link', { name: 'Ada, Script en cours, 4 min, Suite complète' });
    expect(ada).toHaveAttribute('data-standing', 'working');
    expect(ada.querySelector('.map-state')).toHaveTextContent(/^Script, 4 min$/);
    expect(screen.getByTestId('atelier-counts')).toHaveTextContent('1 au travail 0 t’attend 1 disponible');
  });
});

describe('the store and the PC’s projects', () => {
  it('keeps the projects of the snapshot, then each `projects` list whole; an older PC has none', () => {
    const t = setup();
    t.deliver(atelier(sessions));
    expect(t.store.getState().daemon?.atelier).toBe(true);
    expect(t.store.getState().projects).toEqual(projects);
    act(() => t.deliver({ type: 'projects', projects: [projects[1]!] }));
    expect(t.store.getState().projects).toEqual([projects[1]]);
    t.deliver(snapshot(sessions));
    expect(t.store.getState().projects).toEqual([]);
    expect(t.store.getState().daemon?.atelier).toBeUndefined();
  });

  it('keeps them for a cold start offline, the Atelier with them', () => {
    const storage = new MemoryStorage();
    const f = fakeLink('ready');
    const first = createStore(f.link, storage);
    f.deliver(atelier(sessions));
    first.close();
    const again = createStore(fakeLink('pc_offline').link, storage);
    expect(again.getState()).toMatchObject({ fresh: false, projects, daemon: { atelier: true } });
    expect(again.getState().sessions.get('mia')?.rig).toEqual({ name: 'dev-omp', role: 'design.maquettiste' });
    again.close();
  });
});

const A = copy.pairs;
/** The app on the Atelier: a PC with the sessions above, and what Nova, Otto and Luna said. `old`: a PC that knows no links. */
function open(o: { hash?: string; wide?: boolean; old?: boolean; list?: PhoneSession[] } = {}) {
  // The router follows the address by this event, which the browser sends for a real change; Agents first, so that nothing of the test before counts.
  for (const at of ['#/sessions', o.hash ?? '#/atelier']) { globalThis.history.replaceState(null, '', `/${at}`); globalThis.dispatchEvent(new HashChangeEvent('hashchange')); }
  wide(!!o.wide);
  const t = setup(), work: FakeWork = fakeWork(), at = new Date(Date.now() - 60_000).toISOString();
  work.pairs.links = [{ a: 'nova', b: 'otto', n: 3, at, open: 1 }, { a: 'kit', b: 'nova', n: 0, at, open: 1 }, { a: 'luna', b: 'otto', n: 2, at, open: 0 }];
  const rename = (x: string) => ({ w1: 'nova', w2: 'otto', w3: 'kit' })[x] ?? x, names: Record<string, string> = { Ana: 'Nova', Basile: 'Otto', Chloé: 'Kit' };
  const pair = (d: FakeWork['details'][string]) => ({
    ...d, messages: d.messages.map(m => ({ ...m, from: rename(m.from), to: rename(m.to) })),
    tasks: d.tasks.map(k => ({ ...k, giver: rename(k.giver), owner: rename(k.owner), giverName: names[k.giverName]!, ownerName: names[k.ownerName]! }))
  });
  work.details = { 'nova|otto': pair(work.details['w1|w2']!), 'kit|nova': pair(work.details['w2|w3']!), 'luna|otto': { messages: [], tasks: [] } };
  const view = render(<App link={t.link} store={t.store} storage={t.storage} fetchImpl={meStub() as unknown as typeof fetch} />);
  const snap = atelier(o.list ?? sessions) as Extract<PhoneServerMessage, { type: 'snapshot' }>;
  act(() => t.deliver({ ...snap, daemon: { ...snap.daemon, ...(o.old ? {} : { pairs: true as const }) } }));
  let done = 0;
  const answer = () => act(() => { for (const m of t.sent.slice(done)) for (const r of answerWork(work, m) ?? []) t.deliver(r); done = t.sent.length; });
  answer();
  return { ...t, ...view, work, answer };
}
const agent = (name: string) => screen.getByRole('link', { name: new RegExp(`^${name},`) });
const project = (name: string) => screen.getByRole('region', { name });
const link = (a: string, b: string) => screen.getByRole('button', { name: new RegExp(`^Échange entre ${a} et ${b} :`) });
const nav = () => screen.getByRole('navigation', { name: copy.nav.label });
/** The browser tells a change of address later; here at once. */
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 20)); });

describe('the map', () => {
  it('draws each project apart, its agents in it, then the rigs; on a phone as on a tablet, with an older PC too', () => {
    for (const o of [{}, { wide: true }, { old: true }] as { wide?: boolean; old?: boolean }[]) {
      const t = open(o);
      expect(screen.getByRole('heading', { level: 1, name: 'Atelier' })).toBeInTheDocument();
      const names = (r: HTMLElement) => within(within(r).getByRole('list', { name: /^Agents d/ })).getAllByRole('link').map(l => l.getAttribute('aria-label')!.split(',')[0]);
      const drawn = screen.getAllByRole('region').map(r => [r.getAttribute('aria-label'), names(r).sort()] as const);
      const [ledge, site, proxy, gone, rig] = [['Ledge', ['Nova', 'Otto']], ['Website', ['Luna']], ['Sans projet', ['Kit']], ['gone', ['Old']], ['Rig dev-omp', ['Mia']]];
      // Two columns on a tablet, read one after the other.
      expect(drawn).toEqual(o.wide ? [ledge, proxy, rig, site, gone] : [ledge, site, proxy, gone, rig]);
      t.unmount();
    }
  });

  it('says how each agent stands as the home does, a question at the end of a reply included, and counts them the same', () => {
    const asks = session('ida', { name: 'Ida', project: 'website', projectId: 'website', asks: { text: 'Je publie ?' } });
    open({ list: [...sessions, asks] });
    expect(agent('Ida')).toHaveAccessibleName('Ida, T’attend, Je publie ?');
    expect(agent('Ida')).toHaveTextContent('T’attend');
    expect(agent('Nova')).toHaveAccessibleName(/^Nova, Au travail/);
    expect(agent('Mia')).toHaveAccessibleName('Mia, Disponible');
    const counts = screen.getByTestId('atelier-counts');
    expect(counts).toHaveTextContent('1 au travail 3 t’attendent 3 disponibles');
    // The badge of « Agents » counts the same agents.
    expect(within(nav()).getByRole('link', { name: /^Agents/ }).querySelector('[data-badge]')).toHaveTextContent('3');
  });

  it('a link says how many messages and open tasks, and is read in words', () => {
    open();
    expect(link('Nova', 'Otto')).toHaveAccessibleName('Échange entre Nova et Otto : 3 messages aujourd’hui, 1 tâche ouverte');
    expect(link('Nova', 'Otto')).toHaveTextContent('31');
    expect(within(project('Ledge')).getByRole('list', { name: 'Échanges dans Ledge' })).toContainElement(link('Nova', 'Otto'));
  });

  it('a name that says a role takes two lines, its end with it', () => {
    open({ list: [session('cd', { name: 'Constructeur-Daemon', project: 'ledge', projectId: 'ledge' }), session('ca', { name: 'Constructeur-Atelier', project: 'ledge', projectId: 'ledge' })] });
    expect(agent('Constructeur-Daemon').querySelector('.map-name')).toHaveTextContent('Constructeur-Daemon');
    expect([...agent('Constructeur-Atelier').querySelectorAll('.map-name [data-line]')].map(x => x.textContent)).toEqual(['Constructeur-', 'Atelier']);
  });

  it('a count that gains a digit stays where it stands, and moves no other', () => {
    const t = open(), places = () => [link('Nova', 'Otto')].map(b => b.getAttribute('style')), before = places();
    act(() => t.deliver({ ...t.work.pairs, links: t.work.pairs.links.map(l => (l.b === 'otto' && l.a === 'nova' ? { ...l, n: 12 } : l)) }));
    expect(link('Nova', 'Otto')).toHaveTextContent('121');
    expect(places()).toEqual(before);
  });

  it('among twenty agents, a count that gains digits leaves every other where it is', () => {
    const id = (i: number) => `t${String(i).padStart(2, '0')}`, list = Array.from({ length: 20 }, (_, i) => session(id(i), { name: `T-${i}`, project: 'ledge', projectId: 'ledge' }));
    const t = open({ list }), links = Array.from({ length: 19 }, (_, i) => ({ a: id(0), b: id(i + 1), n: 3, at: '2026-10-20T08:00:00.000Z', open: 0 }));
    const places = () => [...document.querySelectorAll('.map-chip')].map(c => [c.getAttribute('data-pair'), c.getAttribute('style')]).filter(([pair]) => pair !== `${id(0)}|${id(3)}`);
    act(() => t.deliver({ ...t.work.pairs, links }));
    const before = places();
    expect(before).toHaveLength(18);
    act(() => t.deliver({ ...t.work.pairs, links: links.map((l, i) => (i === 2 ? { ...l, n: 12345, open: 12 } : l)) }));
    expect(places()).toEqual(before);
  });

  it('one more message changes the count where it stands', () => {
    const t = open(), place = () => link('Nova', 'Otto').getAttribute('style'), before = place();
    act(() => t.deliver({ ...t.work.pairs, links: t.work.pairs.links.map(l => (l.b === 'otto' && l.a === 'nova' ? { ...l, n: 4 } : l)) }));
    expect(link('Nova', 'Otto')).toHaveAccessibleName('Échange entre Nova et Otto : 4 messages aujourd’hui, 1 tâche ouverte');
    expect(link('Nova', 'Otto')).toHaveTextContent('41');
    expect(place()).toBe(before);
  });

  it('a link between two projects is no line: it is listed under them', () => {
    open();
    const across = screen.getByRole('list', { name: A.across });
    expect(within(across).getAllByRole('button').map(b => b.getAttribute('aria-label'))).toEqual([
      'Échange entre Kit et Nova : aucun message aujourd’hui, 1 tâche ouverte', 'Échange entre Luna et Otto : 2 messages aujourd’hui'
    ]);
    expect(across).toHaveTextContent('Kit et Nova');
  });

  it('with a PC that knows no links: the agents, no line, and nothing asked', () => {
    const t = open({ old: true });
    expect(agent('Nova')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Échange/ })).toBeNull();
    expect(t.of('pairs.watch')).toEqual([]);
  });

  it('a link of an agent the phone does not have is not drawn', () => {
    const t = open();
    act(() => t.deliver({ ...t.work.pairs, links: [{ a: 'nova', b: 'zoe', n: 9, at: '2026-10-20T08:00:00.000Z', open: 0 }] }));
    expect(screen.queryByRole('button', { name: /^Échange/ })).toBeNull();
  });

  it('an agent keeps its place when another comes', () => {
    const t = open();
    const place = (n: string) => agent(n).closest('li')!.getAttribute('style');
    const before = [place('Nova'), place('Otto')];
    act(() => t.deliver({ type: 'session.updated', session: session('zed', { name: 'Zed', project: 'ledge', projectId: 'ledge', state: 'waiting_input' }) }));
    expect(agent('Zed')).toBeInTheDocument();
    expect([place('Nova'), place('Otto')]).toEqual(before);
  });

  it('no agent at all: says so, and leads to « Nouvelle session »', () => {
    open({ list: [] });
    expect(screen.getByRole('heading', { name: 'Aucune session sur ce PC' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Nouvelle session' })).toHaveAttribute('href', '#/new');
  });

  it('offline: the last known state, still, under the banner', () => {
    const t = open();
    act(() => t.set('pc_offline'));
    expect(screen.getByText(copy.offline.retry)).toBeInTheDocument();
    expect(agent('Nova').querySelector('.avatar')).toHaveAttribute('data-frozen');
    expect(link('Nova', 'Otto')).toBeInTheDocument();
  });

  it('a long press on an agent opens its actions, « Écrire au groupe » among them, and not its chat', () => {
    vi.useFakeTimers();
    open();
    fireEvent.pointerDown(agent('Nova'), { button: 0, clientX: 10, clientY: 10 });
    act(() => { vi.advanceTimersByTime(LONG_PRESS_MS); });
    fireEvent.pointerUp(agent('Nova'));
    expect(fireEvent.click(agent('Nova'))).toBe(false);
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: /^Écrire au groupe/ })).toBeInTheDocument();
  });
});

describe('an agent opened from the map', () => {
  it('on a phone its chat takes the screen, and « Retour » gives the map back where it was', async () => {
    open();
    const board = () => document.querySelector<HTMLElement>('[data-tab-scroll]')!;
    board().scrollTop = 420;
    fireEvent.scroll(board());
    expect(agent('Nova')).toHaveAttribute('href', '#/thread/nova');
    fireEvent.click(agent('Nova'));
    await settle();
    expect(screen.queryByRole('navigation', { name: copy.nav.label })).toBeNull();
    const back = document.querySelector<HTMLAnchorElement>('a[data-back]')!;
    expect(back).toHaveAttribute('data-back', 'atelier');
    expect(back).toHaveAccessibleName(copy.nav.backTo.atelier!);
    fireEvent.click(back);
    await settle();
    expect(location.hash).toBe('#/atelier');
    expect(board().scrollTop).toBe(420);
  });

  it('on a tablet, « Plein écran » stays under Atelier, and the tab Agents finds the session it was left on, with its own way back', async () => {
    forgetTabs();
    open({ wide: true, hash: '#/thread/kit' });
    const tab = (name: string) => within(nav()).getByRole('link', { name: new RegExp(`^${name}`) });
    const lit = () => within(nav()).getAllByRole('link').filter(l => l.getAttribute('aria-current') === 'page').map(l => l.textContent?.replace(/\d+$/, ''));
    fireEvent.click(tab('Atelier'));
    await settle();
    fireEvent.click(tab('Agents'));
    await settle();
    expect(location.hash).toBe('#/thread/kit');
    expect(document.querySelector('a[data-back]')).toHaveAttribute('data-back', 'sessions');
    fireEvent.click(tab('Atelier'));
    await settle();
    fireEvent.click(agent('Otto'));
    await settle();
    fireEvent.click(screen.getByRole('link', { name: copy.atelier.fullScreen }));
    await settle();
    expect(location.hash).toBe('#/thread/otto');
    expect(lit()).toEqual(['Atelier']);
    expect(document.querySelector('a[data-back]')).toHaveAttribute('data-back', 'atelier');
    fireEvent.click(tab('Agents'));
    await settle();
    expect(location.hash).toBe('#/thread/kit');
  });

  it('a scroll of the map at a width it is not drawn for yet is not kept', async () => {
    open();
    const board = () => document.querySelector<HTMLElement>('[data-tab-scroll]')!;
    board().scrollTop = 420;
    fireEvent.scroll(board());
    // What opens beside the map narrows it, and the browser tells the scroll before the new width.
    Object.defineProperty(board(), 'clientWidth', { configurable: true, value: 300 });
    board().scrollTop = 99;
    fireEvent.scroll(board());
    fireEvent.click(agent('Nova'));
    await settle();
    fireEvent.click(document.querySelector('a[data-back]')!);
    await settle();
    expect(board().scrollTop).toBe(420);
  });

  it('on a tablet, a map never scrolled is back at its top once the chat beside it closes', async () => {
    let room = 736, resized = () => {};
    vi.stubGlobal('ResizeObserver', class { constructor(f: () => void) { resized = f; } observe() {} disconnect() {} });
    const wide = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => room);
    try {
      open({ wide: true });
      const board = () => document.querySelector<HTMLElement>('.map-board')!;
      fireEvent.click(agent('Otto'));
      await settle();
      room = 368;
      act(() => resized());
      // Brought there to keep the agent in sight on the narrower map.
      board().scrollTop = 364;
      fireEvent.scroll(board());
      fireEvent.click(screen.getByRole('button', { name: copy.atelier.closePanel }));
      await settle();
      room = 736;
      act(() => resized());
      expect(board().scrollTop).toBe(0);
    } finally { wide.mockRestore(); vi.unstubAllGlobals(); }
  });

  it('on a phone, one of its requests opens as from Agents', () => {
    open({ hash: '#/atelier/otto/request/p1' });
    expect(location.hash).toBe('#/request/otto/p1');
  });

  it('on a tablet its chat opens beside the map, with « Plein écran » and ×', async () => {
    open({ wide: true });
    fireEvent.click(agent('Otto'));
    await settle();
    expect(agent('Otto')).toHaveAttribute('aria-current', 'true');
    const panel = screen.getByRole('complementary', { name: copy.atelier.session('Otto') });
    expect(within(panel).getByRole('heading', { name: 'Otto' })).toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: copy.atelier.fullScreen })).toHaveAttribute('href', '#/thread/otto');
    expect(panel.querySelector('a[data-back]')).toBeNull();
    fireEvent.click(within(panel).getByRole('button', { name: copy.atelier.closePanel }));
    await settle();
    expect(location.hash).toBe('#/atelier');
    expect(screen.queryByRole('complementary')).toBeNull();
  });

  it('on a tablet an OMP seat has its terminal instead of a thread', () => {
    open({ wide: true, hash: '#/atelier/mia' });
    const omp = screen.getByRole('complementary', { name: copy.atelier.session('Mia') });
    expect(within(omp).getByRole('link', { name: copy.atelier.ompTerminal })).toHaveAttribute('href', '#/terminal/mia');
  });

  it('on a tablet the thread’s request opens in the panel; « Retour au fil » and a decision applied give the thread back', async () => {
    const t = open({ wide: true, hash: '#/atelier/otto' });
    const panel = () => screen.getByRole('complementary', { name: copy.atelier.session('Otto') });
    fireEvent.click(within(panel()).getByRole('link', { name: copy.thread.examine }));
    await settle();
    expect(location.hash).toBe('#/atelier/otto/request/p1');
    fireEvent.click(within(panel()).getByRole('button', { name: copy.nav.backTo.thread! }));
    await settle();
    expect(location.hash).toBe('#/atelier/otto');
    fireEvent.click(within(panel()).getByRole('link', { name: copy.thread.examine }));
    await settle();
    fireEvent.click(within(panel()).getByRole('button', { name: copy.decide.allow }));
    const decide = t.of('session.decide').at(-1)!;
    expect(decide).toMatchObject({ id: 'otto', decision: 'accept' });
    // Sent, not applied yet: the request stays.
    expect(location.hash).toBe('#/atelier/otto/request/p1');
    act(() => {
      t.deliver({ type: 'operation.result', op: decide.op, status: 'applied' });
      t.deliver({ type: 'session.updated', session: { ...sessions[0]!, pending: undefined, state: 'working' } });
    });
    await settle();
    expect(location.hash).toBe('#/atelier/otto');
  });

  it('on a tablet, offline, a request gone is not said handled: the panel stays on it', () => {
    globalThis.history.replaceState(null, '', '/#/atelier/luna/request/zz');
    wide(true);
    const t = setup();
    t.deliver(atelier(sessions));
    t.set('pc_offline');
    render(<App link={t.link} store={t.store} storage={t.storage} fetchImpl={meStub() as unknown as typeof fetch} />);
    expect(location.hash).toBe('#/atelier/luna/request/zz');
    expect(screen.getByRole('button', { name: copy.nav.backTo.thread! })).toBeInTheDocument();
  });
});

describe('two agents’ exchange', () => {
  const tab = (name: RegExp) => screen.getByRole('radio', { name });
  for (const wide of [false, true]) {
    describe(wide ? 'on a tablet' : 'on a phone', () => {
      const box = () => screen.getByRole(wide ? 'complementary' : 'dialog', { name: wide ? 'Échange entre Nova et Otto' : 'Nova et Otto' });
      it('opens on its messages, the last one first, each with who wrote it', () => {
        const t = open({ wide });
        fireEvent.click(link('Nova', 'Otto'));
        expect(within(box()).getByRole('status')).toHaveTextContent(A.pair.loading);
        t.answer();
        expect(tab(/^Messages 3$/)).toBeChecked();
        const said = within(box()).getAllByRole('article');
        expect(said.map(m => m.querySelector('b')?.textContent)).toEqual(['Otto', 'Nova', 'Otto']);
        expect(said[0]).toHaveTextContent('Le total passe sous le pli');
        expect(said[1]).toHaveTextContent('Panier à relire');
        fireEvent.click(within(box()).getByRole('button', { name: A.pair.close }));
        expect(screen.queryByRole('radio')).toBeNull();
      });

      it('its tasks: under way, then waiting, then ended; one opens whole, and leads to either chat', async () => {
        const t = open({ wide });
        fireEvent.click(link('Nova', 'Otto'));
        t.answer();
        fireEvent.click(tab(/^Tâches 2$/));
        expect(within(box()).getAllByRole('heading', { level: 3 }).map(h => h.textContent)).toEqual(['En cours1', 'Terminées1']);
        fireEvent.click(within(box()).getByRole('button', { name: /Vérifier les couleurs/ }));
        const task = screen.getByRole('dialog', { name: 'Vérifier les couleurs' });
        expect(task).toHaveTextContent('d’Otto à Nova');
        expect(task).toHaveTextContent('Contraste suffisant partout.');
        expect(within(task).getAllByRole('listitem').map(l => l.textContent)).toEqual([expect.stringContaining('confiée'), expect.stringContaining('prise'), expect.stringContaining('terminée')]);
        fireEvent.click(within(task).getByRole('button', { name: A.task.close }));
        // Back on the tasks, not on the messages.
        expect(tab(/^Tâches 2$/)).toBeChecked();
        fireEvent.click(within(box()).getByRole('button', { name: /Vérifier les couleurs/ }));
        fireEvent.click(screen.getByRole('link', { name: 'Chat de Nova' }));
        await settle();
        expect(location.hash).toBe(wide ? '#/atelier/nova' : '#/thread/nova');
        expect(screen.queryByRole('radio')).toBeNull();
      });
    });
  }

  it('without any message, says so in Desktop’s words; a link of tasks alone opens on them', () => {
    const t = open();
    fireEvent.click(link('Luna', 'Otto'));
    t.answer();
    expect(screen.getByText('Aucun message entre Luna et Otto pour l’instant.')).toBeInTheDocument();
    fireEvent.click(tab(/^Tâches/));
    expect(screen.getByText(A.pair.noTask)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: A.pair.close }));
    fireEvent.click(link('Kit', 'Nova'));
    t.answer();
    expect(tab(/^Tâches 1$/)).toBeChecked();
    expect(screen.getByRole('button', { name: /Préparer un jeu de commandes/ })).toBeInTheDocument();
  });

  it('past four ended tasks, three are shown, then all', () => {
    const t = open(), d = t.work.details['nova|otto']!;
    d.tasks = Array.from({ length: 6 }, (_, i) => ({ ...d.tasks[1]!, id: `e${i}`, title: `Finie ${i}` }));
    fireEvent.click(link('Nova', 'Otto'));
    t.answer();
    fireEvent.click(tab(/^Tâches 6$/));
    expect(screen.getAllByRole('button', { name: /^Finie/ })).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'Voir les 6 terminées' }));
    expect(screen.getAllByRole('button', { name: /^Finie/ })).toHaveLength(6);
  });

  it('a long message is folded, and read whole on a tap', () => {
    const t = open();
    t.work.details['nova|otto']!.messages[0]!.text = 'Une longue explication. '.repeat(40);
    fireEvent.click(link('Nova', 'Otto'));
    t.answer();
    const more = screen.getByRole('button', { name: /^Tout lire le message d’Otto/ });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(more);
    expect(screen.getByRole('button', { name: /^Réduire le message d’Otto/ })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.queryAllByRole('button', { name: /^Tout lire/ })).toEqual([]);
  });

  it('a PC that does not answer in time is said, with « Réessayer »', () => {
    vi.useFakeTimers();
    const t = open();
    fireEvent.click(link('Nova', 'Otto'));
    act(() => { vi.advanceTimersByTime(READ_MS); });
    expect(screen.getByText(A.pair.failed)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: A.pair.retry }));
    expect(t.of('pair.show')).toHaveLength(2);
    t.answer();
    expect(screen.getAllByRole('article')).toHaveLength(3);
  });

  it('offline: what was read stays, said to be the last state; never read, it says it will come', () => {
    const t = open();
    fireEvent.click(link('Nova', 'Otto'));
    t.answer();
    act(() => t.set('pc_offline'));
    expect(screen.getAllByRole('article')).toHaveLength(3);
    expect(screen.getByText(A.pair.stale)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: A.pair.close }));
    fireEvent.click(link('Luna', 'Otto'));
    expect(screen.getByText(A.pair.offline)).toBeInTheDocument();
  });

  it('an agent relieved while the exchange is open gives way to its heir: its name, its messages, its chat, never an id', async () => {
    const t = open({ wide: true });
    fireEvent.click(link('Nova', 'Otto'));
    t.answer();
    // The PC answers for the heir from then on, under the new link as under the old one.
    const heir = (x: string) => (x === 'otto' ? 'a-rex-id' : x), d = t.work.details['nova|otto']!;
    t.work.details['a-rex-id|nova'] = { messages: d.messages.map(m => ({ ...m, from: heir(m.from), to: heir(m.to) })), tasks: d.tasks.map(k => ({ ...k, giver: heir(k.giver), owner: heir(k.owner) })) };
    t.work.details['nova|otto'] = t.work.details['a-rex-id|nova']!;
    t.work.pairs.links = t.work.pairs.links.map(l => (l.b === 'otto' && l.a === 'nova' ? { ...l, a: 'a-rex-id', b: 'nova' } : l));
    act(() => {
      t.deliver({ type: 'session.updated', session: session('a-rex-id', { name: 'Rex', projectId: 'ledge', project: 'ledge', relieves: { id: 'otto', name: 'Otto', at: '2026-10-20T08:00:00.000Z' } }) });
      t.deliver({ type: 'session.removed', id: 'otto' });
      t.deliver(t.work.pairs);
    });
    // What was read stays while the heir's is asked.
    expect(screen.getAllByRole('article')).toHaveLength(3);
    t.answer();
    const box = screen.getByRole('complementary', { name: 'Échange entre Nova et Rex' });
    expect(within(box).getAllByRole('article').map(m => m.querySelector('b')?.textContent)).toEqual(['Rex', 'Nova', 'Rex']);
    expect(box.textContent).not.toContain('a-rex-id');
    fireEvent.click(tab(/^Tâches/));
    fireEvent.click(within(box).getByRole('button', { name: /Vérifier les couleurs/ }));
    expect(within(screen.getByRole('dialog')).getAllByRole('link').map(a => a.getAttribute('href'))).toContain('#/atelier/a-rex-id');
  });

  it('a message of an agent the phone does not know is named by its side of the exchange, never by an id', () => {
    const t = open();
    for (const m of t.work.details['nova|otto']!.messages) { if (m.from === 'otto') m.from = 'x-9f3'; if (m.to === 'otto') m.to = 'x-9f3'; }
    fireEvent.click(link('Nova', 'Otto'));
    t.answer();
    expect(screen.getAllByRole('article').map(m => m.querySelector('b')?.textContent)).toEqual(['Otto', 'Nova', 'Otto']);
  });

  it('on a phone, a task read over the exchange goes on with it: once done on the PC, it says so', () => {
    const t = open();
    fireEvent.click(link('Nova', 'Otto'));
    t.answer();
    fireEvent.click(tab(/^Tâches 2$/));
    fireEvent.click(screen.getByRole('button', { name: /Relire le panier/ }));
    expect(screen.getByRole('dialog', { name: 'Relire le panier' })).toHaveTextContent('En cours');
    Object.assign(t.work.details['nova|otto']!.tasks.find(k => k.title === 'Relire le panier')!, { state: 'done', result: 'Rien à redire.' });
    act(() => t.deliver({ ...t.work.pairs, links: t.work.pairs.links.map(l => (l.a === 'nova' ? { ...l, open: 0 } : l)) }));
    t.answer();
    expect(screen.getByRole('dialog', { name: 'Relire le panier' })).toHaveTextContent('Rien à redire.');
    expect(screen.getByRole('dialog', { name: 'Relire le panier' })).not.toHaveTextContent('En cours');
  });

  it('once closed, it is read no more', () => {
    vi.useFakeTimers();
    const t = open();
    fireEvent.click(link('Nova', 'Otto'));
    t.answer();
    fireEvent.click(screen.getByRole('button', { name: A.pair.close }));
    act(() => { vi.advanceTimersByTime(120_000); });
    expect(t.of('pair.show')).toHaveLength(1);
  });

  it('a PC back to a version that knows no links: the exchange closes, and the map has no line', () => {
    const t = open();
    fireEvent.click(link('Nova', 'Otto'));
    act(() => t.deliver(atelier(sessions)));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Échange/ })).toBeNull();
    expect(agent('Nova')).toBeInTheDocument();
  });
});
