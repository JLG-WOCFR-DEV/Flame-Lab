# Mouvement et coût du déplacement visuel borné

14 octobre 2026, Europe/Paris. Le candidat de quatre cellules issu de la [matrice figée](./MATRICE_DEPLACEMENT_BORNE_R2_2026_10_14.md) est exercé dans la boucle de production du moteur. Les reçus passent dans leur portée ; le look reste mitigé et le grain Safe persiste. Aucune promotion du défaut. Runtime ace9/6334 conservé, sans modification des presets ou formats.

## Protocole et mouvement

16 cohortes : Torche/Jet × Safe/Équilibré × semi-lagrangien/MacCormack × durée de vie off/on. Original et borné utilisent chacun un moteur et un device frais dans un hôte QA, sur Chrome/Apple Metal réel. Ce protocole ne qualifie pas l’application native complète.

Chaque cycle utilise VolumeFireEngine.start, au pas fixe 1/120 s avec quatre sous-pas maximum. Il avance depuis zéro jusqu’à environ 6 s simulées, compare les samplers en pause, puis coupe l’injection et avance de 10 s simulées supplémentaires. Les cibles ont un overshoot borné à quatre sous-pas. Caméra, viewport, DPR et budgets restent fixes ; aucune lecture volumique par frame.

**32 cycles, 64 phases et 30961 observations CPU** relus. La somme des sous-pas observés retrouve le temps simulé. L’identité du sampler installé, les cibles réelles et les nodes optique/scattering/émission sont suivis. Le déplacement ne modifie que les coordonnées du sampler de volume ; la simulation et l’optique restent les témoins.

Aux pauses : **192 PNG/96 A/A, 32 retours exacts et 224 paires de hashes de sept champs canoniques**. Chaque capture utilise deux frames Three fraîches et la même graine de rendu ; horloge/caméra conservées. Les payloads GPU bruts ne sont pas conservés et tout l’état GPU n’est pas qualifié.

## Vidéos et observations de look

**32 vidéos originales, 32 segments, 3964 échantillons de marqueur et 256 illustrations** reçus et relus. Magenta : source active ; gris : comparaison figée ; cyan : après coupure ; jaune : fin. Les sources vidéo restent inchangées, sans accélération ou réencodage. Les illustrations sont des seeks demandés, sans PTS décodé exact revendiqué. Les vidéos d’une cohorte suivent chacune leur propre temps simulé ; les planches ne sont pas des comparaisons de pixels à temps identique.

Les seize planches par cohorte ont été vues. Jet gagne souvent un corps plus plein et moins strié, mais certaines traînées et langues fines sont adoucies. Torche avec durée de vie gagne un panache rouge plus long et change de silhouette. Les grandes structures de MC restent reconnaissables ; luminosité et détail changent. Le grain Safe demeure. Après coupure, le signal visible résiduel finit par disparaître dans ces illustrations ; cela ne qualifie pas une extinction physique.

![Jet Safe MC avec durée de vie : illustrations des deux cycles](../artifacts/bounded-warp-engine-loop-2026-10-14/video-matrix-r1/safe-animated-jet-maccormack-life-comparison.png)

Les illustrations et métadonnées ne constituent pas une approbation de fluidité perceptuelle continue. La pause grise change temporairement le sampler à état figé ; elle ne décrit pas une séquence animée d’une seule variante.

## Coût de la boucle complète

**96 fenêtres de 10 s**, six par cohorte, deux rondes original → borné → original. Chaque fenêtre démarre sur des champs froids à 3 s, identiques aux sept hashes de la référence : **672 paires**. Les deux graphes sont compilés et réchauffés avant mesure. Aucune vidéo, capture, sauvegarde, resize ou lecture volumique dans l’intervalle. Aucun autre vérificateur ou décodeur de cette campagne lancé pendant les fenêtres.

**54200 intervalles rAF exacts** et **54392 observations CPU** relus, complets et sans overflow. Ces intervalles sont ceux du moteur ; ils ne prouvent pas une présentation physique à l’écran ou le coût isolé d’un kernel GPU. Le temps simulé par seconde réelle permet de distinguer cadence et avance de simulation.

| Profil | Scène | Volume | Pixels volume | Pas | Échelle |
| --- | --- | --- | --- | --- | --- |
| Safe | 879 × 779 | 369 × 327 | 120 663 | 40 | 0,42 |
| Équilibré | 879 × 779 | 615 × 545 | 335 175 | 56 | 0,7 |

Canvas final 879 × 779, viewport 1280 × 900, DPR 1. Tailles effectives observées à chaque point. Machine partagée ; inventaire Portly avant/après, sans recensement exhaustif des processus système. Les moyennes disponibles des timestamps GPU et estimations de mémoire par cohorte figurent dans la synthèse ; aucune assimilation à la mémoire physique du driver.

| Profil | Recette | Transport | Vie | Écart moyen face aux deux références | p95 borné, ms | s simulées/s réelle |
| --- | --- | --- | --- | --- | --- | --- |
| Safe | Torche | SL | off | -0,006 à 0,005 % | 18,300 à 18,500 | 0,998 à 0,998 |
| Safe | Torche | SL | on | -0,034 à -0,004 % | 18,300 à 18,700 | 0,999 à 1,000 |
| Safe | Torche | MC | off | 0,005 à 0,020 % | 18,600 à 18,700 | 0,998 à 0,999 |
| Safe | Torche | MC | on | -0,027 à 0,004 % | 18,300 à 18,600 | 0,998 à 0,998 |
| Safe | Jet | SL | off | -0,008 à 0,019 % | 18,600 à 18,700 | 0,998 à 1,000 |
| Safe | Jet | SL | on | -0,018 à 0,018 % | 18,300 à 18,400 | 0,999 à 1,000 |
| Safe | Jet | MC | off | -0,022 à 0,018 % | 18,300 à 18,600 | 0,998 à 0,999 |
| Safe | Jet | MC | on | -0,024 à 0,027 % | 18,300 à 18,600 | 0,998 à 0,999 |
| Équilibré | Torche | SL | off | -1,010 à 1,201 % | 18,200 à 18,400 | 0,985 à 0,993 |
| Équilibré | Torche | SL | on | -3,909 à 0,525 % | 32,060 à 33,400 | 0,895 à 0,938 |
| Équilibré | Torche | MC | off | -1,244 à 3,216 % | 33,700 à 34,165 | 0,792 à 0,818 |
| Équilibré | Torche | MC | on | -0,710 à 10,091 % | 48,555 à 50,000 | 0,715 à 0,723 |
| Équilibré | Jet | SL | off | -0,331 à 0,343 % | 18,100 à 18,200 | 0,983 à 0,985 |
| Équilibré | Jet | SL | on | 0,014 à 0,207 % | 33,400 à 33,400 | 0,883 à 0,885 |
| Équilibré | Jet | MC | off | -0,937 à 0,583 % | 33,400 à 33,400 | 0,882 à 0,884 |
| Équilibré | Jet | MC | on | -0,169 à 0,713 % | 33,500 à 33,500 | 0,803 à 0,808 |

Les contrastes sont des écarts de frame complète sur machine partagée. Safe proche de la cadence ne prouve pas un coût GPU nul ; les résultats ne certifient pas un gain causal, un SLA ou la baseline native. Les variantes partent du même état, mais leurs chronologies peuvent ensuite diverger lorsque la boucle abandonne du retard.

## Validation et décision

Prévalidation tmp_c0b210cc, pilotes mouvement/coût et lecteurs passent. Indexation vidéo tmp_8afe0350, planches tmp_d3b91ee0 et coût complet tmp_3b353880 : sorties 0. Le rapport de mouvement reçu est complet (32 cycles/32 nettoyages, aucune erreur, fin enregistrée le 14 octobre à 06:13:56 UTC). Les métadonnées terminales originales de tmp_75037869 ont expiré dans Portly ; ses tentatives tardives de wait/logs étaient stockées comme texte dans des fichiers JSON. Elles sont conservées en observations expirées, sans inventer une sortie 0. Relecture indépendante fraîche tmp_d61f30c0, sortie 0 : tous les reçus et leurs hashes retrouvent la synthèse existante. Le premier archivage tmp_21476f7a a refusé ces observations non JSON ; son erreur et son script sont conservés. Le nettoyage suit l’ordre natif dispose → waitForPendingGpuTiming(5000) → destroy, avec query terminée et sampler/cache key restaurés avant fermeture. Aucune erreur navigateur ou moteur dans les rapports reçus. Validation finale, provenance, manifeste et archive sont consignés dans les opérations ; leur résultat terminal reste la référence.

Reçus : [synthèse](../artifacts/bounded-warp-engine-loop-2026-10-14/suite-review.json), [mouvement](../artifacts/bounded-warp-engine-loop-2026-10-14/motion-matrix-r1/review.json), [vidéos](../artifacts/bounded-warp-engine-loop-2026-10-14/video-matrix-r1/index.json), [coût](../artifacts/bounded-warp-engine-loop-2026-10-14/cost-matrix-r1/review.json), [observations des planches](../artifacts/bounded-warp-engine-loop-2026-10-14/operations/visual-observations.json).

La borne reste un candidat de rendu, sans promotion : gain de corps et réduction de stries contre perte de détail et changement de silhouette. La relecture continue et l’intégration native réversible restent les étapes nécessaires pour juger ce compromis, avant tout changement du défaut. Si un candidat est retenu dans le runtime, baseline et exports/SDK doivent être rejoués sur son build. La gate Windows/NVIDIA, les collisions mobiles et les gates physiques restent distinctes et ouvertes ; le mandat R0–R7 continue.
