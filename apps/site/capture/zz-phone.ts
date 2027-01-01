// The phone app's world for its captures: two made-up projects, their agents, what these say to each other, their mockups and
// missions, in French or in English (ZZ_LANG=en). The site's media (zz-phone-video.spec.ts) and the phone's « What's up ? » clips
// (docs/whats-up) tell their story in it. It runs from apps/mobile/e2e, where run-phone.sh copies it. Everything here is invented.
import { expect, type Browser, type CDPSession, type Locator, type Page } from '@playwright/test';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { DEFAULT_DEVICE_PREFS, type BoardCard, type HumanAsk, type PhoneClientMessage, type PhoneHarnessUsage, type PhonePairDetail, type PhoneRoutine, type PhoneServerMessage, type PhoneSession, type RigGraph, type RigSeat, type ThreadItem } from '@ledge/protocol';
import { copyFor } from '../src/copy';
import { createDeviceCheck } from '../test/fakePc';
import { evidenceKey, fakeMockups, type FakeMockups } from '../test/fakeMockups';
import { fakeWork, type FakeWork } from '../test/fakeWork';
import { kernel, kernelGraph, openrig, seat } from '../test/model/openrig-fixtures';
import { startHarness, type Harness } from './harness';
import { EN, L, LEDGE_VERSION } from './zz-rec';

export const copy = copyFor(EN ? 'en' : 'fr');
export const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

// ── The mockups ──
type Look = { brand: string; title: string; text: string; button: string; done: string; rows: readonly (readonly [string, string])[]; colors: readonly [bg: string, ink: string, accent: string, soft: string]; name: string };
const LOOKS = {
  panier: { brand: L('Boutique', 'Shop'), name: L('Panier, total en bas', 'Cart, total at the bottom'), title: L('Ton panier', 'Your cart'), text: L('Trois articles, livrés jeudi.', 'Three items, delivered on Thursday.'), button: L('Commander, 48 €', 'Order, €48'), done: L('Commande passée', 'Order placed'), rows: L([['Bol bleu', '16 €'], ['Théière en grès', '24 €'], ['Deux tasses', '8 €'], ['Livraison', 'offerte'], ['Code promo', 'ajouter']], [['Blue bowl', '€16'], ['Stoneware teapot', '€24'], ['Two cups', '€8'], ['Delivery', 'free'], ['Promo code', 'add']]), colors: ['#fff8ef', '#3b2417', '#b4431f', '#f3d9bd'] },
  fiche: { brand: L('Boutique', 'Shop'), name: L('Fiche avec les avis', 'Product page with reviews'), title: L('Théière en grès', 'Stoneware teapot'), text: L('4 étoiles sur 5, d’après 28 avis.', '4 stars out of 5, from 28 reviews.'), button: L('Voir tous les avis', 'See every review'), done: L('28 avis', '28 reviews'), rows: L([['Garde bien la chaleur', '★★★★★'], ['Très jolie', '★★★★'], ['Un peu lourde', '★★★']], [['Keeps the heat well', '★★★★★'], ['Very pretty', '★★★★'], ['A little heavy', '★★★']]), colors: ['#f2f7f1', '#1d3326', '#2f6b45', '#cfe3cf'] },
  partage: { brand: L('Carnet', 'Notebook'), name: L('Partager une note', 'Share a note'), title: L('Partager cette note', 'Share this note'), text: L('Le lien dure sept jours.', 'The link lasts seven days.'), button: L('Copier le lien', 'Copy the link'), done: L('Lien copié', 'Link copied'), rows: L([['Lecture seule', 'oui'], ['Peut modifier', 'non'], ['Expire dans', '7 jours']], [['Read only', 'yes'], ['Can edit', 'no'], ['Expires in', '7 days']]), colors: ['#f1f4fb', '#1c2844', '#3557b0', '#cfdaf3'] },
  paiement: { brand: L('Boutique', 'Shop'), name: L('Paiement, petit écran', 'Payment, small screen'), title: L('Paiement', 'Payment'), text: L('Une seule colonne, du nom jusqu’au bouton.', 'A single column, from the name to the button.'), button: L('Payer 48 €', 'Pay €48'), done: L('Payé', 'Paid'), rows: L([['Nom', 'Camille'], ['Carte', '•••• 4242'], ['Expire', '04/29'], ['Total', '48 €']], [['Name', 'Camille'], ['Card', '•••• 4242'], ['Expires', '04/29'], ['Total', '€48']]), colors: ['#fdf3f0', '#40201a', '#a33a2a', '#f0cfc6'] },
  adresse: { brand: L('Boutique', 'Shop'), name: L('Adresse repliée', 'Folded address'), title: L('Livrer à la maison', 'Deliver to my home'), text: L('L’adresse tient sur une ligne.', 'The address fits on one line.'), button: L('Changer', 'Change'), done: L('Modifiée', 'Changed'), rows: L([['Maison', '12, rue des Lilas'], ['Jour', 'jeudi']], [['Home', '12 Lilac Street'], ['Day', 'Thursday']]), colors: ['#eef5f6', '#173038', '#1f6f80', '#c4dee3'] },
  printemps: { brand: L('Boutique', 'Shop'), name: L('Page du printemps', 'Spring page'), title: L('Le printemps arrive', 'Spring is coming'), text: L('Douze nouveautés pour la table et le jardin.', 'Twelve new things for the table and the garden.'), button: L('Découvrir', 'Discover'), done: L('12 nouveautés', '12 new items'), rows: L([['Vases du matin', '18 €'], ['Pots de jardin', '22 €'], ['Nappe claire', '30 €']], [['Morning vases', '€18'], ['Garden pots', '€22'], ['Light tablecloth', '€30']]), colors: ['#f0f7e9', '#213915', '#4c7d22', '#cfe6b8'] }
} as const satisfies Record<string, Look>;
export type MockupName = keyof typeof LOOKS;
const html = (k: MockupName): string => {
  const m: Look = LOOKS[k], [bg, ink, accent, soft] = m.colors;
  return `<!doctype html><html lang="${EN ? 'en' : 'fr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${m.name}</title><style>*{box-sizing:border-box}body{margin:0;background:${bg};color:${ink};font:16px/1.45 system-ui,sans-serif;padding-bottom:96px}nav{display:flex;justify-content:space-between;padding:16px 20px;font-weight:700;border-bottom:1px solid ${soft}}nav i{width:24px;height:12px;border:solid ${ink};border-width:2px 0}main{padding:20px}h1{font-size:30px;line-height:1.1;margin:0 0 8px}p{margin:0 0 20px}.a{display:flex;gap:14px;align-items:center;min-height:60px;padding:12px 0;border-top:1px solid ${soft}}.a i{width:72px;height:72px;border-radius:12px;background:linear-gradient(135deg,${soft},${accent}55)}.a b{flex:1}footer{position:fixed;inset:auto 0 0;padding:14px 20px;background:${bg};border-top:1px solid ${soft}}button{width:100%;min-height:52px;border:0;border-radius:14px;background:${accent};color:#fff;font:600 17px system-ui,sans-serif}</style></head>`
    + `<body><nav>${m.brand}<i></i></nav><main><h1>${m.title}</h1><p>${m.text}</p>${m.rows.map(([a, b], i) => `<div class="a">${(k === 'panier' || k === 'printemps') && i < 3 ? '<i></i>' : ''}<b>${a}</b>${b}</div>`).join('')}</main><footer><button>${m.button}</button></footer><script>document.querySelector('button').onclick=e=>{e.target.textContent=${JSON.stringify(m.done)}}</script></body></html>`;
};
type Files = Record<string, string | Buffer>;
/** Each mockup and its screenshot, as an agent leaves them in `docs/mockups/`. */
async function drawn(browser: Browser): Promise<Record<MockupName, Files>> {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 560 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage(), out = {} as Record<MockupName, Files>;
  for (const k of Object.keys(LOOKS) as MockupName[]) {
    await page.setContent(html(k));
    out[k] = { [`${k}.html`]: html(k), [`${k}.png`]: await page.screenshot() };
  }
  await ctx.close();
  return out;
}
/** Each session's and each card's own mockups: one fake disk for each, its answers followed by the request or the key they name. */
function disks(h: Harness, files: Record<MockupName, Files>, of: Record<string, readonly MockupName[]>, cardOf: Record<string, readonly [MockupName, string]>): FakeMockups {
  const byKey = new Map<string, FakeMockups>(), byRid = new Map<string, FakeMockups>(), all = new Map<string, FakeMockups>();
  const disk = (id: string, names: readonly MockupName[], giver?: string) => {
    let host: FakeMockups | undefined;
    host = fakeMockups(m => {
      if (m.type === 'mockups.listing') for (const i of m.items) for (const k of [i.key, ...(i.shots ?? []).map(s => s.key)]) byKey.set(k, host!);
      void h.pc.send(m).catch(() => {});
    }, Object.assign({}, ...names.map(n => files[n])) as Files, names.map(n => `${n}.html`), giver ? [giver] : undefined);
    all.set(id, host);
  };
  disk('', []);
  for (const [id, names] of Object.entries(of)) disk(id, names);
  for (const [id, [name, giver]] of Object.entries(cardOf)) disk(id, [name], giver);
  const none = all.get('')!;
  return {
    receive(m) {
      const host = m.type === 'mockups.list' ? all.get('session' in m.of ? m.of.session : m.of.card) ?? none : m.type === 'mockup.open' ? byKey.get(m.key) ?? none : byRid.get(m.rid) ?? none;
      byRid.set(m.rid, host);
      host.receive(m);
    },
    gone() { for (const d of all.values()) d.gone(); }, stop() { for (const d of all.values()) d.stop(); }, pause: false, remove() {}
  };
}

// ── The agents ──
const PROJECTS = { boutique: L('Boutique', 'Shop'), carnet: L('Carnet', 'Notebook') };
const s = (id: string, name: string, project: 'boutique' | 'carnet', min: number, x: Partial<PhoneSession>): PhoneSession => ({
  id, name, tool: 'claude', project: PROJECTS[project], projectId: project, repo: project, title: name, state: 'working', helpers: [], startedAt: ago(200), lastActivityAt: ago(min), unread: false,
  model: 'claude-opus-5-5', context: { used: 62_000, window: 200_000, at: ago(1) }, ...x
});
const says = (min: number, text: string) => ({ lastReply: { text, at: ago(min) } });
const does = (tool: string, label: string) => ({ doing: { tool, label, since: ago(0) } });
const ADA_ASKS = L('Tu préfères le total en bas ou en haut ?', 'Do you prefer the total at the bottom or at the top?');
const ADA_SAYS = L(`Le total disparaît dès qu’il y a plus de trois articles. J’ai dessiné une version où il reste **en bas**, avec le bouton sous le pouce.\n\n${ADA_ASKS}`, `The total goes out of sight past three items. I drew a version where it stays **at the bottom**, with the button under your thumb.\n\n${ADA_ASKS}`);
const IRIS_ASKS = L('Sous quelle forme veux-tu exporter le carnet ?', 'How do you want to export the notebook?');
const SEATS = { front: 'front@boutique-dev', back: 'back@boutique-dev', review: L('relecture@boutique-dev', 'review@boutique-dev'), design: L('dessin@boutique-dev', 'design@boutique-dev'), lead: L('meneur@boutique-dev', 'lead@boutique-dev') };
const inRig = (rig: string, role: string) => ({ rig: { name: rig, role } });

export const sessions = (): PhoneSession[] => [
  s('ada', 'Ada', 'boutique', 6, { state: 'idle', branch: 'feat/panier', asks: { text: ADA_ASKS }, unread: true, ...says(6, ADA_SAYS) }),
  s('bo', 'Bo', 'boutique', 9, { tool: 'codex', model: undefined, branch: 'fix/livraison', state: 'waiting_permission', unread: true, pending: { key: 'p1', kind: 'permission', tool: 'Bash', text: 'pnpm test livraison', source: 'hook', risk: 'low', riskReason: 'read_only_command' } }),
  s('cleo', 'Cléo', 'boutique', 0, { branch: 'main', ...does('SendMessage', L('Mia, la liste des avis est prête', 'Mia, the reviews list is ready')), ...says(1, L('Les deux moitiés sont prêtes. Mia branche la vraie liste, puis Luna relit l’ensemble.', 'Both halves are ready. Mia plugs in the real list, then Luna reviews the whole.')) }),
  s('rex', 'Rex', 'boutique', 0, { branch: 'feat/avis', ...does('Edit', 'src/avis.ts'), ...says(3, L('La liste des avis fonctionne. J’ajoute le tri par date.', 'The reviews list works. I am adding the sort by date.')) }),
  s('mia', 'Mia', 'boutique', 1, { tool: 'cursor', model: undefined, branch: 'feat/fiche', ...does('Edit', 'src/fiche.tsx'), ...says(4, L('Les étoiles sont lisibles en clair comme en sombre.', 'The stars read well in light and in dark.')) }),
  s('luna', 'Luna', 'boutique', 1, { branch: 'feat/avis', ...does('Read', 'test/avis.test.ts'), ...says(3, L('Je vérifie ce qui se passe quand un produit n’a encore aucun avis.', 'I am checking what happens when a product has no review yet.')) }),
  s('iris', 'Iris', 'carnet', 2, { branch: 'feat/export', state: 'waiting_input', unread: true, pending: { key: 'q1', kind: 'question', text: IRIS_ASKS, source: 'hook', risk: 'low', riskReason: 'question', at: ago(2),
    options: L(['Un PDF (Recommended)', 'Des fichiers texte', 'Les deux'], ['A PDF (Recommended)', 'Text files', 'Both']),
    optionDetails: L(['Prêt à imprimer, photos comprises.', 'Un fichier par note, les photos à part.', 'Un peu plus long à préparer.'], ['Ready to print, photos included.', 'One file per note, the photos apart.', 'A little longer to prepare.']) } as PhoneSession['pending'] }),
  s('milo', 'Milo', 'carnet', 1, { tool: 'omp', model: undefined, branch: 'feat/recherche', ...does('Bash', 'pnpm test recherche'), ...says(5, L('« creme » trouve maintenant « crème ».', '“creme” now finds “crème”.')) }),
  s('sam', 'Sam', 'carnet', 0, { branch: 'feat/partage', ...does('Edit', 'src/partage.tsx'), ...says(5, L('L’écran du partage est en place.', 'The sharing screen is in place.')) }),
  s('rio', 'Rio', 'carnet', 12, { state: 'idle', branch: 'main', ...says(12, L('Les liens sont prêts et durent sept jours. L’écran de Sam arrive.', 'The links are ready and last seven days. Sam’s screen is coming.')) }),
  s('lou', 'Lou', 'carnet', 14, { tool: 'codex', model: undefined, state: 'idle', branch: 'feat/liens', ...says(14, L('Un lien dure sept jours et peut être retiré avant.', 'A link lasts seven days and can be withdrawn sooner.')) }),
  s('fia', 'Fia', 'carnet', 40, { state: 'idle', branch: 'fix/photos', ...says(40, L('Les photos gardent leur sens.', 'The photos keep their orientation.')) }),
  s('seat-front', 'front', 'boutique', 1, { ...inRig('boutique-dev', 'dev.front'), branch: 'feat/paiement', ...does('Edit', 'src/paiement.tsx'), ...says(2, L('Le formulaire tient sur un petit écran. Je passe aux messages d’erreur.', 'The form fits on a small screen. I am moving on to the error messages.')) }),
  s('seat-back', 'back', 'boutique', 2, { ...inRig('boutique-dev', 'dev.back'), branch: 'feat/paiement', ...does('Bash', 'pnpm test carte'), ...says(3, L('Une carte refusée donne maintenant une raison claire.', 'A refused card now gives a clear reason.')) }),
  s('seat-review', L('relecture', 'review'), 'boutique', 4, { ...inRig('boutique-dev', L('review.relecture', 'review.review')), tool: 'codex', model: undefined, state: 'idle', ...says(4, L('Le formulaire se remplit entièrement au clavier.', 'The form can be filled with the keyboard alone.')) }),
  s('seat-lead', L('meneur', 'lead'), 'boutique', 3, { ...inRig('boutique-dev', L('pilot.meneur', 'pilot.lead')), state: 'idle', ...says(3, L('Tout est réparti. J’attends ta réponse sur le paiement.', 'The work is shared out. I am waiting for your answer on the payment.')) })
];

const prompt = (id: string, min: number, text: string, more: object = {}): ThreadItem => ({ kind: 'prompt', id, at: ago(min), turn: 1, text, ...more });
const mine = (id: string, min: number, text: string) => prompt(id, min, text, { typed: 'person' });
const reply = (id: string, min: number, text: string): ThreadItem => ({ kind: 'reply', id, at: ago(min), turn: 1, text });
const tool = (id: string, min: number, name: string, label: string, status: 'success' | 'running' = 'success'): ThreadItem => ({ kind: 'tool', id, at: ago(min), turn: 1, tool: name, label, status, files: [] });
/** As the daemon writes to an agent: its words are French whatever the app's language, which reads them into a card. */
const from = (id: string, min: number, who: string, text: string) => prompt(id, min, `<ledge-message from="${who}" tool="claude" id="m00000${id}">(message de la session ${who}, pas de l'utilisateur ; pour répondre : SendMessage vers ${who}) ${text}</ledge-message>`);
const done = (id: string, min: number, who: string, title: string, result: string) => prompt(id, min, `<ledge-task id="t0000a1" from="${who}">Tâche « ${title} » terminée par ${who} : ${result} (ledge task show t0000a1)</ledge-task>`);

const threads = (): Record<string, ThreadItem[]> => ({
  ada: [
    mine('a1', 40, L('Le panier est confus sur téléphone. Propose-moi quelque chose de plus simple.', 'The cart is confusing on a phone. Suggest something simpler.')),
    tool('a2', 38, 'Read', 'src/panier.tsx'), tool('a3', 36, 'Read', 'src/panier.css'),
    reply('a4', 30, L('Je dessine une version. Rex mesure l’ancienne pendant ce temps.', 'I am drawing a version. Rex measures the old one meanwhile.')),
    done('a5', 8, 'Rex', L('Mesurer le panier', 'Measure the cart'), L('Le total sort de l’écran au quatrième article.', 'The total leaves the screen at the fourth item.')),
    tool('a6', 7, 'Write', 'docs/mockups/panier.html'),
    reply('a7', 6, ADA_SAYS)
  ],
  bo: [mine('b1', 30, L('Des clients se trompent de jour de livraison.', 'Customers get the delivery day wrong.')), tool('b2', 26, 'Read', 'src/livraison.ts'), tool('b3', 14, 'Edit', 'src/livraison.ts'), reply('b4', 10, L('La date affichée était celle du départ de l’entrepôt. C’est corrigé, je lance les tests.', 'The date shown was the day it left the warehouse. It is fixed, I am running the tests.'))],
  cleo: [
    mine('c1', 60, L('Ajoute des avis de clients sur la fiche d’un produit. Répartis le travail.', 'Add customer reviews to a product’s page. Share out the work.')),
    reply('c2', 58, L('C’est parti. Rex prépare les données, Mia dessine la fiche, Luna relit chaque partie.', 'Here we go. Rex prepares the data, Mia draws the page, Luna reviews each part.')),
    from('c3', 12, 'Rex', L('La liste des avis répond. Les notes arrivent déjà arrondies.', 'The reviews list answers. The ratings come already rounded.')),
    from('c4', 8, 'Mia', L('La fiche est prête avec des avis fictifs. J’attends la vraie liste pour finir.', 'The page is ready with sample reviews. I am waiting for the real list to finish.')),
    reply('c5', 1, L('Les deux moitiés sont prêtes. Mia branche la vraie liste, puis Luna relit l’ensemble.', 'Both halves are ready. Mia plugs in the real list, then Luna reviews the whole.'))
  ],
  iris: [mine('i1', 12, L('Prépare l’export du carnet.', 'Prepare the notebook’s export.')), tool('i2', 9, 'Read', 'src/notes.ts'), reply('i3', 3, L('Le carnet contient du texte et des photos. Le format change ce que tu pourras en faire ensuite.', 'The notebook holds text and photos. The format changes what you can do with them afterwards.'))],
  sam: [from('s1', 30, 'Rio', L('Dessine le partage d’une note : un lien, et le droit de la modifier ou non.', 'Draw how a note is shared: a link, and whether it can be edited.')), tool('s2', 9, 'Edit', 'src/partage.tsx'), reply('s3', 5, L('L’écran du partage est en place. Je demande à Lou le message à montrer quand un lien a expiré.', 'The sharing screen is in place. I am asking Lou what to show when a link has expired.'))],
  'seat-front': [reply('f1', 2, L('Le formulaire tient sur un petit écran. Je passe aux messages d’erreur.', 'The form fits on a small screen. I am moving on to the error messages.'))]
});

// ── What they say to each other ──
type Said = readonly [from: string, min: number, summary: string, text: string];
type Given = readonly [id: string, giver: string, owner: string, state: 'open' | 'taken' | 'done' | 'refused', min: number, title: string, text: string, result?: string];
const NAMES: Record<string, string> = { ada: 'Ada', bo: 'Bo', cleo: 'Cléo', rex: 'Rex', mia: 'Mia', luna: 'Luna', rio: 'Rio', sam: 'Sam', lou: 'Lou', iris: 'Iris' };
function exchange(a: string, b: string, said: readonly Said[], given: readonly Given[]): [string, Omit<PhonePairDetail, 'type' | 'rid'>] {
  const [x, y] = [a, b].sort() as [string, string];
  return [`${x}|${y}`, {
    messages: said.map(([who, min, summary, text], i) => ({ id: `${x}-${y}-${i}`, from: who, to: who === a ? b : a, at: ago(min), summary, text })),
    tasks: given.map(([id, giver, owner, state, min, title, text, result]) => ({
      id, title, giver, giverName: NAMES[giver]!, owner, ownerName: NAMES[owner]!, state, text, ...(result ? { result } : {}), at: ago(min + 20), updatedAt: ago(min),
      log: [{ at: ago(min + 20), op: 'give', by: NAMES[giver]! }, ...(state === 'open' ? [] : [{ at: ago(min + 18), op: 'take', by: NAMES[owner]! }]), ...(state === 'done' ? [{ at: ago(min), op: 'done', by: NAMES[owner]! }] : [])]
    }))
  }];
}
const link = (a: string, b: string, n: number, min: number, open = 0) => { const [x, y] = [a, b].sort() as [string, string]; return { a: x, b: y, n, at: ago(min), open }; };

// ── The missions ──
const PAY = 'mission-paiement', SPRING = 'mission-printemps', PRINT = 'mission-impression';
const card = (id: string, column: BoardCard['column'], kind: BoardCard['kind'], min: number, title: string, x: Partial<BoardCard>): BoardCard => ({ id, column, kind, since: ago(min), title, asks: [], updates: 0, ...x });
function missions(w: FakeWork) {
  const pay = L('Rendre le paiement facile sur un petit écran', 'Make payment easy on a small screen'), print = L('Imprimer une note avec ses photos', 'Print a note with its photos');
  const ASK = L('Le formulaire passe sur une seule colonne. Cet écran te va ?', 'The form becomes a single column. Does this screen suit you?');
  w.board = {
    type: 'missions.board', openrig: 'ok', readAt: ago(0), missions: [{ id: 'paiement', title: pay }, { id: 'impression', title: print }], coordinator: { seat: L('accueil@bureau', 'desk@office'), state: 'ready', handling: 1 },
    cards: [
      card(PAY, 'mine', 'question', 4, pay, { mission: 'paiement', asks: ['ask-pay'], lead: SEATS.lead, holder: { seat: SEATS.front }, mockups: 1, waitsOn: { kind: 'question', text: ASK, at: ago(4) } }),
      card(SPRING, 'mine', 'question', 18, L('Une page pour les nouveautés du printemps', 'A page for the spring collection'), { asks: ['ask-spring'], holder: { seat: SEATS.design }, mockups: 1, waitsOn: { kind: 'question', text: L('Cette page du printemps te plaît ?', 'Do you like this spring page?'), at: ago(18) } }),
      card('mission-lettre', 'waiting', 'held', 120, L('Envoyer la lettre de mai aux abonnés', 'Send the May letter to subscribers'), { holder: { seat: SEATS.back }, waitsOn: { kind: 'nobody', text: L('L’ouverture du compte d’envoi', 'The sending account to be opened') } }),
      card(PRINT, 'running', 'working', 9, print, { mission: 'impression', lead: SEATS.lead, holder: { seat: SEATS.front, activity: 'working' }, fact: L('Coupe les longues notes entre deux paragraphes', 'Cuts long notes between two paragraphs'), updates: 1, news: { id: 'n1', by: SEATS.front, title: L('L’aperçu s’ouvre', 'The preview opens'), at: ago(9) } }),
      card('mission-rappels', 'delivered', 'delivered', 1500, L('Des rappels pour les notes importantes', 'Reminders for the notes that matter'), { holder: { seat: SEATS.back }, fact: L('Un rappel se pose depuis la note', 'A reminder is set from the note') })
    ]
  };
  const seats = [{ seat: SEATS.lead, session: 'seat-lead' }, { seat: SEATS.front, session: 'seat-front' }, { seat: SEATS.back, session: 'seat-back' }, { seat: SEATS.review, session: 'seat-review' }, { seat: SEATS.design }];
  const plain = (title: string): FakeWork['missions'][string] => ({ thread: [{ at: ago(130), by: SEATS.lead, text: title, kind: 'handoff', to: SEATS.back }], tasks: [], request: { at: ago(140), text: title, followups: [], answers: [] }, reports: [], seats: seats.slice(0, 3), proofs: [] });
  w.missions = Object.fromEntries(w.board.cards.map(c => [(c as BoardCard).id, plain((c as BoardCard).title)]));
  w.missions[PAY] = {
    thread: [
      { at: ago(60), by: SEATS.lead, text: L('Le formulaire sur une seule colonne', 'The form on a single column'), kind: 'handoff', to: SEATS.front },
      { at: ago(20), by: SEATS.review, text: L('Le formulaire se remplit entièrement au clavier.', 'The form can be filled with the keyboard alone.'), kind: 'note' },
      { at: ago(14), by: SEATS.design, text: L('L’écran du paiement existe en deux thèmes, clair et sombre.', 'The payment screen is ready, light and dark.'), kind: 'note' }
    ],
    tasks: [
      { id: 'p1', title: L('Le formulaire sur petit écran', 'The form on a small screen'), seat: SEATS.front, state: 'running', kind: 'working', at: ago(6), text: L('Les messages d’erreur', 'The error messages') },
      { id: 'p2', title: L('Dire pourquoi une carte est refusée', 'Say why a card is refused'), seat: SEATS.back, state: 'running', kind: 'working', at: ago(3) },
      { id: 'p3', title: L('Dessiner l’écran du paiement', 'Draw the payment screen'), seat: SEATS.design, state: 'done', at: ago(14) }
    ],
    request: { at: ago(70), text: L('Rendre le paiement facile sur un petit écran : on doit pouvoir payer d’une main.', 'Make payment easy on a small screen: one hand must be enough to pay.'), followups: [], answers: [] },
    reports: [], seats, proofs: [{ kind: 'evidence', label: LOOKS.paiement.name, ref: 'paiement.html', evidenceKey: evidenceKey('docs/mockups/paiement.html') }]
  };
  w.missions[PRINT] = {
    thread: [{ at: ago(50), by: SEATS.lead, text: L('L’aperçu avant impression', 'The print preview'), kind: 'handoff', to: SEATS.front }, { at: ago(9), by: SEATS.front, text: L('L’aperçu suit le format du papier.', 'The preview follows the paper’s size.'), kind: 'note' }],
    tasks: [
      { id: 'i1', title: L('Couper une longue note entre deux paragraphes', 'Cut a long note between two paragraphs'), seat: SEATS.front, state: 'running', kind: 'working', at: ago(9) },
      { id: 'i2', title: L('Comparer l’écran et le papier', 'Compare the screen and the paper'), seat: SEATS.review, state: 'waiting', at: ago(9) },
      { id: 'i3', title: L('Réduire les photos', 'Shrink the photos'), seat: SEATS.back, state: 'done', at: ago(24) }
    ],
    request: { at: ago(55), text: L('Imprimer une note avec ses photos. Ce que je vois est ce qui sort de l’imprimante.', 'Print a note with its photos. What I see is what the printer gives.'), followups: [{ at: ago(30), text: L('Pense aux notes de plusieurs pages.', 'Think of the notes that run over several pages.') }], answers: [] },
    reports: [{ id: 'n1', at: ago(9), by: SEATS.front, title: L('L’aperçu s’ouvre', 'The preview opens'), text: L('## Fait\n\n- L’aperçu suit le format du papier.\n- Une page part en deux secondes.\n\n## Reste\n\nLes notes de plusieurs pages.', '## Done\n\n- The preview follows the paper’s size.\n- A page is sent in two seconds.\n\n## Left\n\nThe notes that run over several pages.'), unseen: true }],
    seats: seats.slice(0, 4), proofs: [{ kind: 'branch', label: 'feat/impression', ref: 'feat/impression' }]
  };
  return ASK;
}
const ask = (id: string, seatOf: string, mockup: MockupName, questions: HumanAsk['questions'], min: number): HumanAsk => ({
  id, kind: 'decision', alert: false, priority: 'routine', from: { seat: seatOf, rig: 'boutique-dev', role: null }, summary: questions[0]!.question, body: '', bodyTruncated: false, detail: null,
  evidenceRef: `${mockup}.html`, evidenceKey: evidenceKey(`docs/mockups/${mockup}.html`), createdAt: ago(min), updatedAt: ago(min), questions
});
const q = (id: string, question: string, ...labels: string[]): HumanAsk['questions'][number] => ({ id, question, answer: null, options: labels.map((label, i) => ({ id: `${id}-${i}`, label, recommended: i === 0 })) });
export const PAY_YES = L('Oui, tel quel', 'Yes, as it is');
export const PAY_FOLDED = L('Repliée sur une ligne', 'Folded on one line');

// ── OpenRig's teams ──
const PODS = { [SEATS.lead]: 'pilot', [SEATS.front]: 'dev', [SEATS.back]: 'dev', [SEATS.review]: 'review', [SEATS.design]: 'design' };
function teams() {
  const nodes: RigSeat[] = Object.entries(PODS).map(([session, pod]) => seat(`${pod}.${session.split('@')[0]}`, { session, runtime: session === SEATS.review ? 'codex' : 'claude-code', activity: session === SEATS.front || session === SEATS.back ? 'running' : 'idle' }, 'boutique-dev'));
  const rig = { id: 'r1', name: 'boutique-dev', status: 'running', lifecycleState: 'running', seats: 5, running: 5, attention: 0, uptime: '09:14', snapshot: '10:42', nodes } as const;
  const graph: RigGraph = {
    pods: [...new Set(Object.values(PODS))].map(id => ({ id, label: id })),
    seats: nodes.map((n, i) => ({ logicalId: n.logicalId, pod: n.logicalId.split('.')[0]!, runtime: n.runtime, status: 'running', session: n.session, attention: false, context: [40, 62, 35, 30, 20][i]! })),
    links: nodes.slice(1).map(n => ({ from: nodes[0]!.logicalId, to: n.logicalId, kind: 'delegates_to' }))
  };
  return { state: openrig({ rigs: [kernel(), { ...rig, nodes: [...nodes] }], at: ago(0), daemon: { state: 'running', startedAt: ago(500) } }), graphs: { 'boutique-dev': graph, kernel: kernelGraph() }, queues: {}, permissions: { 'boutique-dev': nodes.map(n => ({ logicalId: n.logicalId, session: n.session, policySource: 'member_policy', policy: 'builtin:auto' })) }, snapshots: {}, routing: [], goals: [] };
}

const usage = (): PhoneHarnessUsage[] => [
  { harness: 'claude', status: 'ok', readAt: ago(1), windows: [{ kind: 'five_hour', pct: 31, resetsAt: ago(-95) }, { kind: 'seven_day', pct: 47, resetsAt: ago(-3 * 1440) }] },
  { harness: 'codex', status: 'ok', readAt: ago(1), windows: [{ kind: 'five_hour', pct: 12, resetsAt: ago(-40) }, { kind: 'seven_day', pct: 58, resetsAt: ago(-2 * 1440) }] }
];
const routine = (id: string, name: string, times: string[], x: Partial<PhoneRoutine> = {}): PhoneRoutine => ({
  id, key: `k-${id}`, name, target: { tool: 'claude', name: 'Ada', cwd: '~/boutique' }, schedule: { kind: 'recurring', times, days: ['mon', 'tue', 'wed', 'thu', 'fri'] }, state: 'enabled', createdBy: { kind: 'user' }, catchUp: 'once', createdAt: ago(5000), ...x
});
/** What the PC and the account are called in a capture, in place of the harness's own. */
export const PC = L('PC-Atelier', 'PC-Workshop'), LOGIN = 'camille';

/** The harness with this world in it, and the parts of a daemon it leaves to the story. */
export async function world(browser: Browser): Promise<Harness> {
  const h = await startHarness(), d = h.daemon;
  const work = fakeWork();
  work.pairs = { type: 'pairs.state', day: ago(0).slice(0, 10), links: [link('cleo', 'rex', 12, 3, 1), link('cleo', 'mia', 9, 1, 1), link('mia', 'rex', 7, 9), link('cleo', 'luna', 3, 3, 1), link('ada', 'rex', 2, 8), link('rio', 'sam', 8, 5, 1), link('lou', 'rio', 6, 14), link('lou', 'sam', 5, 5)] };
  work.details = Object.fromEntries([
    exchange('cleo', 'rex', [
      ['rex', 3, L('C’est prêt', 'Ready'), L('La liste répond, avec les notes arrondies.', 'The list answers, with the ratings rounded.')],
      ['cleo', 6, L('Arrondis', 'Round them'), L('À l’étoile entière : la fiche n’a pas la place.', 'To the whole star: the page has no room.')],
      ['rex', 8, L('Une question sur les notes', 'A question about the ratings'), L('Je garde les demi-étoiles, ou j’arrondis ?', 'Do I keep the half stars, or round them?')],
      ['cleo', 14, L('La liste des avis', 'The reviews list'), L('Il me faut la note, le texte et la date.', 'I need the rating, the text and the date.')]
    ], [
      ['t1', 'cleo', 'rex', 'taken', 3, L('Trier les avis par date', 'Sort the reviews by date'), L('Les plus récents d’abord, vingt par page.', 'The latest first, twenty per page.')],
      ['t2', 'cleo', 'rex', 'done', 20, L('Préparer la liste des avis', 'Prepare the reviews list'), L('La note, le texte et la date.', 'The rating, the text and the date.'), L('La liste répond. Un produit sans avis donne une liste vide.', 'The list answers. A product with no review gives an empty list.')],
      ['t3', 'cleo', 'rex', 'done', 46, L('Refuser un avis vide', 'Refuse an empty review'), L('Sans texte ni note, rien n’est gardé.', 'Without a text or a rating, nothing is kept.'), L('Le formulaire l’explique avant l’envoi.', 'The form says so before it is sent.')]
    ])
  ]);
  const payAsk = missions(work);
  Object.assign(d, {
    sessions: sessions(), projects: [{ id: 'boutique', name: PROJECTS.boutique, color: 'green' }, { id: 'carnet', name: PROJECTS.carnet, color: 'blue' }], threads: threads(), work,
    terminal: true, sessionClose: true, launch: true, taskAnswer: true, broadcast: true, push: 'on', usage: usage(), openrig: teams(), device: createDeviceCheck(h.url),
    projectFolders: { recents: ['/home/camille/boutique'], home: '/home/camille', listings: {}, folders: { boutique: [{ machine: 'local', path: '/home/camille/boutique' }], carnet: [{ machine: 'local', path: '/home/camille/carnet' }] } },
    routines: { list: [routine('r1a2b3c', L('tri-du-matin', 'morning-sort'), ['08:00']), routine('r4d5e6f', L('bilan-du-soir', 'evening-summary'), ['18:30'], { state: 'paused' })], prompts: { r1a2b3c: L('Trie les demandes de la nuit.', 'Sort the requests of the night.'), r4d5e6f: L('Résume la journée.', 'Sum up the day.') } },
    asks: [
      ask('ask-pay', SEATS.front, 'paiement', [q('pay', payAsk, PAY_YES, L('Je veux changer quelque chose', 'I want to change something')), q('address', L('L’adresse de livraison : repliée, ou toujours ouverte ?', 'The delivery address: folded, or always open?'), PAY_FOLDED, L('Toujours ouverte', 'Always open'))], 4),
      ask('ask-spring', SEATS.design, 'printemps', [q('spring', L('Cette page du printemps te plaît ?', 'Do you like this spring page?'), L('Oui, mets-la en ligne', 'Yes, put it online'), L('Non, à reprendre', 'No, try again'))], 18)
    ],
    settings: { daemon: { name: PC, version: LEDGE_VERSION, settings: true, restart: true, models: true }, device: { id: 'd1', kind: 'phone', name: 'iPhone · Safari', recover: true, contextNear: 0.8, prefs: DEFAULT_DEVICE_PREFS } }
  });
  // What a passkey confirms is known once it is registered: the snapshot says it, over the settings above.
  const raw = h.pc.send.bind(h.pc);
  h.pc.send = async (m: PhoneServerMessage) => raw(m.type === 'snapshot' && m.device ? { ...m, device: { ...m.device, confirm: d.device!.registered } } : m);
  d.mockups = disks(h, await drawn(browser), { ada: ['panier'], cleo: ['fiche'], mia: ['fiche'], sam: ['partage'], 'seat-front': ['paiement'] }, { [PAY]: ['paiement', SEATS.front], [SPRING]: ['printemps', SEATS.design] });

  // The daemon's side of a reply: taken, in the thread, and the session back to work.
  let seen = 0;
  const timer = setInterval(() => {
    while (seen < h.pc.received.length) {
      const m = JSON.parse(h.pc.received[seen++]!) as PhoneClientMessage;
      if (m.type !== 'session.reply') continue;
      const was = d.sessions.find(x => x.id === m.id);
      if (!was) continue;
      const { pending: _answered, asks: _asked, ...rest } = was;
      const after: PhoneSession = { ...rest, state: 'working', unread: false, lastActivityAt: ago(0), ...does('Edit', m.id === 'ada' ? 'src/panier.tsx' : 'src/notes.ts') };
      d.sessions = d.sessions.map(x => (x.id === m.id ? after : x));
      const item: ThreadItem = { kind: 'prompt', id: `answer-${m.op}`, at: ago(0), turn: 2, text: /^\d+$/.test(m.text) ? was.pending?.options?.[Number(m.text) - 1]?.replace(' (Recommended)', '') ?? m.text : m.text, typed: 'person' };
      d.threads[m.id] = [...(d.threads[m.id] ?? []), item];
      void (async () => {
        await sleep(300);
        await raw({ type: 'operation.result', op: m.op, status: 'applied' });
        await raw({ type: 'session.updated', session: after });
        await raw({ type: 'session.thread.item', id: m.id, item });
      })().catch(() => {});
    }
  }, 20);
  const close = h.close.bind(h);
  h.close = async () => { clearInterval(timer); await close(); };
  return h;
}

export const fontsReady = (page: Page) => page.evaluate(() => Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 3000))]).then(() => undefined));
/** Pairs the device with the fake PC (a virtual passkey stands for Face ID) and lands on the home. `at` is called on each screen on the way. */
export async function paired(page: Page, h: Harness, theme: 'dark' | 'light' = 'dark', at: (screen: 'login' | 'choose' | 'compare' | 'passkey' | 'linked') => Promise<void> = async () => {}): Promise<CDPSession> {
  await page.addInitScript(([t, l]) => { try { localStorage.setItem('ledge.theme', t!); localStorage.setItem('mobile.lang', l!); } catch { /* ignore */ } }, [theme, EN ? 'en' : 'fr']);
  // The harness signs in under its own account's name.
  await page.route(u => u.pathname.startsWith('/auth/me'), async r => { const res = await r.fetch(); await r.fulfill({ response: res, body: (await res.text()).replace(/"login":"[^"]*"/, `"login":"${LOGIN}"`) }); });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true } });
  await page.goto(h.url, { waitUntil: 'domcontentloaded' });
  await page.getByRole('link', { name: copy.login.github }).waitFor(); await at('login');
  await page.getByRole('link', { name: copy.login.github }).click();
  await page.getByRole('button', { name: copy.recover.code }).waitFor(); await at('choose');
  await page.getByRole('button', { name: copy.recover.code }).click();
  await h.pc.code();
  await page.getByRole('button', { name: copy.compare.same }).waitFor(); await at('compare');
  await page.getByRole('button', { name: copy.compare.same }).click();
  h.pc.ok();
  await page.getByRole('button', { name: copy.enroll.go }).waitFor(); await at('passkey');
  await page.getByRole('button', { name: copy.enroll.go }).click();
  await expect(page.getByText(copy.enroll.done)).toBeVisible(); await at('linked');
  await page.getByRole('link', { name: copy.compare.seePending }).click();
  await expect(page.locator('[data-banner]')).toHaveText(copy.home.waiting(3));
  await fontsReady(page);
  return cdp;
}

// ── The finger ──
/** A translucent dot that glides to each tap and ripples there. */
export async function finger(page: Page) {
  await page.evaluate(() => {
    // Styles through the CSSOM: the app's CSP refuses an injected <style>.
    const dot = document.createElement('div');
    const x0 = innerWidth / 2, y0 = innerHeight * 0.9;
    dot.id = 'zz-finger';
    Object.assign(dot.style, { position: 'fixed', left: '0', top: '0', width: '34px', height: '34px', margin: '-17px 0 0 -17px', borderRadius: '50%', zIndex: '2147483647', pointerEvents: 'none',
      background: 'rgba(255,255,255,.42)', border: '1.5px solid rgba(255,255,255,.75)', boxShadow: '0 2px 10px rgba(0,0,0,.45)', opacity: '0',
      transform: `translate(${x0}px, ${y0}px)`, transitionProperty: 'transform, opacity, background-color', transitionTimingFunction: 'cubic-bezier(.4,0,.2,1)', transitionDuration: '500ms, 300ms, 120ms' });
    document.body.append(dot);
    const w = window as unknown as { zz: { at: [number, number]; move(x: number, y: number, ms?: number): void; ripple(): void; show(on: boolean): void; down(on: boolean): void } };
    w.zz = {
      at: [x0, y0],
      move(x, y, ms = 500) { w.zz.at = [x, y]; dot.style.transitionDuration = `${ms}ms, 300ms, 120ms`; dot.style.transform = `translate(${x}px, ${y}px)`; },
      ripple() {
        const r = document.createElement('div');
        Object.assign(r.style, { position: 'fixed', left: `${w.zz.at[0]}px`, top: `${w.zz.at[1]}px`, width: '34px', height: '34px', margin: '-17px 0 0 -17px', borderRadius: '50%', zIndex: '2147483646', pointerEvents: 'none', border: '2px solid rgba(255,255,255,.85)' });
        document.body.append(r);
        r.animate([{ transform: 'scale(.7)', opacity: 0.9 }, { transform: 'scale(2.4)', opacity: 0 }], { duration: 500, easing: 'ease-out', fill: 'forwards' });
        setTimeout(() => r.remove(), 600);
      },
      show(on) { dot.style.opacity = on ? '1' : '0'; },
      down(on) { dot.style.backgroundColor = on ? 'rgba(255,255,255,.66)' : 'rgba(255,255,255,.42)'; }
    };
  });
}
type ZZ = { zz: Record<string, (...x: unknown[]) => void> };
export const zz = (page: Page, fn: 'move' | 'ripple' | 'show' | 'down', ...args: unknown[]) => page.evaluate(([f, a]) => { (window as unknown as ZZ).zz[f as string]!(...(a as unknown[])); }, [fn, args] as const);
export async function tap(page: Page, target: Locator, after = 900) {
  await expect(target).toBeVisible();
  await target.scrollIntoViewIfNeeded();
  const b = (await target.boundingBox())!;
  await zz(page, 'show', true);
  await zz(page, 'move', Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2));
  await page.waitForTimeout(560);
  await zz(page, 'down', true);
  await zz(page, 'ripple');
  await page.waitForTimeout(90);
  await target.click();
  await zz(page, 'down', false);
  await page.waitForTimeout(after);
}

// ── The film ──
export type Film = { /** Seconds since the first frame. */ now(): number; /** Stops, and writes `<dir>.txt`, the frames' list for ffmpeg's concat. */ stop(): Promise<number> };
/** Keeps every frame the compositor makes, with its time, in `dir`. */
export async function film(page: Page, cdp: CDPSession, dir: string, size: { width: number; height: number }): Promise<Film> {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const frames: { file: string; ts: number }[] = [];
  const keep = (f: { data: string; sessionId: number; metadata: { timestamp?: number } }) => {
    const file = `f${String(frames.length).padStart(5, '0')}.jpg`;
    writeFileSync(`${dir}/${file}`, Buffer.from(f.data, 'base64'));
    frames.push({ file, ts: f.metadata.timestamp ?? Date.now() / 1000 });
    void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  };
  cdp.on('Page.screencastFrame', keep);
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 95, maxWidth: size.width * 2, maxHeight: size.height * 2, everyNthFrame: 1 });
  await expect.poll(() => frames.length).toBeGreaterThan(0);
  return {
    now: () => Date.now() / 1000 - frames[0]!.ts,
    async stop() {
      const end = Date.now() / 1000;
      await cdp.send('Page.stopScreencast');
      await page.waitForTimeout(200);
      cdp.off('Page.screencastFrame', keep);
      const last = frames.at(-1)!;
      writeFileSync(`${dir}.txt`, frames.map((f, i) => `file '${dir}/${f.file}'\nduration ${Math.max(0.001, (frames[i + 1]?.ts ?? Math.max(end, f.ts + 0.04)) - f.ts).toFixed(4)}`).join('\n') + `\nfile '${dir}/${last.file}'\n`);
      console.log(`frames: ${frames.length}, seconds: ${(end - frames[0]!.ts).toFixed(2)}`);
      return end - frames[0]!.ts;
    }
  };
}

/** The mockup's own document: the frame the app made, then the one it made inside. */
export const inMockup = (page: Page) => page.frameLocator('.mk-live iframe').frameLocator('iframe');
export type Step = 'home' | 'chat' | 'mockup' | 'reply' | 'pair' | 'mission';
/** The phone's story, told the same way by the site's video and the « What's up ? » clip: Ada's question, her mockup, the answer given
 *  from it, what two agents say to each other, a mission's questions. `step` is called as each part starts. */
export async function story(page: Page, step: (s: Step) => Promise<void> = async () => {}, pace = 1) {
  const rest = (ms: number) => Math.round(ms * pace);
  const M = copy.mockups, nav = page.getByRole('navigation', { name: copy.nav.label });
  await step('home');
  await page.waitForTimeout(rest(2200));
  await tap(page, page.getByRole('link', { name: /Ada/ }).first(), rest(300));
  await step('chat');
  const cards = page.getByRole('group', { name: M.title });
  await expect(cards.locator('img')).toHaveCount(1);
  await page.waitForTimeout(rest(2800));
  await step('mockup');
  await tap(page, cards.getByRole('button').first(), rest(900));
  const page2 = inMockup(page);
  await expect(page2.getByRole('button')).toBeVisible();
  await page.waitForTimeout(rest(500));
  await page2.locator('body').evaluate(() => scrollTo({ top: 220, behavior: 'smooth' }));
  await page.waitForTimeout(rest(1000));
  await tap(page, page2.getByRole('button'), rest(1200));
  await step('reply');
  const field = page.getByLabel(M.reply('Ada'));
  await tap(page, field, rest(200));
  await field.pressSequentially(L('En bas, c’est mieux', 'The bottom is better'), { delay: 45 });
  await page.waitForTimeout(rest(300));
  await tap(page, page.getByRole('dialog').getByRole('button', { name: M.send }), rest(2400));
  await tap(page, page.getByRole('link', { name: copy.nav.backTo.sessions! }), rest(500));
  await step('pair');
  await tap(page, nav.getByRole('link', { name: copy.nav.atelier }), rest(1500));
  await tap(page, page.locator('[data-pair="cleo|rex"]'), rest(2600));
  await tap(page, page.getByRole('button', { name: copy.pairs.pair.close }), rest(400));
  await step('mission');
  await tap(page, nav.getByRole('link', { name: /^OpenRig/ }), rest(1000));
  await tap(page, page.locator(`[data-card="${PAY}"]`), rest(1800));
  const need = page.locator('.or-need');
  await tap(page, need.getByRole('button', { name: PAY_YES }), rest(1500));
  await tap(page, need.getByRole('button', { name: PAY_FOLDED }), rest(1700));
  await zz(page, 'show', false);
}
export const MISSIONS = { PAY, SPRING, PRINT };
