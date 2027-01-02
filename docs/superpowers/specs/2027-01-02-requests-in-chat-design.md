# Requests in the chat, no Tasks view (Desktop)

Approved by the owner on 2027-01-02, from the mockup (`docs/mockups/requests-in-chat/index.html`, a copy with invented data).

## Why

Agents give each other tasks; the owner follows them in the Atelier. The Tasks view of the sidebar is not useful to them. But on Desktop it is the only place to answer a question, a note proposal or a report an agent puts to the user, so these move to the asking agent's chat, as on the phone (`apps/mobile/src/screens/TaskFoot.tsx`).

## What the owner sees

1. No « Tâches » in the activity bar, no badge, no Ctrl+/ shortcut.
2. A session with an open request: « t'attend » beside its name in Projects, an amber dot on its tab. Reuse the existing waiting marks where they fit.
3. In its chat, just above the composer, one card: who asks and what for, the title, the text, then
   - question with options: one choice, the recommended one marked « conseillé », « Envoyer ce choix ». Writing in the composer answers instead (button « Répondre »), and clears the choice;
   - question without options: the composer answers (« Écris ta réponse à X… », « Répondre »);
   - note proposal: Ajouter / Modifier / Refuser, and the flag and new-note variants that exist today;
   - report: Créer l'issue / Modifier avant / Ignorer, as today.
4. « Plus tard » folds the card to one line with « Répondre ». While folded, the composer sends an ordinary message. Notes and reports never take over the composer.
5. Once answered, a card « Tu as répondu » stays in the thread, in the v0.99 card style. Errors and « already handled elsewhere » are said in the card; a typed answer is never lost.
6. Several requests: the oldest first, « 1 sur 2 ».
7. No request: the chat is exactly as today.

## Decisions

- Role proposals stay in Réglages › Rôles, routines in Routines: unchanged.
- A notice or alert about a request opens the asking session's chat with the card unfolded. Any other link to a task opens the chat of the session concerned, or the Atelier when there is none here. The island's `{kind:'task'}` target stays valid on the wire.
- `decisionOptions` also reads options written in one sentence: « Options : 1) … ; 2) … . Ma recommandation : 1. ». At least two options, otherwise plain text. Lists on separate lines keep working. Text that is not understood is shown whole: nothing the agent wrote may disappear.
- An approval the agent's own tool is waiting for (`PendingCard`) goes first; the request shows after it. Keys y/n keep acting on the approval only.
- A saved layout on the Tasks view falls back to Projects.
- The daemon already drops a request when its session ends. A request whose asker has no chat here (program, other machine), if the daemon accepts one, must still be answerable: check, and report the case rather than invent a screen.
- One draft per recipient: the ordinary message and each question keep their own text and images. Opening, folding or changing request shows the draft of what the field now writes to; a text never changes recipient by itself. A dictation ends first, in the text it began in. A question that comes while the field is in use, even without a word yet (an image, a dictation), comes folded.
- A question that closes with an answer not sent keeps it in the field, where it can be read but not sent; « Fermer » leaves it in the ordinary message. Where no field is left (archived session), the card shows it.
- When it is not clear where the last option ends, or which one is advised, the text is shown whole rather than a wrong button or a wrong « conseillé ».
- A card opens on the first line of its title, and so does the next one. Only moving to a choice with the keyboard scrolls it. Words out of sight fade at that edge.
- The card's buttons are always whole in view; what is above them scrolls, in a small chat, a narrow pane or a low window. A choice reached by the keyboard comes into view above the buttons.
- In the Atelier (added with the owner's agreement, 2 January 2027), a session with an open request shows « T'attend » in place of « Disponible », and « vous attend » counts it once. It reads the same source as the mark in Projects and follows the board's existing rule for a question an agent asked: at work, it stays at work, wears the mark and is in both counters; an approval, an error, a start or a lost machine goes first.
- Dead code, styles, texts (fr and en) and tests of the view are removed; what others import from those files is moved, not duplicated. User-facing docs and `ledge brain @ledge` text that mention the view are corrected.

## Out of scope

Phone, TUI, daemon task rules, release and version number.

## Done when

Typecheck, lint, unit tests, and the touched Desktop e2e pass; new tests cover each case above, in French and English, dark and light captures; narrow chat panes do not overflow; keyboard and screen reader can answer.
