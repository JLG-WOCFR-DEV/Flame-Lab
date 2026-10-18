# Flame Lab — qualité visuelle, bibliothèque et fluidité

Tranche du 19 septembre 2026, version `0.6.6-alpha.3`. Studio VFX contrasté,
affiche et animation au survol/focus. Médias issus du moteur. Aucun changement
de solveur, chimie, collisions mobiles ou port Slang dans cette tranche.

## État opérationnel

S/M/L sont des charges relatives, sans promesse horaire. Les IA sont des
recommandations pour une reprise manuelle, pas une affirmation d’exécution.

| Lot | Priorité / statut | Dépendances | IA / effort | Charge | Critère de sortie / preuve |
|---|---|---|---|---|---|
| Q0 État réel | P0 · terminé | — | Sol · medium | S | Validation initiale réussie ; diff initial conservé dans `artifacts/quality-2026-09-19/initial.patch` |
| Q1 Aides indépendantes | P0 · **P3 rejoué** : axes bronze, pas de trou | Q0 | Astra · high | M | 12 poses `qa/ffb7eb1a9b28d4c5` ; or retiré ; `grazing-none` intact |
| Q2 Pied du feu et éclairage | P0 · livré, limites visuelles documentées | Q1 | Astra · high / Sol · high | M | Disque source sans remplissage, contour de sélection optionnel ; objets conservés. Captures de source, objet devant/derrière, jet et fumée conservées |
| Q3 Six photoshoots | P1 · recapture 2 : **mare vs colonne** | Q2 | Sol · high / revue Astra | L | Sidecar aligné ; Panache plus proche ; douceur 64³ restante |
| Q4 Bibliothèque | P1 · QA locale réussie | Q3 | Sol · high | M | Carrés, chargement à l’interaction, décodage sérialisé, clavier, motion réduit, arrêt hors écran ; Création replie uniquement la bibliothèque |
| Q5 Qualité adaptative | P1 · **5× PASS** sur `ffb7eb1a9b28d4c5` | Q2/Q4 | Astra · high | L | burst/idle-after p95 17,6 ms ; 40/0,42 intacts ; grain réduit pas éliminé |
| Q6 Régressions | P1 · QA + 5× sur `ffb7eb1a…` ; **8×2 neuve** | Q1–Q5 | Sol · high | L | Ne pas `--resume` les 12/80 de `5867c7d8…` ; Windows à part |
| Q7 Relais | P1 · dossier prêt, transmission web bloquée | Q6 | Luna · medium | S | État, limites et prompt autonome dans HANDOFF_GROK |

`xhigh` est réservé à un défaut GPU reproduit que le diagnostic normal ne résout
pas. Les campagnes GPU doivent rester séquentielles.

## Constats et choix

La première comparaison locale montrait un disque clair au pied de la flamme.
La grille avait déjà `depthWrite=false`. Les captures sans aucune aide ont ensuite reproduit des bandes de raymarch.
Le départ constant de rayon Safe est remplacé par un bruit spatial fixe ; aucun
jitter temporel n’est ajouté à Safe. Cela reste distinct d’une interaction de
profondeur avec la grille, non démontrée. Les objets importés restent visibles, la géométrie de source
reste disponible pour l’échantillonnage d’émission.

Le compositing transmittance héritait aussi d’une extinction proportionnelle à
l’éclairage : une fumée peu éclairée devenait transparente. L’extinction dépend
désormais de la densité, avec un coefficient artistique 0,25 par unité monde.
Le mode `legacy` conserve son calcul précédent. Cette modification concerne le
rendu, sans prétention de calibration physique, ni modification des solveurs.

Le bake réutilisé attend maintenant un tick Three par pas et par image, et copie
le swapchain avant de céder au compositeur. Les exports vides précédemment obtenus
sont conservés dans les artefacts rejetés ; ils ne sont pas des preuves visuelles
valides. La qualité demandée est fixe pendant les shoots.

Les affiches sont des rendus du preset, avec une caméra et une qualité de capture
explicites. Le plateau de capture masque le studio et son reflet ; il ne modifie
pas la simulation. Les quatre dernières cases du loop fondent vers la première.
La seed contrôle le jitter de rendu ; la simulation est reproductible par reset
et calendrier de pas fixes, sans promesse de parité bit-à-bit inter-GPU.

Le pilote de capture est `scripts/capture-effect-library-previews.mjs`, les
recettes `scripts/effect-library-recipes.mjs`. Les captures sont produites en
staging puis copiées dans `public/effect-library` seulement après six succès.
Le build de capture et le build final qui embarque ces médias sont distincts.

## Références de composition

- [EmberGen : galerie](https://jangafx.com/software/embergen/download/free-vdb-animations) : sujet isolé et cadrage proche.
- [EmberGen : thumbnails](https://docs.jangafx.com/embergen/pages/references/settings.html#thumbnail) : fixe, mouvement et raccord de boucle.
- [Houdini : look development](https://www.sidefx.com/docs/houdini/pyro/lookdev.html) : silhouette, densité, émission et couleur évaluées séparément.

Aucun média concurrent n’est copié ou livré.

## Certifications et limites

La certification Safe historique `a98b50ef46c4e184…` reste historique. Elle ne
certifie pas ce diff. Balanced reste sans SLA. La matrice 8×2 et la gate
Windows 11/Chrome/Edge/NVIDIA doivent être exécutées et attestées séparément ;
aucun résultat macOS n’y est substitué. Voir les preuves finales et les relais
manuels dans [HANDOFF_GROK.md](./HANDOFF_GROK.md).

## Preuves produites

- Validation initiale et validation après modification : réussies. Logs sous
  `artifacts/quality-2026-09-19/logs/validate-project-{before,after}.log`.
- Le test de présentation exerce le vrai code Three : la source au sol reste
  sélectionnable, sans écriture couleur/profondeur ; les objets restent visibles.
- Six masters et atlas bruts, planche et contrôles :
  `artifacts/quality-2026-09-19/photoshoots/1c1608688dae224e/`.
  Capture build `1c1608688dae224e651645cdb8220700d40fb6d47933e21d51cf04524e2191c3`,
  sorties `1690bd7b2bdb79032997d26bd99ac2ebdeb498929ebb157389b509b2603adc70`.
  Les douze médias livrés totalisent 307 196 octets. Chaque séquence brute
  comporte 48 images distinctes. Le raccord est un fondu de quatre images,
  pas une boucle périodique de simulation.
- Revue locale de la planche : Brasier se distingue du Foyer, la Braise reste
  basse et rouge. La fumée demeure douce à cette résolution de simulation
  64×64×128 ; le Panache mérite une contre-revue de silhouette et de hauteur.
  La production des médias ne vaut pas approbation artistique indépendante.
- React Doctor : 84/100, aucun échec, six avertissements. Quatre concernent
  la complexité de composants existants ; deux signalent les attentes en boucle
  du bake, intentionnellement séquentielles pour le GPU. Log conservé dans
  `artifacts/quality-2026-09-19/logs/react-doctor.log`.

Les artefacts sont ignorés par Git : les joindre au relais si le worktree est
transféré. Les médias optimisés et leur sidecar sont dans `public/effect-library`.

## QA locale sur le build de livraison

Build `5867c7d887b5f95d5b95ae53ca8db82036b888b72b44124f2c482941bec75c37`,
sorties `db7b0a6a9fe4fc79c512f73f499f1b7a2a0c8d9a923399e28289c98cccac7782`.
TypeScript strict et build réussis. Le build Vite final suit la correction du
focus découverte par la QA après le premier `desktop:build` réussi.

Rapport : `artifacts/quality-2026-09-19/qa/5867c7d887b5f95d/report.json`.
Les tests couvrent chargement différé, délai, focus de la carte exacte, lecture
unique, arrêt hors écran, réduction des animations, onglet masqué, tactile,
réponse 404 injectée et repli Création avec focus restauré. L’injection de réponse
est nécessaire car le protocole Electron contourne le routage Playwright ; elle
ne constitue pas une panne réseau réelle. Les trois largeurs 360/768/1280 passent,
avec affiches carrées et sans débordement horizontal.

La première version du test vérifiait seulement « un aperçu actif ». Le contrôle
de la carte exacte a révélé un survol synthétique lors du remplacement du canvas,
qui pouvait reprendre la priorité sur le focus. La priorité du focus corrige ce
cas. Les erreurs de scénario initiales sont exclues des résultats validés.

L’échantillon de cinq secondes affiche un p95 rAF de **17,6 ms**, avec ou sans
animation (300/299 intervalles). C’est une comparaison locale, pas un SLA ni la
campagne Safe 5×. Sur 40 observations en dix secondes, l’adaptation reste à
40 pas / échelle 0,42, sans oscillation observée. Les captures figées
`quality-adaptive.png` et `quality-fixed.png` montrent un grain plus visible à
40/0,42 qu’à 128/1. Les timestamps GPU restent distincts des intervalles rAF.
Aucun seuil, lissage ou délai de redimensionnement n’est modifié. Le compromis
Safe est conservé explicitement ; l’absence de grain à coût Safe n’est pas acquise.

Les 12 captures `normal`, `grazing`, `close` confirment l’indépendance des aides.
La grille demeure perceptible à travers le compositing du feu lorsqu’elle est
activée, surtout ses axes centraux clairs. Aucun trou de profondeur n’est démontré
sur ces cas. Les bandes vues sans aide et le grain de raymarch sont des problèmes
distincts. Masquer la grille retire ses lignes sans masquer les objets.

Campagne visuelle : `artifacts/quality-2026-09-19/visual/5867c7d887b5f95d/`.
Quatre séquences de 24 images (feu au sol, objet en feu, jet et fumée), plus deux
images figées avec objet devant/derrière. Horodatages réels et temps simulés sont
conservés ; leur cadence inclut le coût de capture et ne vaut pas un benchmark.
Les objets restent visibles. Les séquences doivent accompagner la contre-revue
Grok pour le scintillement ; une inspection de quelques images ne suffit pas à
certifier son absence.

### Campagne VFX Safe 5×

**PASS** sur le build `5867c7d887b5f95d…`, Electron 44 / Chromium 152,
macOS arm64, adaptateur Apple Metal 3, viewport 1600×1000, DPR 1.
Résumé :
`validation-artifacts/interaction-vfx-campaign/v3/5867c7d887b5f95d-db7b0a6a9fe4fc79/safe/summary.json`.
Cinq répétitions, premier geste médian 162 ms, burst p95 rAF 17,425 ms,
idle-before et idle-after p95 17,5 ms, FPS médian 59,94, pic de 78 particules,
aucune erreur retenue. Seuils inchangés.

Le pilote historique attendait le texte « chaleur locale », désormais situé
dans les réglages repliés. Cette attente d’UI facultative est remplacée par
l’augmentation effective de `appliedPointCount` après le clic ; durées, charge,
compteurs et seuils sont conservés. Le rapport le déclare dans
`firstGestureObservation`. Les tentatives bloquées sur l’ancien texte sont
archivées dans `logs/performance-rejected-ui-wait.log`, sans entrer dans le résumé.

Une galerie locale permet de consulter les affiches, boucles et masters sans
lancer une deuxième simulation : `artifacts/quality-2026-09-19/review-gallery.html`.
Ne pas l’animer pendant une campagne de performance.

### Clôture pour passation à Grok Web

Validation finale `validate:project` et `build-provenance:check` : PASS après le
correctif de focus. Logs `validate-project-final.log` et `build-provenance-final.log`
dans le dossier de preuves. Matrice arrêtée pour passation : **12/80 fenêtres**
conservées (empty-volume Safe 5, Balanced 3, stationary-emission Safe 4).
Balanced reste sans SLA. Le pilote `--resume` conserve les rapports existants du
même build, y compris NO-GO ; syntaxe vérifiée, reprise réelle non exécutée.

Brief autonome : [PASSATION_GROK_WEB_2026_09_19.md](./PASSATION_GROK_WEB_2026_09_19.md).
Dossier avec sources et huit images : `artifacts/quality-2026-09-19/grok-web/upload/`.
Envoi sur grok.com non confirmé : sélecteur natif sans sélection effective, puis
connexion du pilote navigateur absente (`Debugger unattached`). Aucun message
n’a été envoyé. Reprise manuelle avec les pièces jointes préparées.
