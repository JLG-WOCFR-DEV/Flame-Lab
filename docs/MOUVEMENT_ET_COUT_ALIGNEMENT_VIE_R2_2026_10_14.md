# Mouvement et coût de l’alignement optique dans la boucle moteur

14 octobre 2026, Europe/Paris. L’[alignement du sampler de vie](./ALIGNEMENT_ECHANTILLONNAGE_VIE_R2_2026_10_14.md) est maintenant exercé avec la boucle `VolumeFireEngine.start` : Torche/Jet Safe/Équilibré, original et aligné. **Le grain Safe et le changement de silhouette de Torche restent visibles : NO-GO de promotion dans cette portée.** Runtime produit ace9/6334, défaut, presets et formats conservés. La campagne couvre l’hôte QA, pas l’application native complète.

## Mouvement reçu et captures

Huit cycles froids sur Chrome/Apple Metal réel. Chaque cycle démarre à zéro, avance jusqu’à environ 6 s simulées, se met en pause pour une comparaison de samplers, puis coupe l’injection et avance de 10 s simulées supplémentaires. L’overshoot aux cibles est borné à quatre sous-pas de 1/120 s. Les contrôles sont passés au moteur avec de nouvelles références ; caméra, viewport et DPR restent fixes. Aucune lecture du volume pendant les phases animées.

Les 16 phases animées fournissent **7 759 observations** de métadonnées CPU : horloge, sous-pas, dispatches, budgets, tailles de cibles et identité du sampler installé. La somme des sous-pas observés retrouve l’avance simulée. Le sampler de volume, le scattering et la loi d’émission restent les mêmes objets ; l’alignement n’est pas perdu pendant la boucle.

Aux pauses entre phases : **48 PNG, 24 A/A et huit retours exacts**, **56 paires de hashes de sept champs canoniques**, horloge et caméra conservées. Chaque prise utilise une nouvelle frame Three. Les payloads bruts du volume ne sont pas conservés ; cela n’atteste pas tout l’état GPU.

Huit vidéos originales, huit segments indexés, **1 028 échantillons de marqueur et 64 illustrations** relus. Magenta : injection active ; gris : comparaison en pause ; cyan : après coupure ; jaune : fin. La pause de comparaison change momentanément le sampler à temps figé ; elle n’est pas présentée comme un segment animé d’une seule variante. Les sources vidéo sont inchangées, sans accélération ni réencodage. Les illustrations sont des seeks demandés, sans PTS décodé exact revendiqué.

![Échantillons temporels Torche/Jet Safe/Équilibré](../artifacts/lifetime-warp-engine-loop-2026-10-14/video-matrix-r2/temporal-samples.png)

Les illustrations retrouvent certaines langues plus séparées sur Jet, un panache sensiblement déplacé sur Torche, et du grain/bandes en Safe. Équilibré reste plus doux. Les métadonnées et illustrations ne constituent pas une approbation de la fluidité perceptuelle continue ou de la présentation à l’écran. L’arrêt d’injection et la disparition du signal visible ne certifient pas une extinction physique.

## Coût complet de la boucle QA

24 fenêtres de 10 s, deux rondes par cellule. Ordre de chaque ronde : original, aligné, original. Chaque fenêtre utilise un moteur frais ; les champs à 3 s retrouvent les sept hashes de la référence froide. Les deux graphes sont compilés et réchauffés avant mesure. Pas de vidéo, image, sauvegarde, resize ni lecture de volume dans l’intervalle.

L’enregistreur de production reçoit les frames réellement rendues : **12 864 intervalles rAF exacts**, complets, sans overflow. Les **12 912 observations** supplémentaires relient sous-pas, horloge et budgets. Ces intervalles ne sont pas une mesure de présentation à l’écran ou de coût isolé d’un kernel GPU. Les cibles sont observées à chaque point, pas seulement déduites des réglages :

| Profil | Cible scène | Cible volume | Pixels du volume | Pas |
| --- | --- | --- | --- | --- |
| Safe | 879 × 779 | 369 × 327 | 120 663 | 40 |
| Équilibré | 879 × 779 | 615 × 545 | 335 175 | 56 |

Canvas final 879 × 779, viewport 1 280 × 900, DPR 1 ; renderScale demandé/effectif/passe 0,42 et 0,7, sans changement pendant les mesures. Machine partagée ; inventaire Portly avant/après, sans prétendre couvrir tous les processus système. Ressources suivies et estimations de mémoire restent distinctes de la mémoire physique du driver.

| Cellule alignée | Écart d’intervalles moyens face aux deux références | p95 rAF, ms | Secondes simulées par seconde réelle |
| --- | --- | --- | --- |
| Torche Safe | −0,014 à +0,003 % | 18,3 | 0,998–1,000 |
| Jet Safe | −0,0002 à +0,009 % | 18,2–18,4 | 0,997–1,000 |
| Torche Équilibré | +0,71 à +1,95 % | 34,6 | 0,777–0,778 |
| Jet Équilibré | +0,21 à +1,71 % | 35,3–48,7 | 0,746–0,748 |

Safe proche de la cadence ne signifie pas surcoût GPU nul. Les écarts Équilibré sont des contrastes de frame entière sous charge partagée ; ils ne certifient pas un coût causal, un SLA ou la baseline de l’application native.

## Nettoyage des queries : refus puis reprise

Pilotes `tmp_3c20f438` et `tmp_f7ad6dcf`, sorties 0 : Jet Safe, deux cycles/12 PNG et six fenêtres/3 591 rAF ; 16 illustrations et 242 échantillons de marqueur. La matrice `tmp_cc049969` reçoit et relit le mouvement et les vidéos, puis termine sortie 1 après les 24 fenêtres de coût : quatre `mapAsync` annulés pendant la destruction immédiate du device. Le rapport de coût R2 reste en échec et n’est pas qualifié.

Repro original `tmp_17ef67a4`, puis réduit sans recette/alignement/boucle `tmp_03fff548`, sorties 1 : les pools compute/render sont observés en `pending` avant destruction. Attente avant fermeture puis ordre natif `dispose → waitForPendingGpuTiming → destroy`, `tmp_2333236b` sortie 0 : aucune erreur, promises terminées et buffers unmapped/détruits. Le runtime possède déjà cette attente ; seul le caller QA l’omettait. Aucun correctif du moteur ou de Three.js.

Reprise des **24 fenêtres de coût seulement**, même shader et fixture V2, caller V3 à nettoyage ordonné : **`tmp_24112d71` sortie 0**. Chaque fermeture vérifie une attente bornée de 5 s et une promise terminée avant destruction. Aucune erreur masquée ; données échouées et repros rouges conservés. Synthèse indépendante **`tmp_5bc3507c` sortie 0**. Prévalidation avant ce lot `tmp_4991d664` sortie 0 ; validation finale et archive consignées dans les opérations.

Reçus : [synthèse](../artifacts/lifetime-warp-engine-loop-2026-10-14/suite-review.json), [mouvement](../artifacts/lifetime-warp-engine-loop-2026-10-14/motion-matrix-r2/review.json), [vidéos et segments](../artifacts/lifetime-warp-engine-loop-2026-10-14/video-matrix-r2/index.json), [coût repris](../artifacts/lifetime-warp-engine-loop-2026-10-14/cost-matrix-r3/review.json).

## Décision et suite

Cette expérience est close sans promotion. Elle améliore l’accord spatial de certains motifs, mais ne résout pas le grain et ne fournit pas un gain visuel uniforme. La suite R2 doit isoler l’échantillonnage le long du rayon, à champs et lois figés, avec budgets comparables, avant tout prototype dans le runtime. L’API Three.js pinée doit être vérifiée avant une nouvelle quadrature. La validation native complète, les exports/SDK des options retenues, le look et les gates Windows/NVIDIA/physiques restent ouverts. Le mandat R0–R7 reste actif.
