# Alignement du sampler de durée de vie sur le déplacement du dye

14 octobre 2026, Europe/Paris. Le prototype QA déplace l’échantillonnage optique de durée de vie comme celui du dye, en conservant le sampler de température et les lois d’émission. Torche/Jet Safe/Équilibré à 3/6 s sont reçus et relus. Le Jet gagne certaines langues lisibles ; la Torche change de silhouette et le grain Safe persiste. **Look mitigé, aucune promotion ; mouvement et coût restent à examiner.** Runtime produit ace9/6334, défaut, presets et formats conservés.

## Intention

Le [bypass du déplacement](./DIAGNOSTIC_ECHANTILLONNAGE_SPATIAL_R2_2026_10_14.md) effaçait des langues fines. Ce nouvel essai garde ce déplacement et applique la même coordonnée au champ de vie. Le graphe QA reprend la branche coarse occupancy, le seuil de densité, `0,15 × vitesse / taille du domaine` et le clamp du sampler actuel. Il appelle ensuite le sampler optique original à cette position. Le bruit de densité propre à Équilibré reste dans le sampler de volume inchangé.

Seul `material.flameOpticalNode` est temporairement remplacé, avec une clé de programme distincte. Sampler de volume, scattering et loi d’émission restent les mêmes objets. La durée de vie fournit donc émission gazeuse et absorption à la position déplacée ; le film de carburant garde sa loi et son échantillon de volume. Le retour restaure le sampler original et sa clé dans un `finally`. Aucun import du runtime produit, nouveau champ, opérateur de transport ou allocation de simulation par frame.

Ce graphe duplique des lectures de dye/vitesse pendant le rayon. Son coût n’est pas déduit des images ou du nombre de texels contrôlés. Il reste dans les fixtures de diagnostic.

## Protocole et contrôle numérique

Chrome avec adaptateur Apple Metal réel ; viewport 1 280 × 900, DPR 1, canvas 879 × 779. Safe : grille 64 × 64 × 128, renderScale 0,42 et budget 40 pas ; Équilibré : 80 × 80 × 160, 0,7 et 56 pas. Chaque état est aussi comparé à 128 pas. MacCormack, durée de vie de 1 s à sorties neutres, optique 0,9/4, reconstruction linéaire du champ de vie et cache d’émission classique off. Références froides de la [matrice dye](../artifacts/scene-dye-transport-2026-10-13/campaign-r1/report.json).

Un pilote Jet Safe 3 s précède la matrice : 12 PNG/six A/A, deux retours/deux références exacts et sept paires de champs ; 96 réponses d’interpolation relues. La matrice couvre quatre cellules Torche/Jet Safe/Équilibré à deux temps : **96 PNG/48 A/A, 16 retours et huit références antérieures exacts**, **56 paires de hashes de sept champs canoniques**. Horloge, caméra, contrôles et seuil de détail sont conservés/restaurés. Les références antérieures d’image couvrent le budget 128 ; les budgets natifs ont leurs A/A et retours dans ce protocole.

Pour chaque état, huit cellules chaudes sont sondées au centre et à trois offsets de 0,37 cellule. Le GPU fournit volume, réponse optique originale/active, coordonnée déplacée et coordonnée optique effective. Le lecteur recalcule une somme pondérée indépendante en double précision sur les huit texels R32F reçus : **768 réponses**, erreur absolue maximale **0,000001405514**, borne fixée à 0,00001. C’est un oracle d’interpolation aux positions reçues, pas un oracle indépendant du déplacement ni une qualification physique.

Les **256 échantillons de volume restent exactement identiques** entre variantes ; **256 retours de samplers** sont exacts. 176 réponses optiques changent et les 256 positions passent dans la branche déplacée. Les 24 buffers de sondes sont explicitement détruits et les 24 passes disposées. Les texels sélectionnés sont conservés comme valeurs numériques ; aucun payload brut du volume complet n’est conservé. Les hashes et ces nettoyages n’attestent pas tout l’état GPU ou sa mémoire globale.

## Résultats visuels

Quatre planches sont relues. Sur Jet à 128 pas, l’alignement fait apparaître des langues plus hautes ou plus séparées, sans filtre d’émission ajouté. Le corps et la queue changent également. Sur Torche, les branches supérieures se déplacent fortement ; à six secondes, le panache lumineux se raccourcit et se décale. Safe reste granuleux à 40 pas. Équilibré conserve son aspect plus doux, avec des différences visibles de silhouette. Ces changements ne constituent pas un gain uniforme de look.

![Jet Safe, original, aligné et retour](../artifacts/lifetime-warp-alignment-2026-10-14/matrix-r1/sheet-safe-animated-jet.png)

![Torche Safe](../artifacts/lifetime-warp-alignment-2026-10-14/matrix-r1/sheet-safe-torche.png)

![Jet Équilibré](../artifacts/lifetime-warp-alignment-2026-10-14/matrix-r1/sheet-balanced-animated-jet.png)

![Torche Équilibré](../artifacts/lifetime-warp-alignment-2026-10-14/matrix-r1/sheet-balanced-torche.png)

## Exécution réelle

Prévalidation précédente `tmp_4c8513ec`, sortie 0, avant les fichiers QA de cette intention. Pilote collecteur/lecteur `tmp_519fa69e`, sortie 0. Matrice `tmp_e1577ef0` : huit collectes terminées, rapport sans erreur, puis lecteur en échec sur une faute de variable `prioc`. Le job reste enregistré sortie 1 ; le lecteur fautif est conservé avec son SHA-256. Après la seule correction du nom, relecture `tmp_3f8e6dab`, sortie 0. **Aucune collecte GPU rejouée et aucune borne numérique relâchée.** Validation finale et archive sont consignées dans les opérations.

Reçus : [pilote](../artifacts/lifetime-warp-alignment-2026-10-14/pilot-r1/review.json), [matrice](../artifacts/lifetime-warp-alignment-2026-10-14/matrix-r1/review.json), opérations dans `artifacts/lifetime-warp-alignment-2026-10-14/operations/`.

## Suite et portée

Mouvement normal et coût complet du graphe sont la prochaine étape dans un hôte QA utilisant la boucle moteur. Le test API natif actuel expose les options optiques, pas un remplacement de sampler ; la qualification de l’application native demanderait une intégration distincte. Aucun résultat d’UI native, de performance, d’exports/SDK ou de Windows/NVIDIA n’est déclaré ici. La décision sur une éventuelle option attend ces preuves et un look satisfaisant. R3b/R6/R7 conservent leurs gates numériques et Windows ; le mandat R0–R7 reste actif.


La [campagne de mouvement/coût dans la boucle moteur QA](./MOUVEMENT_ET_COUT_ALIGNEMENT_VIE_R2_2026_10_14.md) est depuis reçue et relue : huit cycles/48 PNG/huit vidéos, 24 fenêtres/12 864 rAF après réparation du seul caller de fermeture QA. Grain et silhouette mitigée, NO-GO de promotion. L’application native reste hors de cette portée.
