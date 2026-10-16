# Transport du dye natif sur Torche et Jet Safe et Équilibré

14 octobre 2026, Europe/Paris. La comparaison native couvre désormais Torche et Jet dans les deux profils, avec les chemins semi-lagrangien et MacCormack, modèle de durée de vie/optique désactivé puis activé. **Seize cycles, quatre vidéos, 96 PNG/48 A/A et 84 fenêtres de coût sont reçus et relus.** Le défaut ace9/6334 reste conservé : le détail supplémentaire accompagne un changement de panache, du grain persiste et les fenêtres Équilibré montrent un coût plus élevé.

Cette couverture complète les quatre cellules de cette expérience ; elle ne qualifie pas toutes les recettes, options ou plateformes de Flame Lab. Le [pilote et la matrice figée](./TRANSPORT_DYE_SCENES_ET_PILOTE_NATIF_2026_10_14.md) restent des preuves distinctes.

## Protocole et couverture

Chaque cellule utilise un profil fixe, une scène froide, la même caméra et quatre modes : SL classique, MC classique, SL durée de vie/optique et MC durée de vie/optique. La durée est de 1 s ; chaleur, suies, expansion et shredding ajoutés par ce modèle sont à zéro. La reconstruction d’émission reste désactivée. Les contrôles et les instances du moteur sont ceux de l’app native compilée, sans modification runtime.

Canvas **879 × 779**, fenêtre **1 280 × 900**, DPR **1**. Safe utilise **40 pas et renderScale 0,42**, Équilibré **56 pas et renderScale 0,7**. Les profils gardent leurs autres budgets natifs. La matrice de scènes figées à 128 pas ne constitue donc pas un replay pixel à pixel de ces parcours.

Chaque cycle observe environ six secondes simulées d’injection, puis dix secondes simulées après sa coupure. Le temps mural d’origine est conservé dans les vidéos. Les observations de métadonnées se font à 100 ms, sans readback volumique par frame. Les PNG en pause proviennent d’une seconde exécution ; leurs temps réels, compris dans la fenêtre de capture prévue, ne sont pas identiques entre modes.

| Cellule native | Cycles | PNG / A/A | Fenêtres de coût |
| --- | --- | --- | --- |
| Torche Safe | 4 | 24 / 12 | 21 |
| Jet Safe | 4 | 24 / 12 | 21 |
| Torche Équilibré | 4 | 24 / 12 | 21 |
| Jet Équilibré | 4 | 24 / 12 | 21 |

Les lecteurs indépendants contrôlent les octets, pixels, documents, caméra, canvas, budgets, horloges, reprises et identité du build. La synthèse vérifie à nouveau les SHA-256 de leurs reçus et refuse cellules manquantes ou doublons. **Seize retours optiques exacts et 3 075 observations de métadonnées** sont vérifiés. L’optique demandée sans modèle actif garde son fallback classique dans ces prises.

## Résultat visuel

Les prises natives de la Torche montrent un panache MC beaucoup plus étendu. Safe garde des bandes et du grain marqués ; Équilibré les adoucit, avec un corps plus diffus. L’optique de durée de vie réduit la partie lumineuse et accentue une enveloppe sombre. Le gain de structures ne suffit pas à retenir un nouveau défaut. Les sommes de champs observées dans la matrice figée ne sont pas des masses ou des énergies physiques.

![Prises natives Torche Safe et Équilibré](../artifacts/scene-dye-transport-2026-10-13/native-motion-torch-r1/native-held-contact.png)

Les vidéos originales restent accessibles : [Torche Safe](../artifacts/scene-dye-transport-2026-10-13/native-motion-torch-r1/safe-torche/native-observation.webm), [Torche Équilibré](../artifacts/scene-dye-transport-2026-10-13/native-motion-torch-r1/balanced-torche/native-observation.webm), [Jet Safe](../artifacts/scene-dye-transport-2026-10-13/native-motion-pilot-r1/safe-animated-jet/native-observation.webm), [Jet Équilibré](../artifacts/scene-dye-transport-2026-10-13/native-motion-balanced-jet-r1/balanced-animated-jet/native-observation.webm). Leur réception et les PNG ne constituent pas une approbation de fluidité temporelle continue.

## Coût à viewport complet

Chaque cellule comprend trois tours de sept fenêtres de dix secondes. Les candidats MC classique, SL durée de vie/optique et MC durée de vie/optique sont chacun encadrés de deux références SL classiques. Les branches sont préchauffées ; chaque fenêtre réinitialise les champs, attend au moins trois secondes simulées, puis mesure leur évolution. Le recorder existant garde son drawer fermé. Aucune capture ou sauvegarde ne se déroule pendant la fenêtre.

Les **84 fenêtres contiennent 47 935 intervalles rAF** relus. Les **42 fenêtres Safe respectent les seuils existants**. Équilibré reste mesuré sans SLA. Les intervalles moyens encadrés, contre les références SL classiques voisines, varient ainsi entre les trois tours :

| Cellule | MC classique | SL durée de vie/optique | MC durée de vie/optique |
| --- | --- | --- | --- |
| Torche Safe | proche de 0 % | proche de 0 % | proche de 0 % |
| Jet Safe | proche de 0 % | proche de 0 % | proche de 0 % |
| Torche Équilibré | +14,94 à +21,22 % | +9,21 à +13,47 % | +30,31 à +40,46 % |
| Jet Équilibré | +6,18 à +9,74 % | +6,04 à +12,05 % | +20,72 à +22,75 % |

Les fenêtres Safe restent proches de 60 Hz : l’absence de différence notable d’intervalle ne prouve pas un coût GPU nul. Équilibré montre aussi un ralentissement du temps simulé dans les traces natives. Les vitesses de simulation dérivées des fenêtres utilisent les extrémités HUD à 500 ms et gardent cette incertitude. La machine est partagée ; les mesures incluent moteur, rendu, UI, recorder et ordonnancement. Elles ne donnent pas un coût causal isolé du kernel, une cadence de présentation à l’écran ou une comparaison appariée avec Fire Pro.

## Exécution et incident d’observation

Pilote Jet Safe : `tmp_bc3c129b`, sortie 0. Cellules restantes : **`tmp_93861e79`**, sortie 0. Les collecteurs et lecteurs des six groupes mouvement/coût ont terminé ; aucun parcours de mesure n’a été relancé.

Deux jobs en attente, `tmp_2d38ad07` et `tmp_6c6680e6`, ont échoué pendant leur observation Portly avant la fin des mesures : erreur de lancement/réponse LaunchServices. Les handles ont été réobservés par leur identifiant exact après récupération de Portly. Les répertoires des opérations suivantes étaient absents ; seul ce travail non exécuté a été repris par `tmp_11939054`. Les échecs et reçus terminaux restent dans `artifacts/scene-dye-transport-2026-10-13/operations/`.

Synthèse vérifiée : [native-matrix-review.json](../artifacts/scene-dye-transport-2026-10-13/native-matrix-review.json). Le build reste `ace9d2ca63cdf232077475907c9fc409163116d604020b2b0f96f7989011287d`, sources `633404a3722e7f4554eebe67f707a8f9795f2caf10ec63bf9aee4c6969b79e5f`, sorties `e9536c517fb255db33b8c2fecbe5a5acf7a30048624a7e56e6267bc647667aa1`.

## Suite

L’expérience suivante isole la reconstruction d’émission linéaire existante sur les champs MC figés, aux budgets de référence et natifs. Son code prévoit un fallback à la loi originale lorsque l’optique de durée de vie est active : ce comportement doit être vérifié séparément, sans le présenter comme un lissage de cette optique.

Les autres profils/recettes, options complètes, exports/SDK avec options actives, diagnostic causal du look, qualification physique et Windows/NVIDIA restent ouverts. Le transport de durée de vie n’est pas remplacé. Les prérequis R3b/R6/R7 et le mandat R0–R7 restent inchangés.
