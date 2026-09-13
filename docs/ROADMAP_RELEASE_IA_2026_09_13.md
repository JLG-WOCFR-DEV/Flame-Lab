# Roadmap IA / effort — stabilisation et publication de Flame Lab

Date : 13 septembre 2026. Cible : publier **0.6.6-alpha.3 VFX** sur GPT Sites,
avec un état Git traçable et des limites de validation explicites.
La gate physique normative de `project-status.json` reste inchangée.

## Point de départ

Le [bilan du 13 septembre](./AUDIT_2026_09_13.md) a corrigé la restauration
des anciens champs dye, la reprise du carburant sauvegardé, le préchauffage
des passes optionnelles et leur libération. Validation projet, build strict,
parcours Electron/Metal et changement de backend passent localement.
Ces changements et les interactions carburant/jet sont encore non committés
au début de cette roadmap ; ils forment un ensemble interdépendant à relire.

La vérification préparatoire de cette roadmap passe sous Node 22.16.0.
Le smoke Balanced du bilan ne certifie pas Safe 5× ou la matrice 8×2.
Aucun Site Flame Lab ni manifeste Sites n'existe au début de cette passe.

## Ordre d'exécution et choix IA

Les modèles ci-dessous sont des **affectations proposées**, pas des agents
déjà lancés. « Effort » désigne le réglage de raisonnement ; la charge S/M/L
est une estimation relative, sans promesse de durée. Réserver `xhigh` à un
échec GPU difficile à isoler ; ne pas utiliser un effort maximal par défaut.

| Ordre | Travail et critère de sortie | Modèle proposé | Effort | Charge | Condition |
|---|---|---|---|---|---|
| R0 | Figer le bilan, préserver les changements locaux, exécuter la validation initiale | GPT-5.6 Sol | medium | S | Avant toute correction |
| R1 | Aligner l'oracle CPU du carburant sur les seuils GPU existants ; tests aux limites `0.001` et `0.02`, entrées non finies | GPT-6 Astra | high | S | Bloquant alpha |
| R2 | Corriger la consigne du lance-flammes : le geste actuel est appliqué au relâchement ; vérifier annulation et caméra | GPT-5.6 Sol | medium | S | Bloquant alpha |
| R3 | Clarifier le rollback : désactiver l'outil arrête les nouveaux dépôts ; le carburant déjà présent continue son évolution VFX. Vérifier reset, restore et libération | GPT-6 Astra | high | M | Bloquant si comportement incohérent ou fuite reproduite |
| R4 | Tests ciblés, validation complète, TypeScript, build web, smoke GPU et UI, intégrité source ; consigner les preuves du build final | GPT-5.6 Sol | high | M | Bloquant alpha |
| R5 | Préparer le Site statique `dist`, relire le diff complet, régénérer le manifeste, commit cohérent puis push GitHub sans réécriture | GPT-5.6 Sol | medium | M | Après R1–R4 |
| R6 | Pousser le même commit vers le dépôt Sites, enregistrer l'archive correspondante, publier en accès privé et vérifier le statut terminal | GPT-5.6 Sol | medium | S | Après push et build réussis |
| R7 | Mettre à jour le handoff avec commit, URL et contrôles réellement exécutés | GPT-5.6 Luna | medium | S | Après publication vérifiée |
| P1 | Concevoir le jet réellement continu, borné et indexé sur le temps simulé ; maintien immobile, déplacement, pause, relâchement, perte de focus | GPT-6 Astra puis GPT-5.6 Sol | high | L | Tranche produit suivante |
| P2 | Recertifier Safe 5× puis la matrice 8 scénarios × Safe/Balanced sur un build attesté, frames rAF exactes ; Balanced reste sans SLA | GPT-6 Astra | high | L | Avant revendication de certification du build courant |
| P3 | Exécuter la campagne rigide sur Windows 11 / Chrome / Edge / NVIDIA, restauration et soak dix minutes | GPT-6 Astra | high | L | Gate normative ; matériel cible nécessaire |

Ces choix sont adaptés au risque de chaque tranche : raisonnement renforcé
pour les invariants numériques et GPU, effort modéré pour les opérations
déterministes. Référence générale : [guide officiel des modèles OpenAI](https://developers.openai.com/api/docs/guides/latest-model).

## Constats et limites des corrections

**R1 — divergence reproduite au niveau CPU.** Pour une cellule froide contenant
`0.01` de carburant, un voisin à `1` et `dt = 1/120`, l'oracle consomme
`0.006066666666666667`. Le shader exige pourtant plus de `0.02` de carburant
pour l'inflammation par voisinage. À `0.001`, les comparateurs CPU et GPU
diffèrent aussi. Partager les constantes et reproduire les frontières dans les
tests ; conserver les équations et seuils GPU déjà exécutés. Le test CPU ne
constitue pas une validation numérique indépendante du GPU.

**R2 — promesse UI incorrecte.** `ViewportInteractionSurface` accumule les
points et appelle `onCommit` au relâchement. La consigne « Maintenez » promet
une émission continue absente. La correction alpha décrit le geste réellement
disponible. Le test UI a aussi reproduit un geste validé après perte de focus :
le listener annulait seulement le geste caméra. R2 annule maintenant les deux
propriétaires et masque la prévisualisation. P1 ajoutera le maintien continu avec une cadence bornée et sans
rattrapage après pause ; aucun timer ne doit injecter de ressources GPU dans
React state, ni provoquer de readback volumique par frame.

**R3 — portée du rollback.** `setInteractiveMaterialsEnabled(false)` libère
capsules et particules, mais ne supprime pas le carburant sauvegardé dans le
volume. La réaction persistante est distincte de l'outil d'injection ; un reset
vide les champs. `VITE_INTERACTIVE_MATERIALS=0` retire les interactions locales,
mais ne doit plus être décrit comme un retour complet aux shaders pré-carburant.
Le coût de la passe persistante après dépôt doit être mesuré dans P2 ; ne pas
ajouter de lecture GPU par frame pour deviner que le carburant est épuisé.

## Procédure de validation et livraison

1. Utiliser Node `22.16.0` et les dépendances du lockfile. Exécuter
   `npm run validate:project` avant et après les corrections. Exécuter les
   régressions ciblées avant/après leur correction quand une seam existe.
2. Exécuter `npm run typecheck`, le build web `npm run build`, les vérifications
   de provenance et le parcours UI GPU. Les collisions mobiles restent hors
   modification ; leurs suites `rigid-motion:check` et `rigid-motion:behavior`
   restent incluses dans la validation complète.
3. Employer Portly pour les serveurs et les jobs bornés. Faire les campagnes
   GPU séquentiellement pour ne pas polluer les mesures. Ne pas déduire une
   certification Windows d'un succès Electron/Metal.
4. Relire les fichiers modifiés et nouveaux, exclure logs, caches, données
   locales et secrets. Ajouter uniquement la configuration Sites autorisée
   (`project_id`, `static.directory = dist`). Conserver le remote GitHub.
5. Régénérer puis vérifier `MANIFEST.sha256`. Commettre une unité cohérente,
   avec les tests et la documentation, plutôt que découper artificiellement
   le feature fuel déjà interdépendant. Push normal vers GitHub ; si le remote
   a avancé, intégrer puis revalider, sans force-push.
6. La CI « Static contracts » se déclenche sur push main. La CI
   « Reproducible build » se déclenche actuellement sur PR ou manuellement :
   ne pas supposer qu'un push main exécute le build distant. La déclencher sur
   la révision livrée, ou rapporter explicitement son absence ; conserver les
   preuves locales. Une CI en échec est à résoudre avant livraison.
7. Publier le build **web** statique sur GPT Sites, avec l'archive et le même
   commit poussé sur le dépôt source du Site. Les identifiants de connexion
   restent éphémères et ne sont jamais committés. Le nouveau Site reste privé,
   conformément au réglage initial ; rendre le Site public est une décision
   d'audience distincte. Vérifier `succeeded` et l'URL exacte avant handoff.

## Après cette alpha

P1 est une évolution d'interaction, P2 une certification de performances,
P3 la gate physique active. Les moteurs Matériau/Réactif, plusieurs solides
mobiles et le port Slang 3D suivent leurs roadmaps propres. Le warning de chunks
supérieurs à 500 kB relève d'une optimisation du chargement à mesurer.

Ne pas présenter cette publication VFX comme une validation d'oxygène, de
pyrolyse, d'extinction physique ou de cut-cells mobiles conservatives. Les
preuves historiques restent associées à leur build ; les résultats de cette
livraison seront consignés dans le bilan, sans réécrire les anciennes mesures.

## Exécution locale de cette passe

R0–R4 : corrections CPU et focus réalisées, libellé du jet corrigé, tests de
désactivation/restore couverts, build web et parcours GPU local réussis.
Les preuves et l'identité du build sont dans le
[complément au bilan](./AUDIT_2026_09_13.md#préparation-de-livraison--seconde-passe-du-13-septembre).
Le maintien continu P1, la matrice P2 et la gate Windows/NVIDIA P3 restent à
faire. La publication de l'alpha ne clôt aucune de ces trois tranches.
