# Budget raymarch du jet — R2

Date : **13 octobre 2026**. Runtime **ace9/6334 inchangé**, version
**0.6.6-alpha.3**. Cette expérience sépare le nombre de pas du rayon et la
résolution interne sur le Jet animé natif. Elle prolonge les
[cycles des options](./MOUVEMENT_OPTIONS_ET_BARRE_STABLE_R1_R0A_2026_10_13.md)
et l’[étude historique du filtre](./FILTRE_LEGER_R2_2026_10_11.md), avec une
présentation native différente et une variante à 128 pas. Elle n’introduit
aucun shader, réglage par défaut, format ni readback dans le moteur.

## Images reçues et contrôles

Deux profils, trois modes et deux phases donnent douze séries : Safe/Équilibré,
rendu courant/lissage d’émission/durée de vie, cibles 3 et 6 secondes simulées.
Chaque mode repart de la recette à zéro ; les temps réels sauvegardés sont
annotés sur les planches. Ils diffèrent entre modes : les comparaisons sont
appariées **dans une série**, pas au sous-pas exact entre profils ou modes.

Caméra fixe, exposition et contrôles de simulation inchangés ; politique Fixe,
vitesse 1, temporel et adaptation de simulation désactivés. Les budgets natifs
courants de cette recette sont **40 pas / échelle 0,42** en Safe et
**56 pas / échelle 0,70** en Équilibré. Ne pas confondre ces valeurs avec celles
d’autres fixtures historiques. Canvas natif **879 × 779**, DPR 1.

Chaque série reçoit sept A/A : défaut, 80 pas, 128 pas, échelle 0,75, échelle 1,
128 pas à échelle 1, puis retour au défaut. Le collecteur attend les budgets
**demandés et effectifs** dans les métriques. Le lecteur indépendant reçoit et
décode **168 PNG / 84 A/A**, vérifie les documents avant/après, temps exact dans
chaque série, caméra et **douze retours de pixels exacts**.

Le rendu de durée de vie utilise 1 s, sorties chaleur/suies/expansion et
shredding nuls, active box off ; optique 0,9/4, linéaire/profondeur historique.
Ces options restent transitoires. Le cache de lissage interne n’est pas exposé
par l’API. Aucun payload GPU brut n’est conservé : cette preuve de documents,
caméra et pixels ne certifie pas directement la parité de toutes les textures.

L’échelle interne change aussi la douceur des bords du domaine :
`clamp(0.065 - 0.04 * renderScale, 0.025, 0.055)`. Le matériau applique cette
valeur à la densité près du haut et des murs. L’expérience d’échelle ne mesure
pas uniquement le nombre de pixels. Les variantes de pas gardent cette valeur
constante. Le budget peut également intervenir dans l’éclairage secondaire ;
le coût n’est pas décrit comme celui du seul rayon principal.

## Lecture visuelle

Les quatre planches sont des recadrages identiques des PNG reçus, sans
transformation de couleur ou de contraste. Chaque ligne conserve son propre
état en pause ; colonnes : défaut, 80 pas, 128 pas, pleine résolution.

![Safe, phase 3](../artifacts/native-ray-budget-2026-10-13/campaign-r1/visual-review/safe-3.png)

![Safe, phase 6](../artifacts/native-ray-budget-2026-10-13/campaign-r1/visual-review/safe-6.png)

![Équilibré, phase 3](../artifacts/native-ray-budget-2026-10-13/campaign-r1/visual-review/balanced-3.png)

![Équilibré, phase 6](../artifacts/native-ray-budget-2026-10-13/campaign-r1/visual-review/balanced-6.png)

Sur ces prises, 80 pas atténue le grain Safe mais laisse des stries ; 128 pas
les atténue nettement aux deux phases. Augmenter seulement l’échelle rend le
grain plus fin et plus net sans le supprimer. En Équilibré, le gain est plus
faible ; les différences de silhouette avec Safe viennent d’états/profils
séparés et ne prouvent pas un effet des pas du rayon.

Le cœur reste large et doux. L’optique de durée de vie garde une enveloppe
sombre et une teinte rouge, même à 128 pas. **Réduction du grain observée ; look
complet non approuvé.** Les écarts de codes pixel calculés par le lecteur ne
constituent pas une métrique esthétique. Ces prises ne qualifient pas la
fluidité continue à cadence normale.

## Coût natif à taille réelle

Le parcours exécute trois répétitions par profil. Chaque répétition encadre
80 et 128 pas par trois références du budget courant ; l’ordre des deux
variantes alterne. Fenêtres de 8 s, remise à zéro et échauffement d’au moins
3 s simulées, mêmes budgets de simulation, caméra et échelle interne. Les
budgets sont échauffés dans le même moteur avant mesure. Le panneau profiler
existant est fermé ; ses callbacks sont déclenchés par le protocole QA.
Ce parcours ne qualifie pas la commande clavier ordinaire du profiler.

Le lecteur recalcule **30 fenêtres / 13 766 intervalles rAF**, vérifie les
budgets demandés/effectifs des échantillons, les documents aux deux extrémités
et l’absence de changement du canvas. Aucun PNG, sauvegarde ou readback
volumique pendant une fenêtre. Les champs évoluent ; ils ne sont pas identiques
entre fenêtres. Le coût inclut l’application et l’enregistreur.

| Profil | Budget | Moyenne agrégée (ms) | p95 agrégé (ms) | Rapport moyen aux références encadrantes |
| --- | --- | ---: | ---: | --- |
| Safe, échelle 0,42 | 40 pas, références | 16,680–16,681 | 17,60–17,90 | Référence |
| Safe, échelle 0,42 | 80 pas | 16,680 | 17,70 | 1,000, limite 60 Hz |
| Safe, échelle 0,42 | 128 pas | 16,681 | 17,80 | 1,000, limite 60 Hz |
| Équilibré, échelle 0,70 | 56 pas, références | 17,159–17,358 | 17,83–18,40 | Référence |
| Équilibré, échelle 0,70 | 80 pas | 18,638 | 33,40 | 1,085–1,092 |
| Équilibré, échelle 0,70 | 128 pas | 21,226 | 33,40 | 1,208–1,237 |

Les **quinze fenêtres Safe** satisfont les seuils locaux p50 ≥ 55 fps et
p95 ≤ 20 ms. La limite de cadence masque une éventuelle marge GPU : aucune
conclusion de coût nul. Équilibré n’a pas de SLA. À 128 pas, les rapports
simulé/réel relatifs aux références sont 0,746–0,798 ; l’horloge est obtenue
par endpoints HUD à 500 ms et comporte leur incertitude.

Les reçus Portly observent un job d’un autre projet avant Safe et un autre à
la fin d’Équilibré. Ils ne recensent pas tous les processus système. Machine
partagée, références elles-mêmes dispersées : ces rapports décrivent cette
campagne, sans attribution causale isolée. Aucun benchmark contre Fire Pro,
aucune mesure de présentation écran ou de temps GPU pur. 75 warnings
TSL de retour dans une fonction inline sont conservés ; aucune erreur console,
perte de device ou fallback GPU signalé dans la campagne.

## Décision et suite

**Défaut conservé : 40/56 pas selon profil ; aucune promotion.** Le palier
existant « 128 · Fin » reste manuel dans « Paliers manuels ». En politique
Fixe, 128 pas à échelle Safe sert désormais de référence de calibration du
grain. En politique automatique, la cible demandée peut être réduite ; cette
campagne ne qualifie pas cette politique ni le parcours complet du bouton.
Aucun nouveau preset n’est ajouté pour dupliquer ce contrôle.

Prochaine intention locale : isoler émission et absorption sur la même prise
Safe à 128 pas, pour traiter le cœur diffus et l’enveloppe sombre avant de
changer transport, résolution de simulation ou solveur. Comparer les options
séparément, contrôler la fumée froide et les receveurs neutres, puis vérifier
rollback et coût complet de la variante retenue. Les images de référence ne
constituent pas une vérité physique. La revue du mouvement à 1× et le coût
des options actives avec ce budget restent ouverts.

Les matrices générales du défaut, les exports et l’hôte Three.js restent à
rejouer sur le build courant ; cette recette et deux profils ne les remplacent
pas. La gate `0.6.6-browser-scripted-rigid-motion-campaign-validation` reste
ouverte sur Windows 11 / Chrome / Edge / NVIDIA. Les lots R0–R7 restent ouverts.

## Provenance et exécutions

- Build : `ace9d2ca63cdf232077475907c9fc409163116d604020b2b0f96f7989011287d`.
- Sources : `633404a3722e7f4554eebe67f707a8f9795f2caf10ec63bf9aee4c6969b79e5f`.
- Sorties : `e9536c517fb255db33b8c2fecbe5a5acf7a30048624a7e56e6267bc647667aa1`.
- Validation préalable `tmp_de2d815c`, exit 0, 03:25:33–03:26:32 UTC.
- Premier pilote `tmp_f7b5004a`, exit 1 : le protocole consultait des budgets
  effectifs absents de `getRuntimeHealth`. Deux PNG reçus avant l’arrêt ;
  protocole et erreur conservés. L’attente corrigée utilise `getState().metrics`.
- Pilote corrigé `tmp_acbbf05a`, exit 0 ; lecteur `tmp_dbf6f503`, exit 0 :
  14 PNG / sept A/A / un retour exact. Aucune correction runtime.
- Matrice `tmp_698d5504`, exit 0, 03:39:02–03:40:32 UTC ; lecteur
  `tmp_b131f8f0`, exit 0, 03:47:15–03:47:20 UTC.
- Coût `tmp_145f89f2`, exit 0, 03:48:24–03:54:59 UTC ; lecteur
  `tmp_77ff9efe`, exit 0, 03:55:16–03:55:17 UTC.
- Validation finale, provenance et manifeste : reçu terminal consigné dans
  `operations/final-checks-wait.json` après les mises à jour documentaires.
  Typecheck et compilation non rejoués dans cette intention QA : runtime inchangé,
  build compilé vérifié avant/après les campagnes.
- Archive bornée : `artifacts/native-ray-budget-2026-10-13/evidence-scoped-r1`,
  sources et sorties compilées vérifiées ; son reçu est conservé dans
  `operations/archive-result.json`. Ce n’est pas un paquet autonome.

Protocoles : `scripts/run-native-ray-budget.mjs`,
`scripts/review-native-ray-budget.mjs`, `scripts/index-native-ray-budget.py`,
`scripts/run-native-ray-budget-cost.mjs`, `scripts/review-native-ray-budget-cost.mjs`.
Rapports et reçus : `artifacts/native-ray-budget-2026-10-13/`.
