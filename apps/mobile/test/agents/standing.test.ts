import { describe, expect, it } from 'vitest';
import type { PhoneTask } from '@ledge/protocol';
import { PhoneSessionSchema } from '@ledge/protocol';
import { decisionsOf, homeGroups, waitingCount } from '../../src/agents/groups';
import { doingOf, isCommand, viewOf } from '../../src/agents/standing';
import { pending, session, T } from '../model/fixtures';

const NOW = Date.parse(T);
const view = (extra: Parameters<typeof session>[1], decision?: PhoneTask) => viewOf(session('a', extra), NOW, decision);
const decision = (giver: string, title = 'Quelle base choisir ?'): PhoneTask => ({ id: `t-${giver}`, title, giver, owner: 'ledge', state: 'todo', at: T, updatedAt: T }) as unknown as PhoneTask;

describe('what an agent\'s row says', () => {
  it('a permission: « Autorisation demandée », a shell command never quoted, a file named', () => {
    expect(view({ state: 'waiting_permission', pending: pending({ text: 'pnpm test', tool: 'Bash' }) })).toMatchObject({ standing: 'waiting', tone: 'permission', text: 'Autorisation demandée\u00a0: Commande' });
    expect(view({ state: 'waiting_permission', pending: pending({ text: '/home/x/shop/src/cart.ts', tool: 'Edit' }) })).toMatchObject({ tone: 'permission', text: 'Autorisation demandée\u00a0: Modification de cart.ts' });
    expect(view({ state: 'waiting_permission' })).toMatchObject({ standing: 'waiting', tone: 'permission', text: 'Autorisation demandée' });
  });

  it('a question: its words, whole; a plan; an MCP form; a question with no text yet', () => {
    expect(view({ state: 'waiting_input', pending: pending({ kind: 'question', text: 'Quelle taille de vignette ?' }) })).toMatchObject({ standing: 'waiting', tone: 'ask', text: 'Quelle taille de vignette ?' });
    expect(view({ state: 'waiting_permission', pending: pending({ kind: 'plan', text: '# Plan' }) })).toMatchObject({ tone: 'permission', text: 'Plan à valider' });
    expect(view({ state: 'waiting_input', pending: pending({ kind: 'question', text: 'Donne ton pays', mcp: { server: 'geo', mode: 'form' } as never }) })).toMatchObject({ tone: 'ask', text: 'Donne ton pays' });
    expect(view({ state: 'waiting_input' })).toMatchObject({ standing: 'waiting', tone: 'ask', text: 'Une question t’attend' });
  });

  it('a question: the question itself, not what comes before it, and the first of a form', () => {
    const asks = (text: string, extra = {}) => view({ state: 'waiting_input', pending: pending({ kind: 'question', text, ...extra }) }).text;
    expect(asks('Deux pistes tiennent. Laquelle gardes-tu ?')).toBe('Laquelle gardes-tu ?');
    expect(asks('## Le choix\n\nDeux pistes tiennent.\n\n**Laquelle gardes-tu ?**')).toBe('Laquelle gardes-tu ?');
    expect(asks('Laquelle gardes-tu ?\nLa bleue\nLa verte')).toContain('Laquelle gardes-tu ?');
    expect(asks('Couleur', { questions: [{ id: '1', question: 'Quelle couleur ?', options: [] }, { id: '2', question: 'Quelle taille ?', options: [] }] })).toBe('Quelle couleur ?');
  });

  const ran = (label: string, min: number) => ({ id: label, label, since: new Date(NOW - min * 60_000).toISOString() });
  it('at rest with a script still running: at work, the newest one named, since it was launched', () => {
    const background = [ran('Suite complète', 12), ran('Serveur de dev', 4)];
    expect(view({ background, lastReply: { text: 'Je lance la suite.', at: T } })).toEqual({ standing: 'working', text: 'Je lance la suite.', script: { label: 'Serveur de dev', others: 1 }, since: background[1]!.since });
    expect(view({ background: [background[0]!] })).toMatchObject({ text: '', script: { label: 'Suite complète', others: 0 } });
    expect(view({ background: [] })).toMatchObject({ standing: 'free', text: 'Disponible' });
  });
  it('a script never hides what waits on the person, what the agent does, its error nor its end', () => {
    const background = [ran('Suite complète', 12)];
    expect(view({ background, state: 'waiting_permission', pending: pending() }).standing).toBe('waiting');
    expect(view({ background, asks: { text: 'Je publie ?' } })).toMatchObject({ standing: 'waiting', text: 'Je publie ?' });
    expect(view({ background }, decision('a'))).toMatchObject({ standing: 'waiting' });
    for (const state of ['working', 'error', 'exited', 'starting', 'waiting_permission'] as const) expect(view({ background, state }), state).not.toHaveProperty('script');
    expect(view({ background, state: 'working' }).standing).toBe('working');
    expect(view({ background, state: 'exited' }).standing).toBe('ended');
  });

  it('the daemon\'s question is shown as it comes', () => {
    expect(view({ asks: { text: '…la suite. Je pousse `main` ?' } }).text).toBe('…la suite. Je pousse `main` ?');
  });

  it.each([
    ['its last sentence, not its first line', 'J’ai relu le panier. Le total tient compte des remises.', 'Le total tient compte des remises.'],
    ['no title alone, no rule', '## Panier\n\nLe total est juste.\n\n---\n\n## Suite', 'Le total est juste.'],
    ['no bold line used as a title', 'Le total est juste.\n\n**Suite**', 'Le total est juste.'],
    ['no table', 'Le total est juste partout.\n\n| Cas | Total |\n|---|---|\n| a | 12 |', 'Le total est juste partout.'],
    ['no code', 'Le total est juste partout.\n\n```sh\npnpm test\n```', 'Le total est juste partout.'],
    ['no line that only announces a table', 'Le total est juste partout. Voici le détail :\n\n| a | b |\n|---|---|', 'Le total est juste partout.'],
    ['a sentence too short to say anything brings the one before', 'Le total est juste. Voilà !', 'Le total est juste. Voilà !'],
    ['a sentence wrapped on two lines', 'Le total tient\ncompte des remises.', 'Le total tient compte des remises.'],
    ['the last item of a list', '1. Le total est juste.\n2. La page `cart.ts` est en ligne.', 'La page cart.ts est en ligne.'],
    ['nothing but a title', '## Panier', 'Disponible'],
    ['a bold line alone is what it says', '## Panier\n\n**Prêt à fusionner**', 'Prêt à fusionner'],
    ['an image says nothing', 'Le total est juste partout.\n\n![capture](shots/a.png)', 'Le total est juste partout.'],
    ['an image in a sentence goes, a link keeps its words', 'Voir ![capture](a.png) la [page du panier](b.html) en ligne.', 'Voir la page du panier en ligne.'],
    ['a quotation is someone else\'s', 'Le total est juste partout.\n\n> Et la remise ?\n> Elle compte.', 'Le total est juste partout.'],
    ...['Le total tient compte des remises, p. ex. celle de mars.', 'Relu avec M. Martin ce matin.', 'Il reste env. trois écrans à revoir.', 'Un format lisible (ex. une liste) suffit ici.', 'Use a short name, e.g. cart or i.e. the page.']
      .map(t => ['no cut after an abbreviation', `Tout est relu. ${t}`, t])
  ])('its last words: %s', (_what, text, shown) => { expect(view({ lastReply: { text, at: T } }).text).toBe(shown); });

  it('a reply the PC cut has lost its end: its first sentence, not one from the middle', () => {
    expect(view({ lastReply: { text: `Le total est juste partout. ${'Une phrase du milieu est ici. '.repeat(80)}`.slice(0, 2048), at: T } }).text).toBe('Le total est juste partout.');
  });

  it('a reply the PC cut, with how it ends: its last sentence, as if it were whole', () => {
    const cut = (tail: string) => view({ lastReply: { text: `Le total est juste partout. ${'Une phrase du milieu est ici. '.repeat(80)}`.slice(0, 2048), tail, at: T } }).text;
    expect(cut('La page est relue.\n\n## Suite\n\nIl reste la remise à vérifier.')).toBe('Il reste la remise à vérifier.');
    // It may start inside a block of code, whose closing mark then comes first.
    expect(cut('pnpm test\n```\n\nIl reste la remise à vérifier.')).toBe('Il reste la remise à vérifier.');
    expect(cut('Il reste la remise à vérifier.\n\n```sh\npnpm test\n```')).toBe('Il reste la remise à vérifier.');
    // Nothing to say in it, or the middle of one endless sentence: the first one, as from an older PC.
    expect(cut('| a | 12 |\n| b | 13 |')).toBe('Le total est juste partout.');
    expect(cut('mot sans fin '.repeat(60).slice(0, 600))).toBe('Le total est juste partout.');
  });

  it('a decision\'s age is the decision\'s, not the agent\'s last move', () => {
    const asked = { ...decision('a'), at: '2026-10-14T07:00:00.000Z' };
    expect(view({ state: 'working', lastActivityAt: T }, asked).since).toBe('2026-10-14T07:00:00.000Z');
    expect(view({ lastActivityAt: T, asks: { text: 'On y va ?' } }).since).toBe(T);
  });

  it('a question put in plain words (`asks`): the agent waits, its question in the row; not while it works nor once ended', () => {
    const asks = { text: 'Je garde les deux colonnes ?' };
    expect(view({ asks, lastReply: { text: 'Fini. Je garde les deux colonnes ?', at: T } })).toMatchObject({ standing: 'waiting', tone: 'ask', text: 'Je garde les deux colonnes ?' });
    expect(view({ asks, state: 'working' }).standing).toBe('working');
    expect(view({ asks, state: 'exited', exitedAt: T }).standing).toBe('ended');
  });

  it('a decision put to Ledge: the agent waits, whatever it does meanwhile, the decision in the row', () => {
    expect(view({ state: 'working' }, decision('a'))).toMatchObject({ standing: 'waiting', tone: 'ask', text: 'Quelle base choisir ?' });
    expect(view({ state: 'exited' }, decision('a')).standing).toBe('waiting');
  });

  it('at work: its last words, and what it does; between two tools « Réfléchit »', () => {
    expect(view({ state: 'working', lastReply: { text: '## Le panier\n\nJe **refais** `cart.ts`.', at: T }, doing: { tool: 'Read', label: 'src/cart.ts', since: T } }))
      .toMatchObject({ standing: 'working', text: 'Je refais cart.ts.', doing: { verb: 'Lecture', detail: 'cart.ts' } });
    expect(view({ state: 'working' })).toMatchObject({ standing: 'working', text: '', doing: { verb: 'Réfléchit', detail: '' } });
  });

  it('free, in error, ended', () => {
    expect(view({ lastReply: { text: '- **Terminé** : la page est en ligne.', at: T } })).toMatchObject({ standing: 'free', text: 'Terminé : la page est en ligne.' });
    expect(view({})).toMatchObject({ standing: 'free', text: 'Disponible' });
    expect(view({ state: 'error', lastReply: { text: 'Ok.', at: T } })).toMatchObject({ standing: 'error', text: 'Erreur' });
    expect(view({ state: 'exited', exitedAt: T })).toMatchObject({ standing: 'ended', text: expect.stringMatching(/^Terminée à \d\d:\d\d$/) });
    expect(view({ state: 'exited' })).toMatchObject({ text: 'Terminée' });
  });

  it('the field is read from the wire, and an older PC sends none', () => {
    expect(PhoneSessionSchema.parse({ ...session('a'), asks: { text: 'On y va ?' } }).asks).toEqual({ text: 'On y va ?' });
    expect(PhoneSessionSchema.parse(session('a'))).not.toHaveProperty('asks');
    expect(PhoneSessionSchema.safeParse({ ...session('a'), asks: { text: 'x'.repeat(401) } }).success).toBe(false);
  });
});

describe('what an agent does, in words', () => {
  const doing = (tool: string, label: string) => doingOf({ doing: { tool, label, since: T } });

  it.each([
    ['Bash', 'grep -rn panier src | head'], ['Bash', 'CI=1 pnpm test'], ['Bash', './run.sh --all'], ['Bash', 'Bash'], ['bash', ''], ['exec_command', 'make build'], ['Bash', 'node x.mjs'], ['mcp__geo__find', '{"q":"a"}'],
    ['PowerShell', 'Get-ChildItem -Path src'], ['PowerShell', 'Get-Process'], ['PowerShell', 'Remove-Item .\\dist'], ['Bash', 'Rscript --vanilla plot.R'], ['Bash', 'Tools\\build.exe']
  ])('%s « %s » is only « Commande »', (tool, label) => { expect(doing(tool, label)).toEqual({ verb: 'Commande', detail: '' }); });

  it('a sentence the agent wrote for its command is kept', () => {
    expect(doing('bash', 'Vérifier la page du panier')).toEqual({ verb: 'Commande', detail: 'Vérifier la page du panier' });
  });

  it('a file tool names its file, a search what it seeks, a message its words, a sub-agent its task', () => {
    expect(doing('Edit', '/w/shop/src/cart.ts')).toEqual({ verb: 'Modification', detail: 'cart.ts' });
    expect(doing('Write', 'Write docs/notes.md')).toEqual({ verb: 'Création', detail: 'notes.md' });
    expect(doing('apply_patch', 'src/a.ts, src/b.ts')).toEqual({ verb: 'Modification', detail: 'a.ts, b.ts' });
    expect(doing('WebSearch', '{"query":"prix"}')).toEqual({ verb: 'Recherche', detail: '' });
    expect(doing('SendMessage', 'Panier prêt')).toEqual({ verb: 'Message', detail: 'Panier prêt' });
    expect(doing('Agent', 'Relire le panier')).toEqual({ verb: 'Sous-agent', detail: 'Relire le panier' });
  });

  it('a sentence is no command', () => {
    expect(isCommand('Bash', 'Lancer les tests')).toBe(false);
    expect(isCommand('PowerShell', 'Lancer le sous-projet et ses tests - sans la page')).toBe(false);
    expect(isCommand('Bash', 'FOO=1 run')).toBe(true);
  });
});

describe('the home\'s groups', () => {
  const PROJECTS = [{ id: 'shop', name: 'shop', color: 'green' as const }, { id: 'site', name: 'site', color: 'blue' as const }];
  const inShop = { project: 'shop', projectId: 'shop' };
  const fleet = [
    session('free1', { ...inShop, startedAt: '2026-10-14T08:00:00.000Z' }),
    session('work', { ...inShop, state: 'working', startedAt: '2026-10-14T08:01:00.000Z' }),
    session('gone', { ...inShop, state: 'exited', startedAt: '2026-10-14T08:02:00.000Z' }),
    session('asks', { ...inShop, asks: { text: 'On y va ?' }, startedAt: '2026-10-14T08:03:00.000Z' }),
    session('free2', { ...inShop, startedAt: '2026-10-14T08:04:00.000Z' }),
    session('perm', { ...inShop, state: 'waiting_permission', pending: pending(), startedAt: '2026-10-14T08:05:00.000Z' }),
    session('site1', { project: 'site', projectId: 'site', startedAt: '2026-10-14T08:06:00.000Z' }),
    session('seat', { project: 'shop', rig: { name: 'atelier-x', role: 'dev' }, asks: { text: 'Je pousse ?' } })
  ];
  const ids = (g: { rows: { session: { id: string } }[] } | undefined) => g?.rows.map(r => r.session.id);

  it('by project: those who wait, at work, free, ended; inside a state, the order the person keeps', () => {
    const kept = { projects: PROJECTS, order: { shop: ['free2', 'free1', 'perm', 'asks', 'gone', 'work'] } };
    const groups = homeGroups(fleet, { now: NOW, projects: PROJECTS, kept });
    expect(groups.map(g => g.id)).toEqual(['project:shop', 'project:site', 'rig:atelier-x']);
    expect(ids(groups[0])).toEqual(['perm', 'asks', 'work', 'free2', 'free1', 'gone']);
    expect(groups[0]!.kept).toEqual(['free2', 'free1', 'perm', 'asks', 'gone', 'work']);
    expect(groups[0]!.color).toBe('#10b981');
  });

  it('a PC that sends neither projects nor an order still lists its agents, by project name', () => {
    const groups = homeGroups([session('b', { project: 'shop' }), session('a', { project: 'shop', state: 'working' })], { now: NOW, projects: [], kept: null });
    expect(groups.map(g => [g.name, ids(g)])).toEqual([['shop', ['a', 'b']]]);
    expect(groups[0]!.color).toBeUndefined();
  });

  it('counts those who wait, one each: a rig\'s seat too, and a session no longer listed whose decision is open', () => {
    const byId = new Map(fleet.map(s => [s.id, s]));
    expect(waitingCount(byId, new Map())).toBe(3);
    expect(waitingCount(byId, new Map([['work', decision('work')], ['perm', decision('perm')]]))).toBe(4);
    // The badge leaves out what OpenRig's own counts, but not a decision of that same session.
    expect(waitingCount(byId, new Map(), new Set(['perm']))).toBe(2);
    expect(waitingCount(byId, new Map([['perm', decision('perm')]]), new Set(['perm']))).toBe(3);
    expect(waitingCount(byId, new Map([['gone', decision('gone')]]))).toBe(4);
    // A routine's item, whose giver is Ledge itself, is no session's decision.
    expect([...decisionsOf([decision('ledge'), decision('gone')]).keys()]).toEqual(['gone']);
  });
});
