# Lot 2.3 — Nouvelle scène indépendante et profil respecté — 17 octobre 2026

- « Nouvelle scène » héritait des contrôles courants, puis forçait au moins 20 pas/0,65 : petit domaine/éclat Bougie, forces Vortex ou amortissement Panache pouvaient subsister. Rouge natif reproduit après Panache, préflight projet vert conservé.
- Le constructeur prend désormais le profil sélectionné et des défauts propres, sans modifier `DEFAULT_VOLUME_CONTROLS`. Économe 16/0,28, Fluide 40/0,42, Équilibré 56/0,7 ; boîte 12×12×24, forces vides et repères de domaine masqués.
- Avant, la source était créée avant le commit React : ses paramètres venaient encore du moteur précédent. Le viewport reçoit/applique les contrôles avant de créer le disque ; dose déjà imposée par ce disque (fumée 14, chaleur 10, débit 1,35) désormais également affichée dans les contrôles.
- Caméra remise au cadrage calculé du disque, puis repère A actualisé ; B/C utilisent la fonction inchangée. Aucune nouvelle ressource, aucun champ sérialisé, shader ni lecture GPU normale.
- Trois profils après Panache/Bougie/Vortex : neuf cas, source/contrôles/caméra identiques ; vrais budgets et paramètres de source contrôlés, trois Annuler/Rétablir, trois JSON v1/bundles v2 reçus et réimports natifs PASS.
- Ancien fichier réellement exporté avant correction relu : contrôles et émetteurs exactement conservés, dont 0,65. Six anciens A/A exacts ; Bougie retenue, quatorze médias/sidecar et défauts sérialisés inchangés.
- Fluide plein viewport, 10 s/599 intervalles : 59,88 fps médians, p95 18,4→18,0 ms, moyenne 16,678965→16,680467 ms ; vrais 40 pas, pass 0,65→0,42, canvas 1279×852. Machine partagée ; aucun coût causal GPU isolé revendiqué.
- Sources `f50f1905…` avant et `85e26d07…` après ; nouvelle régression CPU rouge puis verte, parcours natifs et relecture indépendante dans `artifacts/plan-codex-2026-10-16/2.3/new-scene/` (`review.json`). Première série verte avant ajout du repère A conservée séparément.
- Projet/types/build/Doctor finaux PASS, `tmp_66b3b6b3` 97 s/code 0, aucun diagnostic Doctor ; préflight `tmp_eecc6a27` 122 s/code 0. Formats 11/1/2/API10 et version inchangés, aucun push.
- Rollback : remettre la factory héritant des contrôles et l’ancien appel sans argument du viewport ; les anciens fichiers gardent déjà leurs valeurs explicites. Refus CPU/natif et ancienne scène exportée conservés.
- Préparation de la scène A, pas GO de look : rendu neutre encore rouge. Comparaison couleur/détail sur A/B/C et bloom Fluide à terminer ; ouverture <3 s, baseline finale et Windows ouverts.
