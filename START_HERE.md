# Démarrer avec Flame Lab

Version **0.7.0-alpha.1** : Flame Core v2, effets **visuels**.

1. Lire [README](README.md) pour installer avec `npm ci` et lancer un serveur Portly dédié.
2. Ouvrir `/` pour le studio, `/core.html?preset=bois&tier=M` pour le banc. `next.html` conserve les anciens liens de partage du studio.
3. Lire [l’architecture](docs/refonte/BILAN_ET_REFONTE_2026_10_17.md), [les lots](docs/refonte/CODEX_BRIEFS.md), puis [AGENTS](AGENTS.md) avant modification.
4. Exécuter `npm run validate:project` ; ajouter les parcours navigateur ou Electron natif nécessaires. Les tests CPU ne qualifient pas le GPU.
5. Consigner les résultats réels et limites dans le journal du lot, régénérer et contrôler le manifeste.

Le legacy est archivé au tag [legacy-final](https://github.com/JLG-WOCFR-DEV/Flame-Lab/tree/legacy-final).
Il n’existe plus d’entrée `legacy.html` dans cette version du dépôt.
[L’index des journaux](docs/README.md#journaux-des-lots) conserve l’historique utile.
