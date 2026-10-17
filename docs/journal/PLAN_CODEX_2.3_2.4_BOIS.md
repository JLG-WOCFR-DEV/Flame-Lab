# Lots 2.3/2.4 — Palette Bois retenue — 17 octobre 2026

- Le rendu reste un effet visuel. La couleur utilise `T/(T+2) × pic` : le pic du contrôle n’est pas une température physique. La borne existante de 4 500 est conservée.
- Palette retenue : pic 4 500, gamma 2,4, suie 0,5, éclat 4, étalement 4,2, teinte 0, saturation 1 ; AgX, contraste 1, exposition 1,05, bloom 0,05/seuil 0,6 au quart.
- GO couleur à l’œil sur A et B : cœur plus clair, enveloppe moins rouge ; B conserve davantage de bois visible que la candidate gamma 1,6. C garde tous ses réglages et son look retenu. Grain, silhouette et cadrage ne sont pas qualifiés par ce GO.
- Comparaisons à champs/temps/caméra figés, Fluide 1280×900/DPR1, 3/6 s, source `6c7304a3…` : `2.4/recalibrage-gamma-bois-r6/` et `2.4/recalibrage-gamma-ac-r7/`, planches 2×3 et six retours A/A exacts.
- B, deux fenêtres de 10 s, canvas 1279×852, 40 pas/échelle réelle 0,42 : 59,88 fps médians dans les deux cas ; p95 18,4→18,3 ms, moyenne 16,68147→16,68047 ms. Temps simulé continu, machine partagée, coût causal non isolé.
- A, même protocole : 59,88→59,88 fps ; p95 18,3→18,4 ms, moyenne 16,68130→16,67763 ms. C est témoin inchangé ; AgX réel=6, conversion automatique désactivée, bloom actif au quart sur A/B vérifiés dans les photos.
- Produit `fee010b7…` : look Simple/Expert « Feu de bois » et nouvelles scènes Bois ; intensité de source et qualité conservées. Parcours natifs Simple, scène, JSON v1/bundle v2, export/réimport PASS ; aucun champ simulé ou shader changé.
- Bois Économe : bloom et historique réellement absents. Six anciens rendus restaurés A/A exacts, quatorze WebP publics et sidecar inchangés. Défauts sérialisés et document 11/configuration 1/bundle 2/API10 inchangés.
- Essais conservés : `2.3/recalibrage-modere-r1` trop lumineux sur B ; `recalibrage-chromaticite-r2` demandait 5 000 mais recevait 4 500. R3 interrompu pour clé `contrast` inconnue ; R4 refuse 5 000≠4 500 ; R5 gamma 1,6 trop clair. Pilote corrigé : clés connues et valeurs réellement photographiées strictement vérifiées.
- Pilote Foyer `3.3/foyer-wood-optics-r1` : ancienne palette Bois isolée, aspect amélioré, 59,88 fps/p95 18,4→18,2 ms ; aucune adoption sur cette carte dans ce commit. Son nouveau calibrage et ses médias suivent au lot 3.3.
- Types, contrats CPU des scènes/recettes et parcours Chrome PASS ; validation projet, build et React Doctor finaux consignés dans le log Portly. Relecteur indépendant : `scripts/review-wood-colour-calibration.mjs`, reçu `2.4/wood-colour-review.json`.
- Rollback : retirer l’application de `WOOD_COLOR_LOOK` à Bois et rétablir le preset précédent. Aucun nouveau readback normal, device ni format ; la scène par défaut et les scènes enregistrées ne sont pas réécrites.
- Le défaut global de bloom Fluide, les autres recettes/looks, le détail 2.2, la bibliothèque 3.3 et Windows restent ouverts. Pas de promotion globale de 2.3/2.4 ni de version.
