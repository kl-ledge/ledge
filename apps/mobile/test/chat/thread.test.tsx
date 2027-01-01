import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { PhoneServerMessage, PhoneSession, ThreadItem } from '@ledge/protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Thread } from '../../src/screens/Thread';
import { pending, session } from '../model/fixtures';
import { snapshot } from '../state/helpers';
import { setup } from '../screens/setup';

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const reply = (id: string, text: string, min = 1): ThreadItem => ({ kind: 'reply', id, at: ago(min), turn: 1, text });
const prompt = (id: string, text: string, min = 2): ThreadItem => ({ kind: 'prompt', id, at: ago(min), turn: 1, text });
const tool = (id: string, name: string, label: string, status: 'success' | 'running' | 'failed' = 'success'): ThreadItem => ({ kind: 'tool', id, at: ago(1), turn: 1, tool: name, label, status, files: [] });

function thread(extra: Partial<PhoneSession> = {}, items: ThreadItem[] | null = [], daemon: Record<string, true> = {}) {
  const t = setup();
  const m = snapshot([session('a', { name: 'Kai', lastActivityAt: ago(6), ...extra })]) as Extract<PhoneServerMessage, { type: 'snapshot' }>;
  t.deliver({ ...m, daemon: { ...m.daemon!, ...daemon } });
  const view = render(<Thread store={t.store} sessionId="a" storage={t.storage} />);
  /** The whole thread, or any message as it comes. */
  const deliver = (list: ThreadItem[] | PhoneServerMessage) => act(() => t.deliver(!Array.isArray(list) ? list : { type: 'session.thread', id: 'a', items: list, cut: [], more: false }));
  if (items) deliver(items);
  return { ...t, view, deliver, now: (e: Partial<PhoneSession>) => act(() => t.deliver({ type: 'session.updated', session: session('a', { name: 'Kai', lastActivityAt: ago(0), ...e }) })) };
}
const head = () => within(screen.getByRole('banner'));
const ask = pending({ key: 'q1', kind: 'question', text: 'Avant ou après les frais de port ?', options: ['Avant', 'Après'], optionDetails: ['La remise porte sur le panier.', 'La remise porte sur le total.'] });

describe('the head', () => {
  it.each([
    ['waits', { state: 'waiting_input', pending: ask } as const, 'T’attend', 'depuis 6 min'], ['works', { state: 'working' } as const, 'Au travail', 'depuis 6 min'],
    ['is free', {}, 'Disponible', 'depuis 6 min'], ['asked in words', { asks: { text: 'Je publie ?' } }, 'T’attend', 'depuis 6 min'], ['is in error', { state: 'error' } as const, 'Erreur', 'depuis 6 min']
  ])('says how the agent stands in one line under its name: %s', (_n, extra, word, since) => {
    thread(extra);
    expect(head().getByText(word).parentElement).toHaveTextContent(`${word} ${since}`);
    expect(head().getByText('Kai')).toBeInTheDocument();
  });

  it('a minute ago is « à l’instant »; an ended session says when', () => {
    const t = thread({ lastActivityAt: ago(0) });
    expect(head().getByText('Disponible').parentElement).toHaveTextContent('Disponible à l’instant');
    t.now({ state: 'exited', exitedAt: new Date().toISOString() });
    expect(head().getByText(/^Terminée à \d\d:\d\d$/)).toBeInTheDocument();
  });

  it('the terminal is in « Plus d’actions », with what the foot said: context, branch', () => {
    thread({ branch: 'feat/panier', context: { used: 62_000, window: 100_000, at: ago(1) }, model: 'opus' });
    expect(screen.queryByRole('link', { name: 'Terminal' })).toBeNull();
    expect(screen.queryByRole('contentinfo', { name: 'État de Kai' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Plus d’actions pour Kai' }));
    const sheet = within(screen.getByRole('dialog'));
    expect(sheet.getByRole('button', { name: 'Ouvrir le terminal de Kai' })).toBeInTheDocument();
    expect(sheet.getByText('Contexte').parentElement).toHaveTextContent('62 %');
    expect(sheet.getByText('Branche').parentElement).toHaveTextContent('feat/panier');
    fireEvent.click(sheet.getByRole('button', { name: 'Ouvrir le terminal de Kai' }));
    expect(location.hash).toBe('#/terminal/a');
  });

  it('the field says the model, the effort and what is left of the context; a context past « Contexte max » is said over it', () => {
    const t = thread({ model: 'claude-opus-5-6', effort: 'high', canSwitch: true, context: { used: 62_000, window: 100_000, at: ago(1) } }, [], { models: true });
    const foot = () => within(screen.getByLabelText('Message pour Kai').closest('footer')!);
    expect(foot().getByText('Opus 5.6')).toBeInTheDocument();
    expect(foot().getByRole('button', { name: /^Contexte restant : 38 %/ })).toHaveTextContent('38 %');
    expect(foot().queryByText('Contexte presque plein.')).toBeNull();
    fireEvent.click(foot().getByRole('button', { name: /^Modèle et effort : Opus 5\.6, élevé/ }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Modèle et effort');
    t.now({ context: { used: 95_000, window: 100_000, at: ago(0) } });
    expect(foot().getByText('Contexte presque plein.')).toBeInTheDocument();
    expect(foot().getByRole('button', { name: /^Contexte restant : 5 %/ })).toHaveClass('text-attention');
  });

  it('a threshold chosen low is said as such, not as a context almost full', () => {
    const t = setup();
    const m = snapshot([session('a', { name: 'Kai', context: { used: 62_000, window: 100_000, at: ago(1) } })]) as Extract<PhoneServerMessage, { type: 'snapshot' }>;
    t.deliver({ ...m, device: { confirm: true, push: 'on', ...m.device, contextNear: 0.5 } } as PhoneServerMessage);
    render(<Thread store={t.store} sessionId="a" storage={t.storage} />);
    expect(screen.getByText('Contexte au-delà du seuil que tu as choisi.')).toBeInTheDocument();
    expect(screen.queryByText('Contexte presque plein.')).toBeNull();
  });

  it('the detail closes with a context no longer known, and does not open again by itself', () => {
    const context = { used: 62_000, window: 100_000, at: ago(1) };
    const t = thread({ context });
    fireEvent.click(screen.getByRole('button', { name: /^Contexte restant/ }));
    t.now({});
    expect(screen.queryByRole('dialog')).toBeNull();
    t.now({ context });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a tap on the context gives its detail; a session the phone cannot switch only names its model', () => {
    thread({ model: 'claude-opus-5-6', branch: 'feat/panier', context: { used: 620_000, window: 1_000_000, at: ago(1) } });
    expect(screen.queryByRole('button', { name: /^Modèle et effort/ })).toBeNull();
    expect(screen.getByText('Opus 5.6')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Contexte restant/ }));
    const sheet = within(screen.getByRole('dialog', { name: 'Contexte' }));
    expect(sheet.getByText('Utilisé').parentElement).toHaveTextContent('62 % · 620k / 1M');
    expect(sheet.getByText('Branche').parentElement).toHaveTextContent('feat/panier');
    fireEvent.click(sheet.getByRole('button', { name: 'Fermer' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('what is not known is not in the field; a change that waits is said', () => {
    const t = thread({});
    expect(document.querySelector('.mf-bar')).toBeEmptyDOMElement();
    t.now({ state: 'working', model: 'claude-opus-5-6', modelNext: { model: 'claude-sonnet-5-6', effort: 'medium' } });
    expect(screen.getByText('Sonnet 5.6, moyen dès que Kai a fini son tour.')).toBeInTheDocument();
  });
});

describe('the agent’s words', () => {
  it('no bubble, 17 px', () => {
    thread({}, [reply('r', 'Tout passe.')]);
    const a = screen.getByRole('article', { name: 'Réponse de l’agent' });
    expect(a).toHaveClass('say');
    expect(a.className).not.toMatch(/border|bg-/);
  });

  it('a web link opens in a new tab, its domain readable when its words say something else; nothing else is a link', () => {
    thread({}, [reply('r', 'Voir [la fiche](https://docs.example.test/a?b=1), https://example.test/x. Pas [ça](javascript:alert(1)) ni [là](javascript://example.test/%0Aalert(1)) ni [ce fichier](file:///tmp/a.md).')]);
    const a = within(screen.getByRole('article', { name: 'Réponse de l’agent' }));
    const links = a.getAllByRole('link');
    expect(links.map(l => l.getAttribute('href'))).toEqual(['https://docs.example.test/a?b=1', 'https://example.test/x']);
    for (const l of links) { expect(l).toHaveAttribute('target', '_blank'); expect(l).toHaveAttribute('rel', 'noopener noreferrer'); }
    expect(links[0]).toHaveTextContent('la fiche (docs.example.test)');
    expect(links[1]!.textContent).toBe('https://example.test/x');
  });

  it('a link cannot dress up its domain: an identifier in the address, a text that turns around, marks in its words', () => {
    thread({}, [reply('r', 'https://banque.example@pirate.example/x puis [`prix.ts` et **total**](https://docs.example.test/a) puis [fin \u202egpj](https://autre.example/x)')]);
    const links = within(screen.getByRole('main')).getAllByRole('link');
    expect(links.map(l => l.textContent)).toEqual(['https://banque.example@pirate.example/x (pirate.example)', 'prix.ts et total (docs.example.test)', 'fin gpj (autre.example)']);
    for (const l of links) expect(l.querySelectorAll('bdi')).toHaveLength(2);
  });

  it('a link whose words are another address still shows where it goes', () => {
    thread({}, [reply('r', '[https://banque.example.test](https://autre.example.test/login)')]);
    expect(within(screen.getByRole('main')).getByRole('link')).toHaveTextContent('https://banque.example.test (autre.example.test)');
  });
});

describe('what the agent did, and does', () => {
  it('its actions are folded to their count; opened, one line each in words', () => {
    thread({}, [tool('1', 'Edit', 'Edit src/prix.ts'), tool('2', 'Bash', 'pnpm test', 'failed'), tool('3', 'Bash', 'Lance les tests')]);
    const fold = screen.getByRole('button', { name: '3 actions' });
    expect(fold).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('prix.ts')).toBeNull();
    fireEvent.click(fold);
    expect(screen.getAllByRole('listitem').map(l => l.textContent)).toEqual(['Modification prix.ts', 'Commande pnpm test', 'Commande Lance les tests']);
    expect(within(screen.getAllByRole('listitem')[1]!).getByRole('img', { name: 'en échec' })).toBeInTheDocument();
  });

  it('the actions stay open while the group grows', () => {
    const t = thread({ state: 'working' }, [tool('1', 'Read', 'a.ts')]);
    fireEvent.click(screen.getByRole('button', { name: '1 action' }));
    t.deliver({ type: 'session.thread.item', id: 'a', item: tool('2', 'Read', 'b.ts') });
    expect(screen.getByRole('button', { name: '2 actions' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('at work, what it does now ends the thread; it goes with the work, and offline', () => {
    const t = thread({ state: 'working', doing: { tool: 'Edit', label: 'src/prix.ts', since: ago(0) } }, [reply('r', 'Je corrige.')]);
    const live = screen.getByLabelText('Kai en ce moment');
    expect(live).toHaveTextContent('Modification prix.ts');
    expect(screen.getByRole('main').lastElementChild).toContainElement(live);
    t.now({ state: 'working' });
    expect(screen.getByLabelText('Kai en ce moment')).toHaveTextContent('Réfléchit');
    act(() => t.set('pc_offline'));
    expect(screen.queryByLabelText('Kai en ce moment')).toBeNull();
    act(() => t.set('ready'));
    t.now({ state: 'idle' });
    expect(screen.queryByLabelText('Kai en ce moment')).toBeNull();
  });
});

describe('the open question', () => {
  it('its options are numbered rows with what each means, answered with one tap', () => {
    const t = thread({ state: 'waiting_input', pending: ask });
    const first = screen.getByRole('button', { name: /Avant/ });
    expect(first).toHaveTextContent('1AvantLa remise porte sur le panier.');
    fireEvent.click(first);
    expect(t.of('session.reply')).toMatchObject([{ id: 'a', text: '1', expect: { key: 'q1' } }]);
  });
});

describe('a tablet whose layout changes while the person writes', () => {
  /** Two panes become one: the same thread, built anew elsewhere in the page. */
  function relaid(extra: Partial<PhoneSession>) {
    const t = setup();
    t.deliver(snapshot([session('a', { name: 'Kai', ...extra })]));
    const it = <Thread store={t.store} sessionId="a" storage={t.storage} />;
    const view = render(<section>{it}</section>);
    act(() => t.deliver({ type: 'session.thread', id: 'a', items: [prompt('p', 'Vas-y')], cut: [], more: false }));
    return { ...t, view, change: () => view.rerender(<div>{it}</div>), leave: () => view.rerender(<p />) };
  }

  it('the answer typed under a question stays, open, focused, the cursor where it was', () => {
    const t = relaid({ state: 'waiting_input', pending: ask });
    fireEvent.click(screen.getByRole('button', { name: 'Autre réponse…' }));
    const field = () => screen.getByPlaceholderText<HTMLInputElement>('Précise ton choix…');
    field().focus();
    fireEvent.change(field(), { target: { value: 'Avant, sauf soldes' } });
    field().setSelectionRange(5, 5);
    const old = field();
    t.change();
    expect(field()).not.toBe(old);
    expect(field()).toHaveValue('Avant, sauf soldes');
    expect(field()).toHaveFocus();
    expect(field().selectionStart).toBe(5);
    // Another question is another answer.
    act(() => t.deliver({ type: 'session.updated', session: session('a', { name: 'Kai', state: 'waiting_input', pending: { ...ask, key: 'q9' } }) }));
    expect(screen.queryByDisplayValue('Avant, sauf soldes')).toBeNull();
  });

  it('so does the message in the chat’s field; left for another screen, it does not take the focus back', async () => {
    const t = relaid({});
    const field = () => screen.getByLabelText('Message pour Kai');
    field().focus();
    fireEvent.change(field(), { target: { value: 'Ajoute un test' } });
    t.change();
    expect(field()).toHaveValue('Ajoute un test');
    expect(field()).toHaveFocus();
    t.leave();
    await Promise.resolve();
    t.change();
    expect(field()).toHaveValue('Ajoute un test');
    expect(field()).not.toHaveFocus();
  });
});

describe('a long question', () => {
  const long = pending({ key: 'q2', kind: 'question', text: 'Une question qui demande plus de mots. '.repeat(6), options: ['Oui', 'Non'] });
  it.each([[72, 72, false], [120, 72, true]])('%i px of text in %i: « Tout lire » %s', (whole, shown, button) => {
    const own = { s: Object.getOwnPropertyDescriptor(Element.prototype, 'scrollHeight')!, c: Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight')! };
    const is = (e: Element) => e.classList.contains('line-clamp-3');
    Object.defineProperty(Element.prototype, 'scrollHeight', { configurable: true, get() { return is(this) ? whole : 0; } });
    Object.defineProperty(Element.prototype, 'clientHeight', { configurable: true, get() { return is(this) ? shown : 0; } });
    try {
      thread({ state: 'waiting_input', pending: long });
      expect(screen.queryByRole('link', { name: 'Tout lire' }) !== null).toBe(button);
    } finally { Object.defineProperty(Element.prototype, 'scrollHeight', own.s); Object.defineProperty(Element.prototype, 'clientHeight', own.c); }
  });
});

describe('the field', () => {
  it('« Répondre » to a question asked in words; the state the head says is not said twice', () => {
    const t = thread({ asks: { text: 'Je publie ?' } });
    expect(screen.getByLabelText('Message pour Kai')).toHaveAttribute('placeholder', 'Répondre à Kai…');
    expect(screen.queryByText('Disponible pour ta consigne')).toBeNull();
    t.now({});
    expect(screen.getByLabelText('Message pour Kai')).toHaveAttribute('placeholder', 'Écrire à Kai…');
    act(() => t.set('pc_offline'));
    expect(screen.getByText('Connexion perdue · dernier état connu')).toBeInTheDocument();
  });
});

/** A laid-out thread: each item `h` px tall (100 unless `heights` says else), in a 400 px room; jsdom lays nothing out. */
describe('where the thread opens', () => {
  const ROOM = 400;
  let heights: Record<string, number> = {};
  const own = { rect: Element.prototype.getBoundingClientRect, top: Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop')!, height: Object.getOwnPropertyDescriptor(Element.prototype, 'scrollHeight')!, client: Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight')! };
  const tops = new WeakMap<Element, number>();
  const rows = (m: Element) => [...m.querySelectorAll<HTMLElement>('[data-item]')];
  const h = (e: HTMLElement) => heights[e.dataset.item!] ?? 100;
  const total = (m: Element) => rows(m).reduce((n, e) => n + h(e), 0) + (m.querySelector('.live') ? 42 : 0);
  const isMain = (e: Element) => e.tagName === 'MAIN';
  const layout = () => {
    Object.defineProperty(Element.prototype, 'scrollTop', { configurable: true, get() { return tops.get(this) ?? 0; }, set(v: number) { tops.set(this, isMain(this) ? Math.max(0, Math.min(v, total(this) - ROOM)) : v); } });
    Object.defineProperty(Element.prototype, 'scrollHeight', { configurable: true, get() { return isMain(this) ? total(this) : 0; } });
    Object.defineProperty(Element.prototype, 'clientHeight', { configurable: true, get() { return isMain(this) ? ROOM : 0; } });
    Element.prototype.getBoundingClientRect = function (this: Element) {
      const main = this.closest('main');
      if (!main || this === main || !(this as HTMLElement).dataset.item) return new DOMRect(0, 0, 300, isMain(this) ? ROOM : 0);
      let y = -main.scrollTop;
      for (const e of rows(main)) { if (e === this) break; y += h(e); }
      return new DOMRect(0, y, 300, h(this as HTMLElement));
    };
  };
  afterEach(() => {
    heights = {};
    Element.prototype.getBoundingClientRect = own.rect;
    Object.defineProperty(Element.prototype, 'scrollTop', own.top); Object.defineProperty(Element.prototype, 'scrollHeight', own.height); Object.defineProperty(Element.prototype, 'clientHeight', own.client);
  });
  const at = () => screen.getByRole('main').scrollTop;
  /** As a browser does: a scroll set by the page or by the finger is told. */
  const told = () => fireEvent.scroll(screen.getByRole('main'));
  const before = Array.from({ length: 5 }, (_, i) => prompt(`p${i}`, `Consigne ${i}`, 10 - i));

  it('on the start of the last message, and stays there while the thread grows', () => {
    layout();
    heights = { r: 900 };
    const t = thread({}, [...before, reply('r', 'Un long compte rendu.')]);
    expect(at()).toBe(500 - 16);
    told();
    for (const id of ['n1', 'n2', 'n3']) { t.deliver({ type: 'session.thread.item', id: 'a', item: tool(id, 'Read', 'a.ts') }); told(); expect(at()).toBe(500 - 16); }
    t.deliver({ type: 'session.thread.item', id: 'a', item: reply('r2', 'Encore.', 0) });
    expect(at()).toBe(500 - 16);
  });

  it('even when that message is short, and so at the thread’s foot', () => {
    layout();
    const t = thread({}, [...before, reply('r', 'Court.')]);
    const opened = at();
    told();
    heights = { r2: 900 };
    t.deliver({ type: 'session.thread.item', id: 'a', item: reply('r2', 'Encore.', 0) });
    expect(at()).toBe(opened);
  });

  it('on the open question when there is one', () => {
    layout();
    heights = { 'awaiting-q1': 600 };
    thread({ state: 'waiting_input', pending: ask }, [...before, reply('r', 'Il me manque un choix.')]);
    expect(at()).toBe(600 - 16);
  });

  it('waits for the whole thread: the question alone, there first, does not fix the place', () => {
    layout();
    heights = { 'awaiting-q1': 600 };
    const t = thread({ state: 'waiting_input', pending: ask }, null);
    told();
    t.deliver([...before, reply('r', 'Il me manque un choix.')]);
    expect(at()).toBe(600 - 16);
  });

  it('what leaves the top of a long thread does not move what is read', () => {
    layout();
    heights = { r: 900 };
    const t = thread({}, [...before, reply('r', 'Long.')]);
    told();
    t.deliver([...before.slice(2), reply('r', 'Long.')]);
    expect(at()).toBe(300 - 16);
  });

  it('follows once the person reads the foot, and after they send', () => {
    layout();
    heights = { r: 900, r2: 900 };
    const t = thread({}, [...before, reply('r', 'Long.')]);
    told();
    fireEvent.change(screen.getByLabelText('Message pour Kai'), { target: { value: 'Vas-y' } });
    fireEvent.click(screen.getByRole('button', { name: 'Envoyer à Kai' }));
    expect(at()).toBe(1500 - ROOM);
    told();
    t.deliver({ type: 'session.thread.item', id: 'a', item: reply('r2', 'D’accord.', 0) });
    expect(at()).toBe(2400 - ROOM);
  });

  it('what the person unfolds at the foot opens in place; an image that comes there keeps the foot', () => {
    layout();
    const sizes: (() => void)[] = [];
    vi.stubGlobal('ResizeObserver', class { constructor(cb: () => void) { sizes.push(cb); } observe() {} disconnect() {} });
    try {
      thread({}, [...before, reply('r', 'Court.'), tool('t', 'Read', 'a.ts')]);
      for (const y of [0, 9999]) { screen.getByRole('main').scrollTop = y; told(); }
      heights = { r: 300 };
      act(() => sizes.at(-1)!());
      expect(at()).toBe(900 - ROOM);
      told();
      fireEvent.click(screen.getByRole('button', { name: '1 action' }));
      heights = { r: 300, 'tools-t': 700 };
      act(() => sizes.at(-1)!());
      expect(at()).toBe(900 - ROOM);
    } finally { vi.unstubAllGlobals(); }
  });

  it('read to its foot, what the agent does now shows as it comes', () => {
    layout();
    const t = thread({}, [...before, reply('r', 'Court.')]);
    for (const y of [0, 9999]) { screen.getByRole('main').scrollTop = y; told(); }
    t.now({ state: 'working' });
    expect(at()).toBe(600 + 42 - ROOM);
  });

  it('the place left for the terminal is found on the way straight back, not after another screen', () => {
    const left = (then: string[]) => {
      layout();
      heights = { r: 900 };
      const t = thread({}, [...before, reply('r', 'Long.')]);
      screen.getByRole('main').scrollTop = 200; told();
      fireEvent.click(screen.getByRole('button', { name: 'Plus d’actions pour Kai' }));
      fireEvent.click(screen.getByRole('button', { name: 'Ouvrir le terminal de Kai' }));
      t.view.unmount();
      for (const hash of ['#/terminal/a', ...then, '#/thread/a']) { location.hash = hash; window.dispatchEvent(new HashChangeEvent('hashchange')); }
      const again = thread({}, [...before, reply('r', 'Long.')]);
      const y = at();
      again.view.unmount();
      return y;
    };
    expect(left([])).toBe(200);
    expect(left(['#/sessions'])).toBe(500 - 16);
  });

  it('a question arriving below is told by « Demande en bas »; one that shows is not', () => {
    layout();
    heights = { r: 900 };
    const t = thread({}, [...before, reply('r', 'Long.')]);
    told();
    t.now({ state: 'waiting_input', pending: ask });
    expect(at()).toBe(500 - 16);
    fireEvent.click(screen.getByRole('button', { name: 'Demande en bas' }));
    expect(at()).toBe(1500 - ROOM);
    expect(screen.queryByRole('button', { name: 'Demande en bas' })).toBeNull();
    t.view.unmount();
    heights = {};
    const u = thread({}, [reply('r', 'Court.')]);
    u.now({ state: 'waiting_input', pending: ask });
    expect(screen.queryByRole('button', { name: 'Demande en bas' })).toBeNull();
  });
});
