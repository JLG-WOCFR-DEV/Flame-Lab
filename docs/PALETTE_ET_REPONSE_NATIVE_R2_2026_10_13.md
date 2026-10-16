# Palette et réponse d’émission natives

Date : **13 octobre 2026**. Version **0.6.6-alpha.3**, runtime **ace9/6334 inchangé**.
Les palettes existantes changent la teinte, mais aucune variante examinée ne
résout la flamme diffuse ni le détail strié de la Torche Safe. Le pilote de
lampe principale ne corrige pas cette apparence. **NO-GO de promotion du look** :
aucun preset, shader, solveur, format ou réglage par défaut modifié.

## Comparaisons à champs en pause

L’[étude d’absorption compensée](./ABSORPTION_COMPENSEE_NATIVE_R2_2026_10_13.md)
a séparé le coefficient d’émission de l’extinction. Cette tranche conserve
ses deux contextes : optique désactivée (« current »), puis optique active
avec opacité 0,1125 et luminosité 32 (« compensated »). F1 reste actif dans
les deux cas, durée de vie 1 s et sorties chaleur/suies/expansion/shredding
nulles ; active box désactivée. Le contexte « current » est donc une référence
de rendu sur ces champs, pas une certification du défaut complet avec F1 off.

Torche et Jet, Safe/Équilibré, phases visées 3 et 6 s simulées, plus Fumée froide
Safe à 3 s : **neuf séries**. Chaque série conserve son temps sauvegardé,
ses émetteurs et sa caméra pendant les comparaisons. Les temps effectivement
capturés sont inscrits dans les rapports et les planches ; les scènes ne
partagent pas un instant identique entre profils. Tous les cas demandent et
exécutent **128 pas**, échelle 0,42 Safe ou 0,70 Équilibré, canvas **879 × 779**.
Le traitement final reste celui du profil ; adaptation et temporalité sont
coupées. Les différences entre profils ne constituent pas une ablation de la
seule grille de simulation.

| Variante | Modification depuis la recette |
| --- | --- |
| source | Aucune |
| blackbody-upper | Corps noir, pic artistique 4 500 K |
| ramp-stock | Rampe stock de la recette |
| ramp-warm | Chaud `#fff4dd`, milieu `#ffcc55`, froid `#b8230e` |
| ramp-clear | Chaud `#fffbe3`, milieu `#fff0b3`, froid `#ffb347` |
| response | Diffusion de lueur `glowSpread = 2,5` |
| blackbody-response | Corps noir 4 500 K et réponse 2,5 |
| warm-response | Rampe chaude et réponse 2,5 |
| clear-response | Rampe claire et réponse 2,5 |
| source-return | Retour aux six paramètres de palette originaux |

Le Jet utilise déjà le corps noir à 4 500 K : sa variante blackbody-upper
donne les mêmes pixels que sa source. La Torche part de 3 300 K. La borne
d’édition et de sérialisation reste 4 500 K ; la LUT allant jusqu’à 6 500 K
n’autorise pas ce dernier réglage dans une scène.

Deux PNG A/A par variante et un retour supplémentaire entre contextes donnent
**378 PNG, 189 paires A/A et 27 retours exacts**. Le lecteur redécode les PNG,
recalcule SHA-256 et pixels, puis vérifie documents, émetteurs, temps, caméra,
budgets effectifs et disponibilité des options. Les payloads GPU bruts ne sont
pas conservés : aucune parité complète de champ n’est déduite de ces prises.

## Résultat visuel

![Jet Safe](../artifacts/native-palette-response-2026-10-13/visual-review/campaign-r1-safe-animated-jet-3.png)

![Jet Équilibré](../artifacts/native-palette-response-2026-10-13/visual-review/campaign-r1-balanced-animated-jet-6.png)

![Torche Safe](../artifacts/native-palette-response-2026-10-13/visual-review/campaign-r1-safe-torche-3.png)

Les dix planches sont relues visuellement. Elles montrent les neuf variantes
hors retour dans les deux contextes, avec recadrage constant par recette,
redimensionnement Lanczos et aucune transformation de couleur. Les originaux
restent reçus et vérifiés à leur résolution native.

La rampe stock reste rouge et diminue la visibilité. La rampe chaude donne
un feu doré, mais perd une partie du corps et des langues. La rampe claire
éclaircit la teinte vers crème/beige ; elle conserve une silhouette diffuse
et une base terne. La réponse 2,5 réduit encore la visibilité dans plusieurs
prises. Le contexte compensé renforce le corps lumineux, mais ne produit pas
le détail recherché. La Torche Safe reste striée au-dessus de la base.
Ce verdict porte sur des images en pause ; le mouvement continu à 1× n’est
pas approuvé par cette étude.

Fumée froide garde une intensité de feu nulle et une chaleur source 0,22.
Toutes les variantes de palette sont identiques en pixels **dans chacun des
deux contextes**. Le passage entre contextes conserve la différence d’absorption
observée précédemment : ce cas ne représente pas une source F1 nulle.

## Pilote de lampe principale

Jet Safe, phase visée 3 s, temps reçu 3,483 s : palette originale ou claire,
lampe principale 65, 20 ou 0 suivant les variantes, dans les deux contextes.
Le retour restaure aussi l’intensité de la lampe. **26 PNG, treize A/A et trois
retours exacts** sont reçus et relus séparément.

![Lampe et palette](../artifacts/native-palette-response-2026-10-13/visual-review/light-pilot-r1-safe-animated-jet-3.png)

À palette originale constante, le passage de la lampe 65 à 0 change les pixels
de six codes 8 bits au maximum dans chaque contexte. Le décor change légèrement,
mais la variante claire reste diffuse et terne. Cette ablation ne retient pas
la lampe principale comme correction du look sur cette prise. Elle ne couvre
ni toutes les lampes, ni tous les décors, ni l’éclairage de receveurs neutres.

Le shader utilise l’intensité de la lampe dans la diffusion. Son terme émissif
utilise une atténuation liée à la **position** de cette lampe, sans son intensité :
mettre celle-ci à zéro ne retire pas tous ses liens avec le matériau.

## Prochaine expérience d’émission

La palette corps noir est normalisée à une luminance unitaire avant sa fenêtre
de refroidissement ; la rampe RGB ne l’est pas. Les deux passent ensuite par
la réponse `T / (T + 2)` et la même courbe de radiance. Changer de palette peut
donc changer simultanément chromaticité et gain. Ce constat de code ne prouve
pas à lui seul la cause du rendu terne.

La prochaine tranche isolera cette différence avec une normalisation de
luminance **expérimentale et réversible**, appliquée uniquement à la rampe.
Palette, courbe de radiance, absorption, exposition, champs et budget resteront
fixes pour la comparaison. Zéro/noir et valeurs non finies devront avoir un
fallback sûr ; la branche historique restera disponible. Une variante retenue
sur les prises devra ensuite passer les retours exacts, le mouvement normal et
le coût complet. Aucun port Slang, changement de transport, source F1 ou chimie
ne sera mêlé à ce test de matériau.

Aucun coût des palettes n’est mesuré ici et aucun gain de cadence n’est annoncé.
Les matrices générales du défaut, exports et hôte Three.js restent à rejouer
sur ace9/6334. R0–R7 et la gate Windows 11 / Chrome / Edge / NVIDIA
`0.6.6-browser-scripted-rigid-motion-campaign-validation` restent ouverts.

## Provenance et reçus

- Build : `ace9d2ca63cdf232077475907c9fc409163116d604020b2b0f96f7989011287d`.
- Sources : `633404a3722e7f4554eebe67f707a8f9795f2caf10ec63bf9aee4c6969b79e5f`.
- Sorties : `e9536c517fb255db33b8c2fecbe5a5acf7a30048624a7e56e6267bc647667aa1`.

| Exécution Portly | Reçu | Exit |
| --- | --- | ---: |
| Prévalidation | `tmp_ec20f276` | 0 |
| Pilote initial / lecteur | `tmp_436f3666` / `tmp_620866b9` | 0 / 0 |
| Pilote élargi / lecteur | `tmp_d0ab983b` / `tmp_3c6bea71` | 0 / 0 |
| Matrice / lecteur | `tmp_ff81f3e1` / `tmp_b6535831` | 0 / 0 |
| Lampe / lecteur | `tmp_2828b765` / `tmp_090b0e18` | 0 / 0 |
| Dérivation des planches | `tmp_ef9a2a9d` | 0 |

Les deux pilotes préalables conservent 34 puis 42 PNG. Ils ne sont pas ajoutés
aux 404 PNG des résultats principaux. Protocoles exacts du premier pilote
conservés avant élargissement. Les 159 warnings TSL de la matrice et les 27 du
pilote lampe sont conservés ; aucune erreur console, perte de device ou
fallback n’est signalé dans ces campagnes.

[Rapport de matrice](../artifacts/native-palette-response-2026-10-13/campaign-r1/report.json),
[relecture](../artifacts/native-palette-response-2026-10-13/campaign-r1/review.json),
[pilote de lampe](../artifacts/native-palette-response-2026-10-13/light-pilot-r1/review.json),
[index des planches](../artifacts/native-palette-response-2026-10-13/visual-review/index.json).
L’[archive bornée](../artifacts/native-palette-response-2026-10-13/evidence-scoped-r1/INDEX.json)
conserve runtime, sorties, protocoles et reçus. Elle ne constitue pas un paquet
standalone ni une qualification générale de l’application.
