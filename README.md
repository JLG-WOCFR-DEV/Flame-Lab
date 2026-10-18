# Flame Lab

Flame Lab est une app WebGPU pour créer et manipuler des flammes et de la fumée
avec des recettes et des outils interactifs. Tous les effets sont **visuels**.
La priorité produit est la refonte **Flame Core v2**, typée en TypeScript strict.

## Lancer avec Portly

Prérequis : Node.js ≥ 22.12, npm, Portly et un navigateur avec WebGPU sur localhost.
Depuis la racine de cette copie :

```bash
npm ci
portly status --json
```

Réutiliser un serveur sain rattaché à ce même worktree. Pour une première
configuration, choisir un nom de projet distinct et un port libre ≥ 5200
(5207 ci-dessous, à contrôler avant l'ajout) :

```bash
portly port 5207 --json
portly add-project --name "Flame Lab Core" --path "$PWD" --json
portly add-server --project "Flame Lab Core" --name core --command 'npm run dev:core -- --host 127.0.0.1 --port "$PORT" --strictPort' --port 5207 --start --json
portly status --json
```

Portly fournit `PORT`. Pour un serveur déjà enregistré, utiliser
`portly start "Flame Lab Core/core" --json`. Le serveur **Flame Lab Volume**
sur 5199 appartient à la copie principale ; chaque worktree a son propre serveur.

- [Banc du cœur](http://localhost:5207/core.html?preset=bois&tier=M) : `core.html`, console `window.__FLAME_CORE__`.
- [Studio par défaut](http://localhost:5207/) : `index.html`, shell React sur Flame Core v2.
- [Labo legacy](http://localhost:5207/legacy.html) : Volume3D et Planar2D gelés.
- `next.html` redirige vers `/` en conservant query et hash, dont les partages C6.

Adapter le port des liens au serveur choisi. Les pipelines peuvent demander
plusieurs secondes de préparation ; mesurer la cadence dans un onglet visible.

## Nouveau cœur et legacy

[`src/core/`](src/core/) regroupe la façade `FlameCore`, le solveur TSL avec
multigrille, le rendu volumique, six recettes, les outils et les helpers de
persistance et d'obstacles. [`src/core-app/`](src/core-app/) porte le banc ;
[`src/app/`](src/app/) porte le studio React.

Le legacy (`src/volume`, `src/simulation`, `src/components`…) reste gelé et
conserve Volume3D, Planar2D et les études de liquides sous `legacy.html`.
Le studio est désormais le défaut, après accord utilisateur et fusion de C13.
Version active : `0.6.6-alpha.3` ; proposition **non appliquée** : `0.7.0-alpha.1`.
La gate legacy reste `0.6.6-browser-scripted-rigid-motion-campaign-validation` ;
elle ne bloque plus le produit Flame Core v2.

`npm run build` et `npm run desktop:build` construisent le studio, le legacy,
le banc et l’alias de partage. Electron ouvre le studio ; le menu Fichier permet
d’ouvrir le labo legacy puis de revenir au studio dans la même fenêtre.
Les lanceurs de campagne Electron sélectionnent `--entry=legacy.html`.

## Valider

```bash
npm run test:core
npm run typecheck
npm run docs:check
npm run check
```

`test:core` est l'alias de `core:check` ; `check` appelle `validate:project`,
qui conserve les contrôles du cœur et du legacy. Les tests CPU ne certifient
ni les shaders exécutés ni le rendu GPU. `docs:check` vérifie aussi des liens
vers les preuves locales dans `artifacts/` et `output/` ; signaler toute absence.

La documentation se parcourt depuis l'[index unique](docs/README.md).
Les paragraphes d'études et anciens résultats du README sont conservés dans
l'[archive d'octobre 2026](docs/history/README_ETUDES_2026_10.md).
