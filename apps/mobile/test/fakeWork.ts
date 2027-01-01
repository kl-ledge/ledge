// Between agents and missions on the fake PC (docs/contracts/mobile-rework-contract.md, §1, §3, §4): invented data, and the answers the
// daemon would give. The e2e harness speaks it over the real relay; a screen's vitest file may use it directly.
import type {
  BoardCard, PhoneClientMessage, PhoneMissionDetail, PhoneMissionsBoard, PhonePairDetail, PhonePairsState, PhoneServerMessage, PhoneSession
} from '@ledge/protocol';

const DAY = '2026-10-20';
const at = (hhmm: string) => `${DAY}T${hhmm}:00.000Z`;

const session = (id: string, name: string, x: Partial<PhoneSession> = {}): PhoneSession => ({
  id, name, tool: 'claude', project: 'boutique', title: `${name} · boutique`, state: 'idle', helpers: [], startedAt: at('07:00'), lastActivityAt: at('08:00'), unread: false, ...x
});
/** The sessions the links and the missions name. Ana's last reply ends with a question. */
export const WORK_SESSIONS: PhoneSession[] = [
  session('w1', 'Ana', { unread: true, asks: { text: 'Je garde le bouton en haut de la page, ou je le descends sous le total ?' } }),
  session('w2', 'Basile', { state: 'working' }),
  session('w3', 'Chloé', { tool: 'codex' })
];

export interface FakeWork {
  /** What `pairs.watch` answers. */
  pairs: PhonePairsState;
  /** Each pair's detail, by `<a>|<b>` with a < b. */
  details: Record<string, Omit<PhonePairDetail, 'type' | 'rid'>>;
  board: PhoneMissionsBoard;
  /** Each card's detail, by its id. */
  missions: Record<string, Omit<PhoneMissionDetail, 'type' | 'rid' | 'id'>>;
  /** What the phone asked for (`mission.request`, `mission.note`), in order. */
  acts: Extract<PhoneClientMessage, { type: 'mission.request' | 'mission.note' }>[];
  /** Set: each of these acts fails with this word, as when OpenRig refuses it. */
  refuse?: string;
}

const COORD = 'coord-agent@boutique', FRONT = 'dev-front@boutique', REVIEW = 'relecture@boutique';
const CARDS: BoardCard[] = [
  { id: 'card-pay', column: 'mine', kind: 'question', since: at('07:50'), title: 'Paiement en trois fois', mission: 'paiement', asks: ['ask-pay'], updates: 0, lead: COORD,
    holder: { seat: FRONT }, waitsOn: { kind: 'question', text: 'Faut-il montrer les frais avant le choix de la carte ?', at: at('07:50') } },
  { id: 'card-denied', column: 'mine', kind: 'permission', since: at('07:40'), title: 'Nettoyer les images', asks: [], updates: 0, holder: { seat: REVIEW },
    waitsOn: { kind: 'nobody', text: 'Bash : rm -r public/old' }, denied: { tool: 'Bash', text: 'rm -r public/old', reason: 'Supprime des fichiers suivis', at: at('07:40') } },
  { id: 'card-stock', column: 'waiting', kind: 'held', since: at('07:20'), title: 'Alerte de stock bas', asks: [], updates: 0, holder: { seat: REVIEW },
    waitsOn: { kind: 'row', text: 'La relecture du panier', holder: REVIEW, state: 'in-progress' } },
  { id: 'card-cart', column: 'running', kind: 'working', since: at('07:30'), title: 'Panier sur petit écran', mission: 'panier', asks: [], updates: 1, lead: COORD,
    holder: { seat: FRONT, activity: 'working' }, fact: 'Le total reste visible en bas', mockups: 1, news: { id: 'news-1', by: FRONT, title: 'Première version prête', at: at('07:58') } },
  { id: 'card-search', column: 'delivered', kind: 'delivered', since: at('06:30'), title: 'Recherche par couleur', asks: [], updates: 0, holder: { seat: REVIEW }, fact: 'Livré avec ses tests' }
];
const SEATS = [{ seat: FRONT, session: 'w1' }, { seat: REVIEW, session: 'w2' }, { seat: COORD }];

/** A PC where three agents talk and five missions are on the board, one of each situation. Each call gives a fresh copy. */
export function fakeWork(): FakeWork {
  const plain = (title: string): FakeWork['missions'][string] => ({
    thread: [{ at: at('07:10'), by: COORD, text: `${title} : à faire`, kind: 'handoff', to: FRONT }],
    tasks: [], request: { at: at('07:05'), text: title, followups: [], answers: [] }, reports: [], seats: SEATS, proofs: []
  });
  return structuredClone<FakeWork>({
    pairs: { type: 'pairs.state', day: DAY, links: [{ a: 'w1', b: 'w2', n: 3, at: at('07:55'), open: 1 }, { a: 'w2', b: 'w3', n: 0, at: at('07:15'), open: 1 }] },
    details: {
      'w1|w2': {
        messages: [
          { id: 'w2/m3', from: 'w2', to: 'w1', at: at('07:55'), text: 'Le total passe sous le pli sur un écran de 360 px.\n\n- haut : bien\n- bas : à revoir' },
          { id: 'w1/m2', from: 'w1', to: 'w2', at: at('07:45'), summary: 'Panier à relire', text: 'Le panier est prêt, tu peux le relire.' },
          { id: 'w2/m1', from: 'w2', to: 'w1', at: at('07:35'), text: 'Je prends la relecture dès que tu as fini.' }
        ],
        tasks: [
          { id: 't-review', title: 'Relire le panier', giver: 'w1', giverName: 'Ana', owner: 'w2', ownerName: 'Basile', state: 'taken', text: 'Regarder surtout les petits écrans.', at: at('07:45'), updatedAt: at('07:46'),
            log: [{ at: at('07:45'), op: 'give', by: 'Ana' }, { at: at('07:46'), op: 'take', by: 'Basile' }] },
          { id: 't-colors', title: 'Vérifier les couleurs', giver: 'w2', giverName: 'Basile', owner: 'w1', ownerName: 'Ana', state: 'done', result: 'Contraste suffisant partout.', at: at('07:10'), updatedAt: at('07:30'),
            log: [{ at: at('07:10'), op: 'give', by: 'Basile' }, { at: at('07:12'), op: 'take', by: 'Ana' }, { at: at('07:30'), op: 'done', by: 'Ana' }] }
        ]
      },
      'w2|w3': {
        messages: [],
        tasks: [{ id: 't-data', title: 'Préparer un jeu de commandes', giver: 'w2', giverName: 'Basile', owner: 'w3', ownerName: 'Chloé', state: 'open', at: at('07:15'), updatedAt: at('07:15'), log: [{ at: at('07:15'), op: 'give', by: 'Basile' }] }]
      }
    },
    board: {
      type: 'missions.board', openrig: 'ok', cards: CARDS, missions: [{ id: 'paiement', title: 'Paiement en trois fois' }, { id: 'panier', title: 'Panier sur petit écran' }],
      coordinator: { seat: COORD, state: 'ready', handling: 1 }, readAt: at('08:00')
    },
    missions: {
      ...Object.fromEntries(CARDS.map(c => [c.id, plain(c.title)])),
      'card-cart': {
        thread: [
          { at: at('07:30'), by: COORD, text: 'Reprendre le panier pour les petits écrans.', kind: 'handoff', to: FRONT },
          { at: at('07:45'), by: FRONT, text: 'Le total reste visible en bas', kind: 'note' }
        ],
        tasks: [
          { id: 'row-1', title: 'Écrire la page', seat: FRONT, state: 'running', kind: 'working', at: at('07:30'), text: 'Le total reste visible en bas' },
          { id: 'row-2', title: 'Relire la page', seat: REVIEW, state: 'waiting', at: at('07:31') }
        ],
        request: { at: at('07:25'), text: 'Le panier est illisible sur mon téléphone.', followups: [{ at: at('07:40'), text: 'Garde le bouton de paiement.' }], answers: [{ at: at('07:42'), question: 'On garde les vignettes ?', text: 'Oui, plus petites.' }] },
        reports: [{ id: 'news-1', at: at('07:58'), by: FRONT, title: 'Première version prête', text: '## Fait\n\nLe total reste visible.\n\n## Reste\n\nLa relecture.', unseen: true }],
        seats: SEATS, proofs: [{ kind: 'evidence', label: 'Panier', ref: 'docs/mockups/panier.html' }]
      }
    },
    acts: []
  });
}

/** What the PC answers to `m`, in order; null when `m` is not about the agents' exchanges or the missions. */
export function answerWork(w: FakeWork, m: PhoneClientMessage): PhoneServerMessage[] | null {
  switch (m.type) {
    case 'pairs.watch': return [w.pairs];
    case 'pair.show': {
      const d = w.details[[m.a, m.b].sort().join('|')];
      return [{ type: 'pair.detail', rid: m.rid, ...(d ?? { messages: [], tasks: [], error: 'unknown_session' as const }) }];
    }
    case 'missions.watch': return [w.board];
    case 'mission.show': return [{ type: 'mission.detail', rid: m.rid, id: m.id, ...(w.missions[m.id] ?? { thread: [], tasks: [], reports: [], seats: [], proofs: [], error: 'unknown_card' }) }];
    case 'mission.request': case 'mission.note':
      w.acts.push(m);
      return [
        { type: 'operation.result', op: m.op, status: 'received' },
        { type: 'mission.done', op: m.op, ok: !w.refuse, ...(w.refuse ? { error: w.refuse } : {}) },
        { type: 'operation.result', op: m.op, status: w.refuse ? 'failed' : 'applied' }
      ];
    default: return null;
  }
}
