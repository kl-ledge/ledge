# Fil en discussion, lot 1 : la conversation — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** la vue « Fil » d'une session dans le Desktop prend la forme de `docs/mockups/ledge-thread-ux.html` : une
conversation (consignes et décisions à droite, l'agent à gauche), l'activité repliée par rafale, la demande de permission
dans le fil, le fil d'un sous-agent dans le panneau latéral, les tâches au-dessus de la saisie, le bouton « Direct » et le
clavier du fil. Tout cela avec les données que le daemon envoie déjà.

**Architecture :**
- Le modèle ne change pas : `exchanges()` (`session/exchanges.ts`) donne les échanges et leurs segments. Les nouvelles règles
  pures vont dans **`session/conversation.ts`** : résumé d'une rafale, trace des tâches, pied d'échange. Elles se testent
  sans DOM.
- `Thread.tsx` est réécrit en **conversation**. Il garde son nom, ses props (`ThreadProps`) et sa mémoïsation : `SessionPage`
  ne voit que des props en plus. Les rendus des éléments que la maquette ne montre pas (messages entre agents, blocs
  OpenRig, plans, tâches, objectif, avis, captures) sont repris tels quels et posés dans la colonne de l'agent (spec §3.2,
  écart 1).
- Nouveaux composants dans `session/` : `Burst.tsx` (rafale et lignes d'outils), `PermissionCard.tsx` (demande dans le
  fil), `HelperCard.tsx` (sous-agent).
- `Reply` n'épingle plus les demandes `permission` / `diff`. `SessionPage` passe la demande au fil et met le bandeau
  « Décision en attente » au-dessus de la saisie.
- Les styles du rail (`styles/session.css`, `.rail`, `.r`, `.n`, `.tm`) cèdent la place à `styles/conversation.css`.

**Tech Stack :** React 19, TypeScript, vitest + Testing Library, Playwright (Chromium, daemon simulé).

**Spec :** `docs/superpowers/specs/2026-11-11-session-thread-conversation-design.md` (§3). **Maquette :**
`docs/mockups/ledge-thread-ux.html`.

## Global Constraints

- **Attendre la validation des écarts** du spec §3.2 par le propriétaire. Un écart refusé change la tâche qui le porte.
- Tout texte visible passe par `src/i18n/fr.ts` et `src/i18n/en.ts`, sous `t.session.thread` (clés nouvelles :
  `t.session.thread.conv.*`).
- Couleurs, rayons et typo : uniquement les variables de thème déjà utilisées par `styles/session.css`, jamais les valeurs de la maquette.
- Un échec ne se déplie pas tout seul.
- Commentaires en anglais, en prose ; tests dans `apps/desktop/test/`, e2e dans `apps/desktop/e2e/`.
- Worktree `.worktrees/thread-lot-1`, branche `feat/thread-lot-1` tirée d'`origin/main` ; `pnpm install` d'abord.
- Avant de dire « fini » : captures Playwright zoomées, claires et sombres, colonne et large, alignements vérifiés.

## Review Focus

1. **Session hors ligne** (`session.offline`) : pas de spinner, pas de carte de permission, le fil reste lisible et figé.
   → test dans la tâche 4 (`offline: no card, no spinner`).
2. **Fil très long** (500 échanges, rafales de 200 actions) : l'horloge ne doit faire rendre que l'échange qui tourne,
   et une rafale fermée ne doit pas monter ses lignes. → test dans la tâche 2 (`a closed burst renders no tool rows`).
3. **Page d'un sous-agent** (`helper` non nul) ou session en lecture seule (`source === 'hook_only'`) : la carte s'affiche
   sans boutons, avec « Réponse par <parent> ». → test dans la tâche 4.
4. **Demande tranchée ailleurs** (téléphone, terminal) pendant que la carte est ouverte : la carte disparaît et la ligne
   de décision apparaît, sans double envoi. → test dans la tâche 4 (`a decision made elsewhere replaces the card`).
5. **Sortie shell géante ou sans retour à la ligne** : coupée à 12 lignes et 4 000 caractères, sans débordement
   horizontal de la page. → test dans la tâche 2 (`output cut by lines and by length`).

---

### Task 1 : les règles pures de la conversation

**Files :**
- Create : `apps/desktop/src/session/conversation.ts`
- Test : `apps/desktop/test/conversation.test.ts`

**Interfaces :**
- Consumes : `Segment`, `Exchange`, `kindOf`, `summarize` (`session/exchanges.ts`) ; `todosOf`, `Todo` (`@ledge/protocol`) ;
  `parseDiff` (`session/diff.ts`).
- Produces :
  - `interface BurstLine { reads: number; searches: number; edited: number; commands: number; others: string[]; failed: number; running: ToolItem | null; count: number }`
  - `burstLine(tools: readonly ToolItem[], live: boolean): BurstLine`
  - `type TraceStep = { text: string; state: 'done' | 'now' }`
  - `todoTrace(prev: readonly Todo[] | null, next: readonly Todo[]): TraceStep[]`
  - `interface ExchangeFoot { files: Array<{ path: string; plus: number; minus: number }>; plus: number; minus: number; ms: number }`
  - `exchangeFoot(x: Exchange): ExchangeFoot | null`

- [ ] **Step 1 : écrire les tests qui échouent**

```ts
describe('conversation rules', () => {
  it('a burst counts reads, searches, distinct edited files, commands and failures', () => {
    const b = burstLine([read('a'), read('b'), grep('x'), edit('f.ts'), edit('f.ts'), bash('pnpm test', { status: 'failed' })], true);
    expect(b).toMatchObject({ reads: 2, searches: 1, edited: 1, commands: 1, failed: 1, running: null, count: 6 });
  });
  it('a tool that is none of the four kinds keeps its own name', () => {
    expect(burstLine([tool('t', 0, 'mcp__playwright__browser_click', 'btn')], true).others).toEqual(['browser_click']);
  });
  it('a running tool is the burst head only while live', () => {
    const run = bash('git push', { status: 'running' });
    expect(burstLine([read('a'), run], true).running?.id).toBe(run.id);
    expect(burstLine([read('a'), run], false).running).toBeNull();
  });
  it('the todo trace says what got done and what started', () => {
    const prev = [todo('A', 'completed'), todo('B', 'in_progress'), todo('C', 'pending')];
    const next = [todo('A', 'completed'), todo('B', 'completed'), todo('C', 'in_progress')];
    expect(todoTrace(prev, next)).toEqual([{ text: 'B', state: 'done' }, { text: 'C', state: 'now' }]);
    expect(todoTrace(null, [todo('A', 'in_progress')])).toEqual([{ text: 'A', state: 'now' }]);
    expect(todoTrace(next, next)).toEqual([]);
  });
  it('the foot sums each changed file once, and is null with nothing to say', () => {
    const f = exchangeFoot(xWith([edit('a.ts', '-x\n+y\n+z'), edit('a.ts', '+w'), edit('b.ts', '-q')], 0, 72_000))!;
    expect(f.files).toEqual([{ path: 'a.ts', plus: 3, minus: 1 }, { path: 'b.ts', plus: 0, minus: 1 }]);
    expect([f.plus, f.minus, f.ms]).toEqual([3, 2, 72_000]);
    expect(exchangeFoot(xWith([], 0, 0))).toBeNull();
  });
  it('a failed edit counts in no foot', () => {
    expect(exchangeFoot(xWith([edit('a.ts', '+x', { status: 'failed' })], 0, 5000))?.files ?? []).toEqual([]);
  });
});
```

Les fabriques `read`, `grep`, `edit`, `bash`, `todo`, `xWith` sont locales au test et suivent `tool()` de
`test/session-thread.test.ts`. `xWith(tools, from, to)` construit un `Exchange` dont la consigne est à `from` secondes et la
dernière action à `to` millisecondes.

- [ ] **Step 2 : lancer, vérifier l'échec**

Run : `pnpm --filter desktop exec vitest run test/conversation.test.ts`
Attendu : FAIL, `Cannot find module '../src/session/conversation'`.

- [ ] **Step 3 : implémenter `conversation.ts`**

`burstLine` s'appuie sur `kindOf` ; `others` garde `toolShortName(tool)` dans l'ordre, sans doublon. `todoTrace` compare
par `text` : un `completed` qui ne l'était pas donne `done`, le `in_progress` nouveau donne `now`. `exchangeFoot` ne
retient que les outils `success` ; les `+`/`−` viennent de `parseDiff(file.diff)` ; `ms` est l'écart entre `x.at` et le
dernier instant de l'échange (le `lastAt` de `Thread.tsx`, déplacé ici et exporté). Il renvoie `null` quand aucun fichier
n'a changé et que `ms` vaut 0.

- [ ] **Step 4 : lancer, vérifier le succès**

Run : `pnpm --filter desktop exec vitest run test/conversation.test.ts` → PASS.

- [ ] **Step 5 : commit**

```bash
git add apps/desktop/src/session/conversation.ts apps/desktop/test/conversation.test.ts
git commit -m "feat(desktop): the thread's conversation rules: burst line, todo trace, exchange foot"
```

---

### Task 2 : la rafale et ses lignes d'outils

**Files :**
- Create : `apps/desktop/src/session/Burst.tsx`
- Modify : `apps/desktop/src/session/DiffView.tsx` (le mode côte à côte)
- Modify : `apps/desktop/src/i18n/fr.ts`, `apps/desktop/src/i18n/en.ts` (`t.session.thread.conv.burst.*`)
- Test : `apps/desktop/test/burst.test.tsx`

**Interfaces :**
- Consumes : `burstLine` (tâche 1) ; `ActionRow` n'est **pas** repris ; `Captures`, `Spin` et `KIND_ICON` sortent
  d'`ActionGroup.tsx` vers `Burst.tsx`.
- Produces :
  - `Burst(props: { client: DaemonClient; sessionId: string; who: string; tools: ToolItem[]; todos: ToolItem[]; now: number; live: boolean; open: boolean; onToggle(): void; flash: string | null; onChange(path: string): void; onCapture?(toolId: string, index: number): void }): JSX.Element`
  - `DiffView({ diff, layout }: { diff: ParsedDiff; layout?: 'unified' | 'split' })`. `'unified'` par défaut : les
    appelants actuels ne changent pas.
  - `OUTPUT_LINES = 12`, `OUTPUT_CHARS = 4000`, exportés.

- [ ] **Step 1 : écrire les tests qui échouent**

```tsx
it('a closed burst is one line and renders no tool rows', () => {
  render(<Burst {...base} tools={[read('a'), read('b'), grep('x')]} open={false} />);
  expect(screen.getByRole('button', { name: '2 fichiers lus · 1 recherche' })).toHaveAttribute('aria-expanded', 'false');
  expect(document.querySelectorAll('[data-tool]')).toHaveLength(0);
});
it('a failure shows in red on the line and does not open the burst', () => {
  render(<Burst {...base} tools={[bash('pnpm test', { status: 'failed', error: 'exit 1' })]} open={false} />);
  expect(screen.getByText('· 1 échec')).toHaveClass('failed');
  expect(screen.queryByText('exit 1')).toBeNull();
});
it('a one-action burst shows its row without a line', () => {
  render(<Burst {...base} tools={[bash('git status')]} open={false} />);
  expect(document.querySelectorAll('[data-tool]')).toHaveLength(1);
});
it('a running burst heads with its verb, target and count', () => {
  render(<Burst {...base} tools={[read('a'), bash('git push', { status: 'running' })]} open={false} live />);
  expect(screen.getByRole('status')).toHaveTextContent('Commande git push · 2');
});
it('output cut by lines and by length', async () => {
  const out = Array.from({ length: 43 }, (_, i) => `line ${i}`).join('\n');
  render(<Burst {...base} tools={[bash('ls', { output: out })]} open />);
  await userEvent.click(screen.getByRole('button', { name: /ls/ }));
  expect(screen.getByText('… 31 lignes masquées')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'tout voir' }));
  expect(screen.getByText(/line 42/)).toBeInTheDocument();
  // 10 000 caractères sur une ligne : coupés à 4 000.
});
it('a diff switches between unified and side by side', async () => { /* bouton « Côte à côte » ↔ « Unifié » */ });
```

- [ ] **Step 2 : lancer, vérifier l'échec**

Run : `pnpm --filter desktop exec vitest run test/burst.test.tsx` → FAIL (module absent).

- [ ] **Step 3 : implémenter `Burst.tsx` et le mode `split` de `DiffView`**

Libellé de la ligne : textes fixés par la maquette, avec pluriels : « fichier lu / fichiers lus », « recherche(s) »,
« fichier modifié / fichiers modifiés », « commande(s) », « échec(s) ». Ordre : lus, recherches, autres outils (leur nom),
modifiés, commandes, puis « · N échec(s) ». Une ligne d'outil = verbe, cible (`target()`), méta (`+a −d` d'un diff,
`exit N` d'un échec), durée, chevron. Elle se déplie si elle a un détail : diff (`FileChange.diff`), sortie (`output` ou
`error`), captures. Une modification réussie garde « Voir la modification » (`onChange`). Une ligne `flash` s'ouvre et
s'allume, comme `ActionGroup` aujourd'hui. Les mises à jour de tâches (`todos`) ne sont pas des lignes : la tâche 3 les
montre en trace.

- [ ] **Step 4 : lancer, vérifier le succès** — `vitest run test/burst.test.tsx` → PASS.

- [ ] **Step 5 : commit** — `feat(desktop): an action burst folds to one line and opens on its tool rows`

---

### Task 3 : le fil en conversation

**Files :**
- Modify : `apps/desktop/src/session/Thread.tsx` (réécriture du rendu, mêmes `ThreadProps` + `pending`, voir tâche 4)
- Create : `apps/desktop/src/session/HelperCard.tsx`
- Create : `apps/desktop/src/styles/conversation.css` ; Modify : `apps/desktop/src/styles/session.css` (retrait du rail)
- Delete : `apps/desktop/src/session/ActionGroup.tsx` (une fois `Burst` en place, après avoir vérifié avec
  `git grep ActionGroup` qu'il n'a plus d'appelant)
- Modify : i18n (`t.session.thread.conv.*`)
- Test : `apps/desktop/test/thread-conversation.test.tsx` ; adapter `test/thread-images.test.tsx`

**Interfaces :**
- Consumes : `Burst` (tâche 2) ; `todoTrace`, `exchangeFoot` (tâche 1) ; `Say`, `TaskRow`, `ObjectiveRow`, `MessageCard`,
  `RigBubble`, `RigTaskCard`, `RigNoticeLine`, `RigNoticeFold`, `NoticeLine`, `PlanCard`, `WaitLine` tels quels.
- Produces :
  - `HelperCard({ session, items, item, offline, onOpen }: { …; onOpen(helperId: string): void })`
  - Nouvelle prop de `ThreadProps` : `onHelper(helperId: string): void` (ouvre le panneau, tâche 5).
  - Attributs DOM pour le clavier et l'e2e : chaque élément navigable porte `data-nav`, chaque consigne `data-prompt`,
    chaque rafale `data-burst={segment.key}`.

- [ ] **Step 1 : écrire les tests qui échouent**

```tsx
it('the prompt is a bubble on the right, the agent named once per exchange', () => {
  renderThread(items);
  const turn = screen.getAllByRole('article')[0]!;
  expect(within(turn).getByText('Câble la liste').closest('[data-prompt]')).toHaveClass('prompt');
  expect(within(turn).getAllByText('Nova', { selector: '.agent-name' })).toHaveLength(1);
});
it('a decided permission sits on the right with who and when', () => {
  renderThread(items);
  expect(screen.getByText(/Shell · autorisé une fois · PC · \d\d:\d\d/)).toHaveClass('decided');
});
it('a todo update leaves a trace, not a row', () => { /* « ☑ B · ▶ C » */ });
it('a finished exchange ends with its foot, a running one does not', () => { /* fichiers, +a −d, durée */ });
it('no exchange folds any more: the first of 20 still shows its prompt', () => {});
it('a live subagent is a card with its current action; finished, a line with its report', () => {});
it('items the mockup does not show keep their cards in the agent column', () => {
  // sent, received, plan, rig handoff : présents, sous .agent-col
});
it('the clock renders only the exchange whose action runs', () => { /* compteur de rendus, comme aujourd'hui */ });
```

`renderThread` est local : il reprend le montage de `thread-images.test.tsx` (`fakeSession`, `exchanges(items)`).

- [ ] **Step 2 : lancer, vérifier l'échec** — `vitest run test/thread-conversation.test.tsx` → FAIL.

- [ ] **Step 3 : réécrire le rendu de `Thread.tsx`**

Un échange est un `<article class="turn">` avec : consigne (bulle droite et heure), ou `TaskRow` pour une
`<task-notification>` ; les ouvreurs (`received`, avis) ; puis l'en-tête de l'agent (bot 20 px et nom) ; puis les
segments, chacun dans la colonne de l'agent sauf `decision`, qui va à droite. Une trace de tâches suit la rafale qui
porte la mise à jour (`todoTrace(liste précédente, todosOf(dernier todo de la rafale))`). Le pied d'échange vient après le
dernier segment d'un échange qui n'est pas en cours (même condition que l'`ended` d'aujourd'hui) ; ses noms de fichiers
appellent `onChange(path)`. Le marqueur « non lu », `WaitLine`, la ligne « en attente », la fin figée et la fin de session
restent, restylés en séparateurs. Supprimer le repli par échange (`OPEN_TURNS`, `useKeys` des échanges dépliés,
`folded`). Garder `memo` sur l'échange et la règle `ticks()` : l'horloge n'atteint que l'échange dont une action tourne.

- [ ] **Step 4 : lancer, vérifier le succès** — `pnpm --filter desktop test` → PASS (les tests du rail qui affirmaient
  `.rail` / `.r` sont mis à jour, pas supprimés).

- [ ] **Step 5 : commit** — `feat(desktop): the session thread reads as a conversation`

---

### Task 4 : la demande de permission dans le fil

**Files :**
- Create : `apps/desktop/src/session/PermissionCard.tsx`
- Modify : `apps/desktop/src/session/Reply.tsx` (n'épingle plus `sortOf(p) === 'approval'` ; garde questions et plans) ;
  `apps/desktop/src/session/SessionPage.tsx` (passe `pending` et `actions` au fil, bandeau au-dessus de la saisie, touches
  `Y` / `A` / `N` / `C`)
- Test : `apps/desktop/test/permission-card.test.tsx` ; adapter `test/session-reply.test.tsx`

**Interfaces :**
- Consumes : `PendingActions`, `sortOf` (`PendingCard.tsx`) ; `alwaysScope`, `DECISION_OFFERS` (`@ledge/protocol`) ;
  `decisions.decide(session, decision, note?, restore?)`.
- Produces :
  - `PermissionCard({ pending, asker, source, actions, relay, noteOffered }: { pending: Pending; asker: string; source: string | null; actions: PendingActions | null; relay: string | null; noteOffered: boolean }): JSX.Element`.
    Elle porte `id="pending-card"` pour le bandeau.
  - `ThreadProps.pending?: { card: Pending; actions: PendingActions | null; relay: string | null } | null`
  - `PendingBanner({ onShow }: { onShow(): void })` : « Décision en attente · Y une fois · A toujours · N refuser · Voir ».

- [ ] **Step 1 : écrire les tests qui échouent**

```tsx
it('a shell request shows its command and four answers', () => {
  render(<PermissionCard pending={{ kind: 'permission', tool: 'Bash', text: 'git push origin x', source: 'hook' }} … />);
  for (const name of ['Une fois', 'Toujours cette session', 'Refuser', 'Refuser avec un mot…']) expect(screen.getByRole('button', { name: new RegExp(name) })).toBeEnabled();
});
it('« toujours » opens a menu with the harness scope only, and is absent when not offered', () => {});
it('« refuser avec un mot » sends the note on Enter', async () => {
  // decide('deny', 'pas sur main')
});
it('a subagent request names its source', () => { /* « · Explore » */ });
it('offline: no card, no spinner', () => {});
it('read only or a subagent page: no buttons, « Réponse par Nova »', () => {});
it('a decision made elsewhere replaces the card with its line', () => {
  // rerender : pending → undefined, item permission décidé par { kind: 'device', name: 'iPhone' } → « autorisé une fois · iPhone »
});
it('Y, A, N, C answer from the thread; ignored while typing in the reply', () => {});
```

- [ ] **Step 2 : lancer, vérifier l'échec**.

- [ ] **Step 3 : implémenter**

Aperçu : une `diff` montre `DiffView` du fichier (`pending.body` quand c'est un diff, sinon `pending.text`) ; une
commande montre `$ <text>` en mono. Contexte : le dossier de la session (`session.workdir ?? session.cwd`). Le menu
« Toujours » liste une entrée : « Ne plus demander pour : » + `t.session.pending.alwaysScope[alwaysScope(tool, pending)]`.
« Refuser avec un mot… » n'apparaît que si `DECISION_OFFERS[tool].note` contient `pending.kind`. Dans `Reply`, retirer la
branche `approval` de `PendingCard` et ses touches Y/N, que `SessionPage` reprend (y compris le cas actuel `termDecides`
sur la vue Terminal).

- [ ] **Step 4 : lancer** — `pnpm --filter desktop test` → PASS.

- [ ] **Step 5 : commit** — `feat(desktop): a permission request is a card in the thread`

---

### Task 5 : le sous-agent dans le panneau latéral

**Files :**
- Modify : `apps/desktop/src/session/SidePane.tsx` (`PaneTab` gagne `{ kind: 'helper'; id: string }`) ;
  `apps/desktop/src/session/SessionPage.tsx` (`onHelper` ouvre ou active cet onglet)
- Test : `apps/desktop/test/side-pane-helper.test.tsx`

**Interfaces :**
- Consumes : `HelperCard.onOpen` (tâche 3) ; `exchanges(items, helperId)`, `subagentOf`.
- Produces : l'onglet `helper` affiche `<Thread … helper={subagentOf(...)} xs={exchanges(items, id)} />` sans saisie.
  Son titre est le type du sous-agent, avec le libellé « sous-agent ». `Échap` le ferme comme les autres onglets.

- [ ] **Step 1 : test qui échoue** — « Ouvrir le fil » ajoute un onglet `Explore · sous-agent` qui montre la tâche du
  sous-agent en consigne (« Agent principal ») et ses actions ; un second clic active l'onglet existant sans le doubler.
- [ ] **Step 2 : vérifier l'échec**. **Step 3 : implémenter**. **Step 4 : vérifier**.
- [ ] **Step 5 : commit** — `feat(desktop): a subagent's thread opens beside the session`

---

### Task 6 : tâches au-dessus de la saisie, « Direct », clavier du fil

**Files :**
- Modify : `apps/desktop/src/session/TodoBar.tsx` (au-dessus de `Reply`, le libellé de la maquette) ;
  `apps/desktop/src/session/SessionPage.tsx` (bouton Direct, touches)
- Create : `apps/desktop/src/session/threadKeys.ts`
- Test : `apps/desktop/test/thread-keys.test.ts`, `apps/desktop/test/session-live.test.tsx`

**Interfaces :**
- Produces : `threadKey(e: { key: string; ctrlKey: boolean; inField: boolean; diffOpen: boolean }): ThreadKeyAction | null`,
  avec `type ThreadKeyAction = 'next' | 'prev' | 'toggle' | 'prevPrompt' | 'nextPrompt' | 'live' | 'unfoldAll' | 'reply' | 'todos'`.

- [ ] **Step 1 : tests qui échouent**

```ts
expect(threadKey({ key: 'j', ctrlKey: false, inField: false, diffOpen: false })).toBe('next');
expect(threadKey({ key: 'j', ctrlKey: false, inField: false, diffOpen: true })).toBeNull(); // J/K restent aux fichiers (écart 7)
expect(threadKey({ key: 'o', ctrlKey: true, inField: true, diffOpen: false })).toBe('unfoldAll');
expect(threadKey({ key: 'g', ctrlKey: false, inField: true, diffOpen: false })).toBeNull();
for (const [k, a] of [['[', 'prevPrompt'], [']', 'nextPrompt'], ['End', 'live'], ['/', 'reply'], ['i', 'reply'], ['t', 'todos']]) …
```

Et dans `session-live.test.tsx` : remonter le fil fait paraître « ↓ Direct » ; deux éléments arrivés entre-temps donnent
« · 2 nouveaux » ; un clic revient en bas et cache le bouton.

- [ ] **Step 2 : vérifier l'échec**. **Step 3 : implémenter** (« nouveaux » = ids de `displayIds` apparus depuis que le
  lecteur a quitté le bas ; `[` / `]` sautent entre les `[data-prompt]`). **Step 4 : vérifier**.
- [ ] **Step 5 : commit** — `feat(desktop): the thread follows the live edge and walks with the keyboard`

---

### Task 7 : vérification visuelle et e2e

**Files :**
- Modify : `apps/desktop/e2e/thread.ts` (fixtures : un échange fini avec échec, un échange en cours avec sous-agent et
  demande) ; Create : `apps/desktop/e2e/thread-conversation.spec.ts`
- Modify : `docs/screens/session-thread-{light,dark}.png` (régénérées)

- [ ] **Step 1** : écrire l'e2e. Ouvrir une session dans l'IDE ; la rafale « 12 fichiers lus · 3 recherches » s'ouvre au
  clic ; `Y` sur la demande envoie `session.decide` `accept` au daemon simulé ; « Ouvrir le fil » ouvre l'onglet du
  sous-agent ; remonter fait paraître « Direct ».
- [ ] **Step 2** : `pnpm --filter desktop test:e2e -- thread-conversation` → PASS.
- [ ] **Step 3** : captures `LEDGE_SCREENSHOTS=1 pnpm --filter desktop exec playwright test e2e/screenshots.spec.ts`,
  colonne (660 px) et large (1040 px), clair et sombre. Les comparer à la maquette, zoom à 200 %, alignements vérifiés.
- [ ] **Step 4** : `pnpm --filter desktop typecheck && pnpm --filter desktop test` → vert.
- [ ] **Step 5 : commit** — `test(desktop): the conversation thread end to end, screens refreshed`
