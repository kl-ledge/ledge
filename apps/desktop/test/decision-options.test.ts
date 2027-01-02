import { describe, expect, it } from 'vitest';
import { readDecision } from '../src/tasks/options';

/** Everything the agent wrote that the card shows: nothing may be lost between its text and what is read from it. */
const shown = (text: string) => { const d = readDecision(text); return [d.before, ...d.options, d.after].join(' '); };

describe('readDecision', () => {
  it('reads the options of one sentence, the recommended one and why', () => {
    expect(readDecision('Le test échoue une fois sur dix. Options : 1) relancer la suite ; 2) corriger le test d’abord. Ma recommandation : 2. Le défaut reviendra sinon.')).toEqual({
      before: 'Le test échoue une fois sur dix.', options: ['relancer la suite', 'corriger le test d’abord'], recommended: 1, after: 'Le défaut reviendra sinon.'
    });
    expect(readDecision('Options: 1) keep it; 2) drop it. My recommendation: 1.')).toEqual({ before: '', options: ['keep it', 'drop it'], recommended: 0, after: '' });
  });
  it('a sentence split over lines reads the same', () => {
    expect(readDecision('Quel nom ?\nOptions :\n1) Berth\n2) Quai\nMa recommandation : 1')).toEqual({ before: 'Quel nom ?', options: ['Berth', 'Quai'], recommended: 0, after: '' });
  });
  it('an option keeps its own semicolons, figures and parentheses', () => {
    expect(readDecision('Options : 1) garder 2 copies (a ; b) ; 2) une seule ; 3) aucune').options).toEqual(['garder 2 copies (a ; b)', 'une seule', 'aucune']);
  });
  it('a single option, or a list that does not start at 1, is plain text', () => {
    for (const text of ['Options : 1) continuer', 'Options : 2) b ; 3) c', 'Options : à toi de voir', 'Je continue ?']) expect(readDecision(text)).toEqual({ before: text, options: [], recommended: null, after: '' });
    expect(readDecision(undefined)).toEqual({ before: '', options: [], recommended: null, after: '' });
  });
  it('a recommendation it cannot tie to one option is shown whole', () => {
    expect(readDecision('Options : 1) a ; 2) b. Ma recommandation : 1 ou 2 selon le temps.')).toMatchObject({ options: ['a', 'b'], recommended: null, after: 'Ma recommandation : 1 ou 2 selon le temps.' });
    expect(readDecision('Options : 1) a ; 2) b. Ma recommandation : 4. Il manque un choix.')).toMatchObject({ recommended: null, after: 'Ma recommandation : 4. Il manque un choix.' });
    expect(readDecision('Options : 1) a ; 2) b. Ma recommandation : 2 car c’est réversible.')).toMatchObject({ recommended: 1, after: 'Ma recommandation : 2 car c’est réversible.' });
  });
  it('lists on separate lines: what comes before and after stays text', () => {
    expect(readDecision('1. Oui\n2) Non\n\n* Plus tard')).toEqual({ before: '', options: ['Oui', 'Non', 'Plus tard'], recommended: null, after: '' });
    expect(readDecision('La PR est prête.\n- Oui, fusionne\n- Non, attends la revue\nMa recommandation : non, attends la revue')).toEqual({
      before: 'La PR est prête.', options: ['Oui, fusionne', 'Non, attends la revue'], recommended: 1, after: ''
    });
    expect(readDecision('- Oui (recommandé)\n- Non')).toMatchObject({ options: ['Oui', 'Non'], recommended: 0 });
    expect(readDecision('- Oui, et je\n  supprime la branche\n- Non').options).toEqual(['Oui, et je supprime la branche', 'Non']);
  });
  it('short bare lines are options, as before; paragraphs are text', () => {
    expect(readDecision('Oui\nNon').options).toEqual(['Oui', 'Non']);
    const prose = 'Le test échoue sur Windows depuis ce matin.\n\nJe peux le corriger, mais il faut une heure.';
    expect(readDecision(prose)).toMatchObject({ before: prose, options: [] });
  });
  it('more than eight options are text', () => {
    const many = Array.from({ length: 9 }, (_, i) => `- choix ${i}`).join('\n');
    expect(readDecision(many)).toMatchObject({ before: many, options: [] });
  });
  it('the number written counts, not the place in the list', () => {
    expect(readDecision('0. Rien\n1. Fusionner\n2. Attendre\nMa recommandation : 1')).toEqual({ before: '', options: ['Rien', 'Fusionner', 'Attendre'], recommended: 1, after: '' });
    for (const list of ['- Oui\n- Non', '1. Oui\n1. Non', '3. Oui\n4. Non']) expect(readDecision(`${list}\nMa recommandation : 1`), list).toMatchObject({ options: ['Oui', 'Non'], recommended: null, after: 'Ma recommandation : 1' });
  });
  it('a number written twice may not be a choice: the whole text and no button', () => {
    for (const text of ['Options : 1) voir le point 2) du doc ; 2) passer', 'Options : 1) relire (partie 2) ; 2) passer. Je recommande 2.', 'Options : 1) voir 2) du doc. Ou bien 2) passer',
      'Options :\n1) voir le point 2) du doc\n2) passer', 'Options : 1) voir le point 2) du doc ;\n2) passer', '1. Oui\n2. Non\n2. Attendre', '1. Oui\n2. Non\n\n1. Ici\n2. Là'])
      expect(readDecision(text), text).toEqual({ before: text, options: [], recommended: null, after: '' });
    // The same number on every line is how Markdown is often written: a list, whose numbers name none of its choices.
    expect(readDecision('1. Oui\n1. Non\n1. Attendre\nJe recommande 1.')).toEqual({ before: '', options: ['Oui', 'Non', 'Attendre'], recommended: null, after: 'Je recommande 1.' });
    // Another number in an option is its own words.
    expect(readDecision('Options : 1) voir le point 4) du doc ; 2) passer').options).toEqual(['voir le point 4) du doc', 'passer']);
    expect(readDecision('1. Voir le point 2) du doc\n2. Passer').options).toEqual(['Voir le point 2) du doc', 'Passer']);
  });
  it('« je recommande » advises too, and the last option ends with its sentence', () => {
    expect(readDecision('Options : 1) pousser ; 2) attendre. Je recommande 1.')).toEqual({ before: '', options: ['pousser', 'attendre'], recommended: 0, after: '' });
    expect(readDecision('Options: 1) push; 2) wait. I recommend 2, it is safer.')).toEqual({ before: '', options: ['push', 'wait'], recommended: 1, after: 'It is safer.' });
    expect(readDecision('Options : 1) pousser ; 2) attendre. On perd un jour. Je conseille l’option 1.')).toEqual({ before: '', options: ['pousser', 'attendre'], recommended: 0, after: 'On perd un jour.' });
    expect(readDecision('Options : 1) pousser ; 2) attendre. Rien ne presse.')).toEqual({ before: '', options: ['pousser', 'attendre'], recommended: null, after: 'Rien ne presse.' });
  });
  it('words that only look like advice are text', () => {
    for (const said of ['Je ne recommande pas 1.', 'Je recommande 2 jours de pause.', 'Je recommande d’attendre.', 'Je recommande 1 ou 2.', 'Je recommande 1. Ma recommandation : 2.'])
      expect(readDecision(`Options : 1) pousser ; 2) attendre. ${said}`), said).toEqual({ before: '', options: ['pousser', 'attendre'], recommended: null, after: said });
  });
  it('in doubt about where the last option ends, the whole text and no button', () => {
    for (const text of ['Options : 1) pousser ; 2) demander à M. Martin.', 'Options : 1) pousser ; 2) relire (doc, tests, etc. Voir la PR).']) expect(readDecision(text)).toEqual({ before: text, options: [], recommended: null, after: '' });
  });
  it('loses no word', () => {
    const texts = [
      'Avant. Options : 1) un ; 2) deux\nEncore une ligne.\nMa recommandation : 1. Parce que.\nFin.',
      'Ma recommandation : 1. Options : 1) un ; 2) deux', 'Contexte :\n- fait un\n- fait deux\nOptions ?\n- oui\n- non\nMerci.',
      'Options : 1) un ; 3) trois', '<b>gras</b> # dièse\n- a\n- b'
    ];
    for (const text of texts) {
      const all = shown(text);
      for (const word of ['un', 'deux', 'Encore', 'Parce', 'Fin', 'fait', 'oui', 'Merci', 'trois', '<b>gras</b>', '#'].filter(w => text.includes(w))) expect(all, text).toContain(word);
    }
  });
});
