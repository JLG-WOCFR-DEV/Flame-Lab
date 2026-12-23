# Démarrer avec Flame Lab

Version **0.7.0-alpha.1** : Flame Core v2, effets **visuels**.

1. Lire [README](README.md) pour installer Node, Rust stable et la cible wasm, puis `npm ci`, `npm run rust:wasm:build`, et lancer un serveur Portly dédié.
2. Ouvrir `/` pour le studio (bûches dans la clairière ; `/?preset=bois` pour le feu historique), `/core.html?preset=bois&tier=M` pour le banc. `next.html` conserve les anciens liens de partage du studio.
3. Lire [le bilan du 25 novembre](docs/refonte/BILAN_EMBERGEN_2026_11_25.md) pour l'état courant (lots C75 à C81 intégrés le 26 novembre ; C81 livré éteint, suites C81b et C82 décrites dans les lots), [celui du 28 octobre](docs/refonte/BILAN_POUR_CLAUDE_2026_10_28.md) pour le portage Rust/wasm, gelé depuis le 25 novembre, [l’architecture](docs/refonte/BILAN_ET_REFONTE_2026_10_17.md), [les lots](docs/refonte/CODEX_BRIEFS.md), puis [AGENTS](AGENTS.md) avant modification.
4. Exécuter `npm run validate:project` ; ajouter les parcours navigateur ou Electron natif nécessaires. Les tests CPU ne qualifient pas le GPU.
5. Consigner les résultats réels et limites dans le journal du lot, régénérer et contrôler le manifeste.

Le [prototype C74](docs/refonte/journal/C74.md) s'ouvre sur `/palette.html` en
développement et sur le Site ChatGPT : brasero 3D et palette qui dévie la flamme, manipulable à la souris.

Le legacy est archivé au tag [legacy-final](https://github.com/JLG-WOCFR-DEV/Flame-Lab/tree/legacy-final).
Il n’existe plus d’entrée `legacy.html` dans cette version du dépôt.
[L’index des journaux](docs/README.md#journaux-des-lots) conserve l’historique utile.
