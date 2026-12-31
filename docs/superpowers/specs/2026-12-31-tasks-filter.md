# Tasks view: finished tasks hidden by default

Approved by the owner on 2026-12-31 on `docs/mockups/filtre-taches/index.html` (proposal A).

- **Why.** The Tasks view (Ctrl+/) opened on « Toutes »: 3 tasks under way were lost among more than 200 closed ones.
- **Approaches.** A, three on/off filters with their counts (chosen: one click shows a single state). B, three sections,
  « Terminées » folded (no way to see one state alone).
- **Filters.** « En attente » (open) and « En cours » (taken) are on, « Terminées » (done, refused, dropped) is off. The giver
  filter stays; the counts follow it. A question to the user is « En attente ».
- **Hidden tasks are told.** A line under the list counts the finished tasks left out, with « Afficher ». Nothing under way:
  « Rien en attente ni en cours. » and « Voir les terminées (N) ».
- **Kept for the run.** The filters survive a detail and a change of view, and go back to the default when Ledge restarts.
  A « Voir dans Tâches » opens its task whatever the filters, and no longer resets them.
- **Words.** A row says its state as the filters do: « en attente », « en cours », « attend ta réponse ».
- **Atelier.** An agent's small chat loses its « Tâches » tab: the line between two agents already opens their tasks. A task given
  by Ledge, a program or another machine has no line: it is read in the Tasks view.
- **Out of scope.** The phone, OpenRig's Missions, remembering the filters across restarts.
