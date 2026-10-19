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
portly add-server --project "Flame Lab Core" --name core \
  --command "node --input-type=module -e 'const { createServer } = await import(\"vite\"); await (await createServer({ cacheDir: \"node_modules/.vite-\" + process.cwd().split(\"/\").at(-1), server: { host: \"127.0.0.1\", port: Number(process.env.PORT), strictPort: true } })).listen();'" \
  --port 5207 --start --json
portly status --json
```

Portly fournit `PORT`. Pour un serveur déjà enregistré, utiliser
`portly start "Flame Lab Core/core" --json`. Le serveur **Flame Lab Volume**
sur 5199 appartient à la copie principale ; chaque worktree a son propre serveur.
La commande utilise l’API Vite et un cache par nom de worktree (`.vite-C19`,
par exemple), car `node_modules` est partagé. Arrêter son serveur avec
`portly stop "Flame Lab Core/core" --json` en fin de lot.

- [Studio par défaut](http://localhost:5207/) : `index.html`, shell React sur Flame Core v2.
- [Banc du cœur](http://localhost:5207/core.html?preset=bois&tier=M) : `core.html`, console `window.__FLAME_CORE__` ; diagnostic ponctuel avec `trace=1`.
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
Version active : `0.7.0-alpha.1` depuis le 19 octobre 2026, après accord utilisateur
([C26](docs/refonte/journal/C26.md)).
Les lots C1–C18 et R1–R8 sont intégrés. La [PR #1](https://github.com/JLG-WOCFR-DEV/Flame-Lab/pull/1)
est **fusionnée depuis le 18 octobre 2026**, état vérifié le 19 octobre ;
la mention « ouverte » du brief C19 est dépassée.
La gate legacy reste `0.6.6-browser-scripted-rigid-motion-campaign-validation` ;
elle ne bloque plus le produit Flame Core v2.

`npm run build` et `npm run desktop:build` construisent le studio, le legacy,
le banc et l’alias de partage. Electron ouvre le studio ; le menu Fichier permet
d’ouvrir le labo legacy puis de revenir au studio dans la même fenêtre.
Les lanceurs de campagne Electron sélectionnent `--entry=legacy.html`.

Dans le navigateur, **Partager** copie une URL HTTP avec le document dans
`#flame-core-v1=…`. Dans l’app Electron empaquetée, il copie un lien profond
`flame-lab://app/index.html#flame-core-v1=…`, à ouvrir avec Flame Lab.
Les queries strictes `scene`, `preset` et `tier` sont admises ; en développement,
un lien profond reçu est traduit vers l’origine locale autorisée en conservant
query et fragment. Voir les [correctifs R4–R8 et leurs limites de vérification](docs/refonte/journal/LOTS_SANS_JOURNAL_2026_10_19.md#r4).

## Performances mesurées

Mesures locales sur Mac Apple M4 **partagé**, Chromium visible, 1280×900, DPR 1 ;
les journaux donnent les réglages et caches exacts. « Froid » ne purge pas le pilote.

- [C15 — démarrage](docs/refonte/journal/C15.md) : aperçu animé en **139–793 ms à froid** sur les six recettes, banc et studio en M. La flamme simulée n’est pas garantie sous 2 s ; [C1](docs/refonte/journal/C1.md) documente cette limite.
- [C12 — baseline](docs/refonte/journal/C12.md) : seuils M non atteints dans toute la matrice. [C16](docs/refonte/journal/C16.md) ne démontre pas de gain causal du p95 ; [C17](docs/refonte/journal/C17.md) mesure Bois à **59,88 fps**, p95 **18,60 / 18,70 ms** après le défaut d’échelle 0,5.
- [C14 — stabilité temporelle](docs/refonte/journal/C14.md) réduit le grain sur champs figés. [C18 — saut du vide](docs/refonte/journal/C18.md) mesure un p95 de **17,7 ms** sur Bois/Torche/Lance, qualité **figée** en M ; cela ne requalifie pas le studio adaptatif complet.

L’[état au 19 octobre](docs/refonte/BILAN_ET_REFONTE_2026_10_17.md#6-état-au-19-octobre)
reprend chaque critère de sortie avec ses sources et ce qui reste non mesuré.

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
