# Normalisation de luminance de la rampe

Date : **13 octobre 2026**. Le prototype de matériau est exécuté puis retiré.
Les quatre fichiers runtime modifiés sont restaurés exactement ; le build
courant reste **ace9/6334**, version **0.6.6-alpha.3**. Sur le Jet Safe à 3 s,
la normalisation ravive surtout le rouge des zones froides et conserve une
flamme diffuse/striée. La fenêtre de refroidissement ne suffit pas à obtenir
le détail visé. **NO-GO de promotion sur ce pilote** ; aucun preset ou format
modifié. Les autres recettes, profils et phases ne sont pas qualifiés par lui.

## Hypothèse et variantes

L’[étude native des palettes](./PALETTE_ET_REPONSE_NATIVE_R2_2026_10_13.md)
a montré que changer de palette changeait aussi le gain de couleur. Le corps
noir est normalisé en luminance et applique une fenêtre de refroidissement ;
la rampe RGB historique conserve sa luminance propre.

Le prototype applique à la rampe linéaire :

`Y = 0,2126 R + 0,7152 G + 0,0722 B`

`RGB_normalisé = RGB / max(Y, 0,0001)`

Le plancher borne le gain des couleurs presque noires. Noir reste noir ;
un composant négatif, non fini ou supérieur à 65 504 donne un RGB nul dans
la branche expérimentale. Les composantes normalisées restent bornées par
l’inverse du plus petit poids, environ 13,85. Cette règle artistique ne
constitue pas une calibration radiométrique.

| Uniforme interne | Variante |
| ---: | --- |
| 0 | Rampe historique |
| 1 | Normalisation de luminance seule |
| 2 | Même normalisation, puis fenêtre de refroidissement existante du corps noir |

La fenêtre est `smoothstep(0,08, 0,38, T / (T + 2))`. Le premier pilote
n’exécute que 0/1 ; le second compare séparément 0/1/2. La branche corps noir
reste inchangée. Le gain de radiance, l’absorption, le film combustible et
les champs simulés sont conservés. L’uniforme est interne et transitoire :
aucune extension du contrat de configuration optique ni de l’API publique.

## Exécution du matériau réel

Chrome de développement, un renderer/device actif à la fois, **Jet Safe**,
**3 s simulées**, **128 pas**, échelle **0,42**, canvas **879 × 779**. Le document
logique et la caméra proviennent de la réception native précédente, mais les
champs sont recalculés : aucune identité avec les champs de cette réception
native n’est revendiquée.

F1 reste actif, durée de vie 1 s, sorties chaleur/suies/expansion/shredding nulles,
active box désactivée. Deux contextes de rendu : optique off, puis on avec
opacité 0,1125/luminosité 32. Quatre palettes : source corps noir 4 500 K,
rampe stock, rampe chaude et rampe claire du précédent rapport.

Le premier pilote reçoit **32 PNG** : off, normalisé, répétition et retour.
Le second reçoit **48 PNG** avec deux prises de la variante refroidie ajoutées.
Le lecteur indépendant redécode **80 PNG**, recalcule les hashes et vérifie
**40 paires A/A**, **seize retours exacts**, les contrôles, la caméra, le temps,
les dimensions et les frames Three réellement distinctes. Le corps noir donne
les mêmes pixels avec les trois valeurs de l’uniforme.

Sept textures sont relues explicitement avant/après chaque série : velocityA/B,
dyeA/B, flameA/B et flameSource. Les **quatorze paires de hashes** sont exactes,
et ces sept hashes sont également identiques entre les deux pilotes. Il
s’agit des valeurs Float32 décodées au niveau 0 ; les payloads bruts ne sont
pas conservés et aucune parité de l’état GPU complet n’est annoncée.

Le nœud de normalisation utilisé par le matériau est aussi exécuté dans une
passe numérique explicite : quatorze entrées par pilote, soit **28 sorties**,
avec noir, primaires, gris, HDR, presque noir, valeurs négatives et non finies.
L’écart maximal à l’oracle est **2,83 × 10⁻⁷**. Scratch/passe de cette sonde sont
détruits dans un `finally`. Les deux moteurs sont détruits, puis leurs devices.
Aucun readback n’est ajouté à la boucle normale.

## Images et décision

![Rampe sans optique](../artifacts/native-ramp-luminance-2026-10-13/visual-review/current.png)

![Rampe avec optique compensée](../artifacts/native-ramp-luminance-2026-10-13/visual-review/compensated.png)

Deux planches sont relues, avec recadrage identique, redimensionnement Lanczos
et aucune transformation de couleur. La normalisation stock/chaude rend les
queues rouges plus lumineuses. La rampe claire normalisée renforce le corps
crème/orange et la fenêtre atténue une partie du halo. Le volume reste diffus,
avec du grain/striage visible dans le contexte compensé. Ce pilote ne justifie
ni nouveau preset ni qualification à vitesse normale. Aucun coût ou gain de
cadence n’est mesuré pour ces variantes.

Les prototypes sont conservés avec leurs quatre fichiers runtime modifiés et
protocoles exacts. Le rollback restaure uniquement ces fichiers depuis leurs
copies SHA-256, après vérification qu’aucun changement concurrent n’y est
intervenu. Les scripts dépendant du prototype sont conservés dans les opérations
et retirés des chemins actifs. Le lecteur de reçus reste utilisable après rollback.

## Prochaine tranche

Le matériau optique multiplie encore couleur, réponse de radiance pilotée par
la température et coefficient de durée de vie. La prochaine expérience isolera
la contribution de cette réponse de température quand le champ de durée de vie
est disponible, sur les palettes et budgets existants. C’est une hypothèse à
tester, pas une cause déjà prouvée du manque de détail. Une branche historique
et un fallback sans champ disponible resteront explicites ; source F1, solveur,
formats et chimie resteront distincts de ce lot de matériau.

R0–R7 restent ouverts. Les matrices générales du défaut, exports et hôte Three.js
restent à rejouer sur le runtime retenu. La gate Windows 11 / Chrome / Edge /
NVIDIA reste `0.6.6-browser-scripted-rigid-motion-campaign-validation`.

## Provenance et commandes

- Premier prototype, sources : `4116a03d681d7e141df207ca2ded0c38f6f6eab67087a121ecba044059e2741d`.
- Second prototype, sources : `495651dfc8011b4a97c43781657ae70f9d381d821c850c324adcd6ea48b96122`.
- Runtime restauré : sources `633404a3722e7f4554eebe67f707a8f9795f2caf10ec63bf9aee4c6969b79e5f`, build `ace9d2ca63cdf232077475907c9fc409163116d604020b2b0f96f7989011287d`.

| Commande ou campagne Portly | Reçu | Exit |
| --- | --- | ---: |
| `npm run validate:project` avant | `tmp_a5b5fedb` | 0 |
| Contrat CPU avant implémentation | `tmp_3de62860` | 1, export absent |
| TypeScript, contrat ajouté et émission historique | `tmp_6318be93` | 0 |
| Pilote normalisation seule | `tmp_230e7f87` | 0 |
| Pilote avec fenêtre séparée | `tmp_e4e415b3` | 0 |
| Lecteur indépendant | `tmp_fe59e63c` | 0 |

Le contrat initial détecte une fonction absente, pas un échec visuel. Les
pilotes ne sont pas des builds desktop compilés ni des parcours natifs.
Trente warnings TSL sont conservés par pilote, sans erreur console, fallback
ou perte de device signalé.

[Relecture](../artifacts/native-ramp-luminance-2026-10-13/review.json),
[index des planches](../artifacts/native-ramp-luminance-2026-10-13/visual-review/index.json),
[rollback exact](../artifacts/native-ramp-luminance-2026-10-13/operations/runtime-rollback.json).
L’[archive bornée](../artifacts/native-ramp-luminance-2026-10-13/evidence-scoped-r1/INDEX.json)
conserve le runtime restauré, les deux prototypes reconstruits et les reçus.
Elle ne constitue pas un paquet standalone.
