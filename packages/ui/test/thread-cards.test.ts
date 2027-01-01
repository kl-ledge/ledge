import { describe, expect, it } from 'vitest';
import { faceOf, plainOf, type CardFace, type LineFace } from '../src/thread/cardFace';
import { groupable, groupJobs, readCards, type ChatCard } from '../src/thread/cards';
import { AT, notice, prompt, TEXT, wrapped } from './chatCards';

const task = { kind: 'task', id: 't0000a1' }, routine = { kind: 'routine', name: 'menu-cantine' };
const hours = ['07:30', '11:15', '17:45'];

/** Each case of the mockup: its text, and what it is. */
const CASES: [string, keyof typeof TEXT, ChatCard][] = [
  ['routine activée', 'routineOn', { shape: 'card', type: 'routineAnswer', name: 'menu-cantine', answer: 'approved', change: false, hours, days: 'tous les jours', opens: routine as never }],
  ['modification activée', 'routineChangeOn', { shape: 'card', type: 'routineAnswer', name: 'menu-cantine', answer: 'approved', change: true, hours, days: 'lun-ven', opens: routine as never }],
  ['routine refusée, qui n’existe plus', 'routineOff', { shape: 'card', type: 'routineAnswer', name: 'menu-cantine', answer: 'refused', change: false }],
  ['modification refusée', 'routineChangeOff', { shape: 'card', type: 'routineAnswer', name: 'menu-cantine', answer: 'refused', change: true, opens: routine as never }],
  ['routine lancée', 'routineRun', { shape: 'line', type: 'routineRun', name: 'menu-cantine', slot: '11:15', late: false, text: 'Recopie le menu de la semaine,\npuis affiche-le.', opens: routine as never }],
  ['routine lancée en retard', 'routineLate', { shape: 'line', type: 'routineRun', name: 'menu-cantine', slot: '11:15', late: true, text: 'Recopie le menu de la semaine,\npuis affiche-le.', opens: routine as never }],
  ['message d’un agent', 'message', { shape: 'bubble', type: 'message', from: 'Bix', id: 'm0000a1', text: "Le formulaire de contact refuse les champs vides, voir `feat/contact`.\nDis-moi si le ton te va." }],
  ['message à plusieurs', 'messageToSeveral', { shape: 'bubble', type: 'message', from: 'Nova', id: 'm0000a1', to: ['Otto', 'Iris', 'Kai'], text: 'La salle verte ferme à 19 h ce jeudi.' }],
  ['ton message à un groupe', 'broadcast', { shape: 'bubble', type: 'broadcast', toProject: 'Atlas', text: 'Pas de visite demain matin.' }],
  ['message non remis', 'undelivered', { shape: 'line', type: 'undelivered', to: 'Vera', why: 'ended', quote: 'Les photos sont triées.' }],
  ['tâche reçue', 'taskIn', { shape: 'card', type: 'taskGiven', by: 'Otto', title: 'Ranger les recettes', opens: task as never }],
  ['tâche terminée', 'taskDone', { shape: 'card', type: 'taskDone', by: 'Max', title: 'Ranger les recettes', result: 'Recettes rangées : une page par saison. Il manque encore…', cut: true, opens: task as never }],
  ['tâche refusée', 'taskRefused', { shape: 'card', type: 'taskRefused', by: 'Bix', title: 'Changer le logo', reason: 'Le dessin d’origine est introuvable.', opens: task as never }],
  ['tâche annulée', 'taskCancelled', { shape: 'card', type: 'taskCancelled', by: 'Otto', title: 'Traduire le plan', reason: 'Le plan change cet été', opens: task as never }],
  ['tâche passée', 'taskPassed', { shape: 'card', type: 'taskPassed', by: 'Otto', to: 'Kai', title: 'Boutique : cartes postales', opens: task as never }],
  ['rappel', 'reminder', { shape: 'line', type: 'reminder', tasks: [{ id: 't0000a1', title: 'Ranger les recettes', taken: true }, { id: 't0000a2', title: 'Relire la notice', taken: false }] }],
  ['résultat perdu', 'taskLost', { shape: 'line', type: 'taskLost', to: 'studio:Kai', machine: 'studio', opens: task as never }],
  ['ta réponse à une question', 'answered', { shape: 'card', type: 'answered', title: 'Quelle couleur pour l’en-tête ?', answer: 'Vert : la plus lisible des trois', opens: task as never }],
  ['PR confiée', 'pr', { shape: 'card', type: 'prGiven', ref: '#12', title: 'Page des horaires', opens: { kind: 'pr', ref: '#12' } }],
  ['relève demandée', 'handover', { shape: 'card', type: 'handover', percent: 88 }],
  ['limite d’usage', 'limit', { shape: 'line', type: 'limitReset' }],
  ['commande terminée', 'jobDone', { shape: 'line', type: 'job', about: 'command', name: 'Compte les photos', state: 'done', code: '0', output: '/tmp/agent/tasks/b7x.output' }],
  ['commande en échec', 'jobFailed', { shape: 'line', type: 'job', about: 'command', name: 'Export du catalogue', state: 'failed', code: '1', output: '/tmp/agent/tasks/b7x.output' }],
  ['commande arrêtée', 'jobStopped', { shape: 'line', type: 'job', about: 'command', name: 'Aperçu du catalogue', state: 'stopped', output: '/tmp/agent/tasks/b7x.output' }],
  ['sous-agent terminé', 'agentDone', { shape: 'line', type: 'job', about: 'agent', name: 'Relire les légendes', state: 'done', output: '/tmp/agent/tasks/b7x.output' }],
  ['sous-agent en attente', 'agentWaiting', { shape: 'line', type: 'job', about: 'agent', name: 'Relire les légendes', state: 'waiting', output: '/tmp/agent/tasks/b7x.output' }],
  ['suivi en direct', 'watch', { shape: 'line', type: 'job', about: 'monitor', name: 'Envoi du catalogue', state: 'event', event: 'Page 3 sur 8 envoyée' }],
  ['fin du suivi', 'watchEnd', { shape: 'line', type: 'job', about: 'monitor', name: 'Envoi du catalogue', state: 'ended', event: 'Page 8 refusée\nReprise prévue à 9 h\nALL DONE', output: '/tmp/agent/tasks/b7x.output' }],
  ['OpenRig prépare un résumé', 'compaction', { shape: 'line', type: 'rigCompaction', percent: 80, minutes: 25 }],
  ['contexte résumé', 'compacted', { shape: 'line', type: 'rigCompacted' }],
  ['réveil', 'wake', { shape: 'line', type: 'rigWake', count: 1, rows: ['qitem-20270101154030-aaaaaaaaaaaaaaaa'] }],
  ['poste attribué', 'seat', { shape: 'line', type: 'rigSeat', role: 'Writer', rig: 'demo-site' }],
  ['type inconnu', 'unknown', { shape: 'line', type: 'unknown', text: 'La machine « studio » est de nouveau joignable.' }],
  ['ajout : première consigne d’une relève', 'relief', { shape: 'card', type: 'relief', of: 'Max', report: 'Fait : le printemps. Suite : l’hiver.' }],
  ['ajout : résumé demandé à la main', 'compactionByHand', { shape: 'line', type: 'rigCompaction', manual: true, minutes: 3 }],
  ['ajout : reprise après le résumé', 'restore', { shape: 'line', type: 'rigRestore' }],
  ['ajout : tâche abandonnée', 'taskDropped', { shape: 'line', type: 'taskDropped', title: 'Peser les colis', reason: "Kai s'est terminée sans la finir", opens: task as never }],
  ['ajout : commandes coupées par la fin de la session d’avant', 'jobsPrevious', { shape: 'line', type: 'job', about: 'command', state: 'stopped', previous: true, count: 2 }],
  ['ajout : PR confiée à une nouvelle session', 'prBrief', { shape: 'card', type: 'prGiven', ref: '!7', title: 'Corriger la liste', order: 'Corrige la liste vide.', opens: { kind: 'pr', ref: '!7', url: 'https://git.example.test/demo/app/-/merge_requests/7' } }]
];

/** Everything a face shows, in one text. */
const shown = (c: ChatCard): string => {
  const f = faceOf(c, 'fr', 'Nova');
  return f.shape === 'bubble' ? [f.from, f.to, f.text].join('\n')
    : f.shape === 'card' ? [plainOf(f.head), f.title, f.body, ...(f.chips ?? []), f.fold?.text].join('\n')
    : [plainOf(f.head), f.second, ...(f.detail ?? []).map(d => d.text)].join('\n');
};

describe('each case of the mockup', () => {
  for (const [name, key, card] of CASES) {
    it(name, () => {
      expect(readCards(prompt(TEXT[key]))).toEqual([card]);
      expect(readCards(prompt(`\n${TEXT[key]}\n`))).toEqual([card]);
      expect(readCards(prompt(wrapped(TEXT[key])))).toEqual([card]);
    });
    it(`${name} : ni balise ni commande pour l'agent`, () => {
      expect(shown(card)).not.toMatch(/<\/?(?:ledge-|task-|pasted)|ledge (?:task|handover|pr|read|send)|SendMessage|undefined|[{}*⏎]/);
    });
  }

  it('commande / : une puce, sauf un chemin ou un long texte', () => {
    expect(readCards(prompt('/login'))).toEqual([{ shape: 'bubble', type: 'command', text: '/login' }]);
    expect(readCards(prompt('/model opus', { typed: 'person' }))).toEqual([{ shape: 'bubble', type: 'command', text: '/model opus' }]);
    for (const t of ['/home/me/notes.md', '/plan\nune ligne', wrapped('/login'), 'fais /login']) expect(readCards(prompt(t))).toBeNull();
  });

  it('consigne de départ : seulement quand le daemon le dit', () => {
    const text = 'Dessine la page des horaires du musée. Les jours fériés sont à part.';
    expect(readCards(prompt(`Tu es Builder. ${text}`))).toBeNull();
    expect(readCards(prompt(text, { brief: { role: 'constructeur', label: 'Constructeur' } }))).toEqual([{ shape: 'card', type: 'brief', role: 'Constructeur', lead: 'Dessine la page des horaires du musée.', text }]);
    expect(readCards(prompt(`Tes règles\n\n## Mission\n${text}`, { brief: { role: 'x', mission: text } }))).toMatchObject([{ type: 'brief', text }]);
    expect(readCards(prompt(`Tes règles\n\n## Mission\n${TEXT.relief}`, { brief: { role: 'x', mission: TEXT.relief } }))).toMatchObject([{ type: 'relief', of: 'Max' }]);
    expect(readCards(prompt('', { brief: { role: 'relecteur' } }))).toEqual([{ shape: 'card', type: 'brief', role: 'relecteur' }]);
  });
});

describe('what the daemon already read', () => {
  it('a received message: its names apart, its lines back', () => {
    expect(readCards({ kind: 'received', id: 'recv-1-0', at: AT, turn: 1, from: 'Nova', text: '(à Otto, Bix) Un. ⏎ Deux.' })).toEqual([{ shape: 'bubble', type: 'message', from: 'Nova', to: ['Otto', 'Bix'], text: 'Un.\nDeux.' }]);
    expect(readCards({ kind: 'received', id: 'recv-1-0', at: AT, turn: 1, from: 'Nova', text: '(à relire, à tester) Un.' })).toEqual([{ shape: 'bubble', type: 'message', from: 'Nova', text: '(à relire, à tester) Un.' }]);
  });
  it('a long message typed as a pointer: its start, without the command that reads it', () => {
    expect(readCards({ kind: 'received', id: 'recv-1-0', at: AT, turn: 1, from: 'Nova', text: 'Le début … [message de 1200 caractères, 10 lignes : lis-le en entier avec ledge read m0000a2]' })).toEqual([{ shape: 'bubble', type: 'message', from: 'Nova', text: 'Le début…', cut: true }]);
  });
  it('a task, as a notice', () => {
    const body = TEXT.taskIn.replace(/<[^>]*>/g, '');
    expect(readCards(notice(body, { task: 't0000a1', name: 'Otto', summary: body }))).toEqual(readCards(prompt(TEXT.taskIn)));
  });
  it('a task this agent handed over, finished, refused or passed: by itself', () => {
    const out = (taskOp: 'give' | 'pass' | 'done' | 'refuse' | 'cancel', text: string, summary: string) => readCards(notice(text, { task: 't0000a1', taskOp, outgoing: true, name: 'Max', summary }));
    expect(out('give', 'Tâche « Trier » confiée à Max', 'Trier')).toEqual([{ shape: 'card', type: 'taskGiven', to: 'Max', title: 'Trier', opens: task }]);
    expect(out('done', 'Tâche « Trier » rendue à Max (terminée)', 'Trier\nFait.')).toEqual([{ shape: 'card', type: 'taskDone', title: 'Trier', result: 'Fait.', opens: task }]);
    expect(out('pass', 'Tâche « Trier » passée à Max', 'Trier\nDéjà lu.')).toEqual([{ shape: 'card', type: 'taskPassed', to: 'Max', title: 'Trier', note: 'Déjà lu.', opens: task }]);
    expect(out('refuse', 'Tâche « Trier » refusée, rendue à Max', 'Trier\nPas moi.')).toMatchObject([{ type: 'taskRefused', reason: 'Pas moi.' }]);
    expect(out('cancel', 'Tâche « Trier » annulée pour Max', 'Trier')).toMatchObject([{ type: 'taskCancelled', title: 'Trier' }]);
  });
  it('the harness’s notices about other sessions', () => {
    expect(readCards(notice('…', { notice: 'idle', name: 'Nova', summary: 'Tests verts.' }))).toEqual([{ shape: 'line', type: 'peer', notice: 'idle', name: 'Nova', summary: 'Tests verts.' }]);
    expect(readCards(notice('…', { notice: 'delivery', status: 'held', count: 2, recipients: ['Bix'] }))).toEqual([{ shape: 'line', type: 'delivery', status: 'held', count: 2, to: ['Bix'] }]);
    const dropped = { code: 'expired' as const, address: 'PC:Nova', machine: 'PC', days: 7 };
    expect(readCards(notice("Ledge n'a pas pu remettre ton message à PC:Nova (« Bonjour ») : trop tard", { status: 'dropped', name: 'PC:Nova', dropped }))).toEqual([{ shape: 'line', type: 'dropped', to: 'PC:Nova', machine: 'PC', code: 'expired', days: 7, quote: 'Bonjour' }]);
  });
  it('a task’s notice that Ledge no longer words as a task: what it says of the machine first, else its own words, never nothing but tags', () => {
    const opens = { kind: 'task', id: 't-39' };
    const lost = { code: 'task_expired', address: 'PC:Nova', machine: 'PC' } as const;
    expect(readCards(notice('<ledge-task>…</ledge-task>', { task: 't-39', name: 'Ledge', dropped: lost }))).toEqual([{ shape: 'line', type: 'taskLost', to: 'PC:Nova', machine: 'PC', opens }]);
    expect(readCards(notice('…', { task: 't-39', name: 'Ledge', summary: 'abandonnée : PC injoignable' }))).toEqual([{ shape: 'line', type: 'unknown', text: 'abandonnée : PC injoignable', opens }]);
    expect(readCards(notice('…', { task: 't-39', name: 'Ledge' }))).toBeNull();
  });
  it('leaves what has its own row: OpenRig’s blocks, modes, « Rattacher »', () => {
    expect(readCards(notice('x', { rig: { kind: 'openrig', raw: 'x' } }))).toBeNull();
    expect(readCards(notice('x', { mode: { to: 'plan' } }))).toBeNull();
    expect(readCards(notice('x', { adopted: 'pane' }))).toBeNull();
    expect(readCards({ kind: 'received', id: 'r', at: AT, turn: 1, from: 'a@b', text: 'x', rig: { kind: 'message', raw: 'x' } })).toBeNull();
    expect(readCards({ kind: 'reply', id: 'r', at: AT, turn: 1, text: TEXT.taskIn })).toBeNull();
  });
});

describe('the person’s own words never become a card', () => {
  for (const key of Object.keys(TEXT) as (keyof typeof TEXT)[]) {
    it(key, () => {
      const text = TEXT[key];
      expect(readCards(prompt(text, { typed: 'person' }))).toBeNull();
      expect(readCards(prompt(wrapped(text), { typed: 'person' }))).toBeNull();
      expect(readCards(prompt(`Pourquoi je vois ça ?\n${text}`))).toBeNull();
      expect(readCards(prompt(`Pourquoi je vois ça ?\n${wrapped(text)}`))).toBeNull();
      expect(readCards(prompt(`${wrapped(text)}\nPourquoi je vois ça ?`))).toBeNull();
      if (text.startsWith('<')) expect(readCards(prompt(`${text} Pourquoi je vois ça ?`))).toBeNull();
    });
  }
  it('a tag without what Ledge always writes', () => {
    for (const t of ['<ledge-task>x</ledge-task>', '<ledge-message from="Bix">Bonjour</ledge-message>'.replace(' from="Bix"', ''), '<ledge-machine name="a">la balise, pas fermée', 'La balise <ledge-task id="t1" from="a">x</ledge-task>']) expect(readCards(prompt(t))).toBeNull();
  });
  it('a body holding a `<`, which Ledge escapes', () => {
    expect(readCards(prompt(TEXT.taskIn.replace('Ranger', '<b>Ranger</b>')))).toBeNull();
  });
});

describe('a text cut before its closing tag', () => {
  it('reads what is there', () => {
    const long = TEXT.message.replace('Dis-moi', `${'mot '.repeat(3000)}Dis-moi`).slice(0, 8192);
    for (const t of [long, wrapped(long).slice(0, 8192)]) {
      const [card] = readCards(prompt(t), { cut: true })!;
      expect(card).toMatchObject({ type: 'message', from: 'Bix' });
      expect(shown(card!)).not.toContain('<');
    }
    for (const tail of ['</ledge-messa', '<', '</ledge-message']) expect(readCards(prompt(TEXT.message.replace('</ledge-message>', tail)))).toEqual(readCards(prompt(TEXT.message)));
    expect(readCards(prompt(wrapped(TEXT.message).replace(/<\/pasted[\s\S]*$/, '')))).toEqual(readCards(prompt(TEXT.message)));
    expect(readCards(prompt(TEXT.watch.slice(0, -30)))).toMatchObject([{ type: 'job', state: 'event' }]);
    expect(readCards(prompt(TEXT.unknown.slice(0, -20)), { cut: true })).toMatchObject([{ type: 'unknown' }]);
  });
});

describe('several at once', () => {
  it('messages and notifications typed together, in order', () => {
    expect(readCards(prompt(`${TEXT.message} ${TEXT.messageToSeveral}`))!.map(c => c.type === 'message' && c.from)).toEqual(['Bix', 'Nova']);
    expect(readCards(prompt(`${TEXT.jobDone}\n${TEXT.jobFailed}`))!.map(c => c.type === 'job' && c.state)).toEqual(['done', 'failed']);
  });
  it('successful commands join, nothing else does', () => {
    const [done] = readCards(prompt(TEXT.jobDone))!, [failed] = readCards(prompt(TEXT.jobFailed))!, [agent] = readCards(prompt(TEXT.agentDone))!;
    expect([done, failed, agent].map(c => groupable(c!))).toEqual([true, false, false]);
    if (!groupable(done!)) throw new Error('not groupable');
    expect(groupJobs([done])).toBe(done);
    expect(groupJobs([done, done])).toEqual({ shape: 'line', type: 'jobs', names: ['Compte les photos', 'Compte les photos'] });
  });
});

describe('the words', () => {
  const face = (key: keyof typeof TEXT, lang: 'fr' | 'en' = 'fr') => faceOf(readCards(prompt(TEXT[key]))![0]!, lang, 'Nova');
  it('speak to the person, in both languages', () => {
    const on = face('routineChangeOn') as CardFace, onEn = face('routineChangeOn', 'en') as CardFace;
    expect([plainOf(on.head), on.title, on.body, on.opens?.label]).toEqual(['Tu as activé la modification de', 'menu-cantine', 'Lun-ven', 'Ouvrir la routine']);
    expect([plainOf(onEn.head), onEn.body]).toEqual(['You accepted the change to', 'Mon-fri']);
    expect((face('taskLost') as LineFace).head).toEqual(['Résultat perdu : la tâche confiée à ', { b: 'Kai (studio)' }, ' a expiré sur studio']);
    expect(plainOf((face('jobFailed') as LineFace).head)).toBe('Export du catalogue : échec (code 1)');
    expect((face('jobFailed') as LineFace).detail).toEqual([{ text: 'Commande lancée en arrière-plan' }, { text: 'tasks/b7x.output', code: true }]);
    expect((face('jobsPrevious') as LineFace).detail).toEqual([{ text: 'Arrêtées avec la session d’avant.' }]);
    expect((face('watchEnd') as LineFace).second).toBe('Page 8 refusée\nReprise prévue à 9 h');
    expect((face('handover') as CardFace).body).toBe('Contexte rempli à 88 %. Nova écrit d’abord son bilan.');
    expect((face('taskDone') as CardFace).fold).toEqual({ label: 'Lire tout le résultat', task: 't0000a1' });
    expect(face('messageToSeveral')).toMatchObject({ from: 'Nova', to: 'à Otto, Iris et Kai' });
  });
  it('a wording of a later version keeps its sentence, never the command it gives the agent', () => {
    const read = (body: string) => readCards(prompt(`<ledge-task id="t1" from="Otto">${body}</ledge-task>`));
    expect(read('Tâche « Trier » mise en pause par Otto. Reprends-la : ledge task resume t1. (ledge task show t1)')).toMatchObject([{ type: 'unknown', text: 'Tâche « Trier » mise en pause par Otto.' }]);
    expect(read('La file est prête. Lis-la : rig queue show 3. Réponds par SendMessage vers Bix.')).toMatchObject([{ type: 'unknown', text: 'La file est prête.' }]);
    expect(read('Le rig alpha est arrêté.')).toMatchObject([{ text: 'Le rig alpha est arrêté.' }]);
    // Nothing for the person: the type alone.
    expect(read('ledge task resume t1')).toMatchObject([{ type: 'unknown', text: 'task' }]);
  });
  it('a later type never shows a tag, however it is written', () => {
    for (const [t, text] of [
      ['<ledge-alerte a="b">Disque plein.<br/> Libère-le.<x a=1/></ledge-alerte>', 'Disque plein. Libère-le.'],
      ['<ledge-alerte2 niveau=haut>Disque plein.</ledge-alerte2>', 'Disque plein.'],
      ["<ledge-alerte niveau='haut'>Disque plein.</ledge-alerte>", 'Disque plein.'],
      ['<ledge-alerte-disque a="b"/>', 'alerte disque'],
      ['<ledge-alerte a="b"></ledge-alerte>', 'alerte']
    ] as const) expect(readCards(prompt(t)), t).toEqual([{ shape: 'line', type: 'unknown', text }]);
    expect(readCards(prompt('<ledge-alerte a="b"/> Pourquoi je vois ça ?'))).toBeNull();
    // A known type is only ever written with its quotes: one without, even beside a good one, was typed by somebody.
    for (const t of ['<ledge-task id=t1 from=Otto>x</ledge-task>', '<ledge-task id=t1 from="Otto">x</ledge-task>', '<ledge-task id="t1" from=Otto>x</ledge-task>',
      `<ledge-notice to="Nova" code=gone>x</ledge-notice>`, TEXT.taskIn.replace(/ from="[^"]*"/, m => m.replaceAll('"', "'"))]) {
      expect(readCards(prompt(t)), t).toBeNull();
      expect(readCards(prompt(wrapped(t))), t).toBeNull();
    }
  });
  it('a group whose name holds parentheses', () => {
    expect(readCards(prompt(TEXT.broadcast.replace('Atlas', 'Atlas (essais)')))).toMatchObject([{ type: 'broadcast', toProject: 'Atlas (essais)', text: 'Pas de visite demain matin.' }]);
    expect(readCards(prompt(TEXT.messageToSeveral.replace('Otto, Iris, Kai', 'tout le projet Atlas (essais)')))).toMatchObject([{ type: 'message', toProject: 'Atlas (essais)', text: 'La salle verte ferme à 19 h ce jeudi.' }]);
    expect(readCards(prompt(TEXT.messageToSeveral.replace('Kai', 'Kai (PC)')))).toMatchObject([{ to: ['Otto', 'Iris', 'Kai (PC)'] }]);
  });
  it('a text made to be slow to read is read at once', () => {
    const texts = { ...TEXT, later: '<ledge-alerte a=b>Texte (ledge task show t1)</ledge-alerte>', pointer: TEXT.message.replace('</ledge', ' … [message de 12 caractères, 1 ligne : lis-le en entier avec ledge read m1]</ledge') };
    const slow: string[] = [];
    for (const [name, text] of Object.entries(texts)) for (const filler of [' ', '\n\n', '<', '< ', ' (', ' » ', ' : « ', '<summary>', 't', ' …', '[message de ']) {
      const end = text.lastIndexOf('</'), many = filler.repeat(Math.ceil(20_000 / filler.length));
      for (const at of new Set([text.length, Math.max(0, end), Math.floor(text.length / 2)])) {
        const start = performance.now();
        readCards(prompt(text.slice(0, at) + many + text.slice(at)))?.forEach(c => faceOf(c, 'fr', 'Nova'));
        // A few milliseconds in truth; seconds when an expression comes back on its steps.
        if (performance.now() - start > 400) slow.push(`${name} ${JSON.stringify(filler)} @${at}`);
      }
      if (slow.length > 3) break;
    }
    expect(slow).toEqual([]);
  }, 60_000);
  it('a value is never read for marks', () => {
    const f = faceOf({ shape: 'line', type: 'job', about: 'command', name: 'ls *.ts {name}', state: 'done' }, 'fr', 'Nova') as LineFace;
    expect(f.head).toEqual([{ b: 'ls *.ts {name}' }, ' : terminé']);
  });
});
