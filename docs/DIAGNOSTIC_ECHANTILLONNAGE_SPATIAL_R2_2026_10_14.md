# Diagnostic du déplacement spatial des échantillons

14 octobre 2026, Europe/Paris. Jet MC Safe à trois secondes, optique de durée de vie active. Le déplacement par vitesse du rendu modifie les températures lues alors que la réponse optique reste identique aux positions testées. Le supprimer adoucit le corps, efface des langues fines et laisse du grain à 40 pas. **NO-GO de promotion de ce bypass dans cette portée.** Runtime ace9/6334 et défaut conservés.

## Intention et isolation

Dans `src/volume/engine/volumeRenderOps.ts`, le sampler de volume décale densité, température, âge et carburant de `0,15 × vitesse / taille du domaine` lorsque la densité dépasse le seuil de détail. Le sampler optique de durée de vie utilise la position non déplacée. Cette différence peut changer leur accord spatial ; elle ne démontre pas à elle seule la cause du grain.

Le profil Safe garde le déplacement, sans le bruit procédural réservé aux profils de fidélité. Le harness relève temporairement le seul uniforme `uEmptySpaceDensityDetail` au-dessus du maximum de densité relu dans le champ. Le sampler lit alors le dye sans déplacement. Les nœuds de matériau restent les mêmes objets ; le seuil est restauré dans un `finally`. Aucun shader produit, preset, format, opérateur de transport ou import du runtime n’est modifié.

La variante change les quatre composantes du dye et leurs effets de rendu, dont le film et la fumée. Elle n’isole donc pas la température seule. La durée de vie, ses options et son sampler restent inchangés.

## Protocole et résultats reçus

Référence froide : [pilote optique précédent](../artifacts/lifetime-optical-emission-grid-2026-10-14/pilot-r2/report.json). Chrome, adaptateur Apple Metal réel, grille 64 × 64 × 128, viewport 1 280 × 900, DPR 1, canvas 879 × 779 et renderScale 0,42. Source indexée au temps simulé fixe, arrêt à 3 s ; caméra et horloge conservées. Durée de vie de 1 s à sorties neutres, optique 0,9/4, reconstruction linéaire du champ de vie, cache d’émission classique off.

Huit cellules sont sélectionnées par température × vie, puis sondées au centre et à trois décalages de 0,37 cellule : 32 positions. Les réponses GPU sont reçues pour original, sans déplacement, puis retour. Les 32 températures changent ; écart absolu maximal **10,5859375 en unités du modèle**, sans conversion en kelvins. Les **32 réponses optiques restent exactement identiques** entre variantes et les **32 retours de samplers** sont exacts. Les trois buffers de sondes sont explicitement détruits et les trois passes disposées après leurs lectures.

Budgets 128 et 40 pas : original, sans déplacement, retour, deux frames Three fraîches par prise. **12 PNG, six A/A exactes, deux retours et deux références antérieures exacts**, sept paires de hashes de champs canoniques inchangés. Le lecteur relit fichiers, pixels, protocole, empreintes, budgets et valeurs numériques. Respectivement 231 961 et 231 930 pixels RGB changent ; delta maximal de code RGB 198 et 206. Ce sont des différences d’image, sans score de qualité.

Collecteur et lecteur séquentiels : **`tmp_aceac6a0`, sortie 0**, aucune erreur navigateur/moteur. Prévalidation : `tmp_99e8d24d`, sortie 0, avant l’ajout du protocole QA. Le rapport ne conserve pas les payloads bruts du volume ; les hashes n’attestent pas tout l’état GPU. La destruction explicite des sondes n’est pas une mesure globale de mémoire.

## Lecture visuelle et décision

La planche est relue : à 128 pas, le bypass donne un corps plus continu et une langue haute plus épaisse, mais les langues fines de l’original disparaissent. À 40 pas, le corps devient plus doux et les bandes/grain restent visibles. La suppression du déplacement n’est pas retenue comme correction du look. Les retours retrouvent exactement l’original.

![Jet Safe : déplacement original, bypass et retour](../artifacts/lifetime-spatial-sampling-2026-10-14/pilot-r1/contact-sheet.png)

Reçus : [rapport](../artifacts/lifetime-spatial-sampling-2026-10-14/pilot-r1/report.json), [relecture](../artifacts/lifetime-spatial-sampling-2026-10-14/pilot-r1/review.json), opérations dans `artifacts/lifetime-spatial-sampling-2026-10-14/operations/`.

## Portée et suite

Ce pilote ne couvre pas Torche, Équilibré, six secondes, mouvement normal, coût, interface native, exports/SDK ou Windows/NVIDIA. Aucune qualification physique ou promotion du défaut. La suite peut isoler l’alignement du sampler de vie sur le déplacement existant, en gardant le dye et ses langues fines : prototype QA distinct, mêmes champs et rollback. Un gain sur ce pilote nécessiterait ensuite la matrice, le mouvement et le coût. Les gates Windows et numériques de R3b/R6/R7 restent ouvertes ; le mandat R0–R7 reste actif.


L’[alignement du sampler de vie](./ALIGNEMENT_ECHANTILLONNAGE_VIE_R2_2026_10_14.md) est depuis reçu sur Torche/Jet Safe/Équilibré à 3/6 s, avec 96 PNG relus. Look mitigé, aucune promotion ; mouvement et coût restent ouverts. Finalisation du présent bypass : validation/provenance/manifeste `tmp_4c8513ec` sortie 0, 1 242 fichiers vérifiés ; archive `tmp_153a3cc5` sortie 0, 42 fichiers relus, index `c19a49018ec9622d77b961a9b6ba80008cad24d3be6eae5dfd90e5362665761a`.
