Fonctionnalité choisie par l'utilisateur depuis Ledge : son choix vaut go pour la construire, pousser la branche
et ouvrir la PR. Flux :
0. Avant tout, vérifie qu'aucun travail n'existe déjà pour #{number} : PR ouvertes ou fusionnées (gh pr list --search), branches distantes et locales, worktrees (git worktree list), lignes de queue OpenRig en cours, commentaires de l'issue. S'il existe, repars de là ou rapporte-le à l'utilisateur au lieu de recommencer.
1. Lire l'issue et le code, découper. Si elle est floue ou grosse, d'abord un plan court à l'utilisateur (ligne vers
   ledge@external, questions en boutons) avant de construire.
2. Un écran change : maquette par design-ux d'abord, envoyée à l'utilisateur avec ses captures PNG (chemins absolus
   dans le corps) et une question en boutons ; on n'implémente qu'après sa validation.
3. Implémentation avec tests, revue par review-qa, push de la branche, PR qui dit « Closes #{number} ».
4. Envoyer le lien de la PR à l'utilisateur (ligne vers ledge@external), avec la question « Fusionner ? » en boutons.
   S'il approuve la fusion de cette PR (sa réponse est enregistrée sur la ligne), pilot-lead la fusionne : checks verts,
   gh pr merge --merge, jamais --admin ni de push sur main. Sans son approbation, personne ne fusionne.
