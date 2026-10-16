# Lot 4.1 — Lance-flammes

- Enveloppe VFX au temps simulé : attaque 150 ms, relâchement 300 ms et reprise continue ; annulation immédiate sur Échap, perte de capture et changement d’outil.
- Étincelles périodiques au départ, dans le pool fixe de 512 ; lumière vacillante près de l’impact. Le jet chauffe le film au point reçu par le sol, sans dose à la buse.
- Trois vrais appuis Chrome sur sol, objet et nappe froide ; stock de Nappe actif après le geste, timeline auteur désactivée. Le guide rapporte ce front actif même si l’émetteur reste arrêté.
- Case de tremblement éteinte par défaut ; projection de jeu de 2–4 px, caméra restaurée, réduction des animations respectée. Captures explicites et bakes gardent la caméra auteur.
- Chemin historique sans drapeau conservé : seize paquets Float32 gelés exacts ; configuration v1 strictement validée, scène 9/bundle 2 et capsules v2 inchangés.
- Clavier réel : fermeture du panneau et retour du focus, saisie imbriquée/contenteditable et shadow DOM protégés ; pointeur secondaire, Échap et perte de capture PASS. Aucun blur natif reçu par Chrome ; son listener d’annulation est testé par événement explicite seulement.
- Bake réel tenu puis relâché : 15 ressources GPU et état CPU restaurés, continuation de douze pas exacte, images avant/après identiques, lumière/âges des étincelles au temps simulé ; quatre PNG, zéro lecture de champs pendant le bake, copies libérées.
- Fenêtres de 10 s : avant 59,9 fps/p95 18,6 ms/moyenne 16,678 ms ; finale 59,9/17,5/16,682 ms (+0,026 %). Fenêtre intermédiaire non conforme à 33,4 ms conservée ; machine partagée, pas de coût causal isolé.
- Références A/B/C à 3/6 s : six planches relues, impact mieux localisé sur A/B ; Torche conserve ses stries, sans recul clair. GO limité au geste 4.1 ; six A/A historiques exacts, aucune amélioration globale de la forme/couleur déduite.
- Validation complète/TypeScript/contrats CPU PASS (`tmp_592149c9`, sortie 0) après correction du refus sur un ancien état de guide sans `settings`. React Doctor : 24 fichiers, aucun problème (`tmp_da8f254f`).
- Refus QA conservés : cible masquée/timeline automatique, Échap sur case, capture différée jusqu’au prochain événement pointeur, absence de blur natif. Refus bake corrigé : lumière/particules figées sans braises ambiantes.
- Preuves : `artifacts/plan-codex-2026-10-16/4.1/`. Rollback : retirer le drapeau `flamethrowerEnvelope`, option caméra false ; Windows, physique causale, couleur/forme générales et lots suivants restent ouverts.
