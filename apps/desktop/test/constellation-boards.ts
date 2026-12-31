import type { Projects, Session, SessionLink, Task } from '@ledge/protocol';

/** Fictional boards of several shapes, for what depends on how full a board is (no count over a name) and for its captures. */
const COLORS = [['jardin', 'Jardin partagé', 'violet'], ['velo', 'Atelier vélo', 'amber'], ['carnet', 'Carnet de recettes', 'green'], ['meteo', 'Station météo du plateau des Hautes Fagnes', 'blue'], ['radio', 'Radio locale', 'pink']] as const;
export const PROJECTS: Projects = { projects: COLORS.map(([id, name, color]) => ({ id, name, color, description: '', repos: [{ machine: 'local', path: `/w/${id}` }] })), rules: [] };
export const projectIdOf = (s: Session): string | null => PROJECTS.projects.find(p => s.cwd === `/w/${p.id}`)?.id ?? null;

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const agent = (name: string, tool: Session['tool'], project: string, state: Session['state'], topic: string, extra: Partial<Session> = {}): Session => ({
  id: `local:${name.toLowerCase()}`, name, tool, cwd: `/w/${project}`, project, title: topic, topic, tmuxSession: `t-${name}`, state, helpers: [], startedAt: ago(300), lastActivityAt: ago(7), source: 'launcher', ...extra
});
const running = (label: string): Partial<Session> => ({ running: [{ tool: 'Bash', label, since: ago(1) }] });
const link = (a: string, b: string, n: number, min: number): SessionLink => ({ a: `local:${a}`, b: `local:${b}`, n, at: ago(min) });
const task = (giver: string, owner: string, state: Task['state'] = 'open', n = 0): Task => ({ id: `${giver}-${owner}-${n}`, title: 'Vérifier les horaires', giver: `local:${giver}`, giverName: giver, owner: `local:${owner}`, ownerName: owner, state, at: ago(20), updatedAt: ago(20), log: [] });

export interface BoardCase { sessions: Session[]; links: SessionLink[]; tasks: Task[] }

const main: BoardCase = {
  sessions: [
    agent('Iris', 'claude', 'jardin', 'working', 'Plan des parcelles de printemps', running('Édite plan.svg')),
    agent('Milo', 'codex', 'jardin', 'waiting_permission', 'Calendrier des semis'),
    agent('Zoé', 'claude', 'jardin', 'working', 'Arrosage automatique : relire la vanne', { asks: true, helpers: [
      { id: 'h1', kind: 'Explore', task: 'Lire la notice', state: 'working' }, { id: 'h2', kind: 'Explore', task: 'Chercher la vanne', state: 'waiting_permission' }, { id: 'h3', kind: 'Plan', task: 'Choisir le débit', state: 'waiting_input' }
    ] }),
    agent('Noé', 'cursor', 'jardin', 'idle', 'Compost'), agent('Léa', 'omp', 'jardin', 'idle', 'Inventaire des outils', { lastActivityAt: ago(82) }),
    agent('Basile', 'claude', 'velo', 'working', 'Réglage des freins à disque', running('pnpm test')), agent('Capucine', 'codex', 'velo', 'idle', 'Commande de chambres à air', { asks: true }),
    agent('Tom', 'agy', 'velo', 'error', 'Page des horaires'), agent('Suzon', 'claude', 'carnet', 'working', 'Tarte aux mirabelles', running('Lit recettes/tarte.md')),
    agent('Paco', 'cursor', 'carnet', 'idle', 'Index par saison', { lastActivityAt: ago(4000) }), agent('Ugo', 'claude', 'none', 'idle', 'Essai libre', { cwd: '/tmp' })
  ],
  links: [link('iris', 'milo', 12, 2), link('iris', 'zoé', 7, 4), link('iris', 'noé', 3, 90), link('milo', 'zoé', 2, 200), link('basile', 'capucine', 24, 1), link('basile', 'iris', 5, 3), link('suzon', 'paco', 4, 140), link('suzon', 'capucine', 1, 60)],
  tasks: [task('basile', 'tom'), task('iris', 'milo', 'taken'), task('iris', 'milo', 'open', 1), task('iris', 'zoé', 'taken'), task('basile', 'capucine')]
};

const NAMES = 'Ada Ben Cléo Dan Eli Fay Gus Hana Ivo Jude Kai Lou Max Nina Otis Pia Quin Rose Sam Tess Uma Vic Wren Xan Yann Zélie Abel Bea Cyr Dora'.split(' ');
const TOPICS = ['Corriger la recherche', 'Relire le guide des semis', 'Préparer la version du mois', 'Page des horaires', 'Rendre la carte plus rapide sur téléphone'];
const TOOLS: Session['tool'][] = ['claude', 'codex', 'cursor', 'omp', 'agy'];
const team = NAMES.map((n, i) => agent(n, TOOLS[i % 5]!, COLORS[[0, 0, 0, 1, 1, 2, 2, 3, 4, 0][i % 10]!]![0], (['working', 'idle', 'working', 'idle', 'waiting_permission', 'idle'] as const)[i % 6]!, TOPICS[i % 5]!, i % 6 === 0 ? running('pnpm test') : { lastActivityAt: ago(i * 9 + 1) }));
const many: BoardCase = {
  sessions: team, tasks: team.flatMap((s, i) => [4, 7].flatMap(k => (i + k < team.length && (i * k) % 12 === 0 ? [task(s.name.toLowerCase(), team[i + k]!.name.toLowerCase(), i % 2 ? 'open' : 'taken')] : []))),
  links: team.flatMap((s, i) => [4, 7, 11].flatMap(k => (i + k < team.length && (i * k) % 3 === 0 ? [{ a: s.id, b: team[i + k]!.id, n: (i * k) % 17 + 1, at: ago((i * 13) % 60) }] : [])))
};

const long: BoardCase = {
  sessions: [
    agent('Bartholomé-des-Grands-Chemins', 'claude', 'meteo', 'working', 'Refaire entièrement la page qui montre les relevés de la nuit, avec les anciennes mesures et leur explication', running('pnpm --filter station exec vitest run test/releves-de-la-nuit.test.ts')),
    agent('Ana', 'codex', 'meteo', 'waiting_permission', 'anticonstitutionnellement/chemin/sans/aucun/espace/vers/le/fichier.ts', { label: 'Celle qui relit' }),
    agent('Clémence-Éléonore', 'cursor', 'meteo', 'idle', 'Une autre tâche au titre vraiment très long qui ne tient pas sur deux lignes du tout'),
    agent('Théodule', 'omp', 'meteo', 'idle', 'Calibrer', { asks: true }), agent('Oscar', 'claude', 'radio', 'idle', 'Grille', { offline: true, machineName: 'portable' })
  ],
  links: [link('ana', 'bartholomé-des-grands-chemins', 128, 1), link('ana', 'théodule', 3, 3)], tasks: [task('ana', 'clémence-éléonore'), task('ana', 'bartholomé-des-grands-chemins', 'taken'), task('ana', 'bartholomé-des-grands-chemins', 'open', 1)]
};

/** Ten agents of short topics in two projects and one without: what an ordinary window opens on, just under the zoom of the details. */
const ordinary: BoardCase = {
  sessions: [
    ...([['Otto', 'waiting_permission', 'Version 0.5, dernières vérifications avant le tag'], ['Nova', 'working', 'Reconnexion après la veille'], ['Pim', 'working', 'Mouvement des robots sur le tableau'], ['Bix', 'idle', 'Documenter le protocole'], ['Echo', 'working', 'Notifications']] as const).map(([n, state, topic]) => agent(n, 'claude', 'jardin', state, topic, n === 'Nova' ? { helpers: [{ id: 'h', kind: 'Explore', task: 'Lire le client', state: 'working' }] } : {})),
    ...([['Luna', 'waiting_input', 'Haut de la page d’accueil'], ['Rio', 'working', 'Accessibilité'], ['Milo', 'working', 'Mise en page sur téléphone'], ['Tess', 'working', 'Relecture des contrastes']] as const).map(([n, state, topic]) => agent(n, 'codex', 'velo', state, topic)),
    agent('Kit', 'claude', 'none', 'idle', 'Essayer une idée', { cwd: '/tmp' })
  ],
  links: [link('nova', 'pim', 4, 3), link('bix', 'nova', 2, 50), link('milo', 'rio', 7, 1)], tasks: [task('nova', 'otto', 'taken'), task('pim', 'otto', 'taken'), task('pim', 'otto', 'open', 1), task('luna', 'rio')]
};

export const BOARDS = { main, many, long, ordinary, one: { sessions: [main.sessions[0]!], links: [], tasks: [] } as BoardCase, none: { sessions: [], links: [], tasks: [] } as BoardCase };
