// The scripts an agent left running in the background, in its chat: the line over the field, the list it opens, and the field itself.
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { PhoneServerMessage, PhoneSession, PhoneTask } from '@ledge/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import { setLang } from '../../src/copy';
import { Thread } from '../../src/screens/Thread';
import { pending, session } from '../model/fixtures';
import { snapshot } from '../state/helpers';
import { setup } from './setup';

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const SUITE = { id: '1', label: 'Suite complète des tests', since: ago(12) }, SERVER = { id: '2', label: 'Serveur de dev', since: ago(4) };
const pim = (extra: Partial<PhoneSession> = {}) => session('a', { name: 'Pim', background: [SUITE, SERVER], ...extra });
function opened(s: PhoneSession = pim(), tasks: PhoneTask[] = []) {
  const t = setup();
  const m = snapshot([s]) as Extract<PhoneServerMessage, { type: 'snapshot' }>;
  t.deliver({ ...m, daemon: { ...m.daemon!, taskAnswer: true } });
  if (tasks.length) t.deliver({ type: 'tasks', tasks });
  render(<Thread store={t.store} sessionId="a" storage={t.storage} />);
  act(() => t.deliver({ type: 'session.thread', id: 'a', items: [], cut: [], more: false }));
  return { ...t, now: (x: PhoneSession) => act(() => t.deliver({ type: 'session.updated', session: x })) };
}
const line = () => screen.queryByRole('button', { name: /^Scripts en cours/ });
afterEach(() => setLang('fr'));

describe('the scripts of an agent, in its chat', () => {
  it('the head says it, the line names the newest and how many others, and the agent can still be written to', () => {
    const t = opened();
    expect(screen.getByRole('banner')).toHaveTextContent('Script en cours depuis 4 min');
    expect(line()).toHaveTextContent(/^Scripts en cours, Serveur de dev\+1, et 1 autre$/);
    const field = screen.getByRole('textbox');
    expect(field).toBeEnabled();
    fireEvent.change(field, { target: { value: 'Regarde aussi le panier' } });
    fireEvent.click(screen.getByRole('button', { name: 'Envoyer à Pim' }));
    expect(t.sent.filter(m => (m as { type: string }).type === 'session.reply')).toHaveLength(1);
  });
  it('a tap lists them, the newest first, each with how long it has run; the list goes with the last one', () => {
    const t = opened();
    fireEvent.click(line()!);
    const list = within(screen.getByRole('dialog', { name: 'Scripts en cours' }));
    expect(list.getAllByRole('listitem').map(l => l.textContent)).toEqual(['Serveur de devdepuis 4 min', 'Suite complète des testsdepuis 12 min']);
    t.now(pim({ background: [SUITE] }));
    expect(list.getAllByRole('listitem')).toHaveLength(1);
    expect(line()).toHaveTextContent(/^Scripts en cours, Suite complète des tests$/);
    t.now(pim({ background: undefined }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(line()).toBeNull();
    expect(screen.getByRole('banner')).toHaveTextContent('Disponible');
    // Another script does not open the list by itself.
    t.now(pim());
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  it('at work too; what waits on the person comes first in the head; none once it ended', () => {
    const t = opened(pim({ state: 'working' }));
    expect(screen.getByRole('banner')).toHaveTextContent('Au travail');
    expect(line()).not.toBeNull();
    t.now(pim({ state: 'waiting_permission', pending: pending() }));
    expect(screen.getByRole('banner')).toHaveTextContent('T’attend');
    expect(line()).not.toBeNull();
    t.now(pim({ state: 'exited', exitedAt: ago(0) }));
    expect(line()).toBeNull();
  });
  it('stays above a decision the agent put to the person', () => {
    opened(pim(), [{ id: 't', title: 'Quelle base ?', giver: 'a', giverName: 'Pim', owner: 'ledge', ownerName: 'Ledge', state: 'open', at: ago(1), updatedAt: ago(1) } as PhoneTask]);
    expect(screen.getByRole('banner')).toHaveTextContent('T’attend');
    expect(line()).not.toBeNull();
  });
  it('in English', () => {
    setLang('en');
    opened();
    expect(screen.getByRole('banner')).toHaveTextContent('Script running for 4 min');
    fireEvent.click(screen.getByRole('button', { name: /^Running scripts/ }));
    expect(screen.getByRole('dialog', { name: 'Running scripts' })).toHaveTextContent('Serveur de devfor 4 min');
  });
});
