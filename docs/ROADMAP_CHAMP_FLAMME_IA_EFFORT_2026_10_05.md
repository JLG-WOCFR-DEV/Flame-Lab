# Roadmap IA / effort — champ flamme

Date : 5 octobre 2026. Statut : **F1–F5 codés et testés localement ; F6a
prototype en rollback, coût refusé ; F6b non ouvert**.
Résultats : [exécution F2–F6](./EXECUTION_CHAMP_FLAMME_F2_F6_2026_10_05.md).
Suivi F6 : [coût de la réduction parallèle](./DIAGNOSTIC_COUT_CHAMP_FLAMME_F6.md),
parité conservée, gate toujours refusée.

Cette feuille affecte les lots du
[plan d’exécution F1–F6](./PLAN_CHATGPT_CHAMP_FLAMME_2026_10_05.md)
et de la [roadmap Fire Pro / Houdini](./ROADMAP_FLAMME_FIREPRO_HOUDINI_2026_10_05.md).
La session de code associée exécute **F1 seulement**. Les affectations ne
signifient pas que des agents ont été lancés ni que Grok a reçu le dépôt.
La gate `0.6.6-browser-scripted-rigid-motion-campaign-validation` reste celle
de `project-status.json` ; cette roadmap ne la remplace pas.

## 1. IA, effort et charge

Les choix ci-dessous sont des recommandations pour ce dépôt, à réévaluer sur
les résultats. Ils ne sont pas un classement mesuré des modèles sur Flame Lab.
Le réglage de raisonnement et la charge du lot sont deux choses distinctes.

- `medium` : contrat fixé, peu de fichiers, comportement local testable.
- `high` : état GPU, plusieurs étapes dépendantes, lifecycle ou ordre des passes.
- `xhigh` : décision d’architecture ou ambiguïté numérique documentée ; revenir
  à `high` une fois la décision prise. Pas d’effort maximal systématique.
- S : un module ou une correction documentaire bornée ; M : plusieurs seams
  avec tests ; L : intégration GPU et preuve runtime ; XL : architecture et
  campagnes à plusieurs étapes. Ce sont des charges relatives, sans délai promis.

**GPT-6.1 Sol** tient l’intégration courante. **GPT-6 Astra** intervient sur
les décisions difficiles de projection et de domaine. **Grok 4.7** apporte
une contre-revue indépendante des équations et des observations ; il peut
prendre un lot borné de code s’il dispose réellement du dépôt et d’un terminal.
**GPT-6 Luna** suffit pour mettre en forme un handoff à partir de preuves déjà
vérifiées, sans décider du statut numérique ou GPU.

Les niveaux `medium`, `high` et `xhigh` existent pour Sol ; voir la
[fiche officielle GPT-6.1 Sol](https://developers.openai.com/api/docs/models/gpt-6.1-sol).
L’approche consistant à garder le réglage le plus léger qui satisfait les
critères suit le [guide de sélection OpenAI](https://developers.openai.com/api/docs/guides/model-selection).
Grok 4.7 accepte `low`, `medium`, `high` et `xhigh` dans son API, selon sa
[documentation officielle](https://docs.x.ai/developers/grok-4-7).
Dans une interface qui n’expose pas ces réglages, préciser la profondeur de
revue demandée et rapporter le mode réellement utilisé, sans prétendre avoir
configuré un effort API. L’accès au modèle dépend de l’outil et du compte.

## 2. Ordre proposé

| Lot | Livrable | IA responsable | Effort | Charge | Critère de passage |
| --- | --- | --- | --- | --- | --- |
| P0 | Rendre le contrat F1 cohérent : plafond du pas, attentes des tests, pureté et sorties finies | GPT-6.1 Sol | high | S | Contrat sans attente contradictoire ; réalisé dans les documents de cette passe |
| F1 | Oracle local `flameField.ts`, test et branchement npm | GPT-6.1 Sol | medium | S | Test dédié et typecheck verts ; validation avant/après rapportée ; aucune dépendance GPU |
| R1 | Contre-revue du diff F1, facultative si tout est conforme | Grok 4.7 | high | S | Chaque objection fournit une entrée, une valeur attendue et la formule concernée |
| P2 | Diagramme d’un sous-pas : versions de flamme lues, source, sorties, swaps | GPT-6.1 Sol | high | M | Tableau des lectures/écritures validé contre l’ordre actuel avant F2 |
| F2 | Texture scalaire ping-pong, transport et source en maximum, sorties à zéro | GPT-6.1 Sol | high | L | Oracle/checks/typecheck verts ; destruction et rollback couverts ; statut GPU explicitement séparé |
| V2 | Smoke local explicite de F2 et comparaison avec pass désactivé | GPT-6.1 Sol ; utilisateur pour le jugement visuel | high | M | Shader exécuté sans erreur, gains nuls préservent les champs existants, reset/dispose vérifiés |
| F3 | Rotation de vitesse masquée par la flamme, norme conservée | GPT-6.1 Sol ; Grok 4.7 en contre-revue CPU | high | M | Norme, masque nul et gradient nul testés ; force zéro sans dispatch |
| P4 | Fixer signe, unités, normalisation et compatibilité de la divergence cible avec les collisions | GPT-6 Astra | high | M | Cas CPU de référence sortant et objectif nul identique au solveur actuel |
| F4 | Introduire la cible dans le RHS existant avant Jacobi | GPT-6.1 Sol | high | L | Pas de second solveur ; budget inchangé ; rollback nul ; preuves CPU et runtime distinguées |
| F5 | Vues flamme et magnitude du rotationnel, plage lisible | Grok 4.7 avec dépôt/terminal ; sinon GPT-6.1 Sol | medium, high pour le shader de dérivées | M | Champ connu et légende cohérents ; aucune écriture de simulation ni readback par frame |
| V5 | Observer Torche et jet avec effets activés séparément, puis combinés | GPT-6.1 Sol pour l’exécution ; Grok 4.7 pour la revue des planches | high / high | L | Même fixture, caméra, seed, temps simulé et budgets ; coût et limites consignés |
| F6a | Sous-boîte dans l’allocation dense, padding et hystérésis | GPT-6 Astra pour la conception ; GPT-6.1 Sol pour le code | xhigh / high | L | V5 recevable ; amélioration du coût mesurée ; aucun contenu tronqué ni collision obsolète |
| F6b | Tuiles actives, seulement si F6a prouve le coût des cellules vides | GPT-6 Astra pour la conception ; GPT-6.1 Sol pour le code | xhigh / high | XL | Architecture dédiée, allocation/libération/restauration et rollback dense définis avant le code |

L’ordre F1 → F2 → F3 → F4 → F5 → F6 est conservé. P2, V2, P4 et V5 sont des
points de décision et de preuve, sans nouvelle fonctionnalité produit.
Une seule IA écrit à la fois dans une tranche. Le relecteur reçoit un diff
figé ; les changements de responsable passent par un handoff explicite.

## 3. F1 : mandat immédiatement exécutable

Lire le plan F1, puis coder seulement le module, son test et le branchement
npm qu’il nomme. Conserver `advected-flame-lifetime-outputs-v1`.
F1 certifie les calculs locaux d’une cellule ; le transport spatial appartient à F2.

Le plan corrigé fixe les points suivants :

1. Tous les calculs utilisent le pas assaini, plafonné à `1/30`. Un appel à
   `dt = 1` ne remplace pas 120 sous-pas. La trajectoire de vie est vérifiée
   sur 120 pas de `1/120`, puis au pas 121.
2. La chaleur plafonne la cible à `12` et s’en approche avec le tirage
   exponentiel ; seul l’épuisement de flamme est linéaire. Une force finie
   n’implique pas que la température atteigne exactement sa cible en un pas.
3. Un cas qui épuise entièrement `present = 0.5` vérifie que la suie et la
   divergence utilisent encore `present`. À `dt = 0`, la source peut rafraîchir
   la flamme et la divergence reste un taux ; densité et température sont intactes.
4. Les entrées absentes, nulles et non finies sont neutres ; l’entrée et les
   gains ne sont pas mutés. Les résultats ne partagent pas d’objet mutable.
5. La densité sature à `Number.MAX_VALUE` en cas de dépassement arithmétique.
   Ce garde-fou numérique n’ajoute pas de plafond artistique ou physique.
6. `FLAME_OUTPUTS_OFF` est exporté et immuable. Gains nuls : seul le champ
   flamme évolue, divergence nulle.

Avant/après : `npm run validate:project`, sous Node `22.16.0`.
Pendant le lot : `npm run flame-field:behavior`, puis `npm run typecheck`.
Le test de flamme est inséré juste après `jet-buoyancy:behavior` dans
`volume:check`. `validate:project` ne lance pas le typecheck dans l’arbre consulté.

Un échec préexistant de la validation reste rapporté séparément ; le test F1
et le typecheck peuvent être évalués, mais la validation globale ne devient
pas verte par déclaration. Les mises à jour « F1 intégré » suivent les
conditions du plan d’exécution.

## 4. Décisions GPU avant d’ouvrir chaque lot

**P2 / F2 — temps et propriété des champs.** Écrire une table pour chaque
pass : texture lue, texture écrite, instant représenté, swap et source.
F3 et F4 arrivent avant la projection ; l’advection de flamme F2 lit la vitesse
déjà projetée. Décider explicitement s’ils lisent le champ du sous-pas précédent
et quel instant de la durée de vie alimente leurs effets. La source de chaleur
actuelle arrive plus tard : son maximum doit être appliqué une fois et son
vieillissement compté une fois. Ne pas prétendre appeler la fonction TypeScript
CPU dans TSL : le port shader a une formule miroir et des preuves distinctes.

Définir aussi clear/reset, pause, changement de domaine, restore/import,
initialisation annulée et dispose. F2 reste transitoire tant que le contrat
ne demande pas de sérialisation ; annoncer la politique de restauration sans
ajouter implicitement un format de scène. Gains nuls annulent les sorties,
mais l’allocation et le dispatch ont encore un coût. Mesurer le rollback qui
désactive réellement le pass. Un check source vert n’atteste pas sa compilation GPU.

**F3 — cas dégénérés.** Gradient nul, vitesse nulle ou masque nul donnent une
identité ; normalisation et rotation restent finies. Épingler la norme à une
tolérance fixée et vérifier que l’effet modifie bien la direction sur une
fixture non dégénérée. Le gain zéro évite le dispatch.

**P4 / F4 — pression.** La position après `divergenceFinalizePass` et avant
Jacobi reste celle du plan. « Ajouter la divergence » doit être traduit dans
la convention du RHS existant : signe, unités, fraction fluide et mode de
stabilisation. Vérifier les cellules solides et le comportement aux limites.
Pour un domaine fermé, examiner la compatibilité d’une cible de moyenne
positive avec les conditions de frontière et les null spaces ; documenter la
politique au lieu d’attribuer un résidu persistant au seul budget Jacobi.
La divergence cible n’est jamais multipliée par `dt` par défaut pour masquer
une erreur d’unités. Astra tranche sur un cas reproductible ; Sol porte la décision.

**F5 / V5 — diagnostic et rendu.** Les vues montrent les champs. Le rendu
artistique utilisant la flamme comme émission est un lot séparé, avec son
propre uniforme et rollback. Pour V5, définir un moyen explicite et temporaire
d’activer les gains sans modifier les presets publiés. F2 à gains nuls ne
peut pas, à lui seul, prouver un changement de forme. Activer expansion et
rotation séparément avant leur combinaison pour attribuer les différences.

**F6 — coût démontré.** Commencer seulement après le changement de forme
observé sur Torche et jet. Comparer à allocation et budgets constants ; relever
coût, cellules actives et fréquence de recalage. Augmenter l’hystérésis en cas
de stutter. Les tuiles exigent un lot architectural distinct, avec padding,
voisinage, état inactif, frontières et restauration explicités.

## 5. Relais Grok 4.7

Grok a deux mandats utiles : chercher un contre-exemple numérique en R1/F3,
puis relire les observations en V5. F5 peut lui être confié comme lot de code
borné si son environnement lui permet de modifier et tester le dépôt.
Dans un chat web sans dépôt, son livrable est une revue ou un patch proposé ;
l’IA locale applique et exécute les vérifications.

Le dossier de relais contient : objectif du seul lot, interdits, équations,
diff et fichiers nécessaires, commandes et sorties réelles, état Git et
identité des sources. Pour une revue visuelle, joindre des captures produites
explicitement dans V2/V5, avec fixture, caméra, seed, temps simulé, backend,
GPU, budgets et état des gains. F1 ne produit aucune capture.

Réponse attendue : constat lié à un fichier ou à une image, reproducteur,
sévérité, correction minimale proposée et test de réfutation. « À vérifier »
reste distinct de « reproduit ». Un avis favorable d’IA ne certifie ni le
runtime, ni les performances, ni la gate Windows/NVIDIA.

## 6. Budget de travail et passage de relais

Commencer F1 avec Sol `medium`. Passer à `high` si un cas du contrat reste
ambigu ou échoue. Pour F2–F4, garder Sol `high` avec le même contexte tant que
les invariants sont clairs ; solliciter Astra sur une question isolée, avec
reproducteur, plutôt que lui faire réécrire tout le lot. Grok ne refait pas
systématiquement chaque passe : une revue ciblée suffit lorsque le risque est local.

À chaque livraison : lot accompli, fichiers touchés, décision prise, rollback,
commandes exécutées et codes de sortie, limites des preuves, prochain lot.
Pour les campagnes, ajouter l’identité du build/source et les artefacts.
Employer Portly pour tout serveur de développement et exécuter les campagnes
GPU séquentiellement. Régénérer `MANIFEST.sha256` avant un paquet livrable.

Cette planification n’autorise pas de publication, de commit ou d’envoi à
Grok. Les missions futures sont des affectations proposées.

## 7. Vérifications de la passe documentaire, avant F1

Sources officielles des modèles consultées le 5 octobre 2026. Aucun modèle
externe lancé, aucun code F1/GPU écrit et aucune capture produite.

Validation initiale, Node `22.16.0` : `npm run validate:project` **échoue**
dans `wood-vfx:behavior`. Le script `test-wood-vfx-presentation.mjs` est lancé
sans strip-types et importe `src/interactions/woodVfxSource.ts` ; Node signale
`ERR_UNKNOWN_FILE_EXTENSION`. Ce blocage est préexistant aux edits documentaires.

Validation finale, même Node : `npm run validate:project` **échoue**, code
de sortie `1`, au même script et avec la même erreur. La validation initiale
avait également retourné `1`. Aucun correctif hors lot n’a été appliqué.

`npm run docs:check` **passe**, code de sortie `0` : 50 documents actifs et
169 liens locaux. Ce script ne parcourt pas automatiquement tous les nouveaux
documents ; une vérification complémentaire des trois documents de cette
passe confirme leurs **7 liens locaux**, code de sortie `0`.

Les attentes thermiques corrigées ont été recalculées : `3.8573040266109904`
pour cible `4`, `11.571912079832972` pour cible `12`, force `100`, pas `1/30`.
Ce recalcul n’était pas l’exécution de l’oracle F1, qui n’existait pas encore.

Non exécutés : `flame-field:behavior`, `typecheck`, build, runtime GPU,
captures et campagne Windows/NVIDIA. F1 et son test restaient alors à réaliser.

## 8. Exécution F1 — 5 octobre 2026

Le [module CPU](../src/volume/flameField.ts), son
[test](../scripts/test-flame-field.mjs) et le branchement npm sont codés.
Le test dédié passe ses 18 groupes de cas ; `npm run typecheck` passe aussi,
sous Node `22.16.0`, codes de sortie `0`.

`npm run validate:project` a été exécuté avant et après : code `1` dans les
deux cas, au check préexistant `wood-vfx:behavior`, lancé sans strip-types.
Après F1, son test passe dans la chaîne `volume:check` ; architecture et
contrôles passent également avant l’échec. La suite après l’échec n’a pas tourné.
Le [rapport dans le plan F1](./PLAN_CHATGPT_CHAMP_FLAMME_2026_10_05.md) précise
les imports `.ts` signalés et les limites des preuves.
`docs:check` et `package:check` passent séparément après cet arrêt, codes `0`.
Les 12 liens locaux des documents de la tranche sont vérifiés.

Cet état F1 est historique. Le mandat étendu a levé le blocage avant F2 ;
voir le rapport F2–F6 pour les validations suivantes et la gate F6 refusée.
Build, runtime GPU, captures, mesures de performance et campagne Windows/NVIDIA
non exécutés. Aucun relais externe lancé.
