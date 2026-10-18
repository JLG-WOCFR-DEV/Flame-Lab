# Absorption compensée native — R2

Date : **13 octobre 2026**. Runtime **ace9/6334 inchangé**, version
**0.6.6-alpha.3**. La dernière
[étude du budget raymarch](./BUDGET_RAYMARCH_JET_R2_2026_10_13.md) a atténué le
grain à 128 pas, mais laissé une enveloppe sombre et une flamme rouge/diffuse.
Cette intention isole l’absorption de l’émission sans changer de shader,
solveur, format, réglage par défaut ou readback de moteur.

## Loi exécutée et séparation des paramètres

L’optique expérimentale applique `glow = clamp(5 * life, 0, 1)` puis
`sigma_flame = glow * opacity`. Le matériau utilise ce même terme dans
l’émission : `j_flame ∝ C(temperature) * glow * opacity * brightness`.
La palette, les gains de température, d’intensité et d’atténuation, le film
combustible et la diffusion restent des termes séparés. La loi est artistique,
sans calibration radiométrique ni chimie de combustion.

Baisser l’opacité seule réduit **à la fois** absorption et émission. La
comparaison compensée conserve donc `opacity * brightness = 3,6` :

| Variante | Opacité | Luminosité | Coefficient d’émission |
| --- | ---: | ---: | ---: |
| lifetime | 0,9 | 4 | 3,6 |
| half-compensated | 0,45 | 8 | 3,6 |
| quarter-compensated | 0,225 | 16 | 3,6 |
| eighth-compensated | 0,1125 | 32 | 3,6 |

La dernière ligne atteint la borne existante de luminosité 32. La compensation
préserve le coefficient de source ; elle ne préserve pas la radiance finale,
puisque le rayon subit moins d’absorption. Les prises à luminosité 1/2/8,
opacité constante 0,9, isolent l’autre axe. Deux témoins à luminosité nulle
conservent puis retirent l’extinction flamme : diffusion et film restent actifs.

## Parcours natifs reçus

Torche/Jet × Safe/Équilibré, phases 3 et 6 s simulées, puis Fumée froide Safe
et son témoin de source à température zéro à 3 s : **dix séries**, treize
variantes A/A chacune. F1 durée de vie 1 s reste actif durant chaque série ;
chaleur/suies/expansion/shredding et active box sont nuls. Les options optiques
changent seulement en pause ; le mode courant désactive l’optique en gardant
ce même champ de durée de vie. Il ne compare pas deux simulations différentes.

Politique Fixe, **128 pas demandés/effectifs**, échelle **0,42 Safe / 0,70
Équilibré**, caméra/exposition fixes, canvas **879 × 779**, DPR 1. Les temps
sauvegardés diffèrent entre séries ; les treize prises d’une série gardent le
même temps, document et caméra. Aucun payload GPU brut n’est conservé : ne pas
présenter ces identités de pixels/documents comme une parité de toutes les
textures du moteur.

Le lecteur indépendant décode **260 PNG / 130 A/A**, recompute les empreintes,
vérifie budgets/options réellement actifs et **vingt retours exacts** vers
courant ou lifetime. Le premier parcours a reçu cinq cas puis refusé le témoin
zéro avant les prises ; ils sont réutilisés et relus avec la continuation du
seul cas manquant. Les échecs et protocoles originaux restent conservés.

![Jet Safe, phase 3](../artifacts/native-optical-calibration-2026-10-13/visual-review/safe-animated-jet-3.png)

![Jet Équilibré, phase 6](../artifacts/native-optical-calibration-2026-10-13/visual-review/balanced-animated-jet-6.png)

![Torche Safe, phase 3](../artifacts/native-optical-calibration-2026-10-13/visual-review/safe-torche-3.png)

Dix planches utilisent des recadrages identiques par recette, sans modification
de couleur/contraste. Les huit planches Torche/Jet des deux phases et les deux
planches de fumée sont relues visuellement ; les A/A et reçus sont vérifiés
par programme. La baisse d’absorption compensée atténue l’enveloppe sombre.
L’image reste trop rouge/diffuse et le détail Safe encore strié sur ces prises.
**NO-GO de promotion du look**, distinct du PASS de réception des fichiers.
Ce verdict ne qualifie pas le mouvement continu à 1×.

## Fumée et décors

La recette « Fumée froide » injecte une température artistique **0,22**, avec
intensité de feu zéro. Le code courant source F1 dès qu’une chaleur positive
est injectée ; « froide » ne signifie donc pas source F1 nulle. Sur ce cas,
les variantes de luminosité donnent des pixels identiques, tandis que les
variantes d’absorption diffèrent : pas d’émission visible supplémentaire,
mais une extinction flamme superposée à celle de la fumée. C’est une limite
à traiter avant de généraliser cette optique aux recettes de fumée.

![Fumée à chaleur positive](../artifacts/native-optical-calibration-2026-10-13/visual-review/safe-fumee-froide-3.png)

Le témoin est réglé à zéro dans le contrôle global **et dans l’inspecteur de
l’émetteur**, puis remis à zéro et sauvegardé avant simulation. Le document
confirme la température source zéro. Les onze variantes avec optique active
donnent toutes des pixels identiques ; aucun effet optique de durée de vie
observé sur ce témoin. Le volume brut n’est pas relu : aucun bilan de masse
ou hash de champ flamme n’est revendiqué.

![Témoin de chaleur nulle](../artifacts/native-optical-calibration-2026-10-13/visual-review/safe-fumee-zero-heat-3.png)

Quatre rectangles de 24 × 24 pixels aux coins des PNG servent de témoins du
décor. Ils sont identiques sauf deux comparaisons Jet Équilibré à un code
8 bits maximum. Ces pixels peuvent traverser le volume et ne qualifient ni
l’éclairage des receveurs ni le cache R2d. Aucune égalité générale du décor
n’est déduite de ces témoins.

## Coût natif à taille réelle

Jet Safe/Équilibré, trois répétitions de cinq fenêtres de 8 s : référence
courante, lifetime, référence intermédiaire, compensated, référence finale,
ordre des options alterné. Toutes les fenêtres utilisent **128 pas** et
l’échelle native de leur profil. Le mode courant coupe F1/optique ; les deux
options activent F1 avec sorties nulles. Le coût inclut donc le champ de durée
de vie et le rendu, pas uniquement l’absorption. Chaque fenêtre repart de la
recette à zéro, après échauffement des branches et au moins 3 s simulées.

Le profiler existant reste fermé. Aucun PNG, sauvegarde ou readback volumique
pendant une fenêtre ; les champs évoluent, sans identité entre fenêtres.
Le lecteur recalcule **30 fenêtres / 12 679 intervalles rAF** et vérifie
complétude, budgets effectifs, dimensions et documents aux extrémités.

| Profil | Mode | Moyenne agrégée (ms) | p95 agrégé (ms) | Rapport moyen aux références encadrantes |
| --- | --- | ---: | ---: | --- |
| Safe / 0,42 | courant | 16,679–16,681 | 17,8–18,2 | Référence |
| Safe / 0,42 | lifetime 0,9/4 | 16,681 | 18,2 | 1,000, limite 60 Hz |
| Safe / 0,42 | compensated 0,1125/32 | 16,680 | 18,2 | 1,000, limite 60 Hz |
| Équilibré / 0,70 | courant | 20,813–21,037 | 33,4 | Référence |
| Équilibré / 0,70 | lifetime 0,9/4 | 23,089 | 33,5 | 1,095–1,124 |
| Équilibré / 0,70 | compensated 0,1125/32 | 23,399 | 33,5 | 1,106–1,113 |

Les quinze fenêtres Safe satisfont p50 ≥ 55 fps et p95 ≤ 20 ms dans cette
portée. La limite de cadence masque la marge GPU ; aucun coût nul n’est déduit.
Équilibré n’a pas de SLA. Les rapports relatif simulé/réel sont 0,858–0,897 pour
la variante compensée, avec l’incertitude des endpoints HUD à 500 ms.

Ces observations ne sont ni la baseline générale ni un temps GPU pur ou une
mesure de présentation écran. La machine reste partagée : un job d’un autre
projet est observé à la fin d’Équilibré ; Portly ne recense pas tous les
processus. La dérivation des planches appartient aussi au travail de cette
session. Aucun surcoût causal isolé ni classement contre Fire Pro n’est
revendiqué. 75 warnings TSL identiques sont conservés, sans erreur console,
perte de device ou fallback signalé dans la campagne. Les rapports ne sont
pas multipliés avec ceux du précédent budget 40/56→128 : campagnes distinctes.

## Décision et prochaine intention

Défaut et optique expérimentale désactivée conservés. La compensation n’est
pas livrée comme nouveau preset. L’absorption de l’enveloppe est maintenant
séparée de l’émission dans le diagnostic ; le look et la couleur restent à
calibrer. Une prochaine ablation doit isoler la palette/loi d’émission sur
la même prise, sans modifier la simulation, puis qualifier coût et mouvement
d’une variante visuellement retenue. Le problème de source F1 dans la fumée
à chaleur positive est suivi séparément ; aucun seuil de combustion arbitraire
n’est introduit dans cette intention.

Les matrices générales du défaut, exports et hôte Three.js restent à rejouer
sur le build courant. R0–R7 restent ouverts. La gate Windows 11 / Chrome /
Edge / NVIDIA reste `0.6.6-browser-scripted-rigid-motion-campaign-validation`.

## Provenance et exécutions

- Build : `ace9d2ca63cdf232077475907c9fc409163116d604020b2b0f96f7989011287d`.
- Sources : `633404a3722e7f4554eebe67f707a8f9795f2caf10ec63bf9aee4c6969b79e5f`.
- Sorties : `e9536c517fb255db33b8c2fecbe5a5acf7a30048624a7e56e6267bc647667aa1`.
- Prévalidation `tmp_122f3d41`, exit 0, 04:03:31–04:04:29 UTC.
- Pilote `tmp_8a54fcbc`, exit 0 ; lecteur `tmp_55e90d5b`, exit 0 : 26 PNG,
  treize A/A et deux retours.
- Matrice `tmp_0d2d6a46`, exit 1, 04:11:00–04:12:15 UTC : cinq cas complets,
  zéro thermique global insuffisant, température source encore 0,22.
- Continuation `tmp_5a9fe4bc`, exit 1 : Home dans le slider natif conserve
  la valeur 0,2. Aucun PNG du témoin zéro revendiqué.
- Continuation par flèches `tmp_876ae644`, exit 0, 04:18:00–04:18:09 UTC :
  contrôles et source sauvegardés à zéro ; 26 PNG, treize A/A et deux retours.
- Lecteur combiné `tmp_87c7a73f`, exit 0, 04:21:13–04:21:17 UTC : cinq cas
  précédents et témoin corrigé, protocoles figés et échecs préservés.
- Dérivation des planches `tmp_f802aec1`, exit 0 : 60 PNG sources vérifiés,
  dix planches. Un processus Python lancé dans le sandbox restait en attente
  avant création du dossier ; arrêté avec code 143 puis exécuté sous Portly.
- Lancement coût `tmp_9605531a`, exit 1 avant création du protocole ; aucune
  mesure native. Coût corrigé `tmp_52338e78`, exit 0,
  04:26:20–04:32:45 UTC ; lecteur `tmp_d34ba39f`, exit 0, reçu dans
  `operations/cost-reader-wait.json`.

Réceptions : `artifacts/native-optical-calibration-2026-10-13/`.
Protocoles : `scripts/run-native-optical-calibration.mjs`,
`scripts/review-native-optical-calibration.mjs`,
`scripts/index-native-optical-calibration.py`,
`scripts/run-native-optical-calibration-cost.mjs` et son lecteur.
Les reçus finaux de validation/provenance/manifeste et d’archive y sont conservés.
Typecheck/build non rejoués pour cette intention QA : le runtime compilé reste
inchangé et est vérifié avant/après les parcours. L’archive conserve sources,
sorties et preuves ; ce n’est pas un paquet autonome.
