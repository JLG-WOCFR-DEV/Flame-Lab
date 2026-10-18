# Calibration visuelle du jet et de la fumée — 11 octobre 2026

Jet animé et Fumée soufflée ont des réglages de présentation explicites.
La fumée froide supprime sa lampe de source chaude ; le jet réduit son halo.
La caméra regarde les sources de face, reste dans la salle et cadre une plus
grande partie du panache. Les autres recettes gardent leur caméra.

## Réglages retenus et compatibilité

| Paramètre | Jet animé | Fumée soufflée |
| --- | --- | --- |
| Intensité feu | 26, auparavant 35 | 0 |
| Étendue lumineuse `glowSpread` | 3,5 | défaut courant 4,05 |
| Lampe de source | 3,2 | 0, auparavant héritée du contexte |
| Lumière de scène | 65 | 320 |
| Transmission ambiante / absorption | réglages courants | 0,8 / 0,7 |
| Exposition | 1,25 | 1,65 |
| Caméra horizontale | position 0 / 4,7 / 7,5, cible 0 / 3,2 / 0, FOV 50° | identique |

Les paramètres thermiques, les directions, les vitesses et les dimensions des
sources sont conservés. La recette chaude restaure sa lampe après le passage
par la recette froide. Les valeurs déjà enregistrées dans une scène restent
celles de leur auteur : aucun remapping des anciennes intensités.
Document/autosave **8**, bundle **2**, configuration **1**, provenance de bake
**1** inchangés. Ni shader, solveur, lecture GPU par frame, profil de rendu ou
mode opt-in n’est ajouté. Les budgets restent 40 pas / échelle 0,42 en Safe,
56 pas / 0,7 en Équilibré dans ces campagnes.

## Ce que la comparaison Fire Pro apporte

Les [captures inspectées le 10 octobre](./AUDIT_FIRE_PRO_2026_10_10.md) montrent
un jet entouré de décor et une fumée sur fond éclairé. Le
[README officiel — Scene](https://github.com/dgreenheck/threejs-fire-pro#scene)
confirme que les presets de fumée s’ouvrent éclairés. La présentation compte
avec la dynamique. Ces scènes, caméras, couleurs et temps diffèrent des nôtres :
la comparaison sert à choisir les expériences, pas à proclamer une parité
visuelle ou des FPS comparables. Aucun code ni asset Fire Pro n’est adapté.

Le panache orange observé dans notre recette froide vient de sa lampe
prescrite : le modèle historique lui laisse une intensité minimale même quand
la température de l’émetteur vaut zéro. Le réglage `pointLightIntensity = 0`
supprime cette lampe pour la recette Fumée soufflée. Les readbacks de cette
recette confirment chaleur **0** et carburant **0** avant/après tous les rendus.
Le modèle d’éclairage générique ne change pas dans cette tranche.

## Captures et champs réellement comparés

[Rapport des recettes chargées](../output/playwright/source-look-calibration-2026-10-11/loaded-r1/report.json),
SHA `bd000d57e2a6befc773676094389bc6cfabed29b12e0df8b0ea38fab31592c42`,
[revue indépendante](../output/playwright/source-look-calibration-2026-10-11/loaded-r1/review.json).
Douze états : deux recettes × Safe/Équilibré × **1 / 3 / 8 s** simulées.
**168 PNG** décodés : variantes et images témoins. La recette effectivement
chargée produit exactement les pixels de la variante retenue, avec seed commun.

Le témoin conserve le volume et la composition du décor, sauvegarde dye sur le
GPU, le remplace par un champ nul pour son rendu, puis le restaure dans un
`finally`. Deux textures scratch bornées, détruites après chaque phase.
Hashes de vitesse, dye et flamme identiques avant/après ; le champ de flamme
reste nul ici, F1 étant désactivé. Ce sont des observations au niveau 0,
pas un checkpoint complet de tous les champs et mips.

La [parité entre les deux runtimes](../output/playwright/source-look-calibration-2026-10-11/loaded-r1/physics-parity.json)
retrouve les mêmes trois hashes et sommes sur les douze états de la baseline
b141 et du runtime 1a4d. Cette preuve confirme la portée de présentation du
changement dans ces scènes ; elle ne qualifie pas une combustion physique.

Une caméra extérieure à la salle a été écartée. Le premier témoin qui cachait
le mesh modifiait la composition du décor : ses métriques sont abandonnées.
Un nom de paramètre non sérialisable a été refusé par le pilote. Les reçus
initiaux restent conservés. La mesure finale utilise uniquement des réglages
acceptés par le lecteur de scène.

## Coût : aucun gain général revendiqué

[Rapport de coût r2](../output/playwright/source-look-calibration-2026-10-11/cost-r2/report.json),
[revue](../output/playwright/source-look-calibration-2026-10-11/cost-r2/review.json) :
30 fenêtres, **1 830 frames** à deux sous-pas fixes par frame, trois répétitions
et ordre alterné, 30 PNG de fin de fenêtre. Les readbacks restent aux fins de
fenêtres. Les marqueurs sont détruits.

Le span de même queue inclut les espaces entre soumissions : ce n’est ni du
GPU actif pur, ni une mesure native incluant React/catch-up. Les deux replays
sont dispersés : jet Safe retenu / courant **1,41×** en r1, **1,02×** en r2 ;
Équilibré **0,99×** puis **1,04×**. La fumée retenue donne **0,96× / 0,98×** en
Safe, **0,96× / 0,75×** en Équilibré. Ils ne démontrent pas un gain stable de
fluidité. L’augmentation à 56 pas en Safe n’apporte pas assez de détail visible
pour modifier le budget ; son coût relatif varie aussi entre les replays.

Le grain en Safe et le manque de détail transporté restent visibles.
La qualité générale de Fire Pro n’est pas déclarée atteinte. R0b doit mesurer
le build final complet avec son propre protocole.

## Build et parcours natifs

Build `d2dfc1b09f3bb59c5208495f36723c1afbdedd01feb1dcc58eba2d8b859a3c68`,
sources `1a4d4e9c59d8f9ad6716dc292aae6212ed29b01beddc635498f3feb63d90e6cd`,
352 fichiers runtime, 58 sorties ; empreinte des sorties
`8bef597689b2938f723ddcddae7d73ab60b7ec1ba1013cbe04d737a24a7e7716`.
Validation projet/types/build `tmp_f8a4747d`, exit 0 ; campagne visuelle/coût
`tmp_b3eb3e5a` passe ces parties, puis exit 1 sur une capture native expirée.

[Parcours natif r3](../artifacts/source-look-calibration-2026-10-11/native-r3/report.json)
PASS : quatre recettes, boucle normale, réglages/rejets, historique,
sauvegarde/reload, contrôles 560 px et six téléchargements.
[Jet PNG natif](../artifacts/source-look-calibration-2026-10-11/native-jet-r1/report.json)
et [fumée PNG native](../artifacts/source-look-calibration-2026-10-11/native-smoke-r1/report.json)
PASS : 24 images à 2 fps chacun, annulations/erreur et restitution du temps et
des pixels, configuration et bundle reçus. `tmp_cf99f16a`, exit 0.

Les premiers essais natifs sont conservés : capture Playwright expirée sur une
app prête sans perte de device, puis clic de commande instable. Le parcours
réussi active la sauvegarde par Entrée dans la palette et capture les pixels
avec `BrowserWindow.capturePage`, comme les autres campagnes natives du dépôt.
Il ne contourne pas les validations de scène ou les commandes du produit.

Deux [lecteurs PNG](../artifacts/source-look-calibration-2026-10-11/native-smoke-r1/consumer-report.json)
passent lecture/pause/reprise et fonds clair/sombre. Les deux paires de
configuration sont aussi décodées indépendamment ; `tmp_45b339f0`, exit 0.
Blender et l’exemple Three.js restent sur leurs anciens builds tant qu’ils ne
sont pas rejoués. Les archives et preuves b141/de3f restent historiques.

## Limites produit et suite

La bibliothèque ouverte masque une partie de la source au début de la recette
dans le viewport natif ; « Masquer » libère cette zone. La place occupée par
les panneaux pendant la lecture et le comparateur de prises utilisateur
restent à traiter. La calibration ne ferme pas ces exigences R5a.

Matrice native 8×2, qualification de tous les profils, checkpoint portable,
Windows/NVIDIA et dépendances R6/R7 restent ouverts. Aucun résultat Windows,
SLA ou preuve physique n’est déduit de ces captures.

## Vérification finale et archives

`validate:project`, typecheck et identité du build PASS via Portly
`tmp_3f499e0b`, exit 0. Les tests vérifient aussi le retour de la lampe chaude
après la recette froide et la conservation des intensités déjà enregistrées.
L’[archive du runtime et des campagnes](../artifacts/source-look-calibration-2026-10-11/source-fixtures-qualified/archive-manifest.json)
conserve 739 fichiers, dont les 352 fichiers runtime vérifiés contre 1a4d. Son
manifeste a pour SHA-256
`08cfe975b35ea8c50e2d169e17a3544825058e3734eb17b03c6ebab592a7f4c5`.
La [copie de baseline](../artifacts/source-look-calibration-2026-10-11/baseline-source-fixtures-qualified/archive-review.json)
est indépendamment vérifiée contre b141. Ces copies n’incluent ni dépendances
ni documentation complète ; elles ne sont pas des paquets autonomes.
