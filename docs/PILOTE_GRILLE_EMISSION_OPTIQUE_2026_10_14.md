# Pilote de grille d’émission optique de durée de vie

14 octobre 2026, Europe/Paris. Un prototype temporaire reconstruit l’émission du gaz liée à la durée de vie sur une grille RGBA16F, puis l’interpole pendant le rendu. Le Jet MC Safe à trois secondes garde moins de grain, mais perd des langues fines et reste bruité à 40 pas. **NO-GO de promotion dans cette portée.** Runtime ace9/6334, défaut, presets et formats inchangés.

## Loi et isolation

Le prototype appelle la loi d’émission originale avec ses fonctions de volume et d’optique. En optique active, un second appel avec extinction optique nulle isole le film de carburant. La différence constitue l’émission gazeuse ; seule cette différence est stockée. Le film reste évalué directement aux positions de rayon. Les fonctions originales de volume, d’optique et de scattering restent les mêmes objets, de même que les paramètres d’absorption.

Les valeurs signées finies sont conservées. Un RGB non fini ou hors plage half-float stocke un flag de validité dans alpha, puis le rendu repasse à la loi originale lorsqu’un stencil contient un flag. Alpha n’est pas une opacité. Une optique inactive ou une grille non prête garde aussi la loi originale. Le prototype reste dans les fixtures de diagnostic ; il ne modifie pas l’option classique existante ni son fallback.

## Fixtures numériques et pilote rendu

Six fixtures sur grille 16 × 16 × 32 : film seul, durée de vie chaude, vie alternée, RGB signé, débordement HDR et valeurs non finies. Trente-deux centres par fixture sont comparés avant et après désactivation de l’optique. Le pilote ajoute 32 centres de la scène réelle, dont huit cellules sélectionnées explicitement par chaleur × durée de vie pour éviter une comparaison limitée à l’air vide. Ces lectures restent des phases déclenchées, jamais une boucle par frame.

Le lecteur indépendant recalcule les bornes depuis les valeurs reçues : **224 contrôles de centres actifs et 192 de fallback inactif**. Gaz + film correspond à la loi complète ; le gaz du film seul reste nul, le film reste présent. Le cache ne contient aucune valeur non finie ; HDR débordé et NaN déclenchent les flags et retrouvent la réponse directe. Les fixtures signées restent signées.

L’enveloppe du stockage/échantillonnage est absolue + relative : `0,002 + 0,25 % × |gaz|` pour le cache, puis `0,003 + 0,3 % × |gaz| + 0,001 % × |film|` pour la somme reconstruite. Les maxima d’erreur observés sont **0,1076965332** pour le gaz et la somme, dans leurs bornes dépendant de l’amplitude. Ce contrôle réutilise la loi GPU originale ; il n’est pas un oracle CPU indépendant ni une qualification physique.

Le pilote est **Jet MC Safe à 3 s**, modèle de durée de vie de 1 s avec sorties neutres, optique 0,9/4, caméra et champs issus de la matrice précédente. Viewport 1 280 × 900, DPR 1, canvas 879 × 779, renderScale 0,42 ; budgets **128 et 40 pas**. Une grille temporaire est construite depuis les champs figés. Chaque budget parcourt original, reconstruction linéaire, retour, avec deux frames Three fraîches par prise.

**Douze PNG, six A/A exactes, deux retours et deux références antérieures exacts** sont relus. Sept paires de hashes de champs canoniques, horloge et caméra restent identiques. La texture et la passe du pilote sont disposées exactement une fois ; les six fixtures numériques disposent aussi leurs textures et passes. Les payloads GPU bruts ne sont pas conservés ; aucune qualification de tout l’état GPU n’est déduite des hashes.

## Lecture visuelle

La planche est relue. À 128 pas, l’interpolation adoucit le corps mais efface des langues et du contraste. À 40 pas, des bandes et du grain persistent dans la partie lumineuse. L’émission seule ne suffit donc pas à corriger le look dans ce pilote. La reconstruction n’est pas retenue dans le runtime.

![Jet Safe, émission optique originale, grille linéaire et retour](../artifacts/lifetime-optical-emission-grid-2026-10-14/pilot-r2/contact-sheet.png)

## Diagnostic TSL et résultats réellement exécutés

Prévalidation `tmp_d53a48bd`, sortie 0. Le premier pilote `tmp_94e3abfc` sort 1 avec quinze erreurs TSL « vec3 attendu » ; ses images ne servent pas à qualifier le rendu. Une tentative de tracing a d’abord échoué sur un import bare non transformé par Vite (`tmp_ef42e799`). Le repro numérique réduit (`tmp_3d40835d`) retrouve douze erreurs, puis une seule fixture de film (`tmp_8f69fc54`) en retrouve deux.

Les branches `If` du wrapper renvoyaient implicitement les nœuds d’affectation. Les callbacks sans valeur de retour font passer la fixture minimale (`tmp_8ac48180`) sans erreur. Le scénario original, six fixtures et pilote, est rejoué ensuite : **`tmp_910c6105` sortie 0**, lecteur **`tmp_fc86f325` sortie 0**. Les premiers protocoles sont figés par leurs SHA-256 avant correction ; aucun échec n’est reclassé comme une preuve valable.

Les fichiers de prototype et de tracing restent des outils de debug/régression dans `scripts/fixtures/`, accessibles uniquement par les harness QA. Aucun import du runtime produit n’est ajouté. Reçus : [rapport](../artifacts/lifetime-optical-emission-grid-2026-10-14/pilot-r2/report.json), [relecture](../artifacts/lifetime-optical-emission-grid-2026-10-14/pilot-r2/review.json), opérations dans `artifacts/lifetime-optical-emission-grid-2026-10-14/operations/`.

## Portée et suite

Équilibré, Torche, six secondes, mouvement, coût, interface native, exports/SDK et Windows/NVIDIA ne sont pas exécutés pour ce prototype. La décision ferme ce pilote ; elle ne clôt pas R2b ou le mandat R0–R7. Aucun nouvel opérateur de transport de durée de vie n’est introduit.

Finalisation `tmp_99e8d24d` sortie 0 : validation projet, provenance et 1 238 fichiers de manifeste vérifiés. Archive `tmp_bb678089` sortie 0 : 102 fichiers copiés puis relus, index SHA-256 `c7ee32971da597f58836be77ccfe69d0b0dbb735d09dcef6fee974dedba282d5`. Le snapshot conserve cette portée avant l’ajout du diagnostic suivant.

L’accord spatial est depuis examiné par un [pilote de bypass du déplacement](./DIAGNOSTIC_ECHANTILLONNAGE_SPATIAL_R2_2026_10_14.md), avec champs inchangés : optique identique, températures lues différentes, langues fines perdues et grain persistant. Les preuves de diffusion du solveur restent distinctes. R3b/R6/R7 gardent les prérequis Windows/NVIDIA et numériques.
