# Flame Lab

Flame Lab est une app WebGPU pour créer et manipuler des flammes et de la fumée
avec des recettes et des outils interactifs. Tous les effets sont **visuels**.
La priorité produit est la refonte **Flame Core v2**, typée en TypeScript strict.

## Installer

Prérequis : Node.js ≥ 24 (`.nvmrc` : 24.22.1), npm, Portly, un navigateur
avec WebGPU sur localhost et Rust via rustup. Les scripts appellent
`cargo +stable` : il faut la chaîne `stable` (édition 2024 et `as_chunks`, donc Rust ≥ 1.88 ;
1.100.1 au 15 décembre 2026), Clippy, rustfmt et la cible `wasm32-unknown-unknown`.
`validate:project` lance `rust:check` ; `npm run build` et `desktop:build`
construisent d'abord le paquet wasm. Depuis la racine de cette copie :

```bash
rustup toolchain install stable --component clippy rustfmt
rustup +stable target add wasm32-unknown-unknown
npm ci
npm run rust:wasm:build
```

`rust:wasm:build` épingle `wasm-bindgen-cli` 0.2.130. Il réutilise le binaire
`artifacts/refonte/C38/target/tools/bin/wasm-bindgen` s'il existe à cette version, sinon il
l'installe sous la cible wasm du checkout ; la version est contrôlée. Le plugin
Vite exige ce paquet pour résoudre le moteur wasm : toujours au build, et en
développement seulement pour `?engine=wasm`.

Les sorties de compilation appartiennent au checkout, sous `target/flame/`
(ignoré par git). `artifacts/` peut être un lien partagé entre worktrees ;
`target/` ne l'est pas. Chaque chemin reste surchargeable :

| Sortie | Défaut | Variable |
| --- | --- | --- |
| Cargo natif (`rust:check`, bancs, campagnes C41/C43) | `target/flame/native` | `FLAME_RUST_TARGET` |
| Cargo des campagnes de scène C42 | `target/flame/scene` | `FLAME_SCENE_TARGET` |
| Cargo wasm | `target/flame/wasm` | `FLAME_WASM_TARGET` |
| Paquet wasm lu par Vite | `target/flame/wasm-pkg` | `FLAME_WASM_PKG` |

Dans un checkout neuf, le premier `validate:project` et le premier build wasm
recompilent tout (environ deux minutes pour le wasm sur le Mac M4). Les
workflows `.github/` ne préparent ni la cible wasm ni une version de Rust
épinglée, et GitHub Actions n'est pas utilisé ([C35](docs/refonte/CODEX_BRIEFS.md#lot-c35--ci-github-actions-sur-les-contrôles-cpu-annulé)
annulé) : aucune reproductibilité CI n'est revendiquée.

## Lancer avec Portly

```bash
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
- Dans le studio TSL, **Palette** ajoute ou range la lame. Saisissez le métal pour pousser le feu. Deux curseurs règlent la profondeur et l’inclinaison. [Commandes et compatibilité](docs/refonte/journal/C84.md).
- [Banc du cœur](http://localhost:5207/core.html?preset=bois&tier=M) : `core.html`, console `window.__FLAME_CORE__` ; diagnostic ponctuel avec `trace=1`.
- `next.html` redirige vers `/` en conservant query et hash, dont les partages C6.
- [Prototype brasero et palette 3D](http://localhost:5207/palette.html) : prototype C74 aussi disponible sur le Site. Saisir le métal à la souris, glisser dans le vide pour tourner la caméra ; profondeur et inclinaison dans le panneau. La case « Agir sur le feu » permet la comparaison. Voir [les mesures et limites](docs/refonte/journal/C74.md).

Dans le prototype, « Qualité du rendu » propose Fluide, Équilibré (réglage initial)
et Détaillé. Le changement conserve le feu en cours et la position de la palette ;
le compteur d'images/s aide à choisir selon la machine.

Adapter le port des liens au serveur choisi. Les pipelines peuvent demander
plusieurs secondes de préparation ; mesurer la cadence dans un onglet visible.

## Flame Core v2

[`src/core/`](src/core/) porte la simulation et le rendu visuels, les six recettes,
les outils, les obstacles statiques et la persistance. [`src/app/`](src/app/)
porte le studio React, [`src/core-app/`](src/core-app/) le banc et
[`src/shared/`](src/shared/) les modules partagés (audio, couleur, identité, version).
Version active : **0.7.0-alpha.1**, après accord utilisateur ([C26](docs/refonte/journal/C26.md)).

Le lot [C34](docs/refonte/journal/C34.md) retire les moteurs, scripts et documents
legacy. Leur état intégral reste consultable au tag
[legacy-final](https://github.com/JLG-WOCFR-DEV/Flame-Lab/tree/legacy-final).
`npm run build` et `npm run desktop:build` construisent `index`, `core`, `next`
et `flamme2d`, relatifs à la racine Vite. Pour le Site ChatGPT,
`npm run build -- --mode sites` ajoute le prototype `palette.html`.
Electron ouvre le studio dans une fenêtre.

Dans le navigateur, **Partager** copie une URL HTTP avec le document dans
`#flame-core-v1=…`. Dans l’app Electron empaquetée, il copie un lien profond
`flame-lab://app/index.html#flame-core-v1=…`, à ouvrir avec Flame Lab.
Le préfixe désigne le transport. Le document écrit est en version 2 et les
documents v1 dans les liens ou les sauvegardes se convertissent à la lecture.
Les queries strictes `scene`, `preset`, `tier`, `foyer` et celles de l’ambiance
([C204](docs/refonte/journal/C204.md)) sont admises ; en développement,
un lien profond reçu est traduit vers l’origine locale autorisée en conservant
query et fragment. [C24](docs/refonte/journal/C24.md) vérifie les liens et menus
dans Electron natif en développement ; [C31](docs/refonte/journal/C31.md) couvre
LaunchServices macOS et le paquet local à signature ad hoc. La signature
Developer ID, la notarisation et la distribution restent non qualifiées.

## Performances mesurées

Mesures locales sur Mac Apple M4 **partagé**, Google Chrome visible, tier M,
1280×900, DPR 1, gouverneur normal. Les journaux donnent les versions,
réglages et caches exacts ; « froid » signifie profil et processus neufs,
sans purge des caches OS/pilote. Aucune comparaison causale entre campagnes.

- [C21 — studio adaptatif](docs/refonte/journal/C21.md) : six recettes, build et dev, froid/chaud, **48/48 fenêtres** à **59,88 fps** médians, p95 **17,4–18,7 ms**, après 5 s de chauffe et sur 15 s de mesure. Les scénarios Lance-flammes puis Explosion sur Bois passent aussi.
- [C22 — détection de flamme simulée](docs/refonte/journal/C22.md), avant C25 : **72/72 passages sous 2 s**, **278,2–1 066,6 ms** après le premier rAF, six recettes × studio/banc × froid/chaud. La règle détecte 20 % d’un masque chaud de référence sur trois images successives ; elle peut être postérieure au tout premier pixel lumineux. L’aperçu illustratif de [C15](docs/refonte/journal/C15.md) est masqué dans cette mesure.
- [C25 — remesure après retouche de Bois/Torche](docs/refonte/journal/C25.md) : **8/8 fenêtres** de fluidité, **59,88 fps**, p95 **17,4–17,7 ms**. Torche reste sous 2 s (**325–655 ms**) ; Bois dépasse alors la règle C22 (**2 304–3 450 ms**).
- [C27 — prise du feu de Bois](docs/refonte/journal/C27.md) : **12/12 passages sous 2 s**, **1 535–1 792 ms** après le premier rAF ; **4/4 fenêtres** studio à **59,88 fps**, p95 **18,3–18,7 ms**. Le rendu à 8–12 s n’a pas été rejugé par l’utilisateur depuis cette retouche ; l’accord qualitatif reste celui de C23/C25.

Navigateurs mesurés sur ce même Mac :

| Navigateur | Portée qualifiée et limites | Source |
| --- | --- | --- |
| Google Chrome 155.0.8059.82 | Six recettes en M : fluidité et délai selon la règle C22 ; remesures après retouches ci-dessus. | [C21](docs/refonte/journal/C21.md), [C22](docs/refonte/journal/C22.md), [C25](docs/refonte/journal/C25.md), [C27](docs/refonte/journal/C27.md) |
| Microsoft Edge 153.0.4234.32 | Bois/Torche/Bougie M : démarrage, rendu, fluidité ; **59,88 fps**, p95 **17,6–17,7 ms**. Bois sous 2 s à processus neuf, mais un autre passage dépasse 2 s : délai non garanti. | [C28](docs/refonte/journal/C28.md) |
| WebKit Playwright 26.5 (rév. 2336) | Mêmes trois recettes : démarrage, rendu, fluidité ; **58,82 fps**, p95 **18–19 ms**. Bois : **2 316,5 ms** après le premier rAF, par captures espacées. Ce moteur ne qualifie pas Safari réel. | [C28](docs/refonte/journal/C28.md) |
| Firefox Playwright 153.0 et installé 156.0.1 | **Non qualifiés** : connexion du pilote absente ; WebGPU et produit non mesurés. | [C28](docs/refonte/journal/C28.md) |
| Safari réel 27.0.1 | **Non qualifié** : session refusée, automatisation à distance à autoriser par l’utilisateur. | [C28](docs/refonte/journal/C28.md) |

[C28](docs/refonte/journal/C28.md) vérifie aussi le message clair sans WebGPU,
sur une origine non sécurisée dans Edge, sans exception de page. Les autres
matériels et appareils mobiles réels restent à qualifier ; [C20](docs/refonte/journal/C20.md)
couvre l’émulation tactile sur le GPU du Mac.
Le [bilan §7](docs/refonte/BILAN_ET_REFONTE_2026_10_17.md#7-qualification-du-19-octobre-vague-6-et-c25)
reprend les critères, leurs sources et les qualifications restantes.

## Vérifier et contribuer

```bash
npm run typecheck
npm run build
npm run core:check
npm run app:check
npm run desktop:check
npm run validate:project
npm run docs:check
npm run integrity:write
npm run integrity:check
```

`validate:project` couvre le périmètre v2 : typage, cœur, Rust (export, fmt,
tests, Clippy natif et wasm), studio, audio, Electron simulé, fermeture des
imports, politique npm, documentation, notices et tests d’intégrité. Les tests
Rust qui demandent un GPU en sont exclus (`rust:gpu`, `rust:engine:gpu`). `test:core` et `check` restent des alias.
La [liste calculée C34](docs/refonte/journal/C34-closure.json) inclut imports
statiques, dynamiques et types, Worker, CSS, scripts indirects et assets glTF.
`node scripts/check-v2-scope.mjs --write` la régénère ; `scope:check` la vérifie.

Sur un serveur Portly dédié, lancer séparément `app:browser`, `app:studio`,
`app:a11y` et `perf:studio:check`. Les campagnes existantes gardent leurs variables :
`APP_URL` pour browser/studio/a11y et `APP_ARTIFACT_DIR` pour leurs preuves. `perf:studio:check`
est un test CPU du protocole de mesure, pas une mesure FPS.
`desktop:native` exerce Electron réel ; `desktop:packaged` exerce le paquet
macOS et LaunchServices préparés selon [C31](docs/refonte/journal/C31.md).

Voir [START_HERE](START_HERE.md), [l’index documentaire](docs/README.md),
[les invariants](AGENTS.md) et [les notices](THIRD_PARTY_NOTICES.md).
Les journaux conservent leurs qualifications datées ; les preuves locales
`artifacts/` et `output/` sont ignorées par git et peuvent manquer sur un clone.
