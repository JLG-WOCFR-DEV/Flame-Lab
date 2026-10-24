# Effect — décors et Workers, 23 octobre 2026

Lot demandé par l'utilisateur après l'évaluation isolée. Effect `4.0.6` est
une dépendance runtime épinglée ; la version produit reste `0.7.0-alpha.1`.
Les [scopes et finaliseurs officiels](https://effect.website/docs/v4/resource-management/scope)
encadrent uniquement les opérations structurelles ponctuelles.

## Implémentation

- `src/core/async/runScopedTask.ts` ferme le scope avant de résoudre l'API
  Promise existante. Il propage les erreurs métier avec leur cause et la
  raison originale du signal lors d'une annulation.
- `src/core/obstacles/index.ts` conserve la validation et la copie coopérative
  bornée avant l'import différé de `workerEffect.ts`. Le scope possède le
  Worker ; succès, erreur et interruption détachent les handlers et le
  terminent. Une annulation pendant sa création est recontrôlée avant dispatch.
- `src/app/scenes/session.ts` charge `loadDecorEffect.ts` seulement lorsqu'un
  décor est demandé. Le scope possède les ressources en préparation. Une
  acquisition qui ignore le signal est attendue avant de libérer son résultat
  tardif. Un commit réussi transfère la propriété à la session active jusqu'à
  `clear()` ou `dispose()` ; la sortie du scope ne détruit pas le décor affiché.
  Le conteneur d'assemblage est enregistré avant la création des accessoires,
  afin de libérer aussi les ressources d'un assemblage partiellement échoué.
- Les contrôles de révision, signal, identité de grille et recette restent
  présents avant toute application du masque et du décor. Le fetch reçoit
  toujours le signal ; le parsing glTF non annulable conserve son nettoyage
  des ressources tardives. Les erreurs `DecorLoadError` distinguent chargement,
  assemblage et masque ; les erreurs Worker distinguent création, transport,
  protocole et calcul.
- `useFlameStudio.ts` attend désormais `core.dispose()` si le décor échoue
  après création du cœur et avant son transfert à l'hôte. Le successeur attend
  ainsi la libération asynchrone r186 même sur ce chemin d'échec.

## Invariants et compatibilité

La cible ES2023 est conservée. Les recettes sans décor ne chargent pas Effect
dans leur graphe de démarrage. Le code du Worker de voxelisation, ses budgets,
les kernels GPU, les dispatches et la boucle de frame restent inchangés.
Aucun renderer/device, state React contenant des ressources GPU, readback par
frame ou mécanisme de relance automatique n'est ajouté. Les formats de scène,
de bundle et de partage ne changent pas.

## Vérifications

- `npm run validate:project` avant modification : réussi.
- Installation `effect@4.0.6 --save-exact --ignore-scripts` : réussie,
  zéro vulnérabilité signalée.
- Les tests ciblés initiaux de géométrie, d'annulation, de scène et de lifecycle
  passent. Le nouveau cas d'annulation pendant la création du Worker a révélé
  le besoin du contrôle avant dispatch, ajouté dans ce lot.
- Le test d'annulation du vrai Worker remplace son délai fixe de 10 ms par une
  annulation en microtask après soumission : il teste l'opération en vol sans
  dépendre de la vitesse d'exécution du Worker.
- `npm run effect:check` : sept tests de ressources, couvrant succès, erreurs
  de création/transport/protocole/calcul, annulation avant et pendant acquisition,
  callbacks multiples/tardifs, annulation avant import différé, acquisition
  non annulable tardive, assemblage partiel et commit échoués.
- `test-app-lifecycle.mjs` exécute le vrai callback du hook avec une libération
  CPU différée : après échec du décor, un hôte suivant reste bloqué jusqu'au
  terme de `dispose()` ; le pic reste un device simulé.
- Node 22.16.0 : tests Effect, vrai Worker via transport Node, scènes, lifecycle
  et typecheck réussis. La dernière extension de test d'assemblage partiel est
  aussi incluse dans la validation finale.
- `npm run effect:bundle:check` analyse les imports statiques des bundles :
  les trois chunks de scopes/Effect sont absents des graphes de démarrage du
  studio, du banc et du legacy. Le Worker de voxelisation reste indépendant.

- `npm run validate:project`, typecheck et build multipage après les derniers
  changements : réussis. Avertissements existants : chunks >500 ko et import
  dynamique inefficace de `bakeCancellation.ts`.
- Chrome 155.0.8059.86, Edge 153.0.4234.32 et WebKit Playwright 27.2 : chacun
  charge les deux vrais glTF et construit leurs masques dans de vrais Workers,
  vérifie la libération après sortie, annule un Worker après soumission et
  libère un glTF réel arrivé tardivement. Aucun device n'est créé par ces
  contrôles CPU dans le navigateur et aucun Worker ne reste actif.
- Sur le build compilé, chacun de ces trois moteurs atteint l'état prêt pour
  `piece` et `bougie` en S, puis quitte chaque décor vers Torche dans le même
  cœur. Six parcours réussis, aucune exception de page, un seul device créé
  par page et pic d'un device vivant. Rapport et captures de démarrage :
  `output/playwright/effect-migration-2026-10-23/report.json`.
- Le premier passage Chrome en développement rencontre une URL de dépendance
  Vite périmée pendant la réoptimisation des nouveaux imports Effect. Les logs
  du serveur confirment la réoptimisation et le rechargement ; la répétition
  complète après stabilisation réussit sur les trois moteurs. Le rapport de
  première tentative est conservé à côté du rapport final.
- Chrome compilé, glTF volontairement refusé en HTTP 404 puis « Réessayer » :
  device initial déjà libéré à l'affichage de l'erreur, second device créé
  après réessai, pic d'un device vivant, décor prêt et aucune exception de page.
  Rapport : `output/playwright/effect-migration-2026-10-23/error-retry-report.json`.
- React Doctor sur les changements de branche : 79/100, cinq constats ; son
  mode lignes en rapporte six, sur les mêmes fonctions préexistantes. Le diff
  React de ce lot ne contient que l'ajout de `await` à la ligne 116. Deux copies
  temporaires du source, avec et sans ce correctif, donnent le même scan complet :
  **59/100, 91 constats, dont 17 erreurs et 15 avertissements de bugs**. Aucun
  nettoyage React global ni suppression de règle n'est entrepris dans ce lot.

Les tests CPU ne certifient pas le GPU ; ces essais de chargement et de cycle
de vie ne constituent pas une campagne de performances, une nouvelle validation
physique ou un jugement artistique. Safari réel, Firefox, Windows/NVIDIA,
mobile réel et app Electron empaquetée ne sont pas qualifiés dans ce lot.

## Retour arrière

Revenir ensemble aux implémentations Promise de `session.ts` et
`core/obstacles/index.ts`, retirer les trois modules Effect, ses tests et
l'entrée de dépendance/lock. Le correctif `await core.dispose()` est indépendant
et peut être conservé. Aucun rollback de kernel ou migration de document n'est
nécessaire.
