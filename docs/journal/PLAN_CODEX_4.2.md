# Lot 4.2 — Allumette — 17 octobre 2026

- Petite flamme issue du bake réel Bougie, atlas original 16 images à échelle 0,4 ; tige/tête originales, lumière vacillante et animation au temps simulé. Un volume, un device et huit émetteurs conservés.
- Pointeur sur plan horizontal, hauteur à la molette ou au clavier, rayon visuel réglable ; Alt/clic droit pour la caméra, approche/retrait de la sélection accessibles au clavier. Palette vérifiée à 390 px.
- Dose CPU bornée à huit cibles, décroissance lente et seuil bois/tissu ; distance aux bornes du modèle, sans lecture du gaz. Le chemin d’allumage existant garde sa montée d’enveloppe.
- Chrome réel : bois bref 100 ms éteint, bois/tissu prolongés allumés, témoin non combustible éteint ; aucun paquet d’allumage instantané ni readback de volume pendant ces contacts. Tissu testé sur la géométrie des bûches ; apparence dédiée ouverte.
- Pause, molette sans mouvement de caméra, Alt, pan secondaire, retrait et reset PASS ; blur testé par événement injecté seulement, perte de focus native non qualifiée.
- Bake réel : 14 ressources GPU/état CPU restaurés, dose et pointeur exacts, image avant/après identique, reprise douze pas avec allumage identique ; trois PNG exportés. Le curseur reste une interaction de session, sans sauvegarde portable du geste.
- Fenêtres consécutives de 10 s : avant 59,9 fps/p95 17,6 ms/moyenne 16,6798 ms ; actif 59,9/17,7/16,6811 ms (+0,008 %). Scène en évolution et machine partagée, pas de coût causal isolé.
- Contrats CPU : contacts, décroissance, seuils, limites, checkpoint et intégrité de l’atlas PASS ; branche de validation ajoutée à `interaction-strokes:behavior`. Projet complet avant/après PASS (`tmp_c5478a07`/`tmp_01b4f136`, sorties 0), TypeScript PASS ; React Doctor : aucun problème sur 20 fichiers.
- Refus conservés : premier atlas avec cire (patch de recette prioritaire), attente ancienne de cinq outils, labels imbriqués ; atlas final sans cire et six outils vérifiés. Aucun pixel de vidéo de référence réutilisé.
- Preuves : `artifacts/plan-codex-2026-10-16/4.2/`, notamment `native-final`, `bake`, `atlas`, `legacy` et deux planches relues dans `boards`. Six anciens A/A exacts. Rollback : outil Sélection ; aucune modification de format scène 9/configuration 1/bundle 2/API10.
- Libellé : « Allumage visuel par proximité — pas un transfert de chaleur simulé ». Consommation générale 4.3, couplage causal, exports de gestes et Windows restent ouverts.
