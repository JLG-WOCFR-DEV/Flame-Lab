# Gel de caméra et premières observations du cycle Torche/Jet

Le build **8756/5d71** corrige un déplacement de caméra entre les deux côtés
d'une comparaison Look figée. Torche et Jet animé passent ensuite en natif,
Safe et Équilibré : **224 PNG reçus et relus, 100 paires A/A exactes et quatre
vidéos QA conservées**. Ce verdict qualifie les reçus et le gel de caméra.
Le look R1, le mouvement avec l'option active et le coût restent ouverts.

## Correction et reproduction

Un retour de bookmark après des gestes de caméra produisait deux images A/A
différentes. Le pilote r3 avait un écart maximal d'un code 8 bits sur 380 pixels
au premier résidu ; r4 reproduit le défaut avant la coupure, avec un écart
maximal de 187 et 14 564 canaux différents.

`applyLook` réapplique les contrôles avec un refresh forcé du domaine. Celui-ci
appelait `OrbitControls.update()`, qui consomme l'inertie même lorsque
`enabled=false`. Désactiver l'interaction pendant la capture ne gelait donc
pas cette mise à jour explicite.

La garde dans `applyDomainControls` conserve la caméra admise pendant
`lookComparisonCaptureInProgress`. Le test
[`test-look-domain-camera.mjs`](../scripts/test-look-domain-camera.mjs)
exerce la méthode réelle du moteur et le véritable contrôle Three.js après
un geste de pointeur : rouge avant correction, vert après ; l'inertie continue
hors capture. Cet oracle CPU ne prétend pas compiler ni valider un shader.
Le replay natif contrôle séparément les pixels après retour de caméra.

Le rollback est le retrait de cette garde. Aucun format de scène, champ de
simulation, shader ou allocation GPU supplémentaire n'est introduit.

## Protocole et limites

La recette est lancée dans l'interface native, avec les budgets du profil,
un temps simulé à zéro, une qualité fixe et le débruitage temporel désactivé.
Les poses proviennent de bookmarks réellement enregistrés après les gestes.
Chaque couple recette/profil comprend :

- treize phases source active, cibles de 0 à 6 secondes simulées ;
- lissage linéaire opt-in puis rollback sur les mêmes champs en pause ;
- trois cadrages × fonds sombre et clair, six fichiers distincts reçus ;
- un A/A après retour au premier cadrage ;
- arrêt d'émission puis neuf phases résiduelles jusqu'à dix secondes après
  la coupure ;
- une nouvelle remise à zéro et un cycle vidéo continu, source active puis
  coupée, avec les temps affichés et conservés dans le rapport.

Le HUD publie toutes les 500 ms. Les temps réels de sauvegarde sont conservés ;
la borne d'admission des phases est `[cible, cible + 0,6 s)`. Il ne s'agit pas
d'un oracle au sous-pas exact ni de champs identiques entre recettes/profils.
La vidéo inclut l'enregistrement QA et ne constitue pas une mesure de coût.
Les volumes GPU bruts ne sont pas conservés. « Arrêt d'émission » ne décrit
pas une extinction physique.

| Profil / recette | Phases | PNG natifs | A/A | Temps de coupure sauvegardé |
| --- | ---: | ---: | ---: | ---: |
| Safe / Torche | 22 | 56 | 25 | 6,208333 s |
| Safe / Jet animé | 22 | 56 | 25 | 6,200000 s |
| Équilibré / Torche | 22 | 56 | 25 | 6,216667 s |
| Équilibré / Jet animé | 22 | 56 | 25 | 6,166667 s |

Le [lecteur indépendant](../scripts/review-native-source-cycle.mjs) relit
les fichiers reçus, hashes et pixels décodés, identités renderer/build,
budgets, temps, rollback, six noms de réception uniques et vidéos. Il exige
les trois empreintes attendues explicitement. Son verdict est
`pass-receipts-only`, avec `visualApproval=false`.

Les premiers pilotes sont conservés : seuil temporel initial incompatible
avec le HUD, noms de téléchargement identiques à la seconde, déplacement
de caméra, puis deux erreurs du collecteur vidéo. Le collecteur vérifie
désormais l'heure remise à zéro, lit `getState().metrics.emissionEnabled`
et attend la première grille du profil restauré, dans une limite de huit
secondes. Les fichiers sont préfixés par leur numéro de réception, avec le
nom natif suggéré conservé. La collision des noms natifs reste un sujet de
confort d'export distinct de ce collecteur.

## Revue visuelle et décision

Les planches reçues montrent encore une structure en points et des bandes
dans les langues Safe de Torche et du jet. Le lissage linéaire atténue cette
structure sur les images figées ; il laisse un cœur large et lumineux et
ne règle pas à lui seul la silhouette. Équilibré présente des langues plus
continues dans ces vues, avec un effet moins visible du lissage.

Le panache résiduel devient peu lisible sur ces fonds. Sa présentation et
la relation flamme/fumée doivent encore être calibrées. Les images extraites
de la fin des vidéos permettent une revue de phases ; elles ne valent pas
une approbation du mouvement à vitesse normale.

![Défaut, lissage et rollback](../artifacts/native-source-cycle-2026-10-13/visual-review/detail-default-linear-rollback.png)

[Phases source/résidu](../artifacts/native-source-cycle-2026-10-13/visual-review/cycles.png),
[cadrages et fonds](../artifacts/native-source-cycle-2026-10-13/visual-review/camera-background-views.png),
[images extraites des vidéos](../artifacts/native-source-cycle-2026-10-13/visual-review/continuous-video-samples.png).

**R1 reste ouvert, défaut off pour le lissage.** La prochaine expérience
isole la silhouette et la lecture du panache sur Torche/Jet, puis compare le
mouvement avec l'option active et mesure la frame complète sans enregistrement.
L'extension aux autres recettes et profils suit ce verdict.

## Identités, contrôles et portée

- Build : `875642cc6631c1f411ac06da8cae5e2323a9fd70187609e31111ae69b274a0c9`.
- Sources, 360 fichiers : `5d714618404178ad88bd2a6e333e0629b7cee335f1bfc7303198e2c632ba01a9`.
- Sorties compilées : `4a7ba569079e7100ef1a656f8dcf8740f6ab63727c1b921a621273b3e833de4c`.
- Avant : `tmp_9096c466`, `validate:project`, exit 0.
- Reproduction CPU : `tmp_8f4df143`, exit 1 attendu, avant correction.
- Correction : `tmp_04d91bf2`, test CPU, `validate:project`, `desktop:build`
  et `build-provenance:check`, exit 0.
- Campagne et lecteur : `tmp_61df078d`, exit 0, quatre couples.
- Planches dérivées : `tmp_abfed1ad`, exit 0, 24 images extraites et quatre
  planches ; originaux natifs conservés.

Les preuves de baseline, exports et SDK sur **bf4c/fe60** restent attachées
à ce build historique. Ces matrices ne sont pas déclarées qualifiées pour
8756/5d71. La recertification du défaut courant, les options complètes,
le cache natif et la gate Windows/NVIDIA restent ouverts. La gate normative
`0.6.6-browser-scripted-rigid-motion-campaign-validation` est inchangée.

L'archive `artifacts/native-source-cycle-2026-10-13/evidence-scoped-r1`
conserve le runtime, le build compilé, les reçus acceptés, les échecs et les
protocoles. Son index et le reçu final sont dans `operations/archive-result.json`.
Elle représente un snapshot avant le reçu final d'archivage et n'est pas un
paquet autonome.
