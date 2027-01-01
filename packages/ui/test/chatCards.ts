/** One sample per case of docs/mockups/chat-cards, as the text reaches the agent, all invented. Shared with the apps' tests
 *  (`@ledge/ui/test/chatCards`). Kept free of vitest. */
import type { ThreadItem } from '@ledge/protocol';

export const AT = '2027-01-01T13:02:00.000Z';
type Prompt = Extract<ThreadItem, { kind: 'prompt' }>;
type Notice = Extract<ThreadItem, { kind: 'notice' }>;
export const prompt = (text: string, more: Partial<Prompt> = {}): Prompt => ({ kind: 'prompt', id: 'prompt-1', at: AT, turn: 1, text, ...more });
export const notice = (text: string, more: Partial<Notice> = {}): Notice => ({ kind: 'notice', id: 'notice-1-0', at: AT, turn: 1, notice: 'other', text, ...more });
/** As Claude Code wraps what a program types at once. */
export const wrapped = (text: string): string => `<pasted_content id="96e9">\n${text}\n</pasted_content id="96e9">`;

const message = (from: string, body: string) => `<ledge-message from="${from}" tool="claude" id="m0000a1">(message de la session ${from}, pas de l'utilisateur ; pour répondre : SendMessage vers ${from}) ${body}</ledge-message>`;
const task = (from: string, body: string, attrs = '') => `<ledge-task id="t0000a1" from="${from}"${attrs}>${body}</ledge-task>`;
const routine = (attrs: string, body: string) => `<ledge-routine name="menu-cantine" ${attrs}>${body}</ledge-routine>`;
const job = (status: string, summary: string, more = '') => `<task-notification>\n<task-id>b7x</task-id>\n<output-file>/tmp/agent/tasks/b7x.output</output-file>\n<status>${status}</status>\n<summary>${summary}</summary>${more}\n</task-notification>`;
const watch = (event: string) => `<task-notification>\n<task-id>b8x</task-id>\n<summary>Monitor event: "Envoi du catalogue"</summary>\n<event>${event}</event>\n</task-notification>`;

export const TEXT = {
  routineOn: routine('answer="approved"', "L'utilisateur a activé ta routine « menu-cantine » : 07:30, 11:15, 17:45 (tous les jours)."),
  routineChangeOn: routine('answer="approved"', "L'utilisateur a activé ta modification de la routine « menu-cantine » : 07:30, 11:15, 17:45 (lun-ven)."),
  routineOff: routine('answer="refused"', "L'utilisateur a refusé ta routine « menu-cantine » : elle n'est pas programmée."),
  routineChangeOff: routine('answer="refused"', "L'utilisateur a refusé ta modification de la routine « menu-cantine » : elle reste telle qu'elle était."),
  routineRun: routine('slot="11:15" late="false"', 'Recopie le menu de la semaine, ⏎ puis affiche-le.'),
  routineLate: routine('slot="11:15" late="true"', 'Recopie le menu de la semaine, ⏎ puis affiche-le.'),
  message: message('Bix', "Le formulaire de contact refuse les champs vides, voir `feat/contact`. ⏎ Dis-moi si le ton te va."),
  messageToSeveral: message('Nova', '(à Otto, Iris, Kai) La salle verte ferme à 19 h ce jeudi.'),
  broadcast: "Message de l'utilisateur (à tout le projet Atlas) : Pas de visite demain matin.",
  undelivered: `<ledge-notice to="Vera">Ledge n'a pas pu remettre ton message à Vera (« Les photos sont triées. ») : la session s'est terminée avant de le recevoir</ledge-notice>`,
  taskIn: task('Otto', 'Tâche de Otto : « Ranger les recettes ». Lis-la : ledge task show t0000a1 ; prends-la : ledge task take t0000a1 ; à la fin : ledge task done t0000a1 "résultat" (ou ledge task refuse t0000a1 "raison").'),
  taskDone: task('Max', 'Tâche « Ranger les recettes » terminée par Max : Recettes rangées : une page par saison. Il manque encore… (ledge task show t0000a1)'),
  taskRefused: task('Bix', "Tâche « Changer le logo » refusée par Bix : Le dessin d’origine est introuvable. (ledge task show t0000a1)"),
  taskCancelled: task('Otto', "Tâche « Traduire le plan » annulée par Otto : le plan change cet été. Arrête d'y travailler."),
  taskPassed: task('Otto', "Tâche « Boutique : cartes postales » passée à Kai par Otto. Arrête d'y travailler."),
  reminder: task('Ledge', 'Tu es au repos et tu tiens encore t0000a1 « Ranger les recettes » (prise), t0000a2 « Relire la notice » (à prendre). Prends ce qui est à prendre, termine (ledge task done ‹id> "‹résultat>"), passe (ledge task pass) ou refuse ce que tu ne feras pas ; si tu attends quelqu\'un, ne fais rien.'),
  taskLost: task('Ledge', "Tâche « Compter les chaises » abandonnée : studio est injoignable (ledge task show t0000a1)", ' code="task_expired" address="studio:Kai" machine="studio"'),
  answered: task('Ledge', 'Tâche « Quelle couleur pour l’en-tête ? » terminée par Ledge : vert : la plus lisible des trois (ledge task show t0000a1)'),
  pr: 'L’utilisateur te confie #12 « Page des horaires » : lance ledge pr show 12, sa consigne et la marche à suivre y sont.',
  handover: '<ledge-handover>Ton contexte est presque plein (88 %) : une nouvelle session va prendre ta place. Écris ton bilan de relève en une seule commande : ledge handover "<bilan>", avec ces sections : Fait : … En cours : …</ledge-handover>',
  limit: 'Your claude.ai usage limit has reset. Continue the task you were working on when the limit was reached; do not repeat work that is already complete.',
  jobDone: job('completed', 'Background command "Compte les photos" completed (exit code 0)'),
  jobFailed: job('failed', 'Background command "Export du catalogue" failed with exit code 1'),
  jobStopped: job('killed', 'Background command "Aperçu du catalogue" was stopped'),
  agentDone: job('completed', 'Agent "Relire les légendes" finished', '\n<result>Un rapport.</result>'),
  agentWaiting: job('completed', 'Agent "Relire les légendes" is waiting on its own background work'),
  watch: watch('Page 3 sur 8 envoyée'),
  watchEnd: job('completed', 'Monitor "Envoi du catalogue" stream ended', '\n<event>Page 8 refusée\nReprise prévue à 9 h\nALL DONE</event>'),
  compaction: 'OpenRig automatic compaction preparation is now required.\nContext usage was 80% in the latest sample, taken at 2027-01-01T08:00:00.000Z; configured compaction threshold is 80%.\nThe 25-minute ceiling starts after preparation delivery returns; become idle within it.',
  compacted: 'OpenRig post-compaction turn boundary. Please acknowledge this message briefly. Do not restore yet; the next normal user message will contain the restore instructions.',
  wake: '[OpenRig watchdog scheduler · policy: periodic-reminder · job: 01AAAAAAAAAAAAAAAAAAAAAAAA]\nWake timer fired for parked qitem qitem-20270101154030-aaaaaaaaaaaaaaaa. Resume the recorded continuation and update the row.',
  seat: 'OpenRig-generated identity context (not a project task):\ndocs-writer@demo-site\nOpenRig session identity:\n- rig: demo-site\n- pod: docs\n- member: writer\n- member_label: Writer\nEnd of generated identity context.\n\n# Rôle : writer',
  unknown: '<ledge-machine name="studio" state="up">La machine « studio » est de nouveau joignable.</ledge-machine>',
  // Seen in real conversations, absent from the approved mockup: additions, to be approved.
  relief: 'Tu prends la relève de Max, dont le contexte était plein. Voici son bilan :\n\nFait : le printemps. Suite : l’hiver.\n\nSes tâches en cours te sont passées par Ledge : elles t\'arrivent une à une. Relis le bilan complet avec `ledge handover show`.',
  compactionByHand: 'OpenRig manual compaction was requested for this seat. This request does not depend on the context threshold.\nPreparation deadline: 2027-01-01T08:03:00.000Z (UTC); 180000 ms remaining when this request was constructed.',
  restore: 'Please respond to this normal user message now by restoring this Claude session after compaction.\nThis is the operator-authorized OpenRig restore request referenced by the compact summary.\nRun: rig compaction-packets release --session x',
  taskDropped: task('Ledge', "Tâche « Peser les colis » abandonnée : Kai s'est terminée sans la finir (ledge task show t0000a1)"),
  jobsPrevious: "<task-notification>\n<task-id>b1</task-id>\n<task-id>b2</task-id>\n<status>stopped</status>\n<summary>2 background shell command tasks didn't finish before the previous session ended. Task ids: b1, b2.</summary>\n<note>No completion record was found.</note>\n</task-notification>",
  prBrief: 'L’utilisateur te confie !7 « Corriger la liste » (https://git.example.test/demo/app/-/merge_requests/7), à travailler dans /tmp/demo.\n\nSa consigne :\nCorrige la liste vide.\n\nLe dernier commit de !7 est abcdef12. Récupère-le.\n\nRègles :\n- Commandes : ledge pr text …'
} as const;
