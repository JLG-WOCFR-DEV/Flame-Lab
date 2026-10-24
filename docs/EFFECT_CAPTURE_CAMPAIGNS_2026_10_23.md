# Effect : photo PNG et campagnes navigateur — 23 octobre 2026

## Portée et contrats

Suite au [lot décors/Workers](EFFECT_DECORS_WORKERS_2026_10_23.md), la photo
ponctuelle utilise un scope Effect 4.0.6. Le point d'entrée de persistance reste
léger : validation puis import dynamique, sans Effect dans le graphe initial.
Après cet import, rendu synchrone et `toBlob` partagent toujours la même pile.
Un rendu asynchrone termine avant l'encodage ; une annulation attend ce rendu
non interruptible avant de rejeter. L'encodage natif ne peut pas être annulé :
ses réponses tardives ou doubles sont ignorées, sans attendre une réponse après
annulation. `StillCaptureError` distingue rendu et encodage, avec cause originale.
`AbortSignal` reste une option transitoire, absente du document sérialisé.

La barre refuse les demandes simultanées, annule au démontage et vérifie le
cœur, le canevas, la recette et la disponibilité avant le rendu et après
l'encodage. Elle ne télécharge pas une capture devenue obsolète. Un refus de
clic libère le lien et son URL ; le téléchargement réussi conserve son délai
de révocation de dix secondes et le nettoyage au démontage.

Le même renderer est utilisé. Aucun kernel, texture, dispatch, miroir CPU,
limite WebGPU, état de simulation React ou readback de volume n'est modifié.
La photo reste explicitement demandée ; aucun scope n'entre dans la boucle de
frame. La cible JavaScript ES2023 et les formats natifs du canevas sont conservés.

## Campagnes

Les huit outils actifs de `scripts/refonte` sont raccordés : studio (C21),
performance du banc (C12), traces (C17), espace vide (C18), premier pixel (C22),
jugement (C23), qualification multi-navigateurs (C28) et démarrage alterné (C32).
`campaign-scope.mjs` fournit une frontière Promise sur `Effect.scoped` et
`Effect.acquireRelease`, afin de conserver les corps de mesure existants.

Les profils, contextes, navigateurs, pages explicites et sessions CDP sont
libérés une seule fois, dans l'ordre inverse des acquisitions. Une session CDP
peut être détachée au point prévu du protocole ; son finalizer devient ensuite
sans effet. Tous les autres nettoyages sont tentés même si l'un échoue ; les
erreurs du travail et des nettoyages sont restituées ensemble.

Les scopes de screencast arrêtent la capture, retirent les listeners et attendent
**toutes** les écritures/ACK acceptés, même après un échec d'arrêt ou d'écriture.
Les rejets d'écriture sont observés dès leur création. Les captures C28 sans CDP
restent des PNG Playwright séquentiels espacés nominalement de 100 ms.

Le scope racine possède le verrou GPU et les handlers SIGINT/SIGTERM/SIGHUP.
Les scopes enfants héritent du signal ; Playwright ne doit pas quitter le
processus avant ces finalizers. L'annulation est coopérative : une acquisition
ou opération Playwright non annulable est drainée, avec ses délais natifs, avant
la fermeture. Les points de contrôle interdisent une acquisition suivante.
Elle n'est donc pas nécessairement instantanée pendant une fenêtre de mesure.

Ordre froid/chaud, viewport/DPR, fenêtres, seuils, observateurs, schémas de rapport
et méthodes d'analyse restent inchangés. Aucun retry automatique et aucune
parallélisation des cas GPU n'est ajouté. Les anciennes campagnes legacy ne
sont pas migrées dans ce lot. Ces scopes ne prouvent ni convergence physique,
ni performances, ni qualification d'un matériel supplémentaire.

## Vérification

Les tests `effect:check` couvrent la pile rendu/encodage, les annulations avant
import, pendant un rendu asynchrone et pendant l'encodage, les réponses tardives,
les erreurs typées, l'ordre de fermeture, les nettoyages en échec, les profils
réels temporaires, les signaux hérités et la fonction réelle de capture C22 en
échec de navigation. La barrière `effect:bundle:check` vérifie aussi l'absence
des scopes photo du graphe statique initial.

Résultats exécutés :

- `npm run validate:project` avant modification : limite Portly de dix minutes
  atteinte pendant les tests liquides, sans échec observé ; Core/app étaient passés.
  Après modification : suite complète terminée, code 0, avec budget de trente minutes.
- `npm run effect:check`, tests de persistance et `npm run app:check` : PASS.
  Les handlers réels d’`ActionBar` sont également exécutés avec doublures de hooks/DOM
  pour démontage pendant import/encodage, concurrence, scène obsolète et refus de clic.
  Nouveaux tests capture/campagnes aussi exécutés sur Node **22.16.0** : PASS.
- `npm run typecheck`, build Vite multipage et `effect:bundle:check` : PASS.
  Les contrôles statiques et packaging du build sont couverts par la validation complète.
- Contrôles existants studio, jugement, premier pixel, qualification navigateur
  et `perf-campaign --self-test` : PASS ; formules et détecteurs conservés.
  La CLI C22 hors ligne est testée sur une matrice incomplète : résumé écrit,
  échec explicite, aucune acquisition de navigateur.
- React Doctor `--scope changed` : **79/100 avant et après**, mêmes cinq constats
  préexistants (trois erreurs, deux avertissements), sans nouvelle suppression.

Essais natifs séquentiels sur le Mac partagé, avec le build compilé :

| Navigateur | PNG Bougie/S en pause | Pic de devices | Appels JS `GPUBuffer.mapAsync` |
| --- | --- | ---: | ---: |
| Chrome 155.0.8059.86 | 1280×900, décodé et inspecté | 1 | 0 |
| Edge 153.0.4234.32 | 1280×900, décodé | 1 | 0 |
| WebKit Playwright 27.2 | 1280×900, décodé et inspecté | 1 | 0 |

Chaque moteur a aussi passé l’encodage PNG 2D natif via le module réel, le refus
d’une réponse tardive, le changement de recette pendant un encodage natif retenu,
le double clic et le refus contrôlé du téléchargement. Une photo en pause rend
une fois, encode une fois et n’avance pas le temps simulé. Les intercepteurs CPU
comptent les appels JavaScript sans lire de champ GPU. Rapport et scripts de
preuve : `output/effect-capture-campaigns/report.json` et `browser.mjs`.

Le cas réel C12 **Bougie/S froid puis chaud** est complet, valide et garde des
sources inchangées. La fonction de capture réelle C22 a enregistré **532 images**,
retiré ses listeners, drainé les écritures et supprimé son profil après fermeture.
Un second cas C12, interrompu par SIGINT pendant le passage froid, termine ce
passage puis refuse le chaud : une seule passe, `complete=false`, code de sortie 1,
profil supprimé. Les harnesses de preuve réussissent avec code 0. Rapports :
`perf-smoke/campaign.json`, `campaign-smoke-report.json`, `interruption-report.json`
sous `output/effect-capture-campaigns/`.

Ces cas vérifient le cycle de vie ; la charge CPU partagée et la matrice réduite
ne constituent pas une nouvelle qualification de performances. Les matrices
complètes C17/C18/C21/C22/C23/C28/C32, Firefox, Safari réel, Electron natif,
autres matériels et mobile réel n’ont pas été rejoués pour ce lot. Le contrôle
sans WebGPU C28 n’a pas été rejoué ; son chemin et ses critères sont conservés.

Référence d’API : [Scope, Effect 4.0.6](https://effect.website/docs/v4/api/effect/Scope).

