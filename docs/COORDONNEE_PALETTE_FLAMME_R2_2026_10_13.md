# Coordonnée de palette de la flamme

13 octobre 2026. L'adresse de couleur est isolée de l'amplitude historique dans
le matériau réel. Le mélange température/glow donne une teinte plus dorée,
mais ne corrige pas le flou et les stries : **variante non retenue**. Les quatre
fichiers runtime ont été restaurés exactement à **ace9/6334**. Aucun défaut,
preset, format ou API publique n'a changé.

## Expérience et portée

Trois coordonnées : `Tlook = T / (T + 2)` historique ;
`0,5 × (Tlook + glow)` ; `glow` seul. Le glow est le clamp existant
`clamp(5 × life, 0, 1)` du champ optique, pas la durée de vie brute. La nouvelle
coordonnée ne sert qu'aux rampes artistiques et à la LUT de chromaticité du
corps noir. Le facteur de radiance, le refroidissement dépendant de Tlook,
l'intensité de feu, l'absorption, le cap du pied et le film restent historiques.
La LUT locale à luminance unitaire ne reproduit pas la puissance physique du
corps noir de Karma.

L'uniforme interne est non sérialisé et zéro reste historique. Champ optique
inactif/indisponible, glow invalide ou mode inconnu : fallback historique.
L'adresse utilise une variable mutable indépendante ; la sonde vérifie aussi
que le Tlook fourni n'est pas modifié par alias.

Chrome de développement, champs recalculés à partir du document et de la
caméra de la réception native précédente. Aucun build candidat natif n'a été
produit et aucune identité avec ses champs GPU antérieurs n'est revendiquée.
Pilote Jet Safe à 3 s puis matrice Torche/Jet × Safe/Équilibré × 3/6 s et
Fumée froide Safe à 3 s. Quatre contextes : optique off ; durée de vie
0,9/4 ; absorption compensée 0,1125/32 ; champ marqué indisponible par le
helper runtime. Cette dernière phase garde les textures présentes et vérifie
leur exclusion du rendu ; elle ne qualifie pas un import de checkpoint.
F1 activé, durée de vie 1 s, sorties additionnelles nulles, active box off,
128 pas demandés/effectifs et caméra/temps/contrôles fixés.

Six prises par contexte : historique, mélange/deux prises, glow/deux prises,
retour historique. Pilote : 24 PNG/12 A/A/quatre retours ; matrice :
216 PNG/108 A/A/36 retours. **Total 240 PNG/120 A/A/40 retours exacts** relus
indépendamment. Sept textures Float32 niveau 0 par état donnent **70 paires
de hashes exactes** : velocityA/B, dyeA/B, flameA/B, flameSource. Ce périmètre
ne certifie ni l'état GPU complet ni ses payloads bruts, non conservés.

Deux sondes exécutent le même sélecteur TSL : **432 cas numériques**, écart
maximum **2,99 × 10⁻⁸** à l'oracle indépendant ; variable Tlook préservée.
Scratch et passes détruits en `finally`, moteur/device détruits. Les variantes
de palette sont exactement identiques pour la fumée à intensité de feu zéro,
et le champ déclaré indisponible retrouve les pixels classiques. Aucun
readback n'est ajouté à la boucle normale.

## Lecture des images

Six planches couvrent les neuf états, contextes durée de vie et compensé.
Le redimensionnement d'affichage conserve les PNG sources ; aucun traitement
colorimétrique n'est appliqué. [Index et hashes](../artifacts/flame-palette-coordinate-2026-10-13/visual-review/index.json).

![Jet et Torche Équilibré, durée de vie](../artifacts/flame-palette-coordinate-2026-10-13/visual-review/lifetime-1.png)

![Torche Safe et témoin fumée, durée de vie](../artifacts/flame-palette-coordinate-2026-10-13/visual-review/lifetime-3.png)

Le mélange réduit le rouge et donne un cœur doré ; le glow seul tend vers le
beige/gris. L'enveloppe diffuse et les stries restent visibles, surtout sur
Torche Safe. L'absorption compensée remonte la luminosité sans restituer les
langues fines. La variante est retirée faute de gain suffisant sur le détail.
Ce verdict porte sur les prises figées ; ni mouvement à vitesse normale,
ni coût complet, ni qualification native du candidat ne sont exécutés.

La documentation Houdini expose des champs distincts d'intensité et de couleur,
avec des remappages propres. Cette séparation motive l'expérience sans établir
une équivalence entre les modèles. [Pyro shading](https://www.sidefx.com/docs/houdini/pyro/shading.html),
[Karma Fire Emission](https://www.sidefx.com/docs/houdini/nodes/vop/kma_pyrofireemission.html).

## Suite et reçus

Le post-traitement Safe des documents utilisés avait déjà denoise, bloom et
sharpen désactivés. Ces options ne suffisent donc pas à expliquer son flou.
La diffusion du transport des scalaires reste une hypothèse à diagnostiquer,
pas une cause démontrée. La prochaine action est la baseline native générale
du défaut ace9/6334, puis exports/intégration courants. Toute expérience de
transport doit garder une référence analytique, un budget complet et un rollback,
sans mélanger chimie, obstacles mobiles et port Slang.

Prévalidation/provenance `tmp_8851fa77`, contrats `tmp_3b819e6a`, pilote
`tmp_e2e96d55`, matrice `tmp_d4f553d9`, lecteur `tmp_fa6877e1`, planches
`tmp_7a2625a1` : exit 0. Sources candidates
`efa949715a227fc8ee4445f28fad61ee84b7d0090f91c7ad9d7282a037b84789`,
conservées avec protocoles avant restauration.
[Relecture](../artifacts/flame-palette-coordinate-2026-10-13/review.json),
[rollback](../artifacts/flame-palette-coordinate-2026-10-13/operations/runtime-rollback.json).
R0–R7, matrices générales, look et gate Windows/NVIDIA restent ouverts.
