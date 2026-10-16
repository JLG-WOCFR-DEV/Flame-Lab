# Lissage de l’émission MC et fallback de l’optique de durée de vie

14 octobre 2026, Europe/Paris. L’option existante `world-emission-linear-half-hdr-fallback-v1` a été exécutée sur le Jet MacCormack, à champs figés. **Le lissage diminue du grain classique mais efface des détails ; aucune promotion.** Avec l’optique de durée de vie, l’option garde son fallback à la loi originale et ne lisse pas cette optique. Runtime ace9/6334 inchangé.

## Expérience à champs figés

Jet Safe et Équilibré à exactement trois et six secondes simulées, modèle de durée de vie actif avec sorties neutres. Les documents, caméra et sept hashes de champs proviennent de la [matrice dye](./TRANSPORT_DYE_SCENES_ET_PILOTE_NATIF_2026_10_14.md). Les prises à 128 pas reproduisent exactement ses références classique et optique.

Chaque état parcourt deux budgets : **128 pas de référence**, puis **40 Safe / 56 Équilibré**, avec les renderScale 0,42/0,7 et le même canvas 879 × 779, DPR 1. Le parcours de chaque budget comprend classique off/on/retour, optique de durée de vie off/on/retour, puis retour classique final. Chaque prise A/A utilise deux frames Three distinctes et une seed de rendu fixe.

## Preuves relues

| Contrôle | Résultat |
| --- | --- |
| Images | 112 PNG relus par octets et pixels, 56 A/A exactes. |
| Retours | 24 paires exactes. |
| Fallback optique | Huit paires off/on exactes, cache demandé mais inactif lorsque l’optique est active. |
| Références antérieures | Huit prises classique/optique à 128 pas identiques aux références archivées. |
| Champs | 28 paires de hashes de sept champs canoniques avant/après exactes ; champs d’entrée identiques à la matrice précédente. |
| Horloge et caméra | Conservées pendant les captures. |
| Cache | Actif en classique, un dispatch par render ; aucun dispatch supplémentaire en fallback optique. RGBA16F, 4 MiB Safe / 7,8125 MiB Équilibré. |
| Valeurs du cache | Aucune valeur non finie ou flag invalide ; maxima observés entre 238,25 et 258,5, selon l’état. |
| Lifecycle | Deux textures et deux passes disposées exactement une fois, double dispose moteur et destruction des devices relus. |

La loi d’émission canonique et la clé de programme sont restaurées. Les payloads GPU bruts ne sont pas conservés ; le contrôle des champs porte sur les hashes reçus, sans qualification de tout l’état GPU. La comparaison numérique CPU/GPU de la loi n’est pas rejouée par cette expérience.

## Lecture des images

Les deux planches sont relues. En classique, la reconstruction adoucit le jet et son panache. Safe à 40 pas garde des bandes et du grain ; à 128 pas, le panache perd du contraste et des langues fines. Équilibré présente aussi un corps plus diffus. Le changement de pixels et la baisse du grain ne suffisent donc pas à retenir un nouveau look.

![Jet MC Safe, lissage classique et fallback optique](../artifacts/scene-dye-transport-2026-10-13/mc-emission-option-r2/contact-safe.png)

![Jet MC Équilibré, lissage classique et fallback optique](../artifacts/scene-dye-transport-2026-10-13/mc-emission-option-r2/contact-balanced.png)

Les colonnes de l’optique de durée de vie sont identiques avec et sans option. C’est un fallback prévu par le runtime : la grille d’émission existante évalue la loi classique et ne remplace pas la loi optique de durée de vie.

## Échec du harness et correction

La première exécution `tmp_11939054` a terminé la synthèse native et les index vidéos, puis a échoué dans le diagnostic GPU : le cache n’avait pas été créé. Le harness mutait `c.controls` et repassait la même référence à `applyControls(..., false)`. Le moteur considère la nouvelle référence comme le signal de modification ; les flags demandés n’étaient donc pas appliqués.

Le correctif passe une copie de l’objet et vérifie immédiatement les valeurs réellement appliquées de `emissionReconstruction` et `raySteps`. Il porte uniquement sur le harness. La sortie et les fichiers du premier protocole sont conservés dans `mc-emission-option-r1/` et `operations/mc-protocol-failed-r1/` ; ils restent un échec, sans preuve visuelle exploitable. La reprise utilise un répertoire neuf.

La seconde exécution **`tmp_7185b6f0`**, syntaxe, collecteur et lecteur, sort **0**. Reçus : [rapport](../artifacts/scene-dye-transport-2026-10-13/mc-emission-option-r2/report.json) et [relecture](../artifacts/scene-dye-transport-2026-10-13/mc-emission-option-r2/review.json). La validation projet du premier job avait terminé avant le diagnostic ; les contrôles finaux sont enregistrés avec les opérations de livraison.

## Décision et suite

Le défaut et les presets restent conservés. L’option classique reste disponible dans sa portée actuelle ; ce test ne la transforme pas en reconstruction de l’optique de durée de vie. Mouvement, coût et parcours natif de la combinaison MC + lissage ne sont pas exécutés dans cette portée.

La prochaine hypothèse R2b peut isoler une reconstruction d’émission propre à l’optique de durée de vie, dans un prototype temporaire à champs figés. Elle devra préserver la loi aux centres, l’absorption, le rollback, les fallbacks HDR et la destruction des ressources. Aucun nouvel opérateur de transport de durée de vie n’est retenu. Windows/NVIDIA, R3b/R6/R7 et l’ensemble R0–R7 restent ouverts.
