import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { PhoneServerMessage, PhoneSession, ThreadItem } from '@ledge/protocol';
import { AT, notice, prompt, TEXT } from '@ledge/ui/test/chatCards';
import { afterEach, describe, expect, it } from 'vitest';
import { setLang } from '../../src/copy';
import { Thread } from '../../src/screens/Thread';
import { routine } from '../model/routine-fixtures';
import { session } from '../model/fixtures';
import { snapshot } from '../state/helpers';
import { setup } from '../screens/setup';

function thread(items: ThreadItem[], more: { cut?: string[]; sessions?: PhoneSession[]; then?: PhoneServerMessage[] } = {}) {
  const t = setup();
  t.deliver(snapshot([session('a', { name: 'Kai' }), ...(more.sessions ?? [])]));
  for (const m of more.then ?? []) t.deliver(m);
  const view = render(<Thread store={t.store} sessionId="a" storage={t.storage} />);
  act(() => t.deliver({ type: 'session.thread', id: 'a', items, cut: more.cut ?? [], more: false }));
  return { ...t, view };
}
const log = () => screen.getByRole('main');
const LINE = 24;
/** jsdom measures nothing: every long text is `lines` lines of 24 px. */
function tall(lines: number) {
  const own = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollHeight')!;
  Object.defineProperty(Element.prototype, 'scrollHeight', { configurable: true, get() { return (this as Element).hasAttribute('data-long') ? lines * LINE : 0; } });
  return () => Object.defineProperty(Element.prototype, 'scrollHeight', own);
}
let undo = () => {};
afterEach(() => { undo(); undo = () => {}; setLang('fr'); });

describe('the bubble', () => {
  it('another agent’s message: who writes, to whom, the words without Ledge’s own, and when', () => {
    thread([prompt(TEXT.messageToSeveral)], { sessions: [session('n', { name: 'Nova', tool: 'codex' })] });
    const b = screen.getByRole('article', { name: 'Message de Nova à Otto, Iris et Kai' });
    expect(b).toHaveTextContent('La salle verte ferme à 19 h ce jeudi.');
    expect(b.querySelector('time')).toHaveAttribute('datetime', AT);
    expect(log().textContent).not.toMatch(/ledge-message|SendMessage/);
  });

  it('what this agent writes to another is a bubble under its own name, and says when it did not arrive', () => {
    thread([{ kind: 'sent', id: 's', at: AT, turn: 1, to: 'Bix', text: 'Relis `fix/a`.', status: 'failed' }]);
    const b = screen.getByRole('article', { name: 'Message de Kai à Bix' });
    expect(b.querySelector('code')).toHaveTextContent('fix/a');
    expect(b).toHaveTextContent('Non remis');
  });

  it('a message kept or on its way says so, in Desktop’s words; one delivered says nothing; a session of another machine is « Nova (PC) »', () => {
    const to = (id: string, more: object): ThreadItem => ({ kind: 'sent', id, at: AT, turn: 1, to: 'PC:Nova', text: 'Relis.', status: 'sending', ...more });
    thread([to('1', { held: { machine: 'PC', why: 'down' } }), to('2', {}), to('3', { status: 'delivered' })]);
    const [held, going, there] = screen.getAllByRole('article', { name: 'Message de Kai à Nova (PC)' });
    expect(held).toHaveTextContent('En attente : PC n’est pas joignable');
    expect(going).toHaveTextContent('Envoi…');
    expect(there!.querySelector('.bubble-foot')!.children).toHaveLength(1);
  });

  it('the person’s message to a project is on their side; a slash command is a command', () => {
    thread([prompt(TEXT.broadcast, { id: '1' }), prompt('/compact', { id: '2' })]);
    expect(screen.getByRole('article', { name: 'Ton message à tout le projet Atlas' })).toHaveAttribute('data-side', 'me');
    expect(screen.getByLabelText('Commande /compact').querySelector('code')).toHaveTextContent('/compact');
  });

  it('a long message shows its first 8 lines, opens and folds in place', () => {
    undo = tall(20);
    thread([prompt(TEXT.message)]);
    const text = log().querySelector('[data-long]')!;
    const more = screen.getByRole('button', { name: 'Lire la suite' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    expect(text).toHaveAttribute('data-folded');
    fireEvent.click(more);
    expect(text).not.toHaveAttribute('data-folded');
    fireEvent.click(screen.getByRole('button', { name: 'Replier' }));
    expect(text).toHaveAttribute('data-folded');
  });

  it.each([[8, false], [9, false], [10, false], [11, true]])('a message of %i lines: folded, %s (never for one or two lines left)', (lines, folded) => {
    undo = tall(lines);
    thread([prompt(TEXT.message)]);
    expect(screen.queryByRole('button', { name: 'Lire la suite' }) !== null).toBe(folded);
  });

  it('an unfolded message stays so when the thread grows', () => {
    undo = tall(20);
    const t = thread([prompt(TEXT.message, { id: '1' })]);
    fireEvent.click(screen.getByRole('button', { name: 'Lire la suite' }));
    act(() => t.deliver({ type: 'session.thread.item', id: 'a', item: { kind: 'reply', id: '2', at: AT, turn: 1, text: 'Vu.' } }));
    expect(screen.getByRole('button', { name: 'Replier' })).toBeInTheDocument();
  });

  it('a message of which only the start came says so', () => {
    thread([prompt(TEXT.message)], { cut: ['prompt-1'] });
    expect(screen.getByText('Message raccourci')).toBeInTheDocument();
  });
});

describe('the card', () => {
  it('a routine turned on: its words, its name, its hours; a tap opens it when the PC lists it', () => {
    const r = routine({ id: 'r1', name: 'menu-cantine' });
    thread([prompt(TEXT.routineOn)], { then: [{ type: 'routines', routines: [r] }] });
    const link = screen.getByRole('link', { name: 'Ouvrir la routine : menu-cantine' });
    expect(link).toHaveAttribute('href', '#/routines/r1');
    const c = link.closest('article')!;
    expect(c).toHaveTextContent('Tu as activé la routine');
    expect(c).toHaveTextContent('Tous les jours');
    for (const h of ['07:30', '11:15', '17:45']) expect(within(c).getByText(h)).toBeInTheDocument();
  });

  it('two sessions may name a routine alike: the card opens this one’s, and none when it cannot tell', () => {
    const r = (id: string, name: string, by?: string) => routine({ id, name: 'menu-cantine', target: { name, cwd: '~/x', tool: 'claude' }, createdBy: by ? { kind: 'session', id: by, name: 'x' } : { kind: 'user' } });
    const opens = (...routines: ReturnType<typeof r>[]) => {
      const { view } = thread([prompt(TEXT.routineOn)], { then: [{ type: 'routines', routines }] });
      const link = within(log()).queryByRole('link')?.getAttribute('href') ?? null;
      view.unmount();
      return link;
    };
    expect(opens(r('r000001', 'Nova'), r('r000002', 'Kai'))).toBe('#/routines/r000002');
    expect(opens(r('r000001', 'Nova'), r('r000003', 'Otto', 'a'))).toBe('#/routines/r000003');
    expect(opens(r('r000001', 'Nova'), r('r000004', 'Otto'))).toBeNull();
    expect(opens(r('r000002', 'Kai'), r('r000003', 'Otto', 'a'))).toBeNull();
  });

  it('opens nothing it cannot show: a routine the PC does not list, a task, a PR', () => {
    thread([prompt(TEXT.routineOn, { id: '1' }), prompt(TEXT.taskIn, { id: '2' }), prompt(TEXT.pr, { id: '3' })]);
    expect(within(log()).queryByRole('link')).toBeNull();
    expect(screen.getAllByRole('article')).toHaveLength(3);
    expect(log()).toHaveTextContent('Tu as confié la PR #12');
    expect(log().textContent).not.toMatch(/ledge task|ledge pr/);
  });

  it('a folded report takes the place of the body', () => {
    thread([prompt(TEXT.relief)]);
    expect(log()).not.toHaveTextContent('Suite : l’hiver.');
    fireEvent.click(screen.getByRole('button', { name: 'Lire le bilan' }));
    expect(log()).toHaveTextContent('Suite : l’hiver.');
    // Folded from its foot, its start comes back.
    const seen: Element[] = [];
    Element.prototype.scrollIntoView = function () { seen.push(this); };
    try { fireEvent.click(screen.getByRole('button', { name: 'Replier' })); } finally { delete (Element.prototype as Partial<Element>).scrollIntoView; }
    expect(seen).toEqual([screen.getByRole('article')]);
    expect(log()).not.toHaveTextContent('Suite : l’hiver.');
  });

  it('a result Ledge cut is read whole only when the phone holds it; else it says it is shortened', () => {
    const t = thread([prompt(TEXT.taskDone)]);
    expect(screen.queryByRole('button', { name: 'Lire tout le résultat' })).toBeNull();
    expect(screen.getByText('Message raccourci')).toBeInTheDocument();
    act(() => t.deliver({ type: 'tasks', tasks: [{ id: 't0000a1', title: 'Ranger les recettes', owner: 'm', ownerName: 'Max', giver: 'ledge', state: 'done', result: 'Le résultat entier, sans coupe.', at: AT, updatedAt: AT }] }));
    expect(screen.queryByText('Message raccourci')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Lire tout le résultat' }));
    expect(log()).toHaveTextContent('Le résultat entier, sans coupe.');
  });
});

describe('the line', () => {
  it('an automatic event in one line, its detail one tap away', () => {
    thread([prompt(TEXT.routineRun)]);
    const b = screen.getByRole('button', { name: /Routine menu-cantine de 11:15/ });
    expect(b).toHaveAttribute('aria-expanded', 'false');
    expect(log()).not.toHaveTextContent('puis affiche-le');
    fireEvent.click(b);
    expect(log()).toHaveTextContent('puis affiche-le');
  });

  it('a line with nothing more is no button; what a watch saw stays in sight', () => {
    thread([prompt(TEXT.limit, { id: '1' }), prompt(TEXT.watch, { id: '2' })]);
    expect(within(log()).queryByRole('button')).toBeNull();
    expect(log()).toHaveTextContent('Page 3 sur 8 envoyée');
  });

  it('a card on screen follows a change of language', () => {
    const t = thread([prompt(TEXT.routineOn)]);
    expect(log()).toHaveTextContent('Tu as activé la routine');
    setLang('en');
    act(() => t.deliver({ type: 'session.thread.item', id: 'a', item: { kind: 'reply', id: 'r', at: AT, turn: 1, text: 'Vu.' } }));
    expect(log()).not.toHaveTextContent('Tu as activé la routine');
  });

  it('in English too', () => {
    setLang('en');
    thread([notice(TEXT.undelivered.replace(/<[^>]+>/g, ''), { status: 'refused', notice: 'delivery', name: 'Vera' })]);
    expect(log()).toHaveTextContent('Message to Vera not delivered');
  });
});
