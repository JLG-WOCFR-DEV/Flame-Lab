# Briefs Codex — refonte Flame Core v2

17 octobre 2026. L'orchestrateur est Claude. Chaque lot ci-dessous est autonome et lisible sans l'historique de conversation. Ils sont lancés par `scripts/refonte/codex-lot.sh <lot>`, chacun dans son propre worktree et sur sa branche `refonte/<lot>`, issue de `refonte/flame-core-v2`.

## Règles communes à tous les lots

1. **Lire d'abord** :
   - [le bilan et l'architecture cible](./BILAN_ET_REFONTE_2026_10_17.md) ;
   - `src/core/` en entier (environ 2 000 lignes) ;
   - les invariants d'`AGENTS.md`.

   La priorité produit est cette refonte. Le legacy (`src/volume`, `src/simulation`, `src/components`…) est **gelé** : on n'y touche pas, sauf mention explicite dans le lot.
2. **Périmètre de fichiers** : ne modifier que les fichiers listés dans « Fichiers » du lot. Si un autre fichier doit changer, s'arrêter et l'écrire dans le rapport final, sans le modifier.
3. **Cœur** (`src/core/sim/FlameSolver.ts`, `src/core/sim/combustion.ts`, `src/core/sim/multigrid.ts`, `src/core/render/FlameVolumeRenderer.ts`, `src/core/render/flameShading.ts`) : ne pas modifier, sauf dans un lot qui le permet explicitement. Tout changement de kernel doit être reporté dans son miroir CPU et dans `scripts/test-core-sim.mjs`.
4. **Invariants GPU** :
   - aucun readback GPU → CPU dans la boucle de frame ;
   - aucune ressource GPU dans un state React ;
   - un seul renderer/device par page ;
   - `dispose()` idempotent ;
   - quatre storage textures au plus par passe compute (limite core WebGPU).
5. **Validation obligatoire** avant de rendre la main :
   - `npm run core:check` ;
   - `npm run typecheck` ;
   - `npm run validate:project`.

   Noter les commandes réellement exécutées et leur résultat. Ne jamais inventer de résultat, de mesure ou de capture.
6. **Serveurs** : uniquement via Portly (`portly status --json`). Dans un worktree, enregistrer un serveur dédié sur un port libre (5200 et au-delà) et ne pas toucher au serveur `Flame Lab Volume` (port 5199) de la copie principale.
   - `node_modules` est un lien partagé entre worktrees : lancer Vite avec un cache dédié (`--cacheDir node_modules/.vite-<lot>`), sinon les serveurs corrompent mutuellement `node_modules/.vite` (504 « Outdated Optimize Dep »).
   - **Arrêter** son serveur Portly (`portly stop …`) avant de rendre la main.
7. **Artefacts** : `artifacts/` et `output/` (ignorés par git) sont des liens vers ceux de la copie principale ; `docs:check` en dépend. Si `validate:project` échoue uniquement sur un artefact absent, le noter dans le rapport et continuer.
8. **Navigateur** : le banc est `http://localhost:<port>/core.html?preset=<id>&tier=<S|M|L|XL>`.
   - La console expose `window.__FLAME_CORE__`.
   - Les premiers rendus peuvent rester vides 3 à 6 s, le temps de la compilation des pipelines.
   - Un onglet masqué bride `requestAnimationFrame` : mesurer les FPS dans un onglet visible.
9. **Commits** : locaux, sur la branche du lot, en français à l'impératif, avec une intention par commit. Ne jamais pousser. Pas de GitHub Action.
10. **Libellés** : tout effet est « visuel ». Ne jamais écrire « extinction physique » ni « combustion » au sens chimique.
11. **Rapport final** (dernier message, 25 lignes au plus) :
    - ce qui a changé ;
    - les commandes lancées, avec leur résultat ;
    - ce qui n'a pas été vérifié ;
    - les fichiers hors périmètre qu'il aurait fallu toucher.

---

## Lot C1 — Démarrage instantané et qualité adaptative

**But.** Flamme visible moins de 2 s après le premier frame et 60 fps tenus automatiquement.

**Constat.**
- Les pipelines sont compilés de façon asynchrone au premier `render()` : 3 à 6 s d'écran vide (observé le 17/10 sur le banc).
- Coût mesuré en grille M (64×128×64) sur ce Mac :
  - un pas de simulation ≈ 3,9 ms, dont V-cycle ≈ 3,1 ms (≈ 40 dispatches, coût dominé par le dispatch) ;
  - rendu ≈ 0,5 ms (`onSubmittedWorkDone`, mesure manuelle).

**Fichiers.** `src/core/FlameCore.ts`, `src/core/quality.ts` (nouveau), `src/core-app/main.ts`, `core.html`, `scripts/test-core-quality.mjs` (nouveau), `package.json` (ajouter le test à `core:check` uniquement).

**À faire.**
1. Ajouter `FlameCore.warmup(): Promise<void>` :
   - compiler les pipelines de rendu avec `renderer.compileAsync` (scène et `volumeScene`), plus une première passe du `RenderPipeline` ;
   - exécuter une fois chaque passe compute du solveur, via `computeAsync` ;
   - mesurer chaque phase avec `performance.mark`/`measure` ;
   - `create()` attend `warmup()`, le banc affiche un aperçu statique (dégradé ou image) jusqu'à la fin.
2. Écrire `quality.ts`, un gouverneur pur et testable en Node :
   - entrée : la série des intervalles de frame ;
   - sortie : `raySteps` (48–128), `renderScale` (0,5–1), `pressureCycles` (1–2) et une suggestion de tier inférieur ;
   - hystérésis de 2 s, jamais plus d'un changement par seconde, aucune bascule de tier automatique (suggestion seulement) ;
   - respecter `prefersReducedMotion` en figeant le jitter du raymarch, si un uniforme le permet.
3. Brancher le gouverneur dans `FlameCore.frame()` et l'afficher dans le HUD du banc.

**Sortie.**
- `core.html` en onglet visible : flamme visible < 2 s après le premier frame ;
- FPS médian ≥ 55 en M à 1280×900 ;
- décomposition des durées de démarrage consignée dans `docs/refonte/journal/C1.md`.

## Lot C2 — Réglage des recettes

**But.** Six recettes belles et lisibles sur le nouveau cœur.

**État.**
- Feu de bois : bon (langues orange, fumée sombre, bûches incandescentes).
- Brasier : correct.
- Bougie : colonne fine trop haute, sans base bleue (mèche ≈ 1,4 cellule en M).
- Lance-flammes : jet trop fin et terne.
- Torche et Fumée : non revues.

**Fichiers.** `src/core/presets.ts`, `docs/refonte/journal/C2.md` (nouveau).

**À faire.**
1. Régler chaque recette uniquement par les champs de `FlamePreset` : `combustion`, `flow`, `render`, brosses, `worldHeight`, `aspect`, caméra, `lightGain`.
2. Bougie :
   - flamme de 3 à 5 cm, base bleue visible, pointe fine, quasi sans fumée ;
   - leviers : `fuelRate` bas (≈ 20–40), `sootYield` ≈ 0,1, `sootOxidationFuelCut`, `linearCooling` élevé, `gasGlow`, `blueStrength` ;
   - tester en L si M ne suffit pas, et le consigner.
3. Lance-flammes : jet épais qui s'embrase, monte puis fume ; il ne doit pas toucher les bords du domaine.
4. Protocole :
   - à 3 s et 6 s de temps simulé, une capture par recette avant/après, dans `artifacts/refonte/C2/` (ignoré par git) ;
   - le helper de diagnostic (lecture ponctuelle manuelle, jamais dans la boucle) est décrit dans le journal du lot C1 ou à recréer en console à partir de `renderer.backend.get(texture).texture`.

**Sortie.** Planche avant/après des six recettes ; l'utilisateur tranche sur le look. Aucun changement de cœur.

## Lot C3 — Shell produit React sur Flame Core

**But.** Remplacer l'ergonomie actuelle (64 composants, panneaux techniques) par :
- un viewport plein écran ;
- une barre de recettes ;
- un dock de quatre outils ;
- un tiroir Expert.

**Fichiers.** `src/app/**` (nouveau), `next.html` (nouveau, à la racine, sur le modèle de `core.html`), `scripts/test-app-*.mjs` (nouveaux), `package.json` (scripts de test du lot seulement).

**À faire.**
1. `src/app/main.tsx` + `AppShell.tsx` (création asynchrone avec `FlameCore.create({ signal })`, préchauffage inclus) :
   - après `setPreset()` ou `setTier()` : arrêter la boucle, attendre `warmup()`, puis reprendre, comme le banc ; afficher l'aperçu statique pendant ce temps ;
   - un `FlameCore` créé et détruit dans un `useEffect`, conservé dans une ref (jamais dans un state) ;
   - en StrictMode, double montage sans fuite : `dispose` idempotent, création annulable.
2. `PresetBar` : `PRESETS` de `src/core/presets.ts`, avec un aperçu au survol si possible.
3. `ToolDock` : `TOOLS` de `src/core/tools.ts` (sept outils), pointeur, maintien, raccourcis 1 à 7.
   - Viser avec `FlameCore.pickWorld()` et transmettre l'état par `FlameCore.setToolInput({ tool, active, point, cameraForward })`. Le cœur fait avancer la session d'outils au pas simulé : ne jamais appeler `setToolBrushes` depuis l'UI.
   - Au relâchement, garder la dernière visée avec `active: false` pour que les traînées et les tirs se terminent ; `setToolInput(null)` au changement d'outil.
   - Modèle de câblage : `src/core-app/main.ts`.
4. `ExpertDrawer` :
   - généré depuis une table de descripteurs (`src/app/parameters.ts` : clé, libellé FR, min, max, pas, unité, groupe Combustion/Flux/Rendu) ;
   - appliqué via `setCombustion`, `setFlow` et `setRenderParams`, avec bouton « Réinitialiser la recette ».
5. HUD discret (fps, grille) et sélecteur de tier.
6. Accessibilité :
   - focus visible, `aria-pressed`, navigation au clavier, `prefers-reduced-motion` ;
   - largeur 375 px utilisable.
7. Tests Node du modèle de paramètres :
   - bornes ;
   - sérialisation ;
   - chaque clé existe dans `DEFAULT_COMBUSTION`, `DEFAULT_FLOW` ou `DEFAULT_RENDER`.

**Sortie.**
- `next.html` est utilisable de bout en bout ;
- captures desktop et mobile dans `artifacts/refonte/C3/` ;
- le legacy `index.html` est inchangé.

## Lot C4 — Outils riches

**But.** Des jouets mémorables sur le nouveau cœur.

**Fichiers.** `src/core/tools.ts`, `scripts/test-core-tools.mjs` (nouveau), `package.json` (ajout au `core:check`).

**À faire.**
1. Étendre `ToolId` sans casser les cinq outils existants :
   - `explosion` : force radiale sur une sphère, plus une bouffée de combustible chaud pendant 0,3 s ;
   - `gaz` : fuite de combustible froid, qui ne brûle qu'au contact d'une flamme ou d'une étincelle ;
   - `eau` améliorée : cône dans la direction caméra.
2. Ajouter un état temporel pur : `createToolSession()` → `update(dt, input) → FlameBrush[]`. Il gère les rampes de montée et de descente et les durées des effets ponctuels, sans dépasser `MAX_BRUSHES` moins les brosses de la recette (paramètre `room`).
3. Tests Node :
   - nombre de brosses ;
   - valeurs finies ;
   - fin des effets ponctuels ;
   - respect de `room`.

**Sortie.** Tests verts et API documentée en tête de `tools.ts`. Ne pas modifier le banc `src/core-app/main.ts` (périmètre du lot C1) : l'orchestrateur branche les nouveaux outils à la fusion.

## Lot C5 — Obstacles depuis des meshes

**But.** Utiliser des GLB comme obstacles (bûches, braseros, pièce).

**Fichiers.** `src/core/obstacles/**` (nouveau), `scripts/test-core-obstacles.mjs` (nouveau), `package.json` (ajout au `core:check`).

**À faire.**
1. Adapter le voxeliseur Worker legacy (`src/volume/solidVoxelizer*.ts`, en lecture seule) pour produire le masque R8 attendu par `FlameSolver.setSolidMask()`, à la résolution et à l'origine de la `GridSpec` (sol au centre).
2. Annulable, borné en triangles et en voxels, exécuté hors du thread principal ; aucune revoxelisation par frame.
3. API : `buildObstacleMask(grid, floorCenter, meshes, signal) → Promise<Uint8Array>`.
4. Tests : un cube et une sphère analytiques ; l'erreur de volume doit rester < 15 % en M.

**Sortie.** Démonstration en console du banc avec `public/` existant (un GLB des scènes guidées).

## Lot C6 — Persistance, partage, photo

**Fichiers.** `src/core/persistence/**` (nouveau), `scripts/test-core-persistence.mjs` (nouveau), `package.json` (ajout au `core:check`).

**À faire.**
1. Document de scène v1 : id de recette, surcharges `combustion`/`flow`/`render`, caméra, tier.
   - Schéma validé avant toute allocation GPU.
   - Valeurs inconnues ou hors bornes rejetées avec un message FR.
   - Test de corruption inclus.
2. Autosave `localStorage` (clé versionnée, try/catch) et lien partageable : le document est encodé dans le hash de l'URL, jamais dans la query.
3. Photo : `captureStill()` rend une frame puis appelle `canvas.toBlob`. Déclenchement utilisateur uniquement.

## Lot C7 — Documentation et scripts

**But.** Rendre le dépôt lisible.

**Fichiers.**
- `README.md`, `START_HERE.md`, `CHANGELOG.md`, `THIRD_PARTY_NOTICES.md`, `project-status.json` (références de chemins uniquement) ;
- `docs/**` (hors `docs/refonte/**`) ;
- `scripts/check-doc-contracts.mjs` : adapter les chemins et phrases exigés aux nouveaux emplacements, sans affaiblir les contrats ; chaque phrase historique exigée doit rester présente quelque part, au besoin dans `docs/history/` ;
- `package.json` (bloc `scripts` seulement, sans retirer aucun script appelé par `validate:project`).

**À faire.**
1. README : 80 lignes au plus. Dire ce qu'est l'app, comment la lancer (Portly), le nouveau cœur, le legacy, les validations. Déplacer les paragraphes d'études vers `docs/history/README_ETUDES_2026_10.md`.
2. **Ne déplacer ni renommer aucun fichier existant** : une vingtaine de scripts `scripts/archive-*.mjs` en dépendent.
   - Créer l'index unique `docs/README.md` : catégories Refonte, Cœur legacy, Études historiques, Validation, avec liens relatifs.
   - `npm run docs:check` doit passer ; ajuster `scripts/check-doc-contracts.mjs` seulement pour les phrases déplacées du README vers `docs/history/README_ETUDES_2026_10.md`.
3. Ajouter des alias courts dans `scripts` : `check` (alias de `validate:project`), `test:core`, `dev:core`. Aucune suppression.

## Lot C9 — Intégration du studio

**But.** Brancher dans le studio `next.html` les briques des lots C4, C5 et C6, ainsi que les nouvelles API de la façade.

**Fichiers.** `src/app/**`, `next.html`, `scripts/test-app-*.mjs`, `src/core/tools.ts` (dosage de l'explosion uniquement), `scripts/test-core-tools.mjs`, `package.json` (scripts du lot seulement).

**À faire.**
1. Persistance (`src/core/persistence`), dans l'ordre du README C6 :
   - au démarrage, lire le lien (`readSceneFromUrl`), sinon l'autosave, sinon le document par défaut ; seulement ensuite créer le cœur, puis `setCameraPose()` et `applyOverrides()` ;
   - le document logique vit dans l'UI. Il est mis à jour sur changement de recette, de réglage Expert, de grille ou de caméra (fin de geste d'orbite, avec un délai de 500 ms) et sauvegardé par `saveAutosave`. Jamais depuis `onMetrics`.
2. Barre d'actions :
   - « Partager » copie `createShareUrl(document)` dans le presse-papiers (repli : champ sélectionnable) ;
   - « Photo » appelle `captureStill({ canvas, renderFrame: () => core.renderFrame() })` puis télécharge `flame-lab-<recette>-<date>.png` (action utilisateur uniquement) ;
   - « Réinitialiser » vide l'autosave après confirmation.
3. Cadrage : `core.setFramingOffset(f)`, où f est calculé à partir de la hauteur réellement occupée par le dock et la barre de recettes (`ResizeObserver`, entre 0 et 0,3). La flamme ne doit plus être masquée en 1280×900, 800×600 et 375×812.
4. Explosion : la boule de feu sature l'écran. Réduire `fuelRate` et `heat` de la bouffée et le rayon, pour qu'elle reste spectaculaire sans couvrir plus d'environ 40 % de la hauteur du domaine. Garder les tests verts.
5. Erreurs de document : message FR non bloquant, retour au document par défaut.

**Sortie.**
- Captures 1280×900, 800×600 et 375×812 dans `artifacts/refonte/C9/`.
- Un lien partagé rechargé restaure recette, réglages et caméra.
- Une photo téléchargée est un PNG non vide.

## Lot C10 — Son du studio

**But.** Le studio `next.html` sonne comme un feu.

**Fichiers.**
- `src/app/audio/**` (nouveau) ;
- `src/app/AppShell.tsx` et `src/app/useFlameStudio.ts` : montage du hook et bouton son uniquement ;
- `src/app/styles.css` (bouton son) ;
- `scripts/test-app-audio.mjs` (nouveau) ;
- `package.json` (ajout à `app:check`).

**À faire.**
1. Réutiliser sans le modifier `src/audio/fireAudio.ts` : bruits, crépitements, préférences `flame-lab:fire-audio:v1`. Écrire un adaptateur `src/app/audio/useStudioAudio.ts` alimenté par `FlameCoreMetrics.activity` (`fire` 0–2, `jet` 0/1). Échantillonner au plus tous les 100 ms, sans état React par frame.
2. Aucun `AudioContext` avant le premier geste réel. Suspension sur onglet masqué ou `pagehide`. Coupure et volume mémorisés. Bouton « Son activé / coupé » accessible au clavier.
3. Explosion : un « boum » bref à chaque tir, via un compteur de tirs dérivé de `setToolInput` côté UI.
4. Tests Node de l'adaptateur : mapping activité → paramètres, borne des événements, coupure.

**Sortie.** Son audible au clic, silence en pause, aucune erreur console. Pas d'approbation subjective du timbre : c'est à l'utilisateur de juger.

## Lot C11 — Scènes GLB dans le studio

**But.** Des scènes décorées, en plus des six recettes analytiques : pièce avec cheminée, bougie sur table.

**Fichiers.**
- `src/app/scenes/**` (nouveau) ;
- `src/app/PresetBar.tsx` et `src/app/useFlameStudio.ts` : entrée « Scènes » et chargement ;
- `scripts/test-app-scenes.mjs` (nouveau) ;
- `package.json` (ajout à `app:check`).

**À faire.**
1. Charger `public/scene-library/piece-v2.gltf` et `bougie-v1.gltf` avec `GLTFLoader` (addons three, version pinée). Afficher le décor par `FlameCore.setExtraProps(objets)` ; l'appelant possède et détruit les ressources.
2. Construire le masque d'obstacles avec `buildObstacleMask(grid, [0,0,0], meshes, signal)` (lot C5), puis `FlameCore.setObstacleMask(mask)`.
   - Annuler et reconstruire après chaque changement de recette ou de grille.
   - Ignorer un résultat obsolète.
3. Chaque scène associe une recette existante (`bois` pour la pièce, `bougie` pour la table), une caméra et l'échelle ou la position du GLB dans le domaine de la recette. Lister et motiver les ajustements d'échelle.
4. Le document de scène (C6) n'est pas étendu dans ce lot : une scène GLB se recharge par son id dans l'URL du studio, `?scene=piece`.

**Sortie.**
- Captures des deux scènes dans `artifacts/refonte/C11/` ;
- la fumée doit buter visiblement contre le plafond de la pièce, sinon le noter.

## Lot C12 — Campagne de performance

**But.** Une baseline mesurée et reproductible du nouveau cœur.

**Fichiers.**
- `scripts/refonte/perf-campaign.mjs` (nouveau, Playwright Chromium visible) ;
- `docs/refonte/journal/C12.md` ;
- `package.json` (script `perf:core`).

**À faire.**
1. Parcourir `next.html` ou `core.html` pour six recettes × tiers S, M et L, à 1280×900 et DPR 1, en onglet visible :
   - 5 s de chauffe puis 10 s de mesure ;
   - FPS médian, intervalle p95, état du gouverneur (`metrics.quality`) ;
   - `startupTimings` à froid (profil navigateur neuf) et à chaud.
2. Sorties : JSON brut dans `artifacts/refonte/C12/`, et un tableau de synthèse dans le journal avec les conditions (machine partagée, versions).
3. Ne modifier aucun code de cœur ni d'application. Si une recette passe sous 55 fps médians en M, le noter comme constat avec ses chiffres, sans tenter de le corriger.

## Lot C13 — Finition des scènes et de la cheminée (à planifier)

**Constat de l'orchestrateur (17/10).**
- Le décor « Pièce avec cheminée » (C11) n'a ni hotte ni conduit au-dessus du linteau (0,64 m).
- La fumée bute sous le plafond (1,35 m) et s'étale jusqu'aux bords du domaine de la recette `bois` (0,9 m de large) : on voit un rectangle aux arêtes nettes.

**Fichiers.** `src/app/scenes/**`, `scripts/test-app-scenes.mjs`.

**À faire.**
1. Ajouter au décor une hotte et un conduit, inclus dans le masque d'obstacles, et vérifier que la fumée s'y engage.
2. Si nécessaire, une recette de scène dédiée, avec un domaine plus large ou plus haut, aspect compris (le tier reste un budget de cellules).
3. Captures avant/après.

## Vague 4 — objectifs encore ouverts du bilan (18/10)

Constats de l'orchestrateur, d'après les mesures C1, C12 et les pilotes perf:core :
- première flamme à froid jusqu'à 5,3 s (cible < 2 s) ;
- p95 souvent ≈ 33 ms sous charge partagée (cible ≤ 20 ms) ;
- grain du raymarch visible (jitter par frame sans accumulation temporelle).

Ces lots touchent le cœur : exception explicite à la règle commune n° 3. Tout changement de kernel suit son miroir CPU et ses tests ; aucun readback par frame.

## Lot C14 — Stabilité temporelle du rendu volumique

**But.** Supprimer le grain du raymarch sans traînées visibles.

**Fichiers.** `src/core/render/**`, `scripts/test-core-render.mjs` (nouveau, tests CPU de la logique de mélange et de réinitialisation), `package.json` (ajout à `core:check`), `docs/refonte/journal/C14.md`. **Interdit** : `FlameCore.ts` hors d'éventuels appels publics nouveaux, documentés dans le rapport.

**À faire.**
1. Accumulation temporelle de la passe volume, avant composition :
   - historique en demi-résolution comme la passe volume ;
   - mélange exponentiel avec un poids d'historique d'environ 0,8, borné par le voisinage de la frame courante (min/max 3×3, clamp de couleur) pour limiter les traînées sur des flammes en mouvement ;
   - réinitialisation de l'historique sur mouvement caméra significatif, changement de recette ou de tier, redimensionnement, et en mouvement réduit.
2. Garder un rollback par paramètre (`temporalBlend = 0` = comportement actuel) dans `FlameRenderParams`.
   **Amendement (arbitrage orchestrateur, après le premier essai)** : le validateur C6 étant exhaustif sur `FlameRenderParams`, ajouter dans `src/core/persistence/sceneDocument.ts` la borne `temporalBlend` ∈ [0 ; 0,95]. Il s'agit d'une surcharge facultative du document **v1**, sans changement de version, et les documents existants restent valides. Mettre à jour `scripts/test-core-persistence.mjs`, avec un test de rejet hors bornes. Ces deux fichiers rejoignent le périmètre du lot.
3. Mesure : captures avant/après (Bois, Bougie, Torche ; à l'arrêt et en orbite) dans `artifacts/refonte/C14/`, et le coût GPU ajouté, mesuré comme dans le journal C1 (`onSubmittedWorkDone`).

**Sortie.** Grain nettement réduit à l'œil, aucune traînée choquante en orbite ; coût ajouté < 0,5 ms en M.

## Lot C15 — Première flamme en moins de 2 s

**But.** Que l'utilisateur voie une flamme en moins de 2 s, même à froid.

**Fichiers.** `FlameCore.ts` (`create`, `warmup` et préparation uniquement), `src/app/**` (écran de préparation), `src/core-app/**`, `scripts/test-core-quality.mjs`, `scripts/test-app-*.mjs`, `docs/refonte/journal/C15.md`.

**À faire.**
1. Mesurer d'abord, par phase, la création à froid avec un profil navigateur neuf (`perf:core` sait le faire) : la compilation compute domine-t-elle encore après le partage des programmes (57 → 18) ?
2. Paralléliser ce qui peut l'être :
   - compilation des pipelines compute et rendu en parallèle (`Promise.all` de `computeAsync` et `compileAsync`) si three le permet ;
   - sinon, ordre qui rend la première frame avant les passes optionnelles.
3. Si la cible reste hors d'atteinte : pendant la préparation, afficher un aperçu animé de la recette (atlas existants `public/effect-library/<recette>-atlas.webp`), sans GPU supplémentaire, avec un fondu vers la simulation quand elle est prête.
4. Mesures avant/après à froid et à chaud, consignées dans le journal.

**Sortie.** < 2 s jusqu'à une flamme visible (simulée ou aperçu animé), mesuré et consigné, sans régression des tests.

## Lot C16 — Régularité des frames (p95)

**But.** Supprimer les causes CPU de frames irrégulières.

**Fichiers.** `src/core/sim/**` (hors kernels TSL : allocations et encodage CPU seulement), `src/core/FlameCore.ts` (`frame()`, `updateFireLight`, `activity`, `advanceTools`), `src/core/tools.ts`, `scripts/test-core-*.mjs`, `docs/refonte/journal/C16.md`. **Interdit** : `src/core/render/**` (lot C14).

**À faire.**
1. Recenser les allocations par frame et par pas : `packBrushes` crée un `Float32Array` à chaque pas, copies de tableaux de brosses, vecteurs three, objets de métriques…
2. Les supprimer : buffers réutilisés, métriques mutées sur place derrière une interface en lecture seule, etc. Pas de changement de comportement : les tests existants doivent passer tels quels.
3. Ajouter un test qui compte les allocations ou vérifie la réutilisation des buffers.
4. Mesure : `perf:core` (Bois, Torche, Lance-flammes en M) avant/après sur la même session machine, consignée honnêtement (machine partagée).

**Sortie.** Zéro allocation évitable dans la boucle ; p95 avant/après publié, sans conclusion causale abusive.

## Lot C17 — Remesure du p95 et diagnostic GPU/présentation

**Contexte.**
- C12 et C16 mesuraient un p95 ≈ 33 ms en M, mais douze serveurs Vite de lots terminés tournaient alors et chargeaient la machine. Ils sont arrêtés depuis le 18/10.
- Des serveurs d'autres projets de l'utilisateur restent actifs : ne pas les toucher, les relever comme condition de mesure.
- Le gouverneur règle déjà les sous-pas (anti-spirale 30 fps), et le tier est un budget de cellules.

**Fichiers.** `scripts/refonte/**`, `src/core-app/**` (banc), `docs/refonte/journal/C17.md`, `package.json` (scripts). Si un correctif du cœur est prouvé nécessaire : `src/core/**` autorisé, dans un commit séparé, avec mesure avant/après. **Interdits** : `src/app/**` et le legacy.

**À faire.**
1. **Remesure** :
   - `npm run perf:core` (Bois, Torche, Lance-flammes, Bougie ; tier M ; froid et chaud) sur le serveur principal 5199 ou sur un serveur dédié avec cache Vite propre ;
   - consigner la charge système et la liste des serveurs actifs au moment de la mesure ;
   - si p95 ≤ 20 ms : conclure, publier et s'arrêter là.
2. **Sinon, diagnostic** (mode opt-in du banc uniquement, par exemple `core.html?trace=1`) :
   - horodatages GPU (`trackTimestamp` de three et `resolveTimestampsAsync`) séparant compute et rendu. Ce sont des lectures GPU → CPU : autorisées **uniquement** dans ce mode explicite et à basse fréquence, jamais dans le chemin normal ;
   - histogramme des intervalles rAF (alternance 16,7 / 33,3 ms ?) et corrélation avec le temps GPU par frame et le nombre de sous-pas ;
   - expériences A/B par paramètre : raySteps, renderScale, bloom, tier S/M, DPR, taille du canevas, MAX_SUBSTEPS à 1, simulation en pause (rendu seul).
3. **Conclusion** dans le journal : cause dominante prouvée par les mesures (calcul GPU, rendu, présentation ou compositeur, CPU), avec un tableau. Si un correctif simple est démontré (par exemple un réglage par défaut), l'appliquer dans un commit séparé avec mesure avant/après ; sinon, recommander sans modifier.

**Sortie.** Mesures brutes dans `artifacts/refonte/C17/`, journal avec conditions et conclusions, sans aucune revendication causale non mesurée. Arrêter tout serveur lancé.

## Lot C18 — Saut d'espace vide dans le raymarch

**Accord utilisateur (18/10, en chat).** Lancer le saut d'espace vide avec une grille d'occupation grossière, et mesurer avant/après le rendu GPU sur Bois, Torche et Lance-flammes.

**Constat C17.** Le rendu GPU domine (Bois 13–17 ms, Lance-flammes 23–45 ms). Le raymarch fait `raySteps` pas à pas fixe à travers toute la boîte, alors que la flamme et la fumée n'en occupent qu'une petite partie.

**Fichiers.**
- `src/core/render/**` ;
- `src/core/render/flameShading.ts` : nouveau paramètre ;
- `src/core/persistence/sceneDocument.ts` : borne du nouveau paramètre, comme l'amendement C14 ;
- `scripts/test-core-render.mjs`, `scripts/test-core-persistence.mjs` ;
- `scripts/refonte/**` : mesure, en réutilisant le mode trace de C17 ;
- `docs/refonte/journal/C18.md`, `package.json` (scripts), `MANIFEST.sha256`.

**Interdits** : `src/core/sim/**` (kernels du solveur), `FlameCore.ts` sauf appel public minimal documenté, `src/app/**`, le legacy.

**Conception imposée par l'orchestrateur.**
1. **Grille d'occupation** (propriété du renderer) :
   - texture 3D grossière à 1/4 de la résolution par axe (dimensions arrondies au-dessus), format storage `r32float` (lecture par `load`) ;
   - construite une fois par frame, avant la passe de lumière, par une passe compute qui prend le maximum d'une mesure de visibilité sur le bloc 4×4×4 ;
   - puis une seconde passe de dilatation 3×3×3 sur la grille grossière, pour couvrir l'interpolation trilinéaire et le déplacement de détail du rendu (`detailAmplitude`, en cellules). Au plus quatre storage textures par passe.
2. **Mesure de visibilité** : une cellule est visible si l'une de ces conditions est vraie (seuils en constantes nommées, miroir CPU dans un module pur testé) :
   - `soot · sootExtinction · h` dépasse un epsilon (1e-4 environ) ;
   - `heat > heatFloor` ;
   - `reaction · blueStrength` dépasse un epsilon.
3. **Raymarch** :
   - à chaque itération, lire l'occupation de la cellule grossière courante ;
   - si elle est vide, avancer `t` jusqu'à la sortie de cette cellule grossière (DDA : distance à la prochaine frontière sur chaque axe, minimum, plus un epsilon), sans accumuler. Sinon, faire un pas normal `ds` identique à aujourd'hui (même jitter) ;
   - dans les régions occupées, l'image doit être identique à l'actuelle ;
   - borne d'itérations = `raySteps` plus le nombre maximal de cellules grossières traversées (diagonale de la grille grossière), sortie anticipée inchangée.
4. **Passe de lumière** : appliquer le même saut si c'est simple ; sinon, la laisser telle quelle et le dire.
5. **Rollback** : paramètre `emptySpaceSkip` (0 ou 1, défaut 1) dans `FlameRenderParams`, borné dans le document de scène v1 (surcharge facultative, sans changement de version). À 0, le raymarch actuel est strictement inchangé.

**Mesures obligatoires.**
- GPU, avec le mode trace de C17 : passages appariés skip 0 / skip 1, même session et ordre alterné, sur Bois, Torche et Lance-flammes en M. Rendu GPU moyen et p95 rAF.
- Fidélité : captures à champs figés, skip 0 contre skip 1, sur les trois recettes. Différence par pixel (max et moyenne en codes RGB) et planches dans `artifacts/refonte/C18/`. Cible : différence moyenne < 1 code et aucune zone visible tronquée.
- Coût des deux passes d'occupation (timestamps) reporté à part.

**Sortie.** Rendu GPU réduit et mesuré, images équivalentes, tests CPU du miroir (visibilité, dilatation, distance de sortie de cellule), journal avec les conditions machine. Arrêter tout serveur lancé (Portly, cache Vite dédié).

## Vague 5 (19/10) — consolidation et premier contact sur tous les appareils

## Lot C19 — État consolidé de la refonte

**But.** Une documentation fidèle à l'état réel après C14 à C18 et R1 à R8, lisible par un humain qui découvre le projet.

**Fichiers.** `docs/**` (dont `docs/refonte/BILAN_ET_REFONTE_2026_10_17.md`, section ajoutée seulement), `README.md`, `START_HERE.md`, `AGENTS.md` (section « État du projet » seulement), `project-status.json` (état de Flame Core v2), `scripts/check-doc-contracts.mjs` (seulement si un contrat l'exige, sans l'affaiblir), `MANIFEST.sha256`. **Interdits** : `src/**`, `electron/**`, scripts de test.

**À faire.**
1. Ajouter au bilan une section « État au 19 octobre ». Pour chaque critère de sortie de la refonte (§5 du bilan) : statut **mesuré**, avec la source (journal du lot), la valeur et les conditions (machine partagée). Sources : journaux C1, C12, C14 à C18. Ne rien inventer : un critère non mesuré est marqué tel quel.
2. README : une section courte « Performances mesurées » qui renvoie aux journaux, et la mise à jour des entrées (studio par défaut, banc, legacy, liens profonds `flame-lab://`).
3. `docs/README.md` : index des journaux de la refonte (C1 à C18 et R1 à R8 : une ligne par lot, avec son objet et son état).
4. `AGENTS.md` et `project-status.json` : état court, PR #1 ouverte, version 0.7.0-alpha.1 toujours **proposée et non appliquée**.

**Sortie.** `npm run docs:check` et `npm run validate:project` verts ; aucun chiffre sans source.

## Lot C20 — Premier lancement adapté à l'appareil, et tactile

**But.** Sur un appareil modeste ou mobile, le studio démarre fluide ; au doigt, il s'utilise sans gêne.

**Fichiers.** `src/app/**`, `scripts/test-app-*.mjs`, `package.json` (scripts du lot), `docs/refonte/journal/C20.md`, `MANIFEST.sha256`. **Interdits** : `src/core/**` (consommer l'API publique `FlameCore` telle quelle), `electron/**`, le legacy.

**À faire.**
1. Tier initial : une fonction pure `chooseStartupTier()` dans `src/app/`, testée en Node. Elle prend en compte :
   - les informations d'adaptateur WebGPU (`adapter.info`, `isFallbackAdapter`) ;
   - `navigator.deviceMemory` si disponible ;
   - le pointeur grossier (`matchMedia('(pointer: coarse)')`) et la taille d'écran.

   Elle ne s'applique **qu'à une première visite** (sans lien partagé, sans autosave, sans `?tier=` explicite) et choisit S sur les profils modestes ou mobiles, M sinon. Le choix reste modifiable et sera sauvegardé comme aujourd'hui. Pas de détection par nom de marque de GPU sans repli neutre.
2. Tactile :
   - cibles d'au moins 44 px (dock d'outils, barre de recettes, actions) ;
   - outils tenus au doigt (`pointerdown`, `pointermove` et `pointerup` sur le toucher, `touch-action` adapté sur le canvas) ;
   - orbite à un doigt quand l'outil est « Orbite », pincement pour le zoom (vérifier le comportement d'OrbitControls) ;
   - pas de défilement ni de zoom navigateur parasites pendant un geste.
3. Tests : `chooseStartupTier` (tableau de cas) et un parcours Playwright en émulation mobile (`isMobile`, `hasTouch`, 390×844) : tier initial, tir d'explosion au toucher, orbite et pincement, aucun débordement de page. Captures dans `artifacts/refonte/C20/`.

**Sortie.** Tests verts. Journal court : choix des seuils et limites, l'émulation n'étant pas un vrai téléphone. Arrêter tout serveur lancé (Portly, cache Vite dédié).

## Lot C8 — Bascule par défaut

**Accord utilisateur (17/10, en chat)** : « le look des recettes et le studio me conviennent ». La bascule est autorisée après la fusion de C13.

**Fichiers (périmètre élargi : la bascule est transversale).**
- **Autorisé** : tout fichier d'entrée, de build, de provenance (`scripts/build-provenance/**`), d'Électron, de configuration, de script (`scripts/**`), de test et de documentation nécessaire à la bascule, y compris `vite.config.ts`, `package.json` et les fichiers HTML racine.
- **Interdit** : le code d'exécution du cœur et du legacy (`src/core/**`, `src/volume/**`, `src/simulation/**`, `src/components/**`, `src/hooks/**`, `src/liquids/**`, `src/app/**` hors point d'entrée).
- Contrainte `vite.config.ts` : entrées multipage relatives à la racine Vite (`config.root`), jamais un chemin absolu du dépôt, car `scripts/test-build-provenance.mjs` réutilise cette configuration avec une autre racine.
- Pour les scripts de campagne legacy, ne changer que la cible d'URL (`/` ou `index.html` → `legacy.html`).
- Cette règle remplace la règle commune n° 2 pour ce lot uniquement.

**À faire.**
1. `index.html` charge le studio (`src/app/main.tsx`). L'ancienne entrée legacy devient `legacy.html` (`src/main.tsx`, inchangé). `next.html` devient un alias qui redirige vers `/` en conservant query et hash : les liens de partage C6 doivent continuer de marcher.
2. Build de production : les trois entrées (`index`, `legacy`, `core`) sont construites. `npm run build` et `desktop:build` passent ; les manifestes de provenance couvrent les nouvelles entrées.
3. Électron : l'app charge le studio. Une entrée de menu « Ouvrir le labo legacy » ouvre `legacy.html`. `desktop:check` passe.
4. Les campagnes legacy (autorun, `?quality=`, baselines, scripts `run-*.mjs`) ciblent désormais `legacy.html`. Corriger les URL des scripts qui supposent `/` = legacy, sans changer leurs contrats.
5. Documentation et état :
   - `AGENTS.md` : « État du projet » indique que le studio Flame Core v2 est l'app par défaut et que le legacy est gelé sous `legacy.html`. Les invariants legacy restent valables pour ce dernier ; ajouter les invariants du cœur (miroirs CPU, quatre storage textures par passe, aucun readback par frame, `dispose` idempotent).
   - `project-status.json` : `defaultBackend` = `FlameCoreV2`.
   - La gate Windows/NVIDIA est requalifiée comme gate du legacy, qui ne bloque plus le produit.
   - Proposer, sans l'appliquer, la version `0.7.0-alpha.1`.
6. Captures desktop et mobile de `/`, et de `/legacy.html`, dans `artifacts/refonte/C8/`.

**Sortie.** `npm run validate:project`, `npm run build`, `npm run desktop:check` et `npm run app:check` verts ; `/` ouvre le studio ; le legacy reste accessible.

---

## Vagues

| Vague | Lots | Condition |
| --- | --- | --- |
| 1 | C1, C2, C4, C7 | Base `refonte/flame-core-v2` commitée. Périmètres de fichiers disjoints. |
| 2 | C3, C5, C6 | Vague 1 fusionnée : C3 consomme C1 et C4. |
| 2 bis | C9 | Vague 2 fusionnée et API façade (`renderFrame`, `setCameraPose`, `applyOverrides`, `setFramingOffset`). |
| 2 ter | C10, C11, C12 | Façade : `activity`, `setObstacleMask`, `setExtraProps`. C10 et C11 touchent tous deux `useFlameStudio.ts` : l'orchestrateur fusionne. |
| 3 | C8 | Accord utilisateur sur le look (C2) et l'ergonomie (C3/C9). |

`package.json` est partagé (C1, C4 et C7 ajoutent des scripts). L'orchestrateur résout ces conflits mineurs à la fusion.
