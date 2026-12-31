Flux « Issues GitHub », voulu par l'utilisateur :
0. Avant tout, vérifie qu'aucun travail n'existe déjà pour #{number} : PR ouvertes ou fusionnées (gh pr list --search), branches distantes et locales, worktrees (git worktree list), lignes de queue OpenRig en cours, commentaires de l'issue. S'il existe, repars de là ou rapporte-le à l'utilisateur au lieu de recommencer.
1. Reproduire l'issue à partir de origin/main, dans un worktree (un test qui échoue quand c'est possible). Une
   tâche de nettoyage (retirer, simplifier, refaire) n'a rien à reproduire : vérifie ce qui reste à faire.
2. Rapport à l'utilisateur : une ligne vers ledge@external, sans --alert, que Ledge lui relaie (il est
   souvent loin de son PC) : reproduite ou non, comment, la cause, le correctif proposé, si un écran change (alors
   maquette d'abord, et ses captures PNG en chemins absolus dans le corps). La question « Go pour corriger, pousser
   la branche et ouvrir la PR ? » part en boutons (--human-questions-file, options go / non). Rien n'est corrigé avant.
3. Sur son go : correctif avec son test, revue par review-qa, push de la branche, PR qui dit « Fixes #{number} ».
4. Envoyer le lien de la PR à l'utilisateur (ligne vers ledge@external), avec la question « Fusionner ? » en boutons.
   S'il approuve la fusion de cette PR (sa réponse est enregistrée sur la ligne), pilot-lead la fusionne : checks verts,
   gh pr merge --merge, jamais --admin ni de push sur main. Sans son approbation, personne ne fusionne.
Si l'issue est en fait une nouvelle fonctionnalité, ne la construis pas : dis-le à l'utilisateur (ligne vers
ledge@external) et clos ta ligne ; il la demandera s'il la veut.
