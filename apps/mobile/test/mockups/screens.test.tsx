// The mockups on the screen: an agent's list, the reader with all that can stop it, the answer that goes back to the chat, and a
// mission's and a question's mockups.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { HumanAsk, PhoneMockup, PhoneServerMessage, PhoneSession } from '@ledge/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { copy } from '../../src/copy';
import { MockupsProvider, useMockups, useSessionMockups } from '../../src/mockups/context';
import { MockupOverlays } from '../../src/mockups/Overlays';
import { AskMockups, MissionMockups, MockupsButton, mockupsOfQuestion, QuestionMockups, SessionMockupCards } from '../../src/mockups/Tiles';
import { openFromWorker } from '../../src/router';
import { loadDraft } from '../../src/state/drafts';
import type { MissionsStore } from '../../src/state/missions';
import { useMobile, type MobileStore } from '../../src/state/store';
import { pending, session } from '../model/fixtures';
import { setup } from '../screens/setup';
import { snapshot } from '../state/helpers';
import { mock, mockupPc } from './pc';

const C = copy.mockups;
beforeEach(() => {
  Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() });
  history.replaceState(null, '', '/#/thread/a');
});
afterEach(() => { cleanup(); });

function Chat({ store }: { store: MobileStore }) {
  const s = useMobile(store).sessions.get('a'), items = useSessionMockups(s);
  return s ? <><MockupsButton session={s} items={items} />{items.length > 0 && <SessionMockupCards session={s} items={items} />}</> : null;
}
const state = (s: PhoneSession, old = false): PhoneServerMessage => {
  const m = snapshot([s]);
  return m.type === 'snapshot' ? { ...m, daemon: { ...m.daemon, ...(old ? {} : { mockups: true as const }) } } : m;
};
function world(lists: Record<string, PhoneMockup[]>, { over = {}, old = false, body }: { over?: Partial<PhoneSession>; old?: boolean; body?: React.ReactNode } = {}) {
  const t = setup(), pc = mockupPc(t, lists);
  render(<MockupsProvider link={t.link} store={t.store}>{body ?? <Chat store={t.store} />}<MockupOverlays storage={t.storage} /></MockupsProvider>);
  const say = (o: Partial<PhoneSession> = over) => act(() => t.deliver(state(session('a', { name: 'Ada', project: 'boutique', ...o }), old)));
  say();
  return { ...t, pc, say };
}
const two = () => [mock('basket.html', { title: 'Panier' }), mock('home.html', { title: 'Accueil' })];
const tile = (name: RegExp) => screen.findByRole('button', { name });
const reader = (name: string) => screen.findByRole('dialog', { name });
const click = (el: HTMLElement) => act(async () => { fireEvent.click(el); });

describe('in the chat', () => {
  it('the button counts what the agent wrote, and its cards show them', async () => {
    world({ a: [...two(), mock('old.html', { title: 'Ancienne', source: 'project' })] });
    expect(await screen.findByRole('button', { name: 'Maquettes, 2' })).toHaveTextContent('2');
    expect(within(screen.getByRole('group', { name: 'Maquettes' })).getAllByRole('button').map(b => b.textContent)).toEqual(['Panier', 'Accueil']);
  });

  it('an older PC is never asked, and offers nothing', async () => {
    const { pc } = world({ a: two() }, { old: true });
    await act(async () => { await Promise.resolve(); });
    expect(pc.asked).toEqual([]);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('asks again when the agent ends its turn: what it just wrote shows', async () => {
    const { pc, say } = world({ a: [] }, { over: { state: 'working' } });
    await waitFor(() => expect(pc.listed()).toBe(1));
    pc.lists.a = two();
    say({ state: 'working', lastActivityAt: '2026-10-14T10:01:00.000Z' });
    expect(pc.listed()).toBe(1);
    say({ state: 'idle' });
    expect(await screen.findByRole('button', { name: 'Maquettes, 2' })).toBeInTheDocument();
  });
});

describe('the list', () => {
  const open = async (lists: Record<string, PhoneMockup[]>, more = 0) => {
    const w = world(lists);
    w.pc.more = more;
    await click(await screen.findByRole('button', { name: /^Maquettes, / }));
    return { ...w, list: await reader('Maquettes de Ada') };
  };

  it('holds the session’s, then the project’s, says who or when, and names what is gone without opening it', async () => {
    const { list } = await open({ a: [...two(), mock('lost.html', { title: 'Perdue', missing: true }), mock('old.html', { title: 'Ancienne', source: 'project', at: '2026-12-03T10:00:00.000Z' })] });
    expect(list).toHaveTextContent('boutique');
    expect(within(list).getByRole('region', { name: C.own })).toHaveTextContent('De cette session3');
    expect(within(within(list).getByRole('region', { name: C.project })).getByRole('button')).toHaveTextContent('Ancienne' + 'du 3 décembre');
    expect(within(list).getByRole('button', { name: /^Panier/ })).toHaveTextContent('par Ada');
    expect(within(list).getByRole('button', { name: /^Perdue/ })).toBeDisabled();
    expect(within(list).getByRole('button', { name: /^Perdue/ })).toHaveTextContent(C.missing);
    expect(list).toHaveTextContent(C.limits);
  });

  it('brings the ones left out', async () => {
    const { pc } = await open({ a: two() }, 4);
    await click(screen.getByRole('button', { name: 'Voir les 4 autres' }));
    expect(pc.asked.at(-1)).toMatchObject({ type: 'mockups.list', all: true });
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Voir les/ })).toBeNull());
  });

  it('opens one over it, and back leads to it, then to the chat', async () => {
    const { list } = await open({ a: two() });
    await click(within(list).getByRole('button', { name: /^Accueil/ }));
    const r = await reader('Accueil');
    expect(r).toHaveTextContent('2 sur 2, par Ada');
    expect(list).toHaveAttribute('inert');
    // Tab is the reader's alone: the list under it does not hold it back.
    within(r).getByRole('button', { name: C.previous }).focus();
    expect(fireEvent.keyDown(document, { key: 'Tab' })).toBe(true);
    expect(within(r).getByRole('button', { name: C.previous })).toHaveFocus();
    act(() => history.back());
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Accueil' })).toBeNull());
    expect(list).not.toHaveAttribute('inert');
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(location.hash).toBe('#/thread/a');
  });
});

describe('the reader', () => {
  it('opens a page at a phone’s width, then a computer’s, without loading it again', async () => {
    const { pc } = world({ a: two() });
    await click(await tile(/^Panier/));
    const frame = await screen.findByTitle('Panier');
    expect(frame).not.toHaveAttribute('sandbox');
    await click(screen.getByRole('radio', { name: C.computer }));
    expect(screen.getByTitle('Panier')).toBe(frame);
    expect(frame.style.width).toBe('1180px');
    expect(pc.opened('page')).toEqual(['basket.html']);
  });

  it('turns from one to the next, skipping what is gone', async () => {
    const { pc } = world({ a: [two()[0]!, mock('lost.html', { title: 'Perdue', missing: true }), mock('shot.png', { title: 'Capture' })] });
    await click(await tile(/^Panier/));
    await click(screen.getByRole('button', { name: C.next }));
    expect(await screen.findByRole('img', { name: 'Capture' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: C.enlarge })).toBeInTheDocument();
    await click(screen.getByRole('button', { name: C.next }));
    await reader('Panier');
    expect(pc.opened('page')).toEqual(['basket.html', 'shot.png', 'basket.html']);
  });

  it('says how far it is, and closing it while it comes stops it', async () => {
    const { pc } = world({ a: two() });
    pc.hold = true;
    await click(await tile(/^Panier/));
    expect(await screen.findByRole('progressbar')).toHaveAttribute('max');
    await click(screen.getByRole('button', { name: C.close }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(pc.asked.at(-1)!.type).toBe('mockup.close');
  });

  it.each([['too_large', C.failed.tooLarge.title, false], ['gone', C.failed.gone.title, true], ['read_failed', C.failed.other.title, true], ['busy', C.failed.other.title, true]] as const)('says why it did not open: %s', async (why, title, again) => {
    const { pc } = world({ a: two() });
    pc.refused = { 'basket.html': why };
    await click(await tile(/^Panier/));
    expect(await screen.findByRole('alert')).toHaveTextContent(title);
    const retry = screen.queryByRole('button', { name: C.retry });
    expect(!!retry).toBe(again);
    if (!retry) return;
    pc.refused = {};
    await click(retry);
    expect(await screen.findByTitle('Panier')).toBeInTheDocument();
  });

  it('cut by the link, it opens by itself when the PC is back, under its new key', async () => {
    const w = world({ a: two() });
    w.pc.hold = true;
    await click(await tile(/^Panier/));
    await waitFor(() => expect(w.pc.held).toHaveLength(1));
    act(() => w.set('pc_offline'));
    expect(await screen.findByRole('alert')).toHaveTextContent(C.failed.offline.title);
    expect(screen.getByRole('textbox')).toBeDisabled();
    w.pc.hold = false; w.pc.rekey();
    act(() => w.set('ready'));
    w.say();
    expect(await screen.findByTitle('Panier')).toBeInTheDocument();
    expect(w.pc.opened('page')).toEqual(['basket.html', 'basket.html']);
  });
});

it('a page already open stays as it is while the link falls and the PC comes back with other keys', async () => {
  const w = world({ a: two() });
  await click(await tile(/^Panier/));
  const frame = await screen.findByTitle('Panier');
  act(() => w.set('pc_offline'));
  expect(screen.getByTitle('Panier')).toBe(frame);
  w.pc.rekey();
  act(() => w.set('ready'));
  w.say();
  await waitFor(() => expect(w.pc.listed()).toBe(2));
  expect(screen.getByTitle('Panier')).toBe(frame);
  expect(w.pc.opened('page')).toEqual(['basket.html']);
  await click(screen.getByRole('button', { name: C.next }));
  await reader('Accueil');
  await waitFor(() => expect(w.pc.opened('page')).toEqual(['basket.html', 'home.html']));
});

describe('the answer', () => {
  const field = (w: ReturnType<typeof world>, name: string, text: string) => { const el = screen.getByRole('textbox', { name }); fireEvent.change(el, { target: { value: text } }); return w; };

  it('goes to the agent, closes the reader and leaves the screen the chat is in', async () => {
    history.replaceState(null, '', '/#/atelier/a');
    const w = world({ a: two() }, { over: { asks: { text: 'Laquelle ?' } } });
    await click(await tile(/^Panier/));
    field(w, 'Répondre à Ada', 'La première');
    await click(screen.getByRole('button', { name: C.send }));
    expect(w.of('session.reply')).toMatchObject([{ id: 'a', text: 'La première' }]);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await new Promise(r => setTimeout(r, 30));
    expect(location.hash).toBe('#/atelier/a');
  });

  it('that cannot leave stays in the field, and the reader open', async () => {
    const w = world({ a: two() });
    await click(await tile(/^Panier/));
    field(w, 'Écrire à Ada', 'La première');
    vi.spyOn(w.store, 'reply').mockReturnValue(null);
    await click(screen.getByRole('button', { name: C.send }));
    expect(screen.getByRole('alert')).toHaveTextContent(C.notSent);
    expect(screen.getByRole('textbox')).toHaveValue('La première');
  });

  it('to a request is given in the chat, which has its choices', async () => {
    const w = world({ a: two() }, { over: { state: 'waiting_input', pending: pending({ kind: 'question', text: 'Laquelle ?' }) } });
    await click(await tile(/^Panier/));
    expect(screen.queryByRole('textbox')).toBeNull();
    await click(screen.getByRole('button', { name: C.answerInChat }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(w.of('session.reply')).toEqual([]);
  });

  it('keeps above the keyboard of a phone, which covers the page without resizing it', async () => {
    const v = Object.assign(new EventTarget(), { height: 844, offsetTop: 0, scale: 1 });
    vi.stubGlobal('visualViewport', v);
    const page = vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(844);
    try {
      world({ a: two() });
      await click(await tile(/^Panier/));
      const r = await reader('Panier');
      const room = () => [r.style.top, r.style.height, r.style.bottom];
      const move = (height: number, offsetTop: number) => act(() => { Object.assign(v, { height, offsetTop }); v.dispatchEvent(new Event('resize')); });
      expect(room()).toEqual(['', '', '']);
      move(508, 40);
      expect(room()).toEqual(['40px', '508px', 'auto']);
      move(844, 0);
      expect(room()).toEqual(['', '', '']);
    } finally { vi.unstubAllGlobals(); page.mockRestore(); }
  });

  it('has no field for an ended session', async () => {
    world({ a: two() }, { over: { state: 'exited' } });
    await click(await tile(/^Panier/));
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByRole('button', { name: C.toChat })).toBeInTheDocument();
  });
});

describe('a mission', () => {
  const given = (name: string, by: string, ref: string, over: Partial<PhoneMockup> = {}) => mock(name, { source: 'evidence', by, ref, ...over });

  it('shows its mockups with every seat that gives them; the reader leads back to it', async () => {
    world({ card: [given('basket.html', 'design@shop', 'r1', { title: 'Panier', givers: [{ by: 'design@shop', ref: 'r1' }, { by: 'lead@shop', ref: 'r2' }] })] }, { body: <MissionMockups card="card" empty="rien" /> });
    await click(await tile(/^Panier par design, lead$/));
    await reader('Panier');
    expect(screen.queryByRole('textbox')).toBeNull();
    await click(screen.getByRole('button', { name: C.toMission }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('says it has none, or that the list did not come', async () => {
    world({ card: [] }, { body: <><MissionMockups card="card" empty="rien" /><MissionMockups card="other" /></> });
    expect(await screen.findByText('rien')).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent(C.listFailed);
  });

  it('a question shows the one its own seat gives, also when another seat gave that file first', () => {
    const shared = given('basket.html', 'design@shop', 'r1', { givers: [{ by: 'design@shop', ref: 'r1' }, { by: 'lead@shop', ref: 'r2' }] });
    const other = given('basket.html', 'front@shop', 'r1');
    expect(mockupsOfQuestion([shared, other], { evidenceKey: 'r1', seat: 'design@shop' })).toEqual([shared]);
    expect(mockupsOfQuestion([shared, other], { evidenceKey: 'r1', seat: 'front@shop' })).toEqual([other]);
    expect(mockupsOfQuestion([shared, other], { evidenceKey: 'r2', seat: 'lead@shop' })).toEqual([shared]);
    expect(mockupsOfQuestion([shared, other], { evidenceKey: 'r1', seat: 'lead@shop' })).toEqual([]);
    expect(mockupsOfQuestion([mock('x.html')], { seat: 'lead@shop' })).toEqual([]);
  });

  it('a question that names none asks for nothing', async () => {
    const { pc } = world({ card: two() }, { body: <QuestionMockups card="card" seat="lead@shop" /> });
    await act(async () => { await Promise.resolve(); });
    expect(pc.asked).toEqual([]);
  });
});

it('a notification that leads elsewhere closes everything', async () => {
  world({ a: two() });
  await click(await tile(/^Panier/));
  await reader('Panier');
  act(() => { location.hash = '#/rigs'; });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(location.hash).toBe('#/rigs');
});

it('a notification for the chat below closes everything too', async () => {
  world({ a: two() });
  await click(await screen.findByRole('button', { name: /^Maquettes, / }));
  await click(within(await reader('Maquettes de Ada')).getByRole('button', { name: /^Panier/ }));
  await reader('Panier');
  act(() => openFromWorker({ type: 'ledge.open', url: '/#/thread/a' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(location.hash).toBe('#/thread/a');
});

it.each(['unpaired', 'pairing', 'signed_out'] as const)('another PC shows nothing of the one before: %s', async next => {
  const w = world({ a: two() });
  await click(await screen.findByRole('button', { name: /^Maquettes, / }));
  await click(within(await reader('Maquettes de Ada')).getByRole('button', { name: /^Panier/ }));
  await reader('Panier');
  act(() => w.set(next));
  expect(screen.queryByRole('dialog')).toBeNull();
  w.pc.lists.a = [mock('other.html', { title: 'Autre PC' })];
  w.pc.hold = true;
  act(() => w.set('ready'));
  w.say();
  expect(document.body).not.toHaveTextContent('Panier');
  expect(await screen.findByRole('button', { name: 'Maquettes, 1' })).toBeInTheDocument();
  expect(screen.queryByRole('dialog')).toBeNull();
});

describe('a question shown alone', () => {
  it('its reader leads back to the request, not to a mission', async () => {
    location.hash = '#/ask/q';
    try {
      world({ card: [mock('basket.html', { title: 'Panier', source: 'evidence', by: 'design@shop', ref: 'r1' })] }, { body: <MissionMockups card="card" empty="rien" /> });
      await click(await tile(/^Panier/));
      await reader('Panier');
      expect(screen.queryByRole('button', { name: C.toMission })).toBeNull();
      await click(screen.getByRole('button', { name: C.toAsk }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    } finally { location.hash = ''; }
  });

  const ask: HumanAsk = { id: 'q', kind: 'decision', alert: false, priority: 'routine', from: { seat: 'design@shop', rig: 'shop', role: null }, summary: 'Laquelle ?', body: '', bodyTruncated: false, detail: null, evidenceRef: 'basket.html', evidenceKey: 'r1', createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', questions: [] };
  const missions = (asks: string[]) => {
    const state = { board: { cards: [{ id: 'card', asks }] } } as unknown as ReturnType<MissionsStore['getState']>, follow = vi.fn();
    return { store: { getState: () => state, subscribe: () => () => undefined, follow } as unknown as MissionsStore, follow };
  };
  const show = (m: MissionsStore) => {
    const t = setup(), pc = mockupPc(t, { card: [mock('basket.html', { title: 'Panier', source: 'evidence', by: 'design@shop', ref: 'r1' })] });
    render(<MockupsProvider link={t.link} store={t.store} missions={m}><AskMockups ask={ask} /></MockupsProvider>);
    act(() => t.deliver(state(session('a'))));
    return pc;
  };
  it('shows its mockup once its mission is known, and asks for the board itself', async () => {
    const m = missions(['other', 'q']);
    show(m.store);
    expect(await tile(/^Panier/)).toBeInTheDocument();
    expect(m.follow).toHaveBeenCalled();
  });
  it('shows none, and asks for none, while no mission has it', async () => {
    const pc = show(missions(['other']).store);
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByRole('button')).toBeNull();
    expect(pc.asked).toEqual([]);
  });
});

it('with two agents, the answer goes to the one whose mockup is open', async () => {
  const t = setup();
  mockupPc(t, { a: [mock('a.html', { title: 'Une' })], b: [mock('b.html', { title: 'Deux' })] });
  const Both = () => <>{[...useMobile(t.store).sessions.values()].map(s => <Cards key={s.id} s={s} />)}</>;
  const Cards = ({ s }: { s: PhoneSession }) => <SessionMockupCards session={s} items={useSessionMockups(s)} />;
  render(<MockupsProvider link={t.link} store={t.store}><Both /><MockupOverlays storage={t.storage} /></MockupsProvider>);
  const m = snapshot([session('a', { name: 'Ada' }), session('b', { name: 'Bix' })]);
  act(() => t.deliver(m.type === 'snapshot' ? { ...m, daemon: { ...m.daemon, mockups: true } } : m));
  await click(await tile(/^Deux/));
  fireEvent.change(screen.getByRole('textbox', { name: 'Écrire à Bix' }), { target: { value: 'Celle-ci' } });
  await click(screen.getByRole('button', { name: C.send }));
  expect(t.of('session.reply')).toMatchObject([{ id: 'b', text: 'Celle-ci' }]);
  expect(loadDraft('a', t.storage)).toBe('');
});

it('two quick taps on × close one layer', async () => {
  world({ a: two() });
  await click(await screen.findByRole('button', { name: /^Maquettes, / }));
  await click(within(await reader('Maquettes de Ada')).getByRole('button', { name: /^Panier/ }));
  const close = within(await reader('Panier')).getByRole('button', { name: C.close });
  const go = vi.spyOn(history, 'go');
  fireEvent.click(close); fireEvent.click(close);
  expect(go.mock.calls).toEqual([[-1]]);
  go.mockRestore();
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Panier' })).toBeNull());
  await new Promise(r => setTimeout(r, 50));
  expect(screen.getByRole('dialog', { name: 'Maquettes de Ada' })).toBeInTheDocument();
});

it('without the provider, nothing is offered', () => {
  const Probe = () => <>{String(useMockups())}</>;
  render(<><Probe /><MockupsButton session={session('a')} items={two()} /></>);
  expect(screen.getByText('null')).toBeInTheDocument();
});
