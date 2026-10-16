# Radiance de référence et durée de vie

13 octobre 2026. Le remplacement du facteur de radiance piloté par la
température est testé dans le matériau réel puis retiré : **NO-GO visuel sur
Jet Safe à 3 s**. Runtime **ace9/6334 restauré exactement** ; aucun preset,
format, API publique ou défaut modifié.

## Comparaison exécutée

Le terme optique historique utilise couleur, facteur `g(Tlook, power)`,
intensité de feu et coefficient de durée de vie. `Tlook = T / (T + 2)` et
`power = 6 - glowSpread`. Deux références remplacent seulement `g` :
`0,48^power` et `0,65^power`. Elles restent dans [0,1] pour les puissances
éditables 1–5. Palette, fenêtre de refroidissement du corps noir, absorption,
atténuation, cap du pied et film combustible sont conservés. La température
reste donc utilisée pour ces autres termes ; il ne s’agit pas d’un matériau
entièrement indépendant de la température.

L’uniforme interne zéro est historique ; les valeurs 1/2 appliquent une
référence uniquement quand l’optique est active. Optique off, champ déclaré
indisponible et valeur inconnue de l’uniforme utilisent le facteur historique.
Le champ F1 reste actif, durée de vie 1 s et sorties additionnelles nulles.

Chrome de développement, Jet Safe, 3 s simulées, 128 pas demandés/effectifs,
échelle 0,42 et canvas 879 × 779. Le document et la caméra viennent de la
réception native précédente ; les champs sont recalculés, sans identité
revendiquée avec cette réception. Quatre contextes : optique off, lifetime
0,9/4, optique compensée 0,1125/32, puis champ marqué indisponible par le helper
runtime d’invalidation. Cette dernière phase garde les valeurs GPU présentes
mais les exclut du rendu ; elle ne certifie pas un import de checkpoint.

Six prises par contexte : historique, référence 0,48/deux prises, référence
0,65/deux prises et retour historique. **24 PNG, douze A/A et quatre retours
exacts** relus. Les images avec champ déclaré indisponible sont identiques au
rendu avec optique off. Sept textures relues avant/après donnent sept paires
de hashes Float32 niveau 0 exactes : velocityA/B, dyeA/B, flameA/B, flameSource.
Temps, caméra, contrôles et budgets sont vérifiés ; l’état GPU complet et les
payloads bruts ne sont pas qualifiés.

Le même nœud est exécuté dans une sonde GPU explicite : **332 cas**, couvrant
réponse de température, puissance, intensité, modes et activation. L’écart
maximal à l’oracle indépendant est **4,82 × 10⁻⁸**. Scratch et passe détruits
dans un `finally`, moteur et device détruits. Aucun readback de boucle normale.

## Verdict visuel et suite

![Optique historique](../artifacts/lifetime-radiance-2026-10-13/pilot-r1/safe-animated-jet-3-lifetime-historical.png)

![Référence compensée](../artifacts/lifetime-radiance-2026-10-13/pilot-r1/safe-animated-jet-3-compensated-reference650.png)

La référence 0,48 réduit le cœur et renforce le rouge des langues froides ;
0,65 remonte la luminosité mais conserve la silhouette diffuse et le striage.
Aucune de ces amplitudes n’est retenue. Torche, autres profils/phases, coût
complet et mouvement normal ne sont pas exécutés pour ce prototype refusé.

Houdini distingue les volumes qui gouvernent intensité et couleur des éléments
émissifs. La documentation Karma expose aussi ces bindings séparés et leurs
remappages. [Pyro shading](https://www.sidefx.com/docs/houdini/pyro/shading.html),
[Karma Fire Emission](https://www.sidefx.com/docs/houdini/nodes/vop/kma_pyrofireemission.html).
L’expérience suivante a porté sur le champ utilisé pour l’adresse de
palette, avec amplitude historique conservée ; elle est documentée dans
[Coordonnée de palette](./COORDONNEE_PALETTE_FLAMME_R2_2026_10_13.md). Le `glow` disponible est déjà
un clamp du champ F1, pas sa durée de vie brute : cette distinction doit rester
explicite. Aucun modèle Houdini ou physique n’est prétendu reproduit.

## Reçus et provenance

Prévalidation `tmp_77e550bc`, types/CPU `tmp_9fa47350`, pilote `tmp_ce113e81`
et lecteur `tmp_dc03e25f` : exit 0. Trente warnings TSL conservés, aucune
erreur console/fallback/perte de device signalée. Le prototype de sources
`d08e20fed94c3aed44c5f5d98be0493bda27a3e55506eb5960d631e46415b167` est conservé
avec ses quatre fichiers modifiés et protocoles avant rollback.
[Relecture](../artifacts/lifetime-radiance-2026-10-13/review.json),
[rollback](../artifacts/lifetime-radiance-2026-10-13/operations/runtime-rollback.json).
R0–R7, les matrices générales et la gate Windows/NVIDIA restent ouverts.
