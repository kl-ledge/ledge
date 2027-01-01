import { describe, expect, it } from 'vitest';
import { asksUser, lastQuestion, questionPart } from '../src/asks.js';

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

describe('lastQuestion', () => {
  it('is the last question of the reply, alone and without its markup', () => {
    expect(lastQuestion('It works.\n\nThe tests pass. **Shall I** push `main`?', 400)).toBe('Shall I push main?');
    expect(lastQuestion('- fait\n- testé\nJe lance la suite ?', 400)).toBe('Je lance la suite ?');
  });
  it('joins a sentence wrapped over two lines, and drops its emphasis', () => {
    expect(lastQuestion('Both work. Which one do\nyou want?', 400)).toBe('Which one do you want?');
    expect(lastQuestion('_(Is that what you want?)_', 400)).toBe('(Is that what you want?)');
  });
  it('goes back to the sentence that speaks to the reader', () => {
    expect(lastQuestion('Done. Do you want the short one? Or the long one?', 400)).toBe('Do you want the short one? Or the long one?');
  });
  it('keeps the end of a question that is too long', () => {
    const q = lastQuestion(`Do you want ${'x '.repeat(400)}now?`, 400)!;
    expect(q.length).toBeLessThanOrEqual(400);
    expect(q.startsWith('…') && q.endsWith('now?')).toBe(true);
  });
  it('is null for a reply that asks nothing', () => {
    expect(lastQuestion('All done.', 400)).toBeNull();
  });
  it('keeps a name written with underscores, in code or not', () => {
    expect(lastQuestion('Shall I call `__main__` from __init__ and _really_ drop `a*b`?', 400)).toBe('Shall I call __main__ from __init__ and really drop a*b?');
  });
  it('leaves out the table above it', () => {
    expect(lastQuestion('| File | Tests |\n|---|---|\n| a.ts | 3 |\nTu gardes les deux ?', 400)).toBe('Tu gardes les deux ?');
    expect(lastQuestion('File | Tests\n--- | ---\na.ts | 3\nLes deux ?\nTu valides ?', 400)).toBe('Tu valides ?');
  });
  it('reads the same in the part of the reply kept for it', () => {
    for (const t of ['Fait.\n\n```sh\nls\n```\nTu veux `make` ?', 'Done.\n\nShall I merge it?', `${'mot '.repeat(6_000)}tu valides ?`]) {
      const part = questionPart(t)!;
      expect(part.length).toBeLessThanOrEqual(4000);
      expect(lastQuestion(part, 400)).toBe(lastQuestion(t, 400));
    }
    expect(questionPart('All done.')).toBeNull();
  });
});
