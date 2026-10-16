# Coût natif du déplacement de rendu borné

14 octobre 2026, Europe/Paris. Les seize cohortes Torche/Jet × Safe/Équilibré × SL/MC × durée de vie off/on reçoivent 96 fenêtres de 10 s. 53843 intervalles rAF et 9792 traces CPU sont relus. Les sept champs canoniques de départ sont identiques dans chaque cohorte à 3 s simulées. Le prototype est retiré, ace9/6334 restauré exactement et le défaut conservé.

## Mesure et appariement

Deux répétitions original → borné → original par cohorte, programmes préchauffés et recorder natif utilisé avec son panneau fermé. Canvas 879 × 779, viewport 1280 × 900, DPR 1 ; caméra, ray steps et render scale restent fixes. La mesure comprend la simulation, le rendu, le recorder existant et l’ordonnancement du navigateur. Elle ne certifie pas la présentation des frames à l’écran ni un coût GPU actif isolé.

Le départ à 3 s est préparé avec une vitesse de simulation 0,2, pour exécuter au plus un sous-pas par frame. Le moteur normalise la turbulence par la racine de cette vitesse : la préparation multiplie donc le paramètre par √0,2, puis rétablit vitesse et turbulence d’origine avant la fenêtre. Les documents de préparation et de mesure, ainsi que l’égalité du coefficient Float32, sont relus. La parité bit à bit avec une préparation à vitesse ordinaire n’est pas revendiquée.

672 reçus de champs, 560 paires initiales non triviales et 1412038656 Float32 contrôlés finis. Champs : velocityA/B, dyeA/B, flameA/B/source ; pression et autres ressources ne sont pas couverts par cette égalité. Les snapshots sont explicites et réalisés en pause avant la fenêtre. Aucun payload volumique brut retenu et aucune lecture volumique par frame.

Les fenêtres suivent ensuite l’horloge réelle du moteur à vitesse 1. Le nombre de sous-pas est dérivé du temps simulé avancé au pas fixe 1/120 s. Les états évoluent pendant la mesure ; une différence de vitesse simulée peut modifier le contenu visible pendant une fenêtre de durée réelle fixe. La machine est partagée ; le relevé Portly n’inventorie pas tous les processus du système.

## Résultats par cohorte

Le pourcentage compare l’intervalle moyen du borné à la moyenne des deux références qui l’encadrent. Un nombre positif indique des intervalles plus longs. Deux valeurs correspondent aux deux répétitions ; ces contrastes ne sont pas un surcoût causal isolé.

| Profil | Recette | Transport | Vie | Contrastes d’intervalle moyen | Seuils Safe |
| --- | --- | --- | --- | --- | --- |
| Safe | Torche | SL | off | 0,008 % / -0,001 % | conforme |
| Safe | Torche | SL | on | 0,002 % / 0,004 % | conforme |
| Safe | Torche | MC | off | 0,002 % / 0,001 % | conforme |
| Safe | Torche | MC | on | 0,018 % / 0,009 % | conforme |
| Safe | Jet | SL | off | 0,005 % / -0,011 % | conforme |
| Safe | Jet | SL | on | 0,004 % / -0,002 % | conforme |
| Safe | Jet | MC | off | 0,001 % / 0,019 % | conforme |
| Safe | Jet | MC | on | -1,054 % / 0,005 % | conforme |
| Équilibré | Torche | SL | off | 0,001 % / -0,001 % | sans SLA |
| Équilibré | Torche | SL | on | 0,534 % / 0,528 % | sans SLA |
| Équilibré | Torche | MC | off | 1,886 % / -2,499 % | sans SLA |
| Équilibré | Torche | MC | on | 0,742 % / -1,814 % | sans SLA |
| Équilibré | Jet | SL | off | 0,640 % / 0,468 % | sans SLA |
| Équilibré | Jet | SL | on | -0,263 % / 0,316 % | sans SLA |
| Équilibré | Jet | MC | off | 0,290 % / 0,317 % | sans SLA |
| Équilibré | Jet | MC | on | -0,089 % / 2,844 % | sans SLA |

48 des 48 fenêtres Safe respectent p50 FPS ≥ 55 et p95 ≤ 20 ms. Les fenêtres Équilibré sont mesurées sans SLA. Un résultat proche du plafond de rafraîchissement ne prouve pas un coût GPU nul.

## Métriques GPU et pression

Le lecteur complémentaire relit les budgets de pression et 2008 échantillons publiés par le HUD. Les pools compute et rendu de Three.js r185 sont résolus séparément : chaque réponse est une somme de passes de la dernière frame de son pool. Ces réponses périodiques ne sont pas associées ici à une même frame CPU. Leurs distributions restent séparées, pondérées par les échantillons du HUD ; elles ne sont pas ajoutées au temps CPU ou aux intervalles rAF.

## Refus et restauration

Le premier pilote reçoit six fenêtres Safe et deux Équilibré, puis refuse un troisième départ Équilibré dont six hashes diffèrent. Le rapport échoué et la sortie 1 restent conservés. Le deuxième pilote à préparation lente non compensée est arrêté avec la sortie 143 après six fenêtres Safe : il amplifie la turbulence et ne constitue pas notre référence de coût. Aucun résultat de ces refus n’est fusionné avec la matrice.

Le pilote compensé passe séparément douze fenêtres/6 373 rAF, 70 paires initiales et 176 504 832 Float32. La matrice complète reprend ce protocole sur seize cohortes natives froides. Les octets du prototype restent 8acd/a3ed, attestés avant et après chaque cohorte. La restauration retrouve sources 633404a3722e7f4554eebe67f707a8f9795f2caf10ec63bf9aee4c6969b79e5f, build ace9d2ca63cdf232077475907c9fc409163116d604020b2b0f96f7989011287d et sorties e9536c517fb255db33b8c2fecbe5a5acf7a30048624a7e56e6267bc647667aa1.

## Décision et suite

La matrice qualifie les reçus et mesure le coût dans cette portée, sans promotion du défaut. Le [look et mouvement natifs](./MOUVEMENT_NATIF_DEPLACEMENT_BORNE_R2_2026_10_14.md) restent mitigés ; la relecture perceptuelle continue, les exports du candidat, la physique et Windows/NVIDIA ne sont pas qualifiés par ce coût. Une décision de conservation doit réunir gain visuel et coût acceptable. Le mandat R0–R7 et la gate Windows restent ouverts.

Reçus : [matrice](../artifacts/bounded-warp-native-cost-2026-10-14/cost-matrix-r3/report.json), [relecture](../artifacts/bounded-warp-native-cost-2026-10-14/cost-matrix-r3/review.json), [GPU et pression](../artifacts/bounded-warp-native-cost-2026-10-14/cost-matrix-r3/gpu-pressure-review.json), [exécution et restauration](../artifacts/bounded-warp-native-cost-2026-10-14/operations/matrix-child-results.json). Validation finale et archive : leurs reçus terminaux dans les opérations font foi.
