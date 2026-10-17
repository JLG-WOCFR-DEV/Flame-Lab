# Lot 3.1 — Hauteur du Foyer, portée partielle — 17 octobre 2026

- Nouvelle carte Foyer : domaine 8×6×10 au lieu de 8×8×10 ; référence de calcul 2,4 et transformation logique conservées. Le contrôle CPU initial ne vérifiait pas la taille réellement chargée ; correction ci-dessous.
- Deux replays froids à 3/6 s : pointe chaude T≥0,1 moyenne 41,40625 % avant, 54,6875 % après (36,71875/72,65625 %). Les deux couches du plafond restent froides et sans densité ; la cible porte sur la moyenne des deux états.
- Lecteur indépendant des deux payloads half : 4 194 304 valeurs finies et hashes exacts. Vues Température et beauté conservées ; mesure VFX sans interprétation physique.
- Source de preuve `19465764…`, avant adoption de la nouvelle palette optique 3.3 ; celle-ci n’écrit aucun champ simulé. Rapport froid : `artifacts/plan-codex-2026-10-16/3.1/height-final-calibration/foyer-only-final/`.
- Plein canvas 1279×852, Fluide fixe 40 pas/échelle réelle 0,42, deux fenêtres de 10 s pendant le calibrage optique : 59,88 fps médians, p95 18,3→18,4 ms, moyenne 16,67863→16,67947 ms. Machine partagée, coût de hauteur non isolé.
- Essai de redimensionnement à chaud refusé : il réinitialise le film Nappe et ne représente pas une nouvelle recette froide. Replays froids Bois/Nappe hors cible : prototypes retirés, scènes guidées inchangées ; borne minimale de domaine conservée.
- Profils bas Braise/Fumée froide et réserve finie de Nappe restent les exceptions approuvées par l’utilisateur. Aucun assouplissement des autres cibles ni de la marge au plafond.
- Six anciens rendus A/A exacts sur le produit livré, JSON v1/bundle v2 réimportés. Aucun schéma, solveur ni contrôle sérialisé ajouté ; métadonnée privée de construction seulement.
- Rollback : domaine Foyer à 8 et retrait de `referenceSize` ; les scènes enregistrées gardent leur domaine/source. Contrats CPU, types, projet et build consignés avec la livraison 3.3.
- Le lot général 3.1 reste ouvert : hauteur des autres scènes et planche d’ensemble à terminer. Cette mesure ne qualifie ni le mouvement continu ni Windows.

- Correction du 17 octobre : le chargeur normalise aussi selon le domaine. Les bûches mesurées dans les reçus passent de 4,8 à 3,6 unités de large (−25 %), malgré la même transformation logique. Le look livré garde cette échelle ; seule l’affirmation de dimensions identiques est retirée. Nouveau test par le vrai chargeur : `scripts/test-recipe-world-size.mjs`.
