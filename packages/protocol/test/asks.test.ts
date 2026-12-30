import { describe, expect, it } from 'vitest';
import { asksUser } from '../src/asks.js';

describe('asksUser', () => {
  it.each(['Tout est prêt.\n\n**Tu approuves ce document ?**', 'Done.\n\nShall I merge it?', 'Quel style gardes-tu ?', 'Ça te va ?'])('asks: %s', t => expect(asksUser(t)).toBe(true));
  it.each(['Pourquoi ce choix ? Parce que c’est plus simple.', 'C’est fait.', '```\nok ?\n```', 'Qui appelle cette fonction ?', ''])('does not: %s', t => expect(asksUser(t)).toBe(false));

  it.each(['Tu veux que je t’en dise plus ?', "J'ai fini, on publie ?", 'Et l’as-tu testé ?', 'Veux-tu la suite ?', 'PEUX-TU confirmer ?',
    'Faut-il garder « ton » ?', 'Do you agree?', 'Should I go on? ', '_(Is that what you want?)_', 'Tu veux lancer `make` ?', 'Tu as lu https://example.com/a ?',
    'Fait.\r\n\r\nOn garde ta version ?', '```sh\nls\n```\n\nShall I run it?'])('asks: %s', t => expect(asksUser(t)).toBe(true));
  it.each(['Le projet compile-t-il avec ce bouton ?', 'Why does the youth test fail?', "Why can't the test pass?",
    'Tu trouveras la page sur https://example.com/search?', 'Your query is `name LIKE ?`', 'Ta requête : `a ?`.', 'Is `you?` the key `x ?`',
    '[your page](https://example.com/?)', 'Shall I run it?\n\n```sh\nmake\n```', '```\nDo you agree?\n```', '~~~\n\ndo you?', 'Tu veux ? Voilà.',
    'Do you agree?\n\nI merged it anyway.'])('does not: %s', t => expect(asksUser(t)).toBe(false));

  it.each([`${' *'.repeat(12_000)}x?`, `${'`x '.repeat(4_000)}${' *'.repeat(6_000)}x?`, `tu ${'` '.repeat(6_000)}${'*'.repeat(12_000)}x`])('answers fast on 24 000 pathological characters (%#)', t => {
    const from = performance.now();
    asksUser(t);
    expect(performance.now() - from).toBeLessThan(50);
  });
  it('reads the end of a very long paragraph', () => expect(asksUser(`${'mot '.repeat(6_000)}tu valides ?`)).toBe(true));
});
