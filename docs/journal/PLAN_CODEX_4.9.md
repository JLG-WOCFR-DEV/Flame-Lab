# Lot 4.9 — Photo et clip en Présentation — 17 octobre 2026

- Deux boutons visibles en Présentation 3D, hors accueil guidé : Photo PNG et Clip 5 s ; mêmes composants, tokens, clavier et contraste sur décor clair. Aucun réglage de scène ajouté.
- Photo réutilise `captureHighQualityFrameBlob`, chemin HQ existant à 96 pas par défaut. Trois téléchargements 1279×852 relus ; temps, caméra et rendu tenu restaurés exactement.
- Six A/A des trois références à 3/6 s restent exacts ; planche avant/après/PNG relue. Les captures de l’interface contiennent les boutons, les fichiers téléchargés seulement le canvas.
- Clip explicite : `captureStream(30)`, WebM VP8 demandé, 5 s par défaut et durée bornée à 10 s ; aucune lecture de champs ni modification d’horloge, aucun son, aucun bake reproductible promis.
- Pistes et handlers possédés hors state React, plafond de 20 Mio, timeout de finalisation ; annulation au démontage, à `pagehide` et quand `document.hidden` devient vrai. Aucun device ou shader supplémentaire.
- Tests Node : démarrage/constructeur en erreur, données vides, erreur recorder, piste terminée, annulation, taille et délai ; pistes arrêtées une fois. TypeScript et tests Présentation PASS ; React Doctor sur HEAD : sept fichiers, aucun problème.
- Chrome natif : téléchargement automatique et arrêt manuel, Échap sans téléchargement, boutons à 390 px et WebM absent simulé PASS. Handler `pagehide` injecté PASS ; bascule native de visibilité non qualifiée, l’onglet est resté visible.
- Foyer réellement allumé : clip reçu, quatre images distinctes décodées à 0,05/0,8/2,4/4,7 s sans accélération ; aucune capture d’écran exécutée pendant ce clip retenu.
- Foyer, 10 s sans enregistrement : 59,9 fps, p95 18,4 ms, moyenne 16,9929 ms. Fenêtre de 10 s avec clip : 59,9 fps, p95 31,6 ms, moyenne 17,5921 ms ; sous-fenêtre enregistrée : 59,9 fps, p95 33 ms, moyenne 18,1348 ms (+6,72 %).
- GO fonctionnel selon le seuil relatif du plan (<10 %), pas selon le p95 absolu de 20 ms ; machine partagée, coût causal non isolé. Zéro appel de lecture volumique pendant les fenêtres retenues ; baseline générale ouverte.
- Projet complet final PASS (`tmp_d9e0240a`, sortie 0), après contraste CSS. Les preuves et refus sont dans `artifacts/plan-codex-2026-10-16/4.9/` ; aucune publication ni changement de version.
- Refus conservés : identifiant de scène du harnais, premier clip tronqué à 0,241 s avec capture simultanée, première lecture vidéo insuffisante corrigée par exigence de temps décodés, préparation multi-page/visibilité du harnais.
- Rollback : retirer le montage de `PresentationCaptureControls` retrouve la présentation historique ; le helper ne s’exécute que sur clic. Formats 9/1/2 et API10 inchangés ; autres navigateurs, visibilité native et Windows non qualifiés.
