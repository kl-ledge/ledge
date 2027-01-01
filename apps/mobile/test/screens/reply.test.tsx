import { act, within, fireEvent, render, screen } from '@testing-library/react';
import { MESSAGE_MAX, type PhoneServerMessage } from '@ledge/protocol';
import { describe, expect, it } from 'vitest';
import { setLang } from '../../src/copy';
import { Thread } from '../../src/screens/Thread';
import { session } from '../model/fixtures';
import { snapshot } from '../state/helpers';
import { setup } from './setup';

function opened() {
  const t = setup();
  t.deliver(snapshot([session('a', { name: 'Kai', topic: 'Inbox mobile' })]));
  render(<Thread store={t.store} sessionId="a" storage={t.storage} />);
  act(() => t.deliver({ type: 'session.thread', id: 'a', items: [], cut: [], more: false }));
  return t;
}

describe('an instruction from the phone', () => {
  it('longer than a message can be is stopped before sending', () => {
    const t = opened();
    fireEvent.change(screen.getByLabelText('Message pour Kai'), { target: { value: 'x'.repeat(MESSAGE_MAX + 1) } });
    expect(screen.getByText(`Le message est trop long : ${MESSAGE_MAX} caractères au plus.`)).toBeInTheDocument();
    const send = screen.getByRole('button', { name: 'Envoyer à Kai' });
    expect(send).toBeDisabled();
    fireEvent.click(send);
    expect(t.of('session.reply')).toEqual([]);
  });

  it('with a character the terminal cannot type is flagged, and not sent', () => {
    const t = opened();
    fireEvent.change(screen.getByLabelText('Message pour Kai'), { target: { value: 'Relance\nles tests' } });
    expect(screen.getByText('Le message doit tenir sur une ligne, sans saut de ligne ni caractère de contrôle.')).toBeInTheDocument();
    const send = screen.getByRole('button', { name: 'Envoyer à Kai' });
    expect(send).toBeDisabled();
    fireEvent.click(send);
    expect(t.of('session.reply')).toEqual([]);
  });

  it('a trailing line break is not counted against it', () => {
    const t = opened();
    fireEvent.change(screen.getByLabelText('Message pour Kai'), { target: { value: 'Lance les tests\n' } });
    fireEvent.click(screen.getByRole('button', { name: 'Envoyer à Kai' }));
    expect(t.of('session.reply')).toMatchObject([{ text: 'Lance les tests' }]);
  });

  it.each([
    ['fr', 'Consignes rapides', 'Envoyer à Kai', ['Montre le diff', 'Lance les tests', 'Explique les changements']],
    ['en', 'Quick instructions', 'Send to Kai', ['Show the diff', 'Run the tests', 'Explain the changes']]
  ] as const)('a quick reply is sent in the words it shows, in %s', (lang, group, send, words) => {
    setLang(lang);
    try {
      const t = opened();
      const replies = within(screen.getByRole('group', { name: group })).getAllByRole('button');
      expect(replies.map(b => b.textContent)).toEqual(words);
      fireEvent.click(replies[0]!);
      fireEvent.click(screen.getByRole('button', { name: send }));
      expect(t.of('session.reply')).toMatchObject([{ text: words[0] }]);
    } finally { setLang('fr'); }
  });

  it('takes Enter as send, never as a line break', () => {
    const t = opened();
    const field = screen.getByLabelText('Message pour Kai');
    expect(field).toHaveAttribute('enterkeyhint', 'send');
    fireEvent.change(field, { target: { value: 'Lance les tests' } });
    expect(fireEvent.keyDown(field, { key: 'Enter' })).toBe(false);
    expect(t.of('session.reply')).toMatchObject([{ text: 'Lance les tests' }]);
  });
});

describe('an agent at work', () => {
  it('takes instructions one after the other, and keeps what is being written when its turn starts', () => {
    const t = opened();
    const field = () => screen.getByLabelText('Message pour Kai');
    fireEvent.change(field(), { target: { value: 'Lance les tests' } });
    act(() => t.deliver(snapshot([session('a', { name: 'Kai', state: 'working' })])));
    expect(field()).toBeEnabled();
    expect(field()).toHaveValue('Lance les tests');
    for (const [i, text] of ['Lance les tests', 'Puis le lint'].entries()) {
      fireEvent.change(field(), { target: { value: text } });
      fireEvent.click(screen.getByRole('button', { name: 'Envoyer à Kai' }));
      const sent = t.of('session.reply') as Array<{ op: string; text: string }>;
      expect(sent[i]).toMatchObject({ text, expect: null });
      act(() => t.deliver({ type: 'operation.result', op: sent[i]!.op, status: 'applied' }));
      expect(field()).toBeEnabled();
      expect(field()).toHaveValue('');
    }
  });
});

describe('the quick row', () => {
  it('no empty quick row when the composer is off', () => {
    const t = setup();
    t.deliver(snapshot([session('a', { name: 'Kai', state: 'starting', canSwitch: true })]));
    render(<Thread store={t.store} sessionId="a" storage={t.storage} />);
    act(() => t.deliver({ type: 'session.thread', id: 'a', items: [], cut: [], more: false }));
    expect(screen.queryByRole('group', { name: 'Consignes rapides' })).toBeNull();
  });
});
