# Briefs Codex — refonte Flame Core v2

17 octobre 2026. L'orchestrateur est Claude. Chaque lot ci-dessous est autonome et lisible sans l'historique de conversation. Ils sont lancés par `scripts/refonte/codex-lot.sh <lot>`, chacun dans son propre worktree et sur sa branche `refonte/<lot>`, issue de `refonte/flame-core-v2`.

## Règles communes à tous les lots

1. **Lire d'abord** :
   - [le bilan et l'architecture cible](./BILAN_ET_REFONTE_2026_10_17.md) ;
   - `src/core/` en entier (environ 2 000 lignes) ;
   - les invariants d'`AGENTS.md`.

   Le legacy est sorti du dépôt (C34) et reste consultable au tag `legacy-final`. Les lots du refactoring natif lisent aussi la section de leur phase.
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

## Vague 6 (19/10) — qualification des critères de sortie

Le §6 du bilan liste les critères encore ouverts : matrice adaptative complète du studio après C18, premier pixel simulé à froid, jugement final Bougie/Bois/Torche, essai natif Electron des liens profonds. La vague 6 les mesure sur cette machine, sans modifier le cœur. Les corrections du cœur sont faites par l'orchestrateur, au vu des mesures.

C21 et C22 mesurent le GPU et ne tournent **jamais en même temps**, ni l'un avec l'autre, ni avec un autre lot actif.

## Lot C21 — Matrice adaptative du studio après C18

**But.** Qualifier le critère « médiane ≥ 55 fps et p95 ≤ 20 ms en M, 1280×900 », cette fois dans le **studio** (`/`), avec le gouverneur normal, après C18.

**Fichiers.**
- `scripts/refonte/**` ;
- `src/app/**` : uniquement un relevé opt-in, lu par Playwright, actif seulement avec `?measure=1`. Sans ce paramètre, le comportement est strictement inchangé ;
- `docs/refonte/journal/C21.md`, `package.json` (scripts), `MANIFEST.sha256`.

**Interdits** : `src/core/**` (consommer l'API publique `FlameCore`, notamment `renderParams` et les métriques déjà exposées), `electron/**`, le legacy.

**À faire.**
1. **Script `perf:studio`** :
   - Playwright, Chrome visible, fenêtre 1280×900, DPR 1 ;
   - sur un **build de production** servi par Portly (port libre ≥ 5200), et sur le serveur de développement 5199 en contrôle ;
   - pour chacune des six recettes, avec `?preset=<id>&tier=M&measure=1` : 5 s de chauffe, puis 15 s de mesure rAF ; froid (profil et processus neufs) puis chaud ; deux répétitions ;
   - par fenêtre : médiane fps, p95 et p99 de l'intervalle rAF, et l'état final du gouverneur (sous-pas, cycles de pression, `renderScale`, `raySteps`) avec son évolution ;
   - charge système et serveurs actifs au moment de la mesure.
2. **Scénario d'interaction** : Bois en M, outil Lance-flammes tenu 5 s au centre, puis une explosion, en mesurant les mêmes grandeurs pendant et après le geste.
3. **Verdict par recette** : critère atteint ou non. Pour chaque échec, une cause probable mesurée avec le mode trace du banc (`core.html?trace=1`, C17) : simulation, rendu ou présentation, et paramètre du gouverneur en jeu. Recommander sans modifier le cœur.

**Sortie.** Mesures brutes dans `artifacts/refonte/C21/`. Journal avec un tableau recette × froid/chaud × build/dev, et les conditions machine. Aucune comparaison causale entre campagnes. Arrêter tout serveur lancé.

## Lot C22 — Premier pixel simulé à froid

**But.** Mesurer **indépendamment** le délai jusqu'au premier pixel réellement simulé, par détection d'image, et non par marqueur. Le critère est « première flamme < 2 s après le premier frame ».

**Fichiers.** `scripts/refonte/**`, `docs/refonte/journal/C22.md`, `package.json` (scripts), `MANIFEST.sha256`. **Interdits** : `src/**`, `electron/**`.

**Méthode imposée.**
- Playwright, Chrome visible, 1280×900, DPR 1, sur un build de production servi par Portly (port ≥ 5200).
- Pour chacune des six recettes, studio `/?preset=<id>` et banc `core.html?preset=<id>` ; froid (profil et processus neufs) et chaud (rechargement du même profil) ; trois répétitions.
- Capture **non intrusive** par CDP `Page.startScreencast`, frames horodatées.
- L'aperçu animé de préparation est masqué **dans la mesure uniquement**, par une feuille de style injectée (`page.addStyleTag`, en début de chargement) : seul le canevas reste visible.
- Détection :
  - une image de référence est prise à t = 10 s, avec un masque des pixels « flamme » (seuils de luminance et de teinte chaude à calibrer et documenter) ;
  - le premier pixel simulé est la première frame, stable sur trois frames, où au moins 20 % des pixels du masque de référence dépassent le seuil.
  - Valider la détection sur au moins une recette : la frame retenue montre la flamme, et celle d'avant non. Joindre les deux images.
- Temps rapportés depuis `navigationStart` et depuis le premier rAF. Comparer avec les marqueurs existants (`flame-preview:first-visible`, `flame-preview:simulation-visible`, `flame-core:bench:preview-hidden`) sans les prendre pour preuve.

**À faire ensuite.** Si le critère n'est pas atteint : répartition par phase à partir des marqueurs et des horodatages disponibles (compilation des pipelines, chauffe, premier pas), et recommandation sans modification du code.

**Sortie.** Frames clés et mesures brutes dans `artifacts/refonte/C22/`. Journal avec un tableau recette × studio/banc × froid/chaud (médiane et étendue) et les conditions machine. Arrêter tout serveur lancé.

## Lot C23 — Planche de jugement final Bougie, Bois, Torche

**But.** Donner à l'utilisateur une planche qui lui permette de juger le rendu final (critère qualitatif du §5) : base bleue, pointes nettes, fumée visible.

**Fichiers.** `scripts/refonte/**`, `docs/refonte/journal/C23.md`, `package.json` (scripts), `MANIFEST.sha256`. **Interdits** : `src/**`, `electron/**`.

**À faire.**
1. **Captures** dans le studio (`/?preset=<id>&tier=M`), caméra par défaut, 1280×900 :
   - trois instants (4 s, 8 s, 12 s) ;
   - une séquence de 2 s (images toutes les 100 ms) montée en WebP animé ou en bande d'images ;
   - un recadrage serré sur la base et sur la pointe.
   - Aussi en tier L pour Bougie, dont la flamme est petite.
2. **Comparaison** avec les captures déjà acceptées (`artifacts/refonte/C8/studio-desktop.png`, planches C2 s'il y en a dans `artifacts/`), côte à côte, en citant leur date.
3. **Indicateurs objectifs**, présentés comme indicateurs et non comme un jugement :
   - fraction de pixels bleus dans la zone de base ;
   - netteté de la pointe (gradient de luminance à la frontière supérieure) ;
   - présence de fumée au-dessus de la flamme (pixels gris non noirs).
   - Rappeler la remarque C2 (« Bougie sans panache visible ») et dire si elle tient toujours.
4. **Planche HTML autonome** `artifacts/refonte/C23/planche.html` : images en chemins relatifs, une section par recette, sans dépendance externe.

**Sortie.** Planche et images, et un journal qui décrit ce qui a été capturé, sans conclure à la place de l'utilisateur. Arrêter tout serveur lancé.

## Lot C24 — Essai natif Electron des liens profonds

**But.** Vérifier dans un vrai processus Electron ce que R4, R5 et R8 n'ont testé qu'en Node : les liens `flame-lab://` au lancement et pendant l'exécution, et les menus studio/legacy.

**Fichiers.**
- `scripts/test-electron-*.mjs` (nouveaux), `package.json` (script `desktop:native`) ;
- `docs/refonte/journal/C24.md`, `MANIFEST.sha256` ;
- `electron/**` : uniquement pour corriger un défaut prouvé par l'essai natif, dans un commit séparé, avec le test qui le montre.

**Interdits** : `src/**`.

**À faire.**
1. Playwright `_electron.launch` sur l'app, chargée soit depuis le serveur de développement (`FLAME_LAB_DEV_SERVER_URL`, serveur Portly), soit depuis le build de bureau. Documenter le choix.
2. Cas à couvrir :
   - lancement à froid avec un lien valide en argument (scène, recette, tier) ;
   - lien reçu pendant l'exécution, via `open-url` émis dans le processus principal par `electronApp.evaluate` : le studio navigue vers la cible canonique ;
   - liens invalides ou hostiles (autre hôte, paramètre hors liste blanche, schéma `javascript:`, chemin traversant) : refusés, sans navigation ;
   - menu « Ouvrir le labo legacy » et retour au studio ;
   - garde de navigation : origine exacte, aucun `file://` arbitraire.
3. Captures du studio et du legacy dans Electron, dans `artifacts/refonte/C24/`.

**Sortie.** `npm run desktop:native` et `npm run desktop:check` verts. Journal avec les cas couverts et non couverts (LaunchServices réel de macOS, app empaquetée signée). Arrêter tout serveur lancé.

## Lot C26 — Version 0.7.0-alpha.1

**Accord utilisateur (19/10, en chat)** : « Oui, le rendu de Bois et Torche me convient : clos le critère qualitatif, remesure vite les perfs de ces deux recettes, puis prépare la 0.7.0-alpha.1. »

**But.** Faire de `0.7.0-alpha.1` la version **active** du dépôt. Le produit par défaut est Flame Core v2 ; le legacy reste gelé sous `legacy.html`.

**Fichiers (périmètre par règle ; remplace la règle commune n° 2 pour ce lot).**
- **Autorisé** : la source de version et tout ce qui l'impose ou l'affiche comme version **courante** :
  - `package.json`, `package-lock.json` (champ version racine seulement), `src/version.ts` ;
  - `scripts/check-package-policy.mjs`, `scripts/check-doc-contracts.mjs` : constante de version active seulement, sans affaiblir un contrat ;
  - `project-status.json`, `AGENTS.md` (« État du projet »), `START_HERE.md`, `README.md`, `VALIDATION.md` (en-tête), `docs/README.md`, `docs/ROADMAP_ACTIVE.md`, `CHANGELOG.md` (nouvelle entrée en tête) ;
  - `docs/refonte/journal/C26.md`, `MANIFEST.sha256`.
- **Interdit**, sauf si un test échoue à cause du changement (le dire alors dans le rapport) : les données et preuves **historiques** qui enregistrent la version qui les a produites. Par exemple `public/effect-library/sidecar.json`, `public/integration-example/**`, `public/interaction-vfx/**`, les fixtures de `scripts/fixtures/**`, les versions attendues de `scripts/test-diagnostic-bundle.mjs`, les userAgents relevés dans `project-status.json`, les journaux et `docs/history/**`.
- Les titres des tranches legacy (« Tranche active 0.6.6-alpha.3 — … » dans `AGENTS.md`, contrats associés) gardent leur nom : ce sont des identifiants de tranche du legacy. Les requalifier en « tranche legacy » si nécessaire, sans les renommer.
- Le code d'exécution du cœur, du studio et du legacy n'est pas modifié (`src/**` hors `src/version.ts`).

**À faire.**
1. Inventorier toutes les occurrences de `0.6.6-alpha.3` (`git grep`). Classer chacune : version courante (à changer) ou donnée historique (à garder), dans un tableau du journal.
2. Appliquer `0.7.0-alpha.1` aux occurrences courantes. La proposition « proposée, non appliquée » devient « active depuis le 19/10, après accord utilisateur ».
3. Entrée `CHANGELOG.md` en tête, « 19 octobre 2026 — 0.7.0-alpha.1, Flame Core v2 par défaut » : un paragraphe court qui renvoie au bilan §6 et aux journaux C21 à C25, sans chiffre non sourcé.
4. Vérifier que les lecteurs legacy acceptent encore les documents et bundles produits en `0.6.6-alpha.3` (tests existants de persistance et de bundle verts).
5. `npm run validate:project`, `npm run build`, `npm run typecheck`, `npm run desktop:check`, `node scripts/check-manifest.mjs` : verts.

**Sortie.** Version active `0.7.0-alpha.1`, données historiques intactes, journal C26 avec le tableau de classement. Pas de tag git ni de publication.

## Vague 7 (20/10) — autres navigateurs et consolidation

Les critères de sortie sont qualifiés sur Chrome (C21 à C27). Restent les autres navigateurs et matériels. Cette machine dispose d'Edge, de Firefox et de Safari installés, ainsi que des navigateurs Playwright (Chromium, Firefox, WebKit). C28 mesure le GPU : aucun autre lot de campagne GPU ne tourne en même temps (verrou `acquireCampaignLock`). C29 suit C28.

## Lot C28 — Qualification multi-navigateurs sur macOS

**But.** Savoir, navigateur par navigateur, si le studio Flame Core v2 démarre, rend la flamme et tient le critère de fluidité. Sinon, savoir ce que voit l'utilisateur et pourquoi.

**Fichiers.**
- `scripts/refonte/**` (campagne et tests) et `package.json` (scripts du lot) ;
- `docs/refonte/journal/C28.md`, `MANIFEST.sha256` ;
- `src/app/**` : uniquement pour corriger un défaut de compatibilité **prouvé** par la campagne (détection de fonctionnalité, message d'erreur, API absente), dans un commit séparé avec un test. Le comportement sous Chrome doit rester identique.

**Interdits** : `src/core/**` (un défaut du cœur est rapporté, avec l'erreur exacte, sans correction), `electron/**`, le legacy.

**À faire.**
1. **Navigateurs**, chacun dans une fenêtre visible, 1280×900, sur le build de production servi par Portly :
   - Microsoft Edge (Playwright `channel: 'msedge'`) ;
   - Firefox de Playwright, puis Firefox installé si Playwright peut le piloter ;
   - WebKit de Playwright ;
   - Safari réel via `safaridriver`. S'il exige l'activation de l'automatisation à distance (`safaridriver --enable`, qui demande un mot de passe administrateur), **ne pas le contourner** : le dire dans le rapport comme étape à faire par l'utilisateur, et poursuivre avec les autres.
   - Relever pour chacun : version, `navigator.gpu` présent ou non, adaptateur obtenu ou non, préférences ou drapeaux nécessaires. N'activer aucun drapeau expérimental sans le dire.
2. **Par navigateur**, sur Bois, Torche et Bougie en M :
   - le studio atteint-il l'état prêt ? Sinon, message affiché et erreurs console ;
   - premier pixel simulé, par la méthode C22 si le navigateur expose un équivalent de capture ; sinon, par captures d'écran espacées, en le disant ;
   - fluidité : médiane fps et p95 sur 15 s après 5 s de chauffe, gouverneur normal ;
   - capture du studio à 8 s.
3. **Sans WebGPU** (navigateur ou réglage qui ne l'expose pas) : vérifier que le studio affiche un message clair et ne plante pas. Capture.
4. **Verdict** par navigateur : pris en charge, partiellement pris en charge (avec la limite) ou non pris en charge (avec le message montré). Pas de généralisation à d'autres versions ou machines.

**Sortie.** Mesures brutes et captures dans `artifacts/refonte/C28/`. Journal avec un tableau par navigateur et les conditions machine. Arrêter tout serveur lancé (Portly, cache Vite dédié).

## Lot C29 — Consolidation documentaire après C19–C28

**But.** Une documentation fidèle à l'état réel après C19 à C28. Plusieurs documents décrivent encore l'état de C19 : `AGENTS.md` (« État du projet »), l'index des lots de `docs/README.md`, le README.

**Fichiers.** `docs/**` (dans `BILAN_ET_REFONTE_2026_10_17.md`, uniquement les §6 et §7, et seulement pour mettre à jour un statut avec sa source), `README.md`, `START_HERE.md`, `AGENTS.md` (« État du projet » seulement), `CHANGELOG.md` (entrée en tête), `project-status.json` (état de Flame Core v2 seulement), `MANIFEST.sha256`. **Interdits** : `src/**`, `electron/**`, `scripts/**`.

**À faire.**
1. `AGENTS.md`, « État du projet » :
   - lots intégrés (C1 à C28, R1 à R8) ;
   - version active `0.7.0-alpha.1` ;
   - PR #2 et son état réel (vérifier avec `gh pr view 2`) ;
   - critères de sortie qualifiés sur le Mac M4 partagé (renvoi au bilan §7) ;
   - suppression des phrases devenues fausses, comme « le premier pixel simulé à froid ne [sont] pas requalifiés par C18 ».
2. `docs/README.md` : index des lots complété, une ligne par lot de C19 à C28 avec son objet et son état.
3. README : section « Performances mesurées » à jour (C21, C22, C25, C27) et navigateurs qualifiés (C28).
4. `CHANGELOG.md` : une entrée pour C27 (prise du feu de Bois) et C28.
5. `project-status.json` : statut et liste des qualifications restantes cohérents avec le bilan §7 et C28.
6. Ne rien inventer : toute valeur citée renvoie au journal qui la mesure.

**Sortie.** `npm run docs:check` et `npm run validate:project` verts.

## Vague 8 (20/10) — ergonomie, app de bureau, premier chargement

La PR #2 est fusionnée dans `main` (`b9aed89`). Les lots partent de `refonte/flame-core-v2`. C30 et C31 ont des fichiers disjoints et tournent en parallèle ; C32 touche aussi `src/app/**` et part après la fusion de C30. Toute mesure navigateur ou GPU prend le verrou `acquireCampaignLock` (`scripts/refonte/flame-server-guard.mjs`).

## Lot C30 — Accessibilité et clavier du studio

**But.** Le studio s'utilise entièrement au clavier et avec un lecteur d'écran, et respecte les critères WCAG 2.1 AA applicables à une app de création visuelle.

**Fichiers.**
- `src/app/**`, **sauf** `main.tsx`, `mountStudio.tsx` et `startupTier.ts` ;
- `scripts/test-app-a11y.mjs` (nouveau), `package.json` (script `app:a11y`) ;
- `docs/refonte/journal/C30.md`, `MANIFEST.sha256`.

**Interdits** : `src/core/**`, `electron/**`, `vite.config.ts`, le legacy. Aucune nouvelle dépendance npm.

**À faire.**
1. **Audit**, consigné dans le journal avec une capture par défaut :
   - ordre de tabulation et focus visible partout (barre de recettes, dock d'outils, actions, tiroir Expert, scènes, dialogues) ;
   - noms accessibles des boutons à icône ;
   - rôles et états (`aria-pressed`, `aria-expanded`, onglets) ;
   - contraste du texte et des contrôles, calculé sur les couleurs réelles ;
   - cibles d'au moins 24 px sur ordinateur (44 px sur pointeur grossier, déjà C20) ;
   - `prefers-reduced-motion` ;
   - annonces `aria-live` des changements (recette chargée, outil choisi, erreur, pause).
2. **Corrections** dans `src/app/**`, une intention par commit, sans changer le rendu de la flamme ni le comportement à la souris.
3. **Clavier sur la scène** :
   - vérifier que les raccourcis annoncés par le studio (« 1–7 », Tab vers la scène, flèches pour viser, Espace pour agir) marchent tous ;
   - ils sont documentés dans une aide accessible (`?` ou bouton) ;
   - ils n'interceptent rien pendant la saisie dans un champ.
4. **Test `app:a11y`** (Playwright, Chrome visible) :
   - parcours au clavier seul : changer de recette, choisir un outil, viser et agir sur la scène, ouvrir et fermer Expert, partager ;
   - vérifications DOM : noms accessibles non vides, aucun élément focalisable caché, `aria-*` cohérents, contraste minimal calculé.
   - Captures dans `artifacts/refonte/C30/`.

**Sortie.** `app:a11y`, `app:check`, `app:browser`, `typecheck` et `validate:project` verts. Le journal liste ce qui est corrigé et ce qui reste, par critère. Arrêter tout serveur lancé.

## Lot C31 — App de bureau empaquetée et liens profonds réels

**But.** Vérifier ce que C24 n'a pas couvert : l'app macOS **empaquetée** (non signée) démarre sur le studio, et les liens `flame-lab://` passent par le vrai LaunchServices.

**Fichiers.**
- `scripts/test-electron-packaged.mjs` (nouveau), `package.json` (script `desktop:packaged`) ;
- `electron/**` et `build/electron/**` : uniquement pour corriger un défaut prouvé par l'essai, dans un commit séparé avec son test ;
- `docs/refonte/journal/C31.md`, `MANIFEST.sha256`.

**Interdits** : `src/**`.

**À faire.**
1. **Paquet** : construire l'app avec `npm run desktop:package` (`--mac dir --arm64`, sans signature ni notarisation, `CSC_IDENTITY_AUTO_DISCOVERY=false` si nécessaire). Consigner la taille et la durée. Ne rien publier.
2. **Démarrage** : lancer le `.app` construit (Playwright `_electron.launch` avec `executablePath`) :
   - le studio est chargé depuis les fichiers empaquetés, pas depuis un serveur ;
   - la flamme est visible (capture) ;
   - les menus studio et legacy fonctionnent ;
   - aucune erreur de CSP ni de chargement.
3. **LaunchServices réel**, sur l'app construite :
   - **Avant tout essai**, relever quel gestionnaire macOS a pour `flame-lab://`.
   - Ouvrir des liens valides et invalides avec `open 'flame-lab://…'` : à froid, l'app fermée, puis à chaud, l'app ouverte.
   - Vérifier la navigation ou le refus, comme dans C24.
   - **Après** : désenregistrer l'app de test (`lsregister -u <chemin>`) et vérifier que le gestionnaire d'origine est restauré.
   - Si l'enregistrement exige une action système (mot de passe, réglage de sécurité), s'arrêter et le dire, sans contourner.
4. Gatekeeper peut bloquer une app non signée. Ne pas désactiver Gatekeeper : utiliser le lancement direct de l'exécutable, et documenter la limite.

**Sortie.** `npm run desktop:packaged` vert ou limite documentée ; `desktop:check` et `validate:project` verts ; journal avec les cas couverts et non couverts (signature, notarisation, mise à jour automatique). Supprimer le paquet construit s'il dépasse 1 Go, en notant sa taille.

## Lot C32 — Premier chargement plus léger

**But.** Réduire ce que le studio charge et exécute avant la première flamme, pour gagner de la marge sur le critère « < 2 s ». Le cas le plus juste est Bois : 1,5–1,8 s sous Chrome, environ 2 s sous Edge et au-delà sous WebKit (C27, C28).

**Fichiers.**
- `vite.config.ts` : découpage seulement, entrées relatives inchangées (contrainte C8) ;
- `index.html`, `src/app/**` : chargements différés et préchargements ;
- `scripts/refonte/**` (mesure), `package.json` (scripts) ;
- `docs/refonte/journal/C32.md`, `MANIFEST.sha256`.

**Interdits** : `src/core/**` (rapporter tout gain qui exigerait le cœur), `electron/**`, le legacy.

**À faire.**
1. **État des lieux** du build de production de `index.html` :
   - taille brute et gzip de chaque morceau JS et CSS ;
   - modules inclus dans le morceau d'entrée (rapport rollup), et présence ou non de code legacy, audio, scènes GLB ou tiroir Expert ;
   - cascade réseau jusqu'au premier rAF, sur l'aperçu Portly.
2. **Optimisations**, une par commit, chacune mesurée :
   - chargement différé de ce qui n'est pas nécessaire à la première flamme (audio, chargeur et décors GLB, tiroir Expert, partage, photo) ;
   - `modulepreload` des morceaux critiques ;
   - pas d'import legacy dans l'entrée du studio.

   Le comportement fonctionnel doit être identique (`app:check`, `app:browser`, `app:studio` verts).
3. **Mesure avant/après** :
   - campagne C22 (premier pixel, build de production, verrou) sur Bois, Torche et Bougie, studio, froid et chaud, trois répétitions, avant et après sur la même machine, en alternance ;
   - taille du morceau d'entrée et durée jusqu'au premier rAF ;
   - aucune revendication causale au-delà de ce que montrent les paires.

**Sortie.** Morceaux et mesures dans `artifacts/refonte/C32/`. Journal avec le tableau avant/après et les conditions machine. Arrêter tout serveur lancé.

## Refactoring natif — phase 1 (24/10) : deux essais décisifs

Contexte : [plan de refactoring natif](./PLAN_REFONTE_NATIVE_2026_10_24.md). Deux essais courts, chacun avec sa **porte** chiffrée, avant tout portage.
- Un espace de travail Cargo est créé à la racine (`Cargo.toml`, `crates/`). Toolchain stable (`rustc 1.97` installé) ; dépendances épinglées et justifiées dans le journal.
- **Pas de GitHub Actions.**
- Les mesures GPU prennent le verrou `acquireCampaignLock`. Pour un binaire Rust, appeler le script Node existant ou réimplémenter le même port exclusif (47391) en Rust. Si le verrou est pris, attendre et réessayer.

## Lot C38 — Essai S1 : cœur wgpu (Rust + WGSL), natif et web

**But.** Savoir si un cœur écrit en Rust et WGSL avec wgpu fait **au moins aussi bien** que le cœur Three.js TSL actuel, en temps GPU par image et en démarrage, pour une image comparable.

**Fichiers.** `Cargo.toml` (espace de travail), `crates/flame-core/**`, `crates/flame-wasm/**`, `crates/flame-bench/**`, `scripts/s1/**` (comparaison côté navigateur, sous verrou), `package.json` (scripts `s1:*`), `docs/refonte/journal/C38.md`, `MANIFEST.sha256` (inclure les nouveaux fichiers suivis), `.gitignore` (`target/`). **Interdits** : `src/**` (le moteur TS sert de référence, intact), `electron/**`.

**Périmètre du portage** (fidèle à la référence, sans « amélioration » qui fausserait la comparaison) :
- **Un pas de solveur complet**, à partir de `src/core/sim/FlameSolver.ts` : advection MacCormack bornée, émission des brosses (`emitters.ts`), combustion réduite (`combustion.ts`), flottabilité, confinement de vorticité, turbulence, multigrille de pression (`multigrid.ts`), conditions aux bords et solides.
- **Le rendu** : volume de lumière et raymarch Kirchhoff (`FlameVolumeRenderer.ts`, `flameShading.ts`), y compris le saut d'espace vide C18. Le flou, le bloom et l'accumulation temporelle sont facultatifs : s'ils manquent, les comparaisons se font **sans** eux des deux côtés.
- La recette **Bois** en M (`src/core/presets.ts`, valeurs actuelles), caméra par défaut, 1280×900.
- **Miroirs CPU en Rust** de la combustion, de la multigrille et de l'ombrage, testés par `cargo test` contre des valeurs produites par les miroirs TS existants : un petit export JSON de cas, généré par un script Node du lot.

**Mesures obligatoires.**
1. **Natif sans fenêtre** (`flame-bench`) : temps GPU par section (timestamp queries), 600 pas après 120 de chauffe ; durée d'initialisation, de la création du device au premier pas rendu.
2. **Web** : `flame-wasm` dans une page de banc **séparée** (`s1.html`, développement seulement, hors entrées de build), même scène, Chrome visible, 1280×900. Même découpage en sections que la trace C17 du moteur TSL (`core.html?trace=1`). Passages appariés, en alternance TSL puis wasm.
3. **Image** : comparer, à champs figés, une image à 8 s simulées entre TSL et Rust. Différence moyenne par pixel et indicateurs du banc C37 s'il est disponible, sinon aire chaude et sommet de la flamme. Identité exacte non attendue (bruit, ordre des opérations) : décrire les écarts.
4. **Taille** du wasm et du JS de liaison, en brut et en gzip.

**Porte S1** (verdict à écrire tel quel dans le journal) :
- temps GPU total par image du cœur wgpu **≤** TSL sur la même machine, en web, en médiane appariée ;
- démarrage **≤** TSL ;
- image jugée comparable : écarts expliqués, pas de feu manifestement différent.
- Si une condition échoue, dire laquelle, de combien, et ce qui pourrait la lever, sans conclure à la place de l'orchestrateur.

**Sortie.** Code compilable (`cargo build`, `cargo test`, `cargo clippy -D warnings`), banc natif, page de banc web, mesures brutes dans `artifacts/refonte/C38/`, journal avec tableau avant/après et conditions machine. Arrêter tout serveur lancé.

## Lot C39 — Essai S2 : interface native GPUI avec viewport wgpu

**But.** Savoir si GPUI peut porter l'app de bureau. Il faut une fenêtre macOS avec un viewport rendu par wgpu, à 60 fps, sans copie CPU par image, et une interface GPUI par-dessus, utilisable à la souris et au clavier. Comparer avec le même essai en eframe/egui.

**Fichiers.** `Cargo.toml` (membres), `crates/flame-shell-gpui/**`, `crates/flame-shell-egui/**`, `docs/refonte/journal/C39.md`, `MANIFEST.sha256`. **Interdits** : `src/**`, `electron/**`, `crates/flame-core/**` (en cours dans C38 : ne pas en dépendre).

**À faire.**
1. **Contenu du viewport** : une scène wgpu factice mais représentative, chargée chaque image. Par exemple un raymarch de bruit 3D animé dans une texture 3D de 64×128×64, à environ 5–10 ms de GPU, réglable.
2. **GPUI**, depuis le dépôt Zed épinglé à un commit (les crates de crates.io sont en retard).
   - Depuis 2026, GPUI a un moteur de rendu **wgpu** (`crates/gpui_wgpu` : `wgpu_context.rs`, `wgpu_renderer.rs`) et une plateforme **web** (`crates/gpui_web`, wasm, qui s'appuie sur `gpui_wgpu`).
   - **Voie à essayer en premier** : faire rendre le viewport par notre code wgpu **sur le device et la queue de `gpui_wgpu`**, dans un élément personnalisé, sans second device ni copie. Vérifier si macOS peut utiliser ce moteur wgpu ou seulement Metal (`gpui_macos`).
   - Essayer aussi la même fenêtre en **web** via `gpui_web`, pour savoir si une seule interface Rust peut couvrir le bureau et le navigateur.
   - Interface à monter :
   - fenêtre, viewport intégré, barre de recettes factice (six boutons), tiroir avec curseurs, focus clavier ;
   - orbite à la souris, zoom à la molette, raccourcis `1–7`.
   - Si la voie `gpui_wgpu` échoue, explorer les autres : `metal_view` avec le device Metal de wgpu (`as_hal`), texture partagée par IOSurface, couche native en sous-vue. Documenter chacune : fonctionne ou non, copie CPU ou non, coût mesuré.
3. **eframe/egui** : le même essai, avec la même scène wgpu dans un `egui_wgpu` callback.
4. **Mesures**, sur 30 s avec interaction scriptée si possible : intervalle d'image (médiane, p95), temps GPU du viewport, latence entrée → image, mémoire, taille du binaire en release.

**Porte S2.** GPUI est retenu si le viewport wgpu s'intègre **sans copie CPU par image**, à 60 fps stables (p95 ≤ 20 ms), avec l'interface au-dessus, sur macOS. Bonus décisif si la même interface tourne aussi dans le navigateur via `gpui_web`. Sinon, eframe est retenu, ou bien le studio web dans une fenêtre native légère. Le dire avec les mesures.

**Sortie.** Les deux essais compilables (`cargo build --release`), les mesures et des captures dans `artifacts/refonte/C39/`, un journal avec un tableau comparatif et une recommandation argumentée. Aucune installation système. Arrêter tout processus lancé.

## Refactoring natif — phase 2 (25/10) : portage du cœur

**Accord utilisateur (24/10, en chat).** « Je valide la phase 2 en acceptant l'équivalence GPU (±3 %). […] prépare et lance le portage du cœur avec Codex. »

**Décision de porte.** S1 (C38) : démarrage −903 ms à froid, image comparable, GPU web +1,15 % avec un intervalle qui traverse zéro. Le critère GPU devient une **équivalence à ±3 %** : temps GPU wgpu ≤ 1,03 × TSL en médiane appariée, sur la même machine. S2 (C39) : GPUI retenu pour le bureau macOS, eframe en repli ; il sert en phase 3.

**Règles du portage** (en plus des règles communes) :
- **Lire d'abord** : le [plan natif](./PLAN_REFONTE_NATIVE_2026_10_24.md), `crates/flame-core/` en entier, les journaux [C38](./journal/C38.md) et [C39](./journal/C39.md).
- **Référence intacte.** Le moteur TS (`src/core/**`) reste la référence et n'est pas modifié, sauf mention explicite du lot. Le port est **fidèle** : aucune « amélioration » de look ou de physique avant la parité C44. Un écart volontaire (ordre d'opérations, précision) est décrit dans le journal.
- **Invariants du cœur, en Rust** :
  - aucun readback GPU → CPU dans la boucle de frame ; les lectures du banc sont explicites et hors mesure ;
  - quatre storage textures au plus par passe compute, pour rester compatible avec WebGPU core dans le navigateur ;
  - un seul device par instance ; `dispose()` idempotent, `Drop` sûr ; initialisation annulable côté web ;
  - tout kernel a son **miroir CPU** en Rust, testé par `cargo test` contre des cas exportés par les miroirs TS (export JSON par script Node, contrôle de dérive) ;
  - tous les effets sont visuels.
- **Toolchain** : Rust stable installé (1.97) pour le cœur, wgpu 30.0.1 épinglé. Toute nouvelle dépendance est épinglée, de licence MIT/Apache/Zlib, et justifiée dans le journal et `THIRD_PARTY_NOTICES.md`. Aucune installation système. Les shells S2 (`crates/flame-shell-*`, nightly) sont hors de l'espace de travail : ne pas y toucher.
- **Contrôles locaux, pas de GitHub Actions.** Dès C40, `npm run rust:check` (fmt, clippy `-D warnings` natif et wasm, `cargo test`) fait partie de `validate:project`. Les tests qui demandent un GPU sont séparés (`rust:gpu`), lancés sous verrou.
- **Mesures GPU** sous `acquireCampaignLock` (port 47391), dans un onglet visible pour le web. Garde-fou de chaque lot : le banc natif Bois M ne régresse pas de plus de 3 % par rapport à la [mesure S1](./journal/C38.md) (8,93 ms GPU), sinon le dire avec la cause.
- **Contrôle de périmètre** : tout lot qui ajoute un script npm ou un fichier d'entrée peut régénérer `docs/refonte/journal/C34-closure.json` par `node scripts/check-v2-scope.mjs --write`, après avoir vérifié que l'écart est le sien.
- **Branche** : les lots partent de `refonte/p0-socle` (lanceur : `codex-lot.sh <lot> refonte/p0-socle`).

## Lot C40 — Fondation de `flame-core` : solveur général et miroirs CPU

**But.** Passer du prototype S1 (une recette, une grille, un fichier `gpu.rs` de 1 000 lignes) à un cœur structuré qui simule **les six recettes à tous les tiers**, avec ses miroirs CPU et ses tests. Lire d'abord la section « Refactoring natif — phase 2 ».

**Fichiers.** `Cargo.toml`, `Cargo.lock`, `crates/flame-core/**`, `crates/flame-bench/**`, `crates/flame-wasm/**` (adapter au nouveau découpage, sans nouvelle API), `scripts/s1/**` (adapter si le banc change), `scripts/rust/**` (nouveau : export des cas et des recettes, lanceur cargo), `package.json` (`rust:check`, `rust:gpu`, `rust:export`, ajout de `rust:check` à `validate:project`), `scripts/check-v2-scope.mjs` et sa liste `docs/refonte/journal/C34-closure.json`, `docs/refonte/journal/C40.md`, `THIRD_PARTY_NOTICES.md`, `MANIFEST.sha256`. **Interdits** : `src/**`, `electron/**`, `crates/flame-shell-*`.

**À faire.**
1. **Découpage** de `flame-core` en modules : `context` (device, queue, limites, timestamps), `field` (textures 3D, formats, ping-pong), `pipeline` (registre de shaders et de bind groups), `grid` (port de `gridSpec.ts` : tiers S/M/L/XL, domaine par recette), `recipe` (les six recettes), `sim` (le pas), `cpu` (miroirs). Les shaders restent des fichiers `.wgsl`, assemblés à la compilation (`include_str!`).
2. **Recettes** : les six recettes de `src/core/presets.ts`, exportées en JSON par `rust:export` depuis le TS (source unique), désérialisées par `serde`. Un test échoue si l'export commité diverge du TS.
3. **Solveur général** (port de `FlameSolver.ts`, `emitters.ts`, `combustion.ts`, `multigrid.ts`, `solids.ts`) : toutes les recettes, tous les tiers, émetteurs multiples (sphère, capsule…) et brosses d'outil injectées par une API `set_tool_brushes`, masque d'obstacles en entrée (`set_obstacle_mask(&[u8])`), `reset`, changement de recette et de tier avec réallocation contrôlée. Mêmes sous-pas (`SIMULATION_DT`, `MAX_SUBSTEPS`) et même ordre de dispatches que le TS : en donner le compte par recette, comparé à `dispatchesPerStep`.
4. **Miroirs et tests** : porter en `cargo test` les cas de `scripts/test-core-sim.mjs` (combustion, multigrille, émetteurs, solides, conditions aux bords), sur des cas exportés par `rust:export`. Ajouter un test GPU (`rust:gpu`) qui compare, pour chaque recette en S, un pas GPU au miroir CPU sur un petit domaine, avec tolérance justifiée.
5. **Banc natif** : `flame-bench --recipe <id> --tier <t>` mesure le temps GPU par section pour n'importe quelle recette. Rejouer Bois M (garde-fou ±3 % contre S1) et mesurer les cinq autres recettes en M.

**Sortie.** `rust:check` vert dans `validate:project`, `rust:gpu` vert, mesures natives des six recettes en M dans `artifacts/refonte/C40/`, journal avec le découpage, le compte de dispatches par recette et les tolérances. Le rendu reste celui de S1 : il est généralisé par C41.

## Lot C41 — Rendu complet en WGSL

**But.** Reproduire tout le rendu du moteur TS, au-delà du raymarch S1 : volume de lumière, raymarch Kirchhoff, saut d'espace vide, accumulation temporelle, bloom, composition et sortie ACES, pour toutes les recettes et tous les réglages. Lire d'abord la section « Refactoring natif — phase 2 ».

**Fichiers.** `crates/flame-core/src/render.rs` et `src/render/**` (nouveaux, remplacent `s1_render.rs`), `crates/flame-core/src/cpu/render*.rs`, `crates/flame-core/shaders/render*.wgsl` et nouveaux shaders de rendu, `crates/flame-core/tests/render*.rs`, `crates/flame-bench/**`, `crates/flame-wasm/**` (adapter au nouveau rendu, sans nouvelle API), `scripts/rust/**` (export des cas de rendu), `scripts/s1/**` (si le banc change), `package.json` (scripts `rust:*` seulement), `docs/refonte/journal/C34-closure.json`, `docs/refonte/journal/C41.md`, `MANIFEST.sha256`. `sim.rs` seulement pour déléguer la construction, l'ordre et le cycle de vie du rendu au nouveau module, sans toucher aux kernels ni à l'ordre de simulation. Ne pas toucher `cpu/solver.rs`, `cpu/brushes.rs` ni `scene*` (C42 tourne en parallèle) ; un besoin dans `lib.rs`, `gpu.rs`, `pipeline.rs` ou `context.rs` est fait au minimum et signalé, l'orchestrateur fusionne. **Interdits** : `src/**`, `electron/**`.

**Contrat avec C42.** La composition prend en entrée une vue de couleur de scène optionnelle (`Rgba16Float`, résolution de sortie, linéaire avant tone mapping, comme le `scenePass` TS). Sans elle, le fond constant `0x0b0b0e` sert de scène. C42 produit cette vue ; le raccordement dans `Core::frame` est fait à la fusion.

**À faire.**
1. Port de `FlameVolumeRenderer.ts`, `flameShading.ts`, `emptySpace.ts`, `temporalBlend.ts` et `TemporalVolumeNode.ts` : volume de lumière à mi-résolution, occupation C18, raymarch à `renderScale`, résolution temporelle, bloom (même algorithme que `BloomNode` de Three r185 : niveaux, seuil, rayon, force), composition `scène · (1 − α) + volume + bloom`, tone mapping ACES et espace de sortie identiques au TS.
2. **Paramètres** : toute la structure `FlameRenderParams` (`set_render_params` partiel), y compris `raySteps`, `lightSteps` (reconstruction de pipeline comme en TS), `renderScale`, `temporalBlend`, `bloom*`, direction de lumière.
3. **Caméra** : pose (`CameraPose`), projection, décalage de cadrage (`setFramingOffset`), `pick_world(ndc)` calculé sur CPU comme en TS, sans lecture GPU.
4. **Miroirs** : porter les cas de `scripts/test-core-render.mjs` (ombrage, LUT corps noir, saut d'espace vide, mélange temporel).
5. **Images** : pour chaque recette en M, image à 8 s à champs identiques (champs injectés depuis le même état), Rust contre TS, avec MAE globale **et** dans la zone chaude, IoU chaude, sommet. Décrire les écarts.

**Sortie.** Tests verts, images et mesures dans `artifacts/refonte/C41/`, journal avec les écarts par recette et le coût GPU du bloom et du temporel en natif.

## Lot C42 — Passe de scène et décors

**But.** Rendre en Rust la scène derrière la flamme : fond, sol, lumières et décors glTF, avec l'éclairage dynamique de la flamme. C'est la passe `scenePass` du TS. Lire d'abord la section « Refactoring natif — phase 2 ».

**Fichiers.** `crates/flame-core/src/scene.rs` et `src/scene/**` (nouveaux), `crates/flame-core/src/cpu/scene*.rs`, `crates/flame-core/shaders/scene*.wgsl`, `crates/flame-core/tests/scene*.rs`, `crates/flame-bench/src/bin/**` (nouveau binaire `scene-bench`, pour ne pas croiser C41 dans `main.rs`), `scripts/rust/**` (fichiers `scene*` nouveaux), `Cargo.toml`, `Cargo.lock`, `crates/flame-core/Cargo.toml`, `package.json` (scripts `rust:scene*` seulement), `docs/refonte/journal/C34-closure.json`, `docs/refonte/journal/C42.md`, `THIRD_PARTY_NOTICES.md`, `MANIFEST.sha256`. Ne pas toucher `render*`, `s1_render.rs`, `sim.rs` ni `cpu/solver.rs` (C41 en parallèle) ; un besoin dans `lib.rs`, `gpu.rs`, `pipeline.rs` ou `context.rs` est fait au minimum et signalé. **Interdits** : `src/**`, `electron/**`.

**Contrat avec C41.** La passe de scène écrit une couleur `Rgba16Float` à la résolution de sortie, linéaire avant tone mapping, plus sa profondeur, à partir de la caméra du cœur. C41 la compose ; le raccordement dans `Core::frame` est fait à la fusion. Pour les images de C42, une composition minimale de contrôle (tone mapping ACES de la seule scène) suffit.

**À faire.**
1. **Modèle d'éclairage** identique à `MeshStandardNodeMaterial` de Three r185 (GGX, Lambert, `roughness`, `metalness`, couleur), pour : lumière hémisphérique, lumière directionnelle clé, lumière ponctuelle de la flamme (décroissance 2), fond `0x0b0b0e`, sol. Lire les valeurs dans `src/core/FlameCore.ts` ; pas d'ombres (le TS n'en a pas).
2. **Lumière de la flamme** : position et puissance estimées sur CPU à partir des brosses, comme `updateFireLight` (sans lecture GPU), avec le même scintillement.
3. **Décors** : une API neutre `set_props(&[PropMesh])` (positions, normales, indices, matrice monde, matériau standard). Elle sert au web, où le studio continue de charger les glTF avec Three, et au natif. Ajouter un chargeur glTF natif (`gltf`, épinglé) pour `public/scene-library/*.gltf`, utilisé par le banc et plus tard par l'app native.
4. **Images** : chaque recette avec son décor, passe de scène seule, Rust contre TS (capture TS de la passe scène sans volume), écarts décrits.

**Sortie.** Tests verts, images dans `artifacts/refonte/C42/`, coût GPU de la passe scène, journal.

## Lot C43 — Façade `FlameCore` en wasm derrière un drapeau

**But.** Le studio web peut tourner sur le cœur Rust, sans changer son interface : `?engine=wasm` (ou préférence de développement) choisit le moteur ; le défaut reste TSL. Lire d'abord la section « Refactoring natif — phase 2 ».

**Fichiers.** `crates/flame-wasm/**`, `crates/flame-core/src/{sim,render,scene,lib}.rs` et `crates/flame-core/src/scene/**` (raccordement seulement, voir l'étape 0), `crates/flame-core/tests/**` (test du raccordement), `docs/refonte/journal/C34-closure.json`, `src/core/engine/**` (nouveau : contrat et sélection du moteur), `src/core/wasm/**` (nouveau : adaptateur), `src/core/FlameCore.ts` (seulement pour extraire le contrat commun et l'implémenter, sans changer son comportement), `src/core/index.ts` s'il existe, `src/app/coreHost.ts` (sélection du moteur), `scripts/rust/**` (build wasm vers un chunk Vite), `vite.config.ts` (wasm en chunk différé), `scripts/test-core-engine*.mjs` (nouveaux), `package.json`, `scripts/check-v2-scope.mjs` et sa liste `docs/refonte/journal/C34-closure.json`, `docs/refonte/journal/C43.md`, `MANIFEST.sha256`. **Périmètre par règle dans `src/app/**` et `scripts/test-app-*.mjs`** : tout fichier qui nomme le type ou appelle la fabrique `FlameCore` peut être modifié pour passer au contrat `FlameEngine` et à la sélection du moteur, sans autre changement de comportement ni de texte visible ; les tests app sont adaptés de même et ne sont jamais affaiblis. Lister ces fichiers dans le journal. **Interdits** : `electron/**`, le cœur TSL (`src/core/sim/**`, `src/core/render/**`), toute autre modification du studio.

**À faire.**
0. **Raccordement natif** : brancher la passe de scène C42 sur la composition C41 dans `Core::frame` (couleur linéaire et profondeur de la scène, décors par `set_props`, lumière de la flamme), sans changer les kernels ni les shaders. Ajouter un test GPU de l'image composée et mesurer Bois M en natif, avec décor, contre C41 (9,08 ms sans décor).
1. **Contrat** : extraire de `FlameCore` une interface `FlameEngine` (méthodes publiques actuelles : `warmup`, `start`, `stop`, `setPaused`, `dispose`, `onMetrics`, `setObstacleMask`, `setExtraProps`, `setPreset`, `setTier`, `resetSimulation`, `renderFrame`, caméra, `applyOverrides`, `setFramingOffset`, outils, `setRenderParams`, `pickWorld`). `FlameCore` (TSL) l'implémente sans changement de comportement ; les tests app existants restent verts.
2. **Adaptateur wasm** : il garde en TS ce qui est CPU et déjà testé (gouverneur `quality.ts`, outils `tools.ts`, recettes, métriques, estimation de la lumière de la flamme, boucle `requestAnimationFrame`) et délègue au Rust la simulation et le rendu. `setExtraProps` convertit les `Object3D` du studio en `PropMesh` (géométrie, matrice monde, matériau standard), sans garder de ressource GPU Three.
3. **Cycle de vie** : un seul device par page (le moteur TSL n'est pas instancié en mode wasm), initialisation annulable par `AbortSignal`, `dispose()` idempotent, perte de device remontée comme en TS, règle C22 du premier pixel respectée.
4. **Chargement** : le wasm et sa liaison sont un chunk différé, chargé seulement en mode wasm ; le graphe initial du mode TSL ne grossit pas (le vérifier comme C32).
5. **Tests** : contrat commun exécuté sur les deux moteurs quand c'est possible hors GPU ; tests navigateur `app:browser`, `app:studio`, `app:a11y` relancés en mode wasm sur un serveur Portly dédié, sous verrou ; liste des écarts restants.

**Sortie.** Studio utilisable en `?engine=wasm` pour les six recettes, défaut inchangé, journal avec la taille des chunks et les écarts.

## Lot C44 — Parité et mesures du cœur Rust

**But.** Établir, chiffres à l'appui, si le cœur Rust peut devenir le moteur par défaut du studio web. Lire d'abord la section « Refactoring natif — phase 2 ». Ce lot mesure ; il ne bascule pas le défaut.

**Fichiers.** `scripts/recipes/**` (mode moteur et mode parité), `docs/refonte/journal/C34-closure.json`, `scripts/refonte/*-campaign.mjs` (option `--engine`), `baselines/recipes/**` (lecture seule, sauf références wasm séparées), `package.json`, `docs/refonte/journal/C44.md`, `MANIFEST.sha256`. **Interdits** : `src/**`, `crates/**`, `electron/**`. Un écart trouvé est rapporté avec sa cause probable, sans correction dans ce lot.

**À faire.**
1. **Tolérances de parité, fixées avant toute mesure.** Les tolérances C37 détectent une régression d'un même moteur (dispersion nulle sur trois passages) ; elles sont trop strictes entre deux moteurs (C38 : aire −3,38 %, sommet 30 px). Ajouter à `recipes:check` un mode `--parity` avec des tolérances inter-moteurs commitées **avant** la première mesure wasm : aires ±5 %, sommet et hausse du sommet ±8 px, demi-aire ±0,1 s, dérives ±0,05, nombre d'images au plafond ±1, présence du bleu identique, aucune perte de flamme. Une tolérance ne s'élargit pas après mesure ; un dépassement est un résultat.
2. **Parité de look** : `recipes:check --parity --engine wasm` sur les six recettes, contre les références TSL. Indicateurs hors tolérance listés, avec planches avant/après.
3. **GPU** : campagnes C21 (matrice adaptative) et C17 (trace par section) en mode TSL et wasm, appariées, ordre contrebalancé, au moins 10 paires par recette en M : critère ±3 %.
4. **Démarrage** : campagne C22 (premier pixel) à froid et à chaud, appariée.
5. **Taille** : graphe initial et chunks des deux modes.

**Porte de bascule** (verdict à écrire tel quel ; critère de parité amendé par C50 : règle d'ensemble C47 pour Bois, Torche et Brasier) : six recettes dans les tolérances de parité ; GPU ≤ 1,03 × TSL en médiane appariée par recette ; premier pixel ≤ TSL ; tests navigateur verts en mode wasm. La bascule par défaut demande ensuite l'accord de l'utilisateur.

**Sortie.** Rapport de parité, mesures brutes dans `artifacts/refonte/C44/`, journal avec le verdict.

## Lot C45 — Banc et trace GPU du moteur wasm

**But.** Rendre les instruments de mesure honnêtes avant la parité C44. Le banc `core.html` doit instancier le moteur demandé (`engine=tsl|wasm`), et la trace GPU par section doit exister pour les deux moteurs, avec les mêmes conditions. Constat de C44 : `bench.ts` appelle toujours `FlameCore.create`, et `trace.ts` dépend du renderer Three ; une campagne « wasm » aurait mesuré TSL contre TSL. Lire d'abord la section « Refactoring natif — phase 2 » et le [journal C44](./journal/C44.md). Ce lot instrumente ; il ne mesure pas la parité et ne change ni la simulation ni le rendu.

**Fichiers.** `src/core-app/**` (banc et trace), `src/core/engine/**` (capacité de diagnostic optionnelle du contrat), `src/core/wasm/**`, `crates/flame-wasm/**`, `crates/flame-core/src/{sim,render,scene,context}.rs` (écritures de timestamps et lecture de diagnostic seulement), `crates/flame-core/tests/**`, `scripts/recipes/capture.mjs` (vérifier le moteur effectivement instancié), `scripts/test-core-engine*.mjs`, `scripts/refonte/test-*trace*.mjs` et nouveaux tests de trace, `package.json`, `docs/refonte/journal/C34-closure.json`, `docs/refonte/journal/C45.md`, `MANIFEST.sha256`. **Interdits** : `src/app/**`, `electron/**`, les kernels et shaders de simulation et de rendu (TSL comme WGSL), les références `baselines/**`.

**À faire.**
1. **Sélection effective** : `core.html` utilise la même sélection que le studio (`?engine=`). `window.__FLAME_CORE__` et la trace exposent le moteur **réellement instancié**, lu sur l'instance et non sur l'URL. `scripts/recipes/capture.mjs` échoue si le moteur instancié diffère du moteur demandé.
2. **Contrat de trace commun** : `window.__FLAME_TRACE__` garde sa forme actuelle (images, échantillons GPU, conditions tenues) pour les deux moteurs. Une table de correspondance des sections (simulation, lumière, raymarch, temporel, bloom, composition, scène, total en union d'intervalles) est documentée dans le journal ; une section absente d'un moteur est déclarée absente, jamais mise à zéro.
3. **Timestamps wasm** : requêtes de timestamps écrites à chaque image dans des query sets tournants ; résolution et `mapAsync` **uniquement** à la fin d'une fenêtre de trace demandée explicitement, jamais par image. Sans `timestamp-query`, la trace le dit. Compter les appels JS à `GPUBuffer.mapAsync` pendant le rendu courant (attendu : 0 hors fenêtre de trace).
4. **Mêmes conditions** : qualité figée, DPR, taille, cadrage et sous-pas identiques pour les deux moteurs. La trace TSL contourne aujourd'hui `bloomPass.updateBefore` : établir ce que fait ce contournement, puis mettre les deux moteurs dans des conditions **équivalentes** (de préférence image complète avec bloom des deux côtés). Écrire le choix et sa raison dans le journal ; si la trace TSL change, comparer avant/après sur Bois M pour montrer l'effet.
5. **Tests** : contrat de trace testé hors GPU pour les deux moteurs ; essai navigateur court de `core.html` en `tsl` puis `wasm`, sous verrou, serveur Portly dédié, qui vérifie le moteur instancié, la présence des sections et l'absence de lecture GPU par image. Pas de campagne de mesure : c'est C44.

**Sortie.** Banc et trace utilisables par C44 et par `recipes:check --engine wasm`, journal avec la table des sections et les conditions, `validate:project` vert.

## Lot C46 — Profondeur de scène TSL et nouvelles références

**Accord utilisateur (25/10, en chat).** « Oui : ouvre le lot C46. Corrige la profondeur de scène TSL, régénère les références C37 avec le nouveau look, puis relance la parité wasm et analyse la divergence du Bois. »

**But.** Corriger un défaut du rendu TSL trouvé par C44. Le matériau de la boîte de volume lit la profondeur de scène avec `scenePass.getViewZNode()`. Dans un maillage, le `TextureNode` de Three utilise par défaut les UV de la géométrie, donc ceux des faces de la boîte, et non la position à l'écran. Le raymarch est donc coupé par la profondeur d'un autre pixel. Résultat : des découpes horizontales nettes dans la fumée. Le WGSL de `flame-core` indexe déjà la profondeur en coordonnées écran. L'essai A/B de la branche `essai/profondeur-tsl` (`e91dcef`) montre que la correction ne déplace que l'aire de fumée, et qu'elle ramène la parité wasm de 2/6 à 3/6 recettes. Le look de référence change : les références C37 doivent être renouvelées. Ce lot corrige, mesure et documente. Il ne bascule pas le moteur par défaut.

**Fichiers.** `src/core/render/FlameVolumeRenderer.ts` (échantillonnage de la profondeur seulement), `baselines/recipes/*.json` (régénérées par `recipes:baseline`), `scripts/rust/render-cases.json` (hachages de sources seulement, régénérés par `rust:render:export`), `docs/refonte/journal/C46.md`, `docs/refonte/journal/C34-closure.json` si la fermeture change, `MANIFEST.sha256`. Outils de diagnostic du Bois : uniquement sous `scripts/recipes/**`, ou hors dépôt dans `artifacts/`. **Interdits** : les kernels de simulation (TSL et WGSL), `crates/**`, `src/app/**`, `electron/**`, les tolérances de `scripts/recipes/parity.mjs`.

**À faire.**
1. Corriger la profondeur : `perspectiveDepthToViewZ(scenePass.getTextureNode('depth').sample(screenUV), cameraNear, cameraFar)`. Commenter la raison. `core:check`, `app:check`, `typecheck` et `build` restent verts.
2. Contrôle avant renouvellement : `recipes:check --parity --engine tsl` contre les anciennes références. Seule l'aire de fumée doit sortir des seuils. Tout autre indicateur hors seuil arrête le lot.
3. `recipes:baseline` (trois passages × six recettes) dans un dossier neuf, puis `recipes:check` TSL vert sur les nouvelles références. Le contrôle négatif C25 doit toujours **échouer** (code 1), en signalant croissance tardive et plafond. Les anciennes références restent consultables dans l'historique Git.
4. Parité wasm : `recipes:check --parity --engine wasm` contre les nouvelles références, avec les tolérances C44 inchangées. Écrire le résultat tel quel.
5. Divergence du Bois : établir où elle naît (premiers instants ou dérive cumulative), et si elle vient de la simulation ou du rendu, sans modifier les kernels. Exemples : comparer les séries TSL et wasm image par image, la sensibilité de TSL lui-même (passages successifs) et les écarts aux instants courts. Proposer, sans l'appliquer, ce qui pourrait la réduire.

**Sortie.** Correction commitée, références renouvelées, rapports de parité TSL et wasm, analyse du Bois, [journal](./journal/C46.md) avec les commandes et les limites. Verrou GPU tenu ; serveurs Portly arrêtés.

## Lot C47 — Parité par ensembles et Bois robuste

**Accord utilisateur (25/10, en chat).** « Oui : ouvre un lot pour une parité par ensembles de trajectoires perturbées (Bois, Torche, Brasier) et l'évaluation d'un réglage Bois plus robuste. »

**But.** C46 a montré que TSL et wasm sont déterministes, mais que le Bois est chaotique : une perturbation de 0,25 % de la vorticité fait sortir TSL de ses propres seuils de parité. Comparer une seule trajectoire par moteur à ±5 % n'a donc pas de sens pour ces recettes. Ce lot compare des **ensembles** de trajectoires perturbées pour Bois, Torche et Brasier. Il évalue aussi, sans les appliquer, des réglages Bois qui ne regrandissent pas tard sur un ensemble. Bougie, Lance et Fumée gardent la parité C46 (PASS). Ce lot mesure et propose ; il ne change ni le moteur par défaut, ni les recettes, ni la porte de bascule.

**Fichiers.** `scripts/recipes/**` (membres d'ensemble dans la capture, module `ensemble.mjs`, tests CPU dans `test.mjs`), `package.json` (`recipes:ensemble`), `docs/refonte/journal/C47.md`, `docs/refonte/journal/C34-closure.json` (régénérée si la fermeture change), `MANIFEST.sha256`. **Interdits** : `src/**`, `crates/**`, `electron/**`, `baselines/**`, les tolérances de `scripts/recipes/parity.mjs`, les recettes (`src/core/presets.ts`).

**Méthode figée avant mesure.**
1. **Perturbation.** Chaque membre multiplie la vorticité de la recette par (1 + δ), injectée en mémoire par `applyOverrides`, comme le contrôle C25. Elle est enregistrée par passage dans `capture.json`. Ensemble **S1** : δ = ±0,25, ±0,5, ±0,75, ±1 % (8 membres). Ensemble **S2** : δ = ±0,125, ±0,375, ±0,625, ±0,875 % (8 membres), pour le contrôle nul. TSL et wasm utilisent les **mêmes** δ S1. `check` et `baseline` refusent toute capture d'ensemble.
2. **Règle par indicateur** : indicateurs de parité C44 à chaque instant, plus les indicateurs dérivés.
   - Un indicateur numérique passe si |médiane B − médiane A| ≤ tolérance C44 calculée sur la médiane A, **ou** si chaque médiane est contenue dans l'étendue [min, max] de l'autre ensemble.
   - `bluePresent` passe si les majorités sont identiques.
   - Présence ou absence d'une valeur : majorité identique.
   - Perte de flamme en médiane : échec rédhibitoire.
3. **Seuil par recette.** Sous l'hypothèse nulle (deux ensembles de 8 tirés de la même loi), la contenance mutuelle échoue avec une probabilité p₀ ≈ **0,076** (simulation CPU, valeur arrondie par excès et vérifiée par test). Seuls comptent les K indicateurs informatifs, ceux dont les valeurs ne sont pas toutes identiques. Une recette passe si son nombre d'échecs est ≤ F(K), le plus petit F tel que P(Binomiale(K, p₀) > F) ≤ 5 %. L'indépendance des indicateurs est une approximation : le contrôle nul la met à l'épreuve.
4. **Contrôle nul** : TSL-S1 contre TSL-S2 sur le **Bois**, la recette la plus chaotique, avant toute capture wasm. Il doit passer. S'il échoue, le lot s'arrête et le rapporte, sans élargir la règle.
5. **Parité** : wasm-S1 contre TSL-S1, verdict écrit tel quel.
6. **Durée** (choix de l'utilisateur, 25/10 : « Trois recettes, ~30 min »). Les captures d'ensemble font **deux pas fixes par image** (`ENSEMBLE_QUALITY`, le plafond du banc et des moteurs) au lieu d'un. La trajectoire simulée est la même, mais les images ne sont pas comparables à celles de C37 : l'accumulation temporelle voit deux fois moins d'images. Les candidats Bois passent ensuite.

**Bois robuste** (TSL, ensemble S1, la perturbation s'applique à la vorticité du candidat). Candidats :
- vorticité 0,3 ;
- vorticité 0,25 ;
- `fuelDissipation` 2,0 ;
- vorticité 0,3 avec `fuelDissipation` 2,0.

Critères figés :
- **robuste** : pour **tous** les membres, dérive de l'aire chaude ≤ 0,25, et zéro image de **flamme** au plafond (`ceilingHotFrames`) ;
  - *Amendement du 25/10 à 20:24 UTC*, après lecture de l'ensemble nominal et avant tout résultat de candidat : `ceilingFrames` compte aussi la fumée. Il vaut 10 sur 12 dans tous les membres nominaux des trois recettes, depuis que C46 rend la colonne de fumée entière. Le critère initial était donc insatisfaisable et visait la flamme, pas la fumée. `ceilingFrames` reste publié comme information.
- **look préservé** : à 8 s et à 12 s, aire chaude médiane à ±10 % et sommet médian à ±8 px de l'ensemble nominal S1.

Le meilleur candidat, robuste avec le look le plus proche, est aussi mesuré en wasm. Planches comparatives à 12 s et 60 s. **Aucun réglage n'est appliqué** : le changement de look demande l'accord de l'utilisateur.

**Sortie.** Outillage testé, rapports de contrôle nul, de parité et de robustesse, [journal](./journal/C47.md) avec commandes, horaires et limites (quatre ou huit membres ne donnent pas d'intervalle de confiance). Verrou GPU tenu ; serveurs Portly arrêtés.

## Lot C48 — Stabilisateurs de simulation : vorticité ciblée, viscosité, couches éponges

**Accord utilisateur (25/10, en chat).** « Oui : prépare le brief C48 (vorticité gatée, viscosité du gaz chaud, couches éponges), à évaluer avec le banc d'ensembles de C47 une fois fusionné. »

**Prérequis.** C47 fusionné dans `refonte/p0-socle`. Ce lot part de cette base et réutilise son banc d'ensembles (`recipes:ensemble`, règle et seuils de C47 inchangés).

**But.** C46 a montré que le Bois est chaotique, et que le confinement de vorticité porte l'essentiel de cette sensibilité. Ce lot ajoute trois stabilisateurs, **désactivés par défaut**, aux deux moteurs (TSL et WGSL), puis les évalue sur des ensembles de trajectoires. Les idées viennent du dépôt [procedural-fire](https://github.com/Leonxlnx/procedural-fire) (MIT, commit `95ab0a9`, `src/sim.js`). Elles sont **réimplémentées** dans nos unités visuelles, sans copie de code. Si un extrait est repris, ajouter la notice MIT à `THIRD_PARTY_NOTICES.md`. Les effets restent **visuels** : ni viscosité ni éponge ne valident un comportement physique. Ce lot outille et propose ; il n'applique aucun réglage aux recettes et ne bascule pas le moteur par défaut.

**Fichiers.**
- **TS** : `src/core/sim/FlameSolver.ts` (`FlowParams`, `DEFAULT_FLOW`, passes vitesse et réaction) et nouveau `src/core/sim/stabilizers.ts` (formules pures, testables hors GPU).
- **Persistance** : `src/core/persistence/sceneDocument.ts` (bornes des nouvelles clés, optionnelles en v1), et les tests de schéma et de corruption associés.
- **Rust** : `crates/flame-core/src/{recipe.rs,cpu/solver.rs}`, `crates/flame-core/shaders/{common.wgsl,sim.wgsl}`, `crates/flame-core/tests/**`, `crates/flame-bench/src/main.rs` (option `--sim-params` pour mesurer le coût natif des candidats, ajoutée avant mesure).
- **Scripts et docs** : exports `scripts/rust/**` (régénérés), `scripts/test-core-sim.mjs`, `scripts/test-core-persistence.mjs`, `scripts/recipes/{members,ensemble,test}.mjs` (candidats C48 figés et robustesse par recette ; règle et seuils C47 inchangés ; ajouté avant mesure), `docs/refonte/journal/C48.md`, `C34-closure.json` si la fermeture change, `MANIFEST.sha256`.
- **Interdits** : `src/core/presets.ts` (aucun réglage appliqué), `baselines/**`, le rendu (TSL et WGSL), `src/app/**` (aucune exposition dans l'interface ; si un test de couverture l'exige, déclarer les clés comme non exposées sans les afficher), `electron/**`, les règles et tolérances de C44 et C47.

**Stabilisateurs** (nouvelles clés de `FlowParams` ; défauts neutres) :
1. **Vorticité ciblée.** Le confinement actuel est multiplié par une porte g ∈ [0, 1].
   - Bande de chaleur : `confinementHeatMin` et `confinementHeatMax` (smoothstep sur `heat`). Inactive si max ≤ min, ce qui est le défaut.
   - Proximité des sources : `confinementSourceCut` ∈ [0, 1], g ×= 1 − cut · w, où w est le poids de brosse combustible maximal de la cellule. Défaut 0.
   - Rampe au sol : `confinementFloor` (m), smoothstep de 0 à cette hauteur au-dessus du bas du domaine. Défaut 0, inactif.
   - Pas de porte d'âge du gaz : elle demanderait un champ supplémentaire, hors périmètre.
2. **Viscosité du gaz chaud.** Laplacien explicite à 7 points de la vitesse advectée, ajouté dans la passe vitesse.
   - ν = `viscosity` · (1 + `viscosityHeat` · heat) en m²/s.
   - Nombre de diffusion ν·dt/h² plafonné à 0,15 (< 1/6).
   - Voisins hors domaine : bornage comme `at()` ; voisins solides : vitesse nulle.
   - Défauts 0.
3. **Couches éponges.**
   - Côtés (`spongeSide`, 1/s) : la vitesse horizontale relaxe vers le vent ambiant sur `spongeCells` cellules, avec une rampe smoothstep.
   - Haut (`spongeTop`, 1/s) : la suie s'atténue sur les `2 · spongeCells` dernières cellules, dans la passe réaction.
   - Taux par seconde, indépendants du pas.
   - Défauts : 0 pour les deux taux, 5 cellules.

Contraintes : au plus 4 storage textures par passe ; aucun readback ; aucune allocation par pas ; uniformes recalculés uniquement par `syncUniforms` et `uniforms()` Rust (nouveau vec4 dans le paquet, en miroir exact de `common.wgsl`).

**Miroirs et tests.**
- Formules pures dans `stabilizers.ts` (porte, ν plafonné, relaxation éponge), testées dans `test-core-sim.mjs`.
- Miroir Rust dans `cpu/solver.rs` et test `gpu_parity` sur petits domaines, avec chaque stabilisateur actif seul puis tous ensemble. Budgets C40 inchangés.
- `rust:export` prouve que TS et Rust partagent les formules et les défauts.
- Valeurs non finies : arrêt du lot.

**Neutralité des défauts.**
- Avec les défauts, `recipes:check` TSL contre les références C46 doit passer pour Bougie, Lance et Fumée.
- Bois, Torche et Brasier étant chaotiques, un écart d'un ulp de compilation peut changer leur trajectoire. Ils se jugent par la règle d'ensemble de C47 : TSL après C48 contre TSL avant C48, ensemble S1. Un échec de cette neutralité arrête le lot.
- Les références ne sont pas renouvelées.

**Évaluation** (ensembles S1 de C47, surcharges en mémoire par `applyOverrides`, Bois, Torche et Brasier en TSL). Candidats figés avant mesure :

| Candidat | Réglages |
| --- | --- |
| A | `confinementHeatMin` 0,3, `confinementHeatMax` 1,2, `confinementSourceCut` 1, `confinementFloor` 0,05 |
| B | `viscosity` 2e-4, `viscosityHeat` 2 |
| C | `spongeSide` 6, `spongeTop` 3 |
| D | A + B + C |

Pour le Bois, ajouter le meilleur réglage de C47 combiné à D. Critères, avec les seuils de C47 :
- **robustesse** : pour tous les membres, dérive d'aire chaude ≤ 0,25 et zéro image au plafond ;
- **dispersion** : étendue de l'aire chaude tardive (40–60 s) de l'ensemble, comparée au nominal ;
- **look** : à 8 s et 12 s, aire chaude médiane à ±10 % et sommet médian à ±8 px du nominal ;
- **coût** : trace C17 appariée sur Bois M, candidat retenu contre défauts, GPU ≤ 1,03 × en médiane appariée.

Le meilleur candidat robuste est mesuré aussi en wasm, et comparé à TSL par la règle d'ensemble de C47. Planches à 12 s et 60 s.

**Sortie.** Stabilisateurs testés dans les deux moteurs et neutres par défaut ; rapport d'évaluation par candidat et par recette ; proposition de réglages par recette, **non appliquée** (la décision et le renouvellement des références reviennent à l'utilisateur) ; [journal](./journal/C48.md) avec commandes, horaires, limites (huit membres ne donnent pas d'intervalle de confiance) et rollback. Verrou GPU tenu, serveurs Portly arrêtés.

## Lot C49 — Porte de vorticité A appliquée au Bois, références renouvelées

**Accord utilisateur (26/10, en chat).** « Apply candidate A to the Bois recipe, then regenerate the C37 references and rerun the parity. »

**Prérequis.** C48 fusionné dans `refonte/p0-socle` (`62970de`). Le candidat A et ses mesures sont dans le [journal C48](./journal/C48.md).

**But.** Appliquer au Bois la porte de vorticité A de C48 : `confinementHeatMin` 0,3, `confinementHeatMax` 1,2, `confinementSourceCut` 1, `confinementFloor` 0,05. Les autres réglages du Bois ne changent pas (vorticité 0,4). Renouveler ensuite les références C37 des six recettes et relancer la parité wasm. Les effets restent **visuels**. Le moteur par défaut reste TSL.

**Fichiers.**
- **Recette** : `src/core/presets.ts`, flux du Bois seulement.
- **Exports régénérés** : `crates/flame-core/assets/*.json`, `crates/flame-core/src/scene/reference.json` (hachage de `presets.ts` seulement ; ajouté avant mesure) et `scripts/rust/*-cases.json`, si leurs hachages de sources changent.
- **Références** : `baselines/**`.
- **Tests** : `scripts/test-core-*.mjs`, `scripts/recipes/test.mjs` et `crates/flame-core/tests/**` (ajouté avant mesure : `sim_parity` prenait le Bois comme recette neutre), seulement s'ils figent une valeur du Bois.
- **Docs** : `docs/refonte/journal/C49.md`, `C34-closure.json` si la fermeture change, `MANIFEST.sha256`.
- **Interdits** :
  - `src/core/sim/**`, `crates/**/src/**`, les shaders, le rendu ;
  - `src/app/**`, `electron/**` ;
  - les règles et tolérances de C37, C44 et C47 ;
  - les autres recettes.

**Étapes.**
1. `validate:project` avant et après le changement de recette. Le paquet wasm (`rust:wasm:build`) est reconstruit pour embarquer le nouvel export.
2. Références : `recipes:baseline`, trois passages × six recettes. Les recettes autres que le Bois changent aussi de référence : C48 a modifié la compilation du shader TSL sans changer les formules (journal C48). Les écarts aux références C46 sont publiés.
3. Contrôles TSL :
   - `recipes:check` contre les nouvelles références : 6/6 ;
   - contrôle négatif `--regression c25` : il doit toujours échouer en signalant croissance tardive et plafond.

   La surcharge C25 se fusionne avec la recette, porte A comprise. **Si C25 n'est plus détecté, arrêter le lot avant de commiter les références**, et le rapporter : changer la régression est une décision de l'utilisateur.
4. Parité wasm :
   - `recipes:check -- --parity --engine wasm`, règle C44 à une trajectoire, publiée telle quelle ;
   - ensembles S1, TSL contre wasm, Bois, Torche et Brasier, règle C47 ;
   - robustesse du nouveau nominal Bois dans les deux moteurs.
5. Le critère GPU de C44 n'est pas remesuré ici. Coût natif de A sur le Bois M en C48 : 1,0002.

**Sortie.** Recette Bois modifiée et références renouvelées, avec un rollback clair (revenir le commit de recette et celui des références). [Journal](./journal/C49.md) avec commandes, horaires, résultats de parité et limites. Verrou GPU tenu, serveurs Portly arrêtés.

## Lot C50 — Parité par ensembles dans la porte de bascule, GPU du Bois remesuré

**Accord utilisateur (26/10, en chat).** « Adopt the C47 ensemble rule as the parity criterion for the wasm switch gate, and remeasure the Bois GPU cost against the 1.03 budget. »

**Prérequis.** C49 fusionné dans `refonte/p0-socle` (`b5a690c`) : Bois avec porte de vorticité A, références C37 renouvelées, parité par ensembles mesurée.

**Critère de parité de la porte, amendé.** Il remplace « six recettes dans les tolérances de parité » de la porte C44 :
- **Bougie, Lance, Fumée** (non chaotiques, une trajectoire suffit) : `recipes:check -- --parity --engine wasm`, tolérances C44 inchangées.
- **Bois, Torche, Brasier** (chaotiques, C46) : règle d'ensemble C47 (`C47-ensemble-parity-v1`) :
  - ensemble S1 de huit membres, TSL contre wasm ;
  - tolérance C44, ou recouvrement mutuel des médianes ;
  - seuil binomial p₀ = 0,076, α = 0,05.
- Aucun seuil n'est élargi. La règle C44 à une trajectoire reste publiée pour ces trois recettes, à titre informatif.
- Les autres conditions de la porte ne changent pas : GPU ≤ 1,03 × TSL en médiane appariée par recette, premier pixel ≤ TSL, tests navigateur verts en mode wasm. La bascule par défaut demande ensuite l'accord de l'utilisateur.

**Mesure GPU.**
- Protocole C17 apparié de C44, inchangé (`npm run perf:core:trace -- --engine paired --rounds 10`) :
  - build de production servi par Portly ;
  - six recettes, dix paires par recette, ordres contrebalancés ;
  - médiane des ratios appariés wasm/TSL.
- La demande porte sur le Bois. Les six recettes sont mesurées dans la même campagne, parce que C46, C48 et C49 ont changé le rendu TSL, la compilation et la recette Bois depuis C44.

**Verdict.** Il reprend les quatre conditions avec leurs données les plus récentes, et nomme le lot et la date de chacune :
- **parité** : C49 ;
- **GPU** : ce lot ;
- **premier pixel et tests navigateur** : C44, non remesurés ici, à signaler comme tels.

**Fichiers.**
- `docs/refonte/journal/C50.md` ;
- ce brief : note d'amendement sur la porte C44 ;
- `MANIFEST.sha256`.

Interdits : `src/**`, `crates/**`, `electron/**`, `scripts/**`, `baselines/**`, les règles et tolérances de C37, C44 et C47.

**Sortie.** Porte de bascule réévaluée, avec la mesure brute dans `artifacts/refonte/C50/` et un journal avec commandes, horaires, conditions de la machine et limites. Verrou GPU tenu, serveurs Portly arrêtés. Le défaut reste TSL. [Journal](./journal/C50.md).

## Lot C51 — Raymarch WGSL : examen face à TSL et coût réduit à look identique

**Accord utilisateur (26/10, en chat).** « Open a lot to examine the WGSL raymarch against TSL at identical steps and scale, and reduce its cost without changing the look. »

**Prérequis.** C50 fusionné (`88211b4`). Porte de bascule en échec sur le GPU : Bois 1,056, Brasier 1,034, sous charge. Le surcoût vient du rendu wasm (raymarch 1,12–2,18 × TSL par section).

**Examen préalable** (lecture de `render.wgsl` et `FlameVolumeRenderer.ts`, avant toute mesure) :
- **Par échantillon**, les deux raymarchs sont identiques : bruit de détail, scalaires, masque solide, LUT, bleu, diffusion, intégration analytique, sortie à transmission < 0,01, saut d'espace vide sur la même grille jitterée. Les formats des textures échantillonnées sont les mêmes.
- **Différence structurelle** :
  - TSL rastérise les faces arrière de la boîte du volume : seuls les pixels couverts lancent un rayon ;
  - le WGSL dessine un triangle plein écran : chaque pixel calcule son rayon et lit la profondeur de scène avant de constater qu'il manque la boîte.
- **Sections GPU** : sur Apple, celles du navigateur comme du natif se recouvrent et n'isolent pas le raymarch.

**Candidats, figés avant mesure.** Aucun ne change le calcul d'un pixel qui touche la boîte.
- **S (scissor).** Rectangle d'écran des 8 coins de la boîte projetés par `Camera::view_projection`, élargi d'un pixel, dans la cible du volume. Repli sur toute la cible si un coin est derrière le plan proche. La passe efface déjà sa cible à zéro, ce que renvoient aujourd'hui les pixels qui manquent la boîte. Calcul CPU à l'encodage, sans allocation.
- **E (sortie anticipée).** Dans `raymarch`, tester `tf_box <= tn` avant de lire la profondeur de scène. Même résultat, une lecture de texture de moins pour les rayons qui manquent la boîte.
- **S + E.**

**Fichiers.**
- `crates/flame-core/src/render.rs` et `render/camera.rs` (rectangle) ;
- `crates/flame-core/shaders/render.wgsl` (E seulement) ;
- `crates/flame-core/tests/**` ;
- `crates/flame-bench/src/{main.rs,render_cost.rs}` (profil isolé du raymarch) ;
- `scripts/rust/**` (exports régénérés si leurs hachages changent) ;
- `docs/refonte/journal/C51.md`, `C34-closure.json` si la fermeture change, `MANIFEST.sha256`.

Interdits : `src/**` (TSL inchangé), `baselines/**`, recettes, `electron/**`, règles et tolérances de C37, C44, C47 et C50.

**Preuves de look identique.**
1. **Test CPU** : pour les six recettes, chaque centre de pixel dont le rayon (`Camera::ray`) touche la boîte est dans le rectangle. Pose dans la boîte : repli plein écran.
2. **Images natives** (`flame-bench --restore-fields`, six recettes) : **identiques au bit près** avant et après.
3. **Oracles et parité** : oracles de rendu et parité GPU existants (`rust:check`, `rust:render:gpu`, `rust:gpu`) verts.
4. **Navigateur** : `recipes:check -- --parity --engine wasm`. Les images wasm doivent être **identiques au bit près** à celles de C49 (`artifacts/refonte/C49/parity-wasm`, même recette et mêmes références).

Un écart d'un seul pixel arrête le candidat.

**Coût.**
- **Natif, raymarch isolé** : passe seule, soumise et attendue, Bois M. Dix paires alternées, binaire avant contre binaire après.
- **Navigateur, C17 apparié** : protocole C50 inchangé (six recettes, dix paires) sur le meilleur candidat exact. **À lancer sur un Mac libre** : aucune suite de tests étrangère, charge < 4, fenêtre de mesure visible.

  Une campagne interrompue par les garde-fous est exclue. Les deux campagnes C50 interrompues restent exclues.

**Sortie.** Verdict de la porte de bascule mis à jour, avec les données de parité de C49, si les images restent identiques. Journal avec commandes, horaires, conditions, rollback (revenir les commits) et limites. Défaut TSL inchangé. [Journal](./journal/C51.md).

## Lot C54 — Profil isolé des passes de rendu dans Chrome, TSL contre wasm

**Accord utilisateur (26/10, en chat).** « ok, continue », en réponse au compte rendu de C51 qui proposait de profiler le raymarch wasm face à TSL dans Chrome.

**Prérequis.** C51 fusionné (`270c180`). Porte de bascule en échec sur le GPU, campagne C17 sur machine calme : Bois 1,042, Brasier 1,039. La simulation wasm est plus rapide (0,79 à 0,89), le rendu plus cher.

**Examen préalable** (26/10, avant toute mesure). Le WGSL que TSL génère pour le volume a été extrait dans Chrome 155 par `renderer.debug.getShaderAsync`, sur le Bois M.
- **Par échantillon**, le travail est le même que dans `render.wgsl` :
  - mêmes lectures et mêmes formats : scalaires rgba16float, masque r8unorm, bruit rgba8unorm, LUT rgba32float, cible du volume rgba16float à l'échelle 0,5 ;
  - samplers linéaires équivalents.
- **Différences de forme** :
  - TSL lit le masque avant le bruit et les scalaires ;
  - TSL fige en constantes la taille des cellules grossières, leurs dimensions et l'amplitude du détail ;
  - TSL sort de la boucle le test uniforme du saut d'espace vide ; `render.wgsl` le refait à chaque itération ;
  - TSL traduit les `select` vectoriels du saut par `all(...)`. Son saut n'avance donc que d'un pas dès qu'une composante de la direction est positive, ce qui pénalise TSL et pas wasm ;
  - la LUT est lue par `textureSample` dans TSL, par `textureSampleLevel` dans `render.wgsl`.
- **Sections du navigateur** : raymarch, temporel et bloom y ont des intervalles presque égaux. Elles se recouvrent et n'attribuent pas le surcoût de rendu, d'environ 1 ms sur le Bois.

**But.** Attribuer l'écart de rendu passe par passe, dans Chrome, à champ identique. Ce lot mesure ; il ne change aucun rendu.

**Méthode.**
- **Champ identique** :
  - une page TSL, dérivée du harnais C41 (`scripts/rust/render-tsl.mjs`), simule 8 s, exporte les scalaires et sauvegarde le WGSL du volume ;
  - la page wasm (`Bench`, `crates/flame-wasm/src/lib.rs`) restaure ces scalaires (`restore_scalars`).

  Les deux pages rendent sans scène, profondeur au plan lointain, comme en C41.
- **Passes isolées** : occupation (réduction et dilatation), lumière, raymarch, temporel, bloom et composition.
  - Chaque échantillon est soumis puis attendu (`onSubmittedWorkDone`), avec des timestamps par passe et l'union des intervalles par échantillon.
  - 60 échantillons de chauffe, puis 300 mesurés.
- **TSL** : appel des nœuds et passes existants (`updateBefore` des passes, `renderer.compute` des calculs), sans changer graphes ni shaders.
- **wasm** : `Bench.profile_post(effect)` appelle `Render::encode_post_profile`. Les variantes `PostEffect` nécessaires sont ajoutées sans changer le flux de commandes de `encode` ; le banc natif `render_cost.rs` est aligné.
- **Campagne** : `scripts/rust/profile-passes.mjs`, Chrome visible, verrou 47391, Portly, ordres alternés. Dix tours pour le Bois et le Brasier, trois pour les autres recettes.

**Fichiers.**
- `crates/flame-core/src/render.rs` : variantes de profil seulement ;
- `crates/flame-bench/src/render_cost.rs`, `crates/flame-wasm/src/lib.rs` ;
- `scripts/rust/profile-*.mjs` et un script npm ;
- `scripts/rust/build-wasm.mjs` : cible et sortie surchargeables par variables d’environnement, valeurs par défaut inchangées. Le paquet partagé `artifacts/refonte/C43/wasm-pkg` ne bouge pas ; C54 construit le sien dans `artifacts/refonte/C54/wasm-pkg` ;
- `docs/refonte/journal/C54.md`, `C34-closure.json` si la fermeture change, `MANIFEST.sha256`.

Interdits : `src/**` (TSL), shaders, recettes, `baselines/**`, `electron/**`, règles et tolérances de C37, C44, C47 et C50.

**Preuves.**
- `validate:project` et `rust:check` verts, avec une cible cargo propre au lot (`FLAME_RUST_TARGET=artifacts/refonte/C54/target`).
- Images natives `flame-bench --restore-fields` des six recettes **identiques au bit près** avant et après.

**Mesure.** Chaîne détachée sur un Mac libre :
- aucun autre lot Flame actif, verrou 47391 libre ;
- aucune suite de tests étrangère, charge < 4 pendant trois minutes ;
- fenêtre de mesure visible ; abandon après 12 h sans mesurer.

**Sortie.** Tableau par passe et par recette (ms TSL, ms wasm, ratio), la ou les passes responsables, et des candidats exacts **proposés, non appliqués**. Journal avec commandes, horaires, conditions, rollback et limites. Défaut TSL inchangé.

**Journal.** [C54](journal/C54.md) (27/10) : isolées, les passes de rendu wasm ne sont pas plus chères que TSL (raymarch Bois 0,950, Brasier 1,018 ; bloom 0,44). L'écart de C51 naît dans l'image complète ; aucun candidat appliqué.

## Lot C55 — Bûches du Feu de bois modélisées dans Blender

**Accord utilisateur (26/10, en chat).**
- Demande : « améliore la qualité des buches de bois (avec blender / mcp) si besoin ».
- Approche choisie : une bûche Blender en glTF, rendue par TSL et par wasm à la place des capsules.
- Ordre : « Démarre les bûches maintenant depuis p0-socle […] ; on résoudra le conflit avec C52 à la fusion. »

**Prérequis.** Base `refonte/p0-socle` (C54 brief compris). C52 n'est pas fusionné. Un conflit est attendu dans `src/core/FlameCore.ts` et `src/core/presets.ts` ; il sera résolu à la fusion de C52.

**État.**
- **Bûches actuelles** : les trois bûches du Bois sont des `CapsuleGeometry` (8 × 24) :
  - couleur unie `#3b2a1f`, rugosité 0,85 ;
  - émission `0xff4a10` × 0,25 ;
  - bouts arrondis, sans écorce, sans cernes.
- **Chemin vers wasm** : `scripts/rust/scene-export.mjs` exécute `createPropMesh` sous Node et écrit la géométrie dans `crates/flame-core/src/scene/reference.json`, avec des couleurs de sommet vides. La passe de scène wasm multiplie déjà la couleur du matériau par la couleur de sommet (`scene.wgsl`), comme Three avec `vertexColors`.

**But.** Des bûches crédibles :
- écorce sillonnée et irrégulière ;
- bouts sciés avec cernes, aubier et cœur ;
- couleurs de sommet en espace linéaire.

La silhouette reste celle de l'obstacle simulé :
- rayon moyen égal au rayon de la capsule ;
- longueur au plus `|b − a| + 2r` ;
- même axe.

**Règles.**
- **Visuel seulement.** Ne changent pas : solides, masque, brosses, simulation, raymarch, lumière du feu et émission.
- **Portée** : seuls les props du Bois prennent le modèle. Les props des autres recettes gardent leur géométrie.
- **Une seule bûche modèle**, réutilisée pour les trois. Chaque instance reçoit sa transformation : axe, longueur, rayon et rotation propre autour de l'axe.
- **Provenance** : modèle original, construit par un script Blender versionné (`scripts/props/`), reproductible, sans asset tiers.
- **Budget** : au plus 1 500 sommets par bûche. La hausse de `reference.json` et du paquet wasm est mesurée et écrite dans le journal.

**Fichiers.**
- `scripts/props/**` : script Blender et conversion glTF → module TS ;
- `src/core/props/**` : données générées de la bûche ;
- `src/core/FlameCore.ts` : `createPropMesh` (modèle `buche`, couleurs de sommet) ;
- `src/core/presets.ts` : props du Bois seulement ;
- `scripts/rust/scene-export.mjs` : couleurs de sommet et données du modèle ;
- exports régénérés : `crates/flame-core/src/scene/reference.json` et hachages de `crates/flame-core/assets/*.json` ;
- tests (`scripts/test-*.mjs`, `crates/flame-core/tests/**`) ;
- `baselines/recipes/**` du Bois, si ses mesures bougent ;
- `docs/refonte/journal/C55.md`, `C34-closure.json` et `MANIFEST.sha256`.

**Interdits** :
- `src/core/render/**`, `src/core/sim/**`, shaders, `crates/flame-core/src/**` hors `reference.json`, `electron/**` ;
- les autres recettes ;
- les règles de C37, C44, C47 et C50.

**Preuves.**
1. `rust:scene:export -- --check`, `rust:check` (parité de scène C42) et `npm run rust:gpu` : verts.
2. **Autres recettes** : leurs props sont identiques dans `reference.json`, et leurs images identiques au bit près à celles de C49.
3. **Bois** : captures TSL et wasm avant/après dans `artifacts/refonte/C55/`, et `recipes:check`.
   - Si une mesure du Bois sort de ses seuils, seule l'apparence des bûches a changé : renouveler les références du Bois (`recipes:baseline`), et vérifier que le contrôle négatif C25 détecte toujours la régression.
   - Ensuite, la parité wasm (C44, ensembles C47) est relancée pour le Bois.
4. `validate:project`, `build`, `docs:check`, `scope:check` et `integrity:check`.

**Sortie.** Journal avec images avant/après, budget de géométrie, commandes, horaires, rollback (revenir les commits) et limites. [Journal](./journal/C55.md).

**Amendements (26/10, avant les mesures de recettes).** Constat sur les premières captures : avec une émission uniforme, la lumière du feu et une couleur unie, les bûches restaient des tubes rouge orangé. L'écorce ne se lisait pas.
- **Masque de braises.**
  - La lueur du Bois (`emissiveHeat` 0,25, inchangé dans la recette) est pondérée par sommet :
    - dans les sillons, surtout dessous ;
    - au bord des coupes.
  - Gain ×4 sur ce poids, de moyenne 0,2.
  - **TSL** : attribut `ember` du matériau.
  - **wasm** : alpha de la couleur de sommet. `crates/flame-core/shaders/scene.wgsl` multiplie l'émission par cet alpha, qui vaut 1 pour tout prop sans couleurs de sommet. Les décors glTF n'ont aucune émission.
  - `crates/flame-core/src/scene/types.rs` accepte un alpha dans [0, 1], comme poids d'émission et non comme opacité.
- **Rugosité** 0,95 sur le modèle.
- **Façade wasm.** Le moteur wasm construit ses props en TypeScript (`src/core/wasm/WasmFlameEngine.ts`) et les transmet par `src/core/wasm/props.ts`. Ces deux fichiers suivent `FlameCore`.
- **Paquet wasm isolé.**
  - `scripts/rust/build-wasm.mjs` et `scripts/rust/wasm-plugin.mjs` acceptent `FLAME_WASM_PKG` et `FLAME_WASM_TARGET`. Les valeurs par défaut restent les chemins partagés de C43.
  - C55 construit et sert son propre paquet (`artifacts/refonte/C55/wasm-pkg`), pour ne pas changer celui que mesure C54.
- **Outillage.**
  - `scripts/check-v2-scope.mjs` suit les scripts `.py` de l'outillage.
  - Script npm `props:buche`.
  - `scripts/rust/render-cases.json` régénéré : hachages seulement.


## Lot C56 — Profil de l'image complète et soumission wasm

**Accord utilisateur (27/10, en chat).** « Lance C56 : profil des passes en contexte d'image complète, puis variante de soumission séparée de la simulation wasm. »

**Prérequis.** C54 fusionné (`dba9906`) : isolées, les passes de rendu wasm coûtent autant que celles de TSL, ou moins (somme Bois 0,891). L'écart C51 (Bois 1,042, Brasier 1,039) naît donc dans l'image complète. Le paquet wasm partagé a été reconstruit sur `dba9906`.

**Examen préalable** (27/10, hors ligne, sans GPU). Les 120 traces brutes de la campagne C51 (`artifacts/refonte/C51/gpu-paired-2`) gardent les intervalles exacts de chaque passe, image par image. Médianes appariées sur le Bois, en ms, avec pour origine la fin de la simulation :
- **Union totale** : TSL 11,746, wasm 12,228. La simulation est plus courte en wasm (−0,40), mais la queue après simulation est plus longue (+0,78 à +0,89).
- **Scène** :
  - en TSL, elle démarre 3,3 ms **avant** la fin de la simulation et tourne en même temps qu'elle ;
  - en wasm, elle démarre après la fin de la simulation (+0,004) ;
  - elle ajoute ainsi environ 0,22 à 0,27 ms à l'union wasm.
- **Raymarch** : il finit 0,99 ms plus tard en wasm (8,50 contre 7,57). Isolé, il est moins cher (5,48 contre 5,94). En image complète, il s'allonge d'environ 3,0 ms en wasm, contre 1,4 ms en TSL.
- **Même schéma sur les six recettes** : queue wasm de +0,47 à +0,92 ms, scène sérialisée partout.
- **Cause candidate de la sérialisation** : `Core::frame` réécrit `sim_uniform` (`queue.write_buffer`) même quand l'image ne fait pas de pas, ce qui est le cas du studio wasm, où `step()` soumet la simulation à part. Ce tampon n'est lu que par la simulation qui vient d'être soumise, et la prochaine `step()` le réécrit à l'identique : l'écriture est inutile, mais elle crée une dépendance entre le rendu et la simulation en cours. Par ailleurs, scène et passes de volume partagent un seul encodeur, alors que Three soumet à chaque passe.

**But.** Attribuer la queue de l'image wasm et mesurer deux variantes exactes de soumission, dans l'image complète, contre TSL. Le look ne change pas, ni le défaut tant que l'utilisateur n'a pas tranché.

**Variantes wasm** (`Core::set_submit_mode`, défaut `base` inchangé) :
- `base` : flux actuel.
- `uniform` : `frame` sans pas n'écrit plus `sim_uniform`.
- `split` : `uniform`, et la scène (avec la simulation si `frame` fait un pas) part dans sa propre soumission avant les passes de volume. Mêmes commandes, dans le même ordre ; seules les frontières de soumission changent.

**Méthode.**
- **Analyse de chronologie** : `scripts/rust/frame-timeline.mjs` est commun à la campagne et à l'analyse hors ligne. Par image, il calcule :
  - l'union, la simulation, la queue après simulation, le recouvrement avec la simulation ;
  - les débuts et fins de chaque passe, rapportés à la fin de la simulation.
- **Campagne** : `scripts/rust/frame-campaign.mjs` reprend le protocole C17/C44 de trace sans le modifier :
  - build de production, `core.html?trace=1`, horloge C37, 600 images de 8 à 18 s, 96 pas, échelle 0,5, 1280×900, DPR 1 ;
  - quatre bras par tour : TSL, wasm `base`, `uniform` et `split`, dans un ordre tourné à chaque tour ;
  - Bois et Brasier, dix tours ;
  - ratios appariés par tour, contre TSL et contre wasm `base`.
- **Sélection de variante** : paramètre de banc `traceSubmit`, lu seulement par la trace et refusé hors wasm, puis consigné dans les conditions.

**Preuves.**
- `validate:project` et `rust:check` verts, avec la cible cargo du lot.
- Test GPU natif `tests/submit_modes.rs`, sous verrou : images composées **identiques au bit près** entre les trois modes, chemin studio (`step` puis `frame` sans pas) et chemin natif (`frame` avec pas).
- Images natives `flame-bench --restore-fields` des six recettes identiques au bit près avant et après.

**Fichiers.**
- `crates/flame-core/src/sim.rs` : mode de soumission seulement ;
- `crates/flame-core/tests/submit_modes.rs` ;
- `crates/flame-wasm/src/engine.rs`, `src/core/wasm/WasmFlameEngine.ts`, `src/core/wasm/bindings.ts` et `setSubmitMode` optionnel dans `src/core/engine/diagnostics.ts` : passerelle de banc ;
- `src/core-app/trace.ts` : paramètre `traceSubmit` ;
- `scripts/rust/frame-*.mjs` et un script npm ;
- journal, fermeture v2, `MANIFEST.sha256`.

Paquet wasm propre au lot (`FLAME_WASM_PKG=artifacts/refonte/C56/wasm-pkg`).

Interdits : shaders, recettes, TSL du cœur (`src/core/*.ts` hors façade wasm), `baselines/**`, `electron/**`, règles de C37, C44, C47 et C50.

**Mesure.** Chaîne détachée sur un Mac libre, avec les mêmes portes que C54 :
- aucun autre lot Flame, verrou 47391 libre ;
- aucune suite de tests étrangère, charge < 4 pendant trois minutes ;
- onglet visible.

**Sortie.**
- Tableau par recette : union, simulation, queue, scène et fin de raymarch, pour chaque bras ; ratios appariés.
- Une variante est **proposée** à l'adoption, sans être appliquée, si son union médiane baisse face à `base` et si ses images restent identiques. L'adoption et un nouveau passage de la porte C17 restent soumis à l'accord de l'utilisateur.

**Résultat.** [Journal C56](journal/C56.md) : la sérialisation est confirmée, mais aucune variante ne réduit l'union ; l'écart est dans le raymarch après la simulation.

## Lot C57 — Occupation du champ et image complète sur champ restauré

**Accord utilisateur (27/10, en chat).** « Lance C57 : comparer l'occupation du champ wasm et TSL au même instant simulé, puis l'image complète wasm avec le champ TSL restauré. »

**Prérequis.** C56 fusionné (`d0f96d7`). Les modes de soumission ne réduisent pas l'union. L'écart wasm se trouve dans le travail qui suit la simulation : la fin du raymarch arrive 1,62 ms (Bois) et 1,44 ms (Brasier) après celle de TSL. Isolé, sur le champ restauré de C54, ce raymarch est au niveau de TSL. Une différence subsiste toutefois : en image complète, chaque moteur rend **son propre** champ. Or le coût du raymarch dépend de l'occupation, à cause du saut d'espace vide et de la sortie à transmission faible.

**But.** Séparer trois causes de la queue wasm : le contenu du champ, le moteur de rendu, et le contexte de simulation. Ce lot mesure seulement ; rendu, recettes, défaut et look ne changent pas.

**Phase A — champs au même instant simulé.**
- **Protocole** : page de trace C17 (build de production, `core.html?trace=1`, M, 96 pas, échelle 0,5, sous-pas 1), horloge C37, recette et caméra de la campagne.
- **Relevés** : à 8, 10, 12, 14, 16 et 18 s simulées, moteur arrêté et hors fenêtre de trace, relecture du champ scalaire RGBA16F et de l'occupation dilatée r32float de chaque moteur.
- **Contrôle de déterminisme** : deux passages par moteur et par recette ; les SHA-256 doivent coïncider.
- **Sorties** : fraction de cellules grossières occupées ; sommes et nombre de voxels non nuls de chaque canal (combustible, chaleur, suie, réaction).

**Phase B — image complète, simulation en pause, champ restauré.**
- **Croisement** : moteur (TSL, wasm) × source du champ (TSL, wasm), aux instants 12 et 16 s de la phase A.
- **Déroulé de chaque page** :
  1. chauffe identique au protocole jusqu'à 8 s ;
  2. restauration du champ et du temps simulé, simulation en pause (`tracePause=1`) ;
  3. 60 images de maintien ;
  4. fenêtre de trace de 600 images au rythme du rAF ;
  5. relecture de contrôle après la fenêtre : le champ est inchangé, et l'occupation de chaque moteur est relevée pour un même champ.
- **Ancrage** : à chaque tour, deux bras vivants (TSL et wasm `base`, protocole C56 inchangé).
- **Mesure** : Bois et Brasier, cinq tours, ordre des bras tourné à chaque tour, un Chrome visible et neuf par bras. Par image, l'union des passes et les fins de passe, rapportées au premier début.
- **Lecture attendue** :
  - si wasm sur champ TSL est au niveau de TSL sur champ TSL, l'écart ne vient pas du rendu en image complète ;
  - si l'écart suit la source du champ, il vient du contenu simulé ;
  - s'il n'apparaît qu'en bras vivant, il vient du contexte de simulation.

**Surfaces de banc.**
- **`EngineDiagnostics`** : `readField` et `restoreField`, optionnels.
- **`BenchTrace`** : `readField()` et `restoreField(bytes, temps)`. Les deux sont refusés pendant une fenêtre ; la restauration exige `tracePause=1`.
- **TSL** : dans `src/core-app/traceTsl.ts`, sur le device existant, sans toucher `src/core` TSL.
- **wasm** : `Engine::read_scalars`, `read_occupancy` et `restore_scalars`, avec un helper de copie explicite de `Field` vers un tampon dans `flame-core` et l'accès en lecture à l'occupation de `Render`. Aucun appel depuis `frame` ou `encode`.

**Preuves.**
- `validate:project` avant (C56 `6c6330b`, arbre identique à `d0f96d7`) et après, cible cargo du lot.
- Test GPU natif sous verrou : après une restauration, la relecture du champ est identique au bit près.
- Images natives `flame-bench --restore-fields` des six recettes identiques au bit près avant et après.
- Dans la campagne :
  - le SHA-256 du champ restauré est vérifié par relecture dans chaque page ;
  - une page tenue doit avoir 600 images sans sous-pas ni section simulation ;
  - les bras vivants passent `admitTrace`.

**Fichiers.**
- `crates/flame-core/src/field.rs` et `render.rs` (copie explicite et accès en lecture seulement) ;
- `crates/flame-core/tests/field_readback.rs` ;
- `crates/flame-wasm/src/engine.rs` ;
- `src/core/engine/diagnostics.ts` (types optionnels) ;
- `src/core/wasm/bindings.ts` et `src/core/wasm/WasmFlameEngine.ts` (façade) ;
- `src/core-app/trace.ts` et `src/core-app/traceTsl.ts` ;
- `scripts/rust/frame-timeline.mjs` (chronologie sans simulation), `scripts/rust/field-campaign.mjs` et un script npm ;
- journal, fermeture v2, `MANIFEST.sha256`.

Paquet wasm propre au lot : `FLAME_WASM_PKG=artifacts/refonte/C57/wasm-pkg`.

**Interdits** : shaders, recettes, TSL du cœur hors types de diagnostic, `baselines/**`, `electron/**`, outils de la porte C44 et règles de C37, C44, C47 et C50.

**Mesure.** Chaîne détachée sur un Mac libre, avec les portes de C56 : aucun autre lot Flame, verrou 47391 libre, aucune suite étrangère, charge < 4 pendant trois minutes.

**Sortie.**
- Tableau de l'occupation par instant, par moteur et par recette.
- Tableau des unions et des fins de raymarch pour les quatre croisements et les deux bras vivants, avec les ratios appariés.
- Une attribution de la queue wasm, avec ses limites. Aucun changement de rendu n'est appliqué ; toute piste qui en découle est proposée à l'utilisateur.

**Résultat.** [Journal C57](journal/C57.md) : ni l'occupation ni le contenu du champ n'expliquent la queue wasm ; à champ identique sans simulation, wasm ne termine pas plus tard de façon cohérente ; l'écart vivant de C56 ne se reproduit pas (0,990 Bois, 1,020 Brasier), sous une charge plus élevée.

## Lot C58 — Porte de calme tenue et porte GPU C44 vivante

**Accord utilisateur (27/10, en chat).** « Oui : prépare le lot suivant. Porte de calme tenue pendant toute la campagne (pause tant que la charge ≥ 4 ou qu'une suite étrangère tourne), puis porte C44 vivante TSL/wasm sur au moins dix tours sur refonte/p0-socle. »

**Prérequis.** C57 fusionné (`d02bbbb`). L'écart vivant wasm/TSL varie d'une campagne à l'autre plus que l'effet cherché :
- porte C51 : Bois 1,042, Brasier 1,039 ;
- C56 : 1,143 et 1,088 ;
- C57 : 0,990 et 1,020.

Pendant C57, la charge en début de tour allait de 4,9 à 8,7, et une suite étrangère s'est inscrite en cours de campagne. Aujourd'hui, la porte de calme n'est vérifiée qu'au départ, par la chaîne détachée.

**But.** Tenir le calme pendant toute la mesure, puis repasser le critère GPU de la porte de bascule sur `refonte/p0-socle`. Ce lot mesure et outille le harnais. Il ne change ni le cœur, ni le rendu, ni les recettes, ni le défaut.

**Porte de calme tenue.** C'est une option explicite `--hold-calm` de `npm run perf:core:trace -- --engine paired`, réservée à la trace. Sans l'option, le comportement est identique.
- **Avant chaque page** : attente, relevée toutes les 15 s, tant que l'une de ces conditions tient :
  - la charge sur une minute est ≥ 4 ;
  - une suite étrangère tourne : `playwright test`, `chrome-headless-shell`, `validate:project`, `cargo … test` ou `rustc`, hors de l'arbre de processus de la campagne ;
  - un autre lot Flame est actif (5199 excepté).

  Chaque pause est consignée : début, durée et raisons.
- **Pendant chaque page** : un relevé toutes les 5 s (charge, suites, lots Flame) est consigné avec la page.
- **Paire écartée** : une paire est écartée entière, puis refaite, dans deux cas :
  - une de ses pages a vu une suite étrangère ou un autre lot Flame ;
  - elle a échoué sur la garde passagère « Horloge non déterministe ».

  Au plus trois essais par paire. Les paires écartées sont gardées à part, avec leurs traces brutes, et n'entrent pas dans les ratios.
- **Plafond** : au-delà de 12 h de pause cumulée, la campagne s'arrête incomplète.
- **Inchangé** : protocole C17/C44 de chaque page, admission `admitTrace`, ordres AB/BA, appariement, seuil C50 (médiane appariée wasm/TSL ≤ 1,03 par recette), verrou 47391, serveur Portly de production.

**Mesure.**
- `npm run perf:core:trace -- --engine paired --rounds 10 --hold-calm`, six recettes × dix paires, sur le build de production de `refonte/p0-socle`.
- Paquet wasm du lot : `FLAME_WASM_PKG=artifacts/refonte/C58/wasm-pkg`, construit sans changement de `crates/**`.
- Chaîne détachée avec les portes de départ de C57, sur un Mac libre.

**Verdict.** Il porte sur le seul critère GPU de la porte, recette par recette, rapporté avec les pauses, les paires écartées et la charge relevée pendant les pages. Il est comparé à C51, C56 et C57. Les autres conditions restent à leur dernière mesure : parité C49/C50, premier pixel et tests navigateur C44, signalés comme tels. Le défaut reste TSL ; toute bascule demande l'accord de l'utilisateur.

**Fichiers.**
- `scripts/refonte/calm-gate.mjs` (nouveau : verdict pur, table des processus, veille) ;
- `scripts/refonte/engine-campaign.mjs` et `trace-campaign.mjs` (option) ;
- `scripts/refonte/test-calm-gate.mjs`, ajouté à `perf:engines:check` ;
- journal, fermeture v2, `MANIFEST.sha256`.

**Interdits** : `src/**`, `crates/**`, `electron/**`, `baselines/**`, recettes, règles et tolérances de C37, C44, C47 et C50 (seuil, admission, appariement).

**Preuves.**
- `validate:project` avant (C57 `1471560`, arbre identique à `d02bbbb`) et après, cible cargo du lot.
- Test hors GPU de la porte : verdict, exclusion de l'arbre de la campagne, écart et reprise d'une paire, plafond.
- Fumée courte (Bois, deux paires, `--hold-calm`) : elle vérifie le déroulé et ne vaut pas mesure.
- `perf:engines:check` vert.

**Sortie.**
- Tableau des ratios appariés par recette (médiane, étendue), verdict GPU face à 1,03.
- Pauses (nombre, durée cumulée, raisons), paires écartées, charge pendant les pages.
- Comparaison avec C51, C56 et C57 sur le Bois et le Brasier, avec les limites.
- Aucune bascule appliquée.

**Résultat.** [Journal C58](journal/C58.md) : calme tenu sans paire écartée (31 pauses, 14,5 min), mais porte GPU en échec 2/6 : Bois 1,064, Torche 1,050, Brasier 1,074, Lance 1,032 ; écart plus grand qu'en C51, avec Chrome 156 et le code non séparés. Aucune bascule.

## Lot C59 — Porte C44 vivante sur l'arbre C51 sous Chrome 156

**Accord utilisateur (28/10, en chat).** « Oui : prépare C59, porte C44 vivante avec --hold-calm sur l'arbre C51 (4cc2201) sous Chrome 156, pour séparer le navigateur du code. »

**Prérequis.** C58 fusionné (`955ccd6`). La porte GPU vivante est passée de 4/6 en C51 à 2/6 en C58 :

| Recette | C51 (26/10) | C58 (28/10) |
| --- | ---: | ---: |
| Bois | 1,042 | 1,064 |
| Torche | 0,992 | 1,050 |
| Brasier | 1,039 | 1,074 |
| Lance | 0,978 | 1,032 |

Entre ces deux campagnes, deux choses ont changé ensemble :
- **Chrome** : 155.0.8059.86 en C51, 156.0.8078.48 depuis C56 ;
- **le code** : bûche modélisée du Bois (C55), outils de banc C54, C56 et C57.

C58 seul ne permet pas de les séparer.

**But.** Mesurer le build de l'arbre C51 sous le Chrome actuel, avec la même porte de calme que C58. Si l'écart de l'arbre C51 grandit sous Chrome 156 comme en C58, la cause est le navigateur ; s'il reste au niveau de C51, ce sont les changements de code. Ce lot mesure. Il ne change ni le cœur, ni le rendu, ni les recettes, ni le défaut.

**Deux bras, même jour, même harnais.**
- **Bras C51** : worktree `C59-c51` sur la branche `refonte/C59-c51`, partie de `4cc2201`. Un seul commit y superpose le harnais de C58, sans toucher au runtime :
  - `scripts/refonte/calm-gate.mjs`, `test-calm-gate.mjs`, `engine-campaign.mjs`, `engine-report.mjs`, `trace-campaign.mjs` ;
  - `scripts/rust/build-wasm.mjs` et `wasm-plugin.mjs`, pour isoler le paquet wasm (C55) ;
  - la ligne `perf:engines:check` de `package.json`.

  Les autres modules importés par le harnais n'ont pas changé depuis `4cc2201`. Cette branche n'est jamais fusionnée. Paquet wasm construit depuis les `crates/**` de `4cc2201` dans `artifacts/refonte/C59/c51/wasm-pkg` ; son SHA-256 est comparé à celui servi en C51 (`9d1c8b03076d…`).
- **Bras actuel** : worktree `C59` sur `refonte/C59`, partie de `refonte/p0-socle`. Il sert de témoin du même jour et répète C58. Paquet `artifacts/refonte/C59/actuel/wasm-pkg`, attendu identique à C58 (`6ae3fe46ed66…`).

**Mesure.**
- Pour chaque bras : `npm run perf:core:trace -- --engine paired --rounds 10 --hold-calm`, six recettes × dix paires, build de production servi par Portly sur un port libre ≥ 5200.
- Chaîne détachée unique : bras C51 puis bras actuel, avec les portes de départ de C58. Fumée courte (Bois, deux paires) sur le bras C51 seulement.
- **Navigateur** : version de Chrome relevée avant et après chaque bras. Si elle change, la chaîne s'arrête et la mesure est écartée.

**Lecture.**
- Ratio apparié wasm/TSL par recette, dans chaque bras, face à 1,03.
- Différence entre les deux bras, recette par recette.
- Temps de chaque moteur d'un bras à l'autre. Ces écarts ne sont pas appariés : ils sont donnés à titre indicatif.
- Comparaison avec C51 et C58.

**Verdict.**
- Le seul critère GPU est remesuré, sur les deux arbres.
- Les autres conditions de la porte de bascule restent à leur dernière mesure et sont signalées comme telles.
- Le défaut reste TSL ; toute bascule demande l'accord de l'utilisateur.

**Fichiers.** Sur `refonte/C59` : le journal, la ligne Résultat de ce brief et `MANIFEST.sha256`. Sur `refonte/C59-c51` : le commit de superposition seul.

**Interdits** : `src/**`, `crates/**`, `electron/**`, `baselines/**`, recettes, et les règles et tolérances de C37, C44, C47, C50 et C58, sur les deux branches. Aucune fusion de `refonte/C59-c51`.

**Preuves.**
- `validate:project` avant (C58 `validate-final.log`, arbre identique à `955ccd6`) et après le journal, sur `refonte/C59`, avec la cible cargo du lot.
- Bras C51 :
  - `npm run build` ;
  - `perf:engines:check` ;
  - le diff de `refonte/C59-c51` contre `4cc2201` ne touche que les fichiers du harnais.
- Versions de Chrome avant et après chaque bras.
- Fumée : elle vérifie le déroulé et ne vaut pas mesure.

**Sortie.**
- Pour chaque bras : tableau des ratios appariés (médiane, étendue) et verdict face à 1,03.
- Pauses, paires écartées, charge pendant les pages.
- Attribution entre navigateur et code, recette par recette, avec ses limites.
- Aucune bascule appliquée.

**Résultat.** [Journal C59](journal/C59.md) : dans le même état de machine, arbres C51 et actuel équivalents à 0,022 près (Bois 1,029 et 1,029, Brasier 1,034 et 1,040) ; le code n'explique pas l'écart et la hausse de C58 ne se reproduit pas. Porte GPU en échec 5/6 sur les deux arbres ; un même arbre varie jusqu'à 0,075 selon l'état de la machine. Aucune bascule.

## Lot C61 — Occupation GPU dans la porte de calme et bras comparables

**Accord utilisateur.** Brief demandé en chat après la fusion de C59 (« Oui, rédige-le », sur la question d'ajouter l'occupation GPU à la porte de calme). L'exécution attend un accord séparé.

**Prérequis.** C59 fusionné (`d15c3cc`). Dans le même état de machine, les arbres C51 et actuel sont équivalents à 0,022 près. Mais un même arbre varie jusqu'à 0,075 d'un bras à l'autre, avec des paliers de temps GPU que la porte C58 ne voit pas :

| Recette | C51-1 | Actuel-1 | C51-2 | Actuel-2 |
| --- | ---: | ---: | ---: | ---: |
| Bougie, TSL (ms) | 10,59 | 4,52 | 7,04 | 7,03 |
| Brasier, TSL (ms) | 16,19 | 10,39 | 11,76 | 11,69 |

Un seuil à 3 % ne peut pas être jugé tant que l'état de la machine déplace les ratios de 7 %. La cause de ces paliers n'est pas établie : l'occupation du GPU par d'autres processus est une hypothèse, pas un résultat.

**But.** Voir l'état du GPU pendant une campagne, refuser de comparer deux bras faits dans des états différents, et ne bloquer une page sur l'occupation que si celle-ci explique bien les paliers. Ce lot outille et mesure. Il ne change ni le cœur, ni le rendu, ni les recettes, ni le défaut.

**Source de l'occupation.** `ioreg -r -d 1 -w 0 -c IOAccelerator`, champ `Device Utilization %` de `PerformanceStatistics`. Essayé le 4 novembre sur le Mac M4 : sans `sudo`, environ 29 ms par lecture. Huit lectures à 1 s d'écart donnent de 21 à 80 %, machine occupée par d'autres travaux. Le chiffre couvre tout le GPU, sans attribution par processus, et compte la page mesurée elle-même : il ne sert de porte qu'**avant** une page. `powermetrics` demande `sudo` : exclu.

**Partie A — Relevé, sans effet sur la mesure.**
- `calm-gate.mjs` : `parseGpuUtilization(text)` pure, et `gpu` ajouté à `sample()`.
- Champ absent ou `ioreg` en échec : `null`, jamais 0. La campagne continue et le rapport le dit.
- Chaque relevé d'attente et de page porte `gpu`. Le rapport donne le minimum, la médiane et le maximum avant chaque page.
- La charge de `ioreg` est vérifiée : au plus une lecture par relevé, soit 29 ms toutes les 5 s pendant une page.

**Partie B — Bras comparables, sans GPU.**
- Fonction pure `armsGap(a, b)` : plus grand écart relatif des médianes de temps, par recette et par moteur, entre deux `campaign.json`.
- `node scripts/refonte/compare-arms.mjs <a> <b>` imprime l'écart, le verdict et les ratios appariés côte à côte. Il refuse de conclure sur un écart de ratios quand les bras ne sont pas comparables.
- Tolérance proposée : **3 %**. Sur les données de C59 : C51-2/Actuel-2 **1,6 %**, Actuel-1/Actuel-2 38 %, C51-1/C51-2 66 %, C51-1/Actuel-1 134 %. Une seule paire comparable soutient ce chiffre : le journal le dit, et la tolérance est revue avec les nouvelles campagnes.
- Tests sur les quatre `campaign.json` de C59 réduits à des médianes dans `test-calm-gate.mjs`, sans dépendre d'`artifacts/`.

**Partie C — L'occupation explique-t-elle les paliers ?**
1. **Sonde.** Bougie et Brasier, TSL seul, vingt pages, sur la machine telle qu'elle est, sans seuil GPU. Relever pour chaque page l'occupation juste avant et le temps GPU.
2. **Si les paliers suivent l'occupation** : fixer le seuil depuis cette sonde et le consigner, puis ajouter `--hold-gpu`, qui exige `--hold-calm`. Avant chaque page, attendre trois lectures consécutives sous le seuil, à 5 s d'écart. Mêmes pauses, même plafond de 12 h. Aucun seuil n'est fixé à l'avance.
3. **Sinon** : `--hold-gpu` n'est pas ajouté. Les parties A et B restent, et le journal rapporte ce qui a été écarté. Pistes à consigner sans les poursuivre : fréquence GPU, composition de la fenêtre, révision de Chrome.

**Mesure finale.** Arbre courant de `refonte/p0-socle`, `npm run perf:core:trace -- --engine paired --rounds 10 --hold-calm`, plus `--hold-gpu` s'il existe. Trois campagnes en chaîne détachée sous `caffeinate -d -i`, environ 45 min chacune, Mac laissé sans y toucher.
- Portes de départ de C59, version de Chrome avant et après chaque campagne.
- `Flame Legacy`, Codex Computer Use et tout autre agent à l'écran arrêtés avant de lancer.
- Port Portly libre ≥ 5200 vérifié par `portly port` avant la chaîne : C59 a perdu un bras sur un port encore réservé.
- `compare-arms` sur chaque paire de campagnes.

**Lecture.**
- Écarts entre campagnes face à la tolérance, puis ratios par recette face à 1,03.
- Si les trois campagnes sont comparables : médiane des médianes par recette et verdict du critère GPU.
- Sinon : pas de verdict sur le seuil, seulement les états observés.
- Toute modification des règles de la porte de bascule reste une proposition. Le défaut reste TSL ; toute bascule demande l'accord de l'utilisateur.

**Fichiers.** `scripts/refonte/calm-gate.mjs`, `test-calm-gate.mjs`, `engine-campaign.mjs`, `engine-report.mjs`, `trace-campaign.mjs` (aide et option), `compare-arms.mjs` (nouveau), `docs/refonte/journal/C34-closure.json`, `docs/refonte/journal/C61.md`, `docs/README.md`, `project-status.json`, la ligne Résultat de ce brief et `MANIFEST.sha256`.

**Interdits** : `src/**`, `crates/**`, `electron/**`, `baselines/**`, recettes, et les règles et tolérances de C37, C44, C47, C50 et C58. Sans `--hold-gpu`, le protocole de `--hold-calm` reste celui de C58 ; seul le relevé `gpu` s'ajoute. Aucune action sur un processus étranger : la porte attend et consigne.

**Preuves.**
- `validate:project` avant et après ; `perf:engines:check` ; `docs:check`, `scope:check`, `integrity:check`.
- Sonde et campagnes : rapports dans `artifacts/refonte/C61/`.
- `compare-arms` rejoué sur les quatre bras de C59 : mêmes écarts que ce brief.
- Versions de Chrome, pauses, paires écartées, occupation avant chaque page.

**Sortie.**
- Occupation GPU et temps par page : les paliers suivent-ils l'occupation, oui ou non, avec ses limites.
- Pour chaque campagne : tableau des ratios appariés et écarts entre campagnes.
- Verdict du critère GPU s'il est atteignable, sinon états observés.
- Aucune bascule appliquée.

**Rollback.** Revenir les commits du lot : seuls le harnais et sa documentation changent.

**Résultat.** [Journal C61](journal/C61.md) : occupation avant page entre 0 et 12 % sur 400 pages, sans lien avec le temps GPU, `--hold-gpu` non ajouté. Trois campagnes de l'arbre courant, un seul état de machine, paliers de C59 non revus ; campagne 1 non comparable (4,6 % et 3,4 %), donc pas de verdict sur le seuil. Brasier 1,034, 1,033 et 1,025. Tolérance laissée à 3 %. Aucune bascule.

## Festival pyrotechnique (7/11) : des flammes en cadence

**Demande de l'utilisateur (7/11, en chat).** « est-ce qu'on peut imaginer un festival pyrotechnique de flammes animés ? avec une cadence et un peu de tous les effets (même des bolas) ? », puis « Oui, rédige-le » sur le découpage proposé. Ce brief ne lance rien : chaque lot attend un accord séparé.

**But de la série.** Jouer un spectacle écrit à l'avance : des effets posés sur des temps musicaux, dans un seul volume, sur environ trois minutes. Le cœur sait déjà déplacer ses sources à chaque pas ; il lui manque une partition et son lecteur.
- **C62** : partition, lecteur et recette `festival`, avec un premier tableau de bougies.
- **C63** : bolas et lances en mouvement, mesure des délais de montée et de chute.
- **C64** : spectacle complet en cinq tableaux, lecture dans le studio, mesure GPU.

Tout reste **visuel** : ni la cadence, ni les trajectoires, ni l'extinction ne valident un comportement pyrotechnique réel.

**Constats du code au 7/11.**
- `setToolBrushes` ne convient pas : `advanceTools` réécrit `toolBrushes` à chaque pas simulé, donc des brosses posées de l'extérieur sautent au pas suivant. Le lecteur doit tourner dans cette boucle, comme la session d'outils.
- `MAX_BRUSHES` vaut 8, partagé entre recette et outils. Une brosse se met à jour sans envoi de tampon ni nouveau pipeline.
- `SIMULATION_DT` vaut 1/60 et `MAX_SUBSTEPS` 2 : au-delà, le temps est abandonné. La simulation peut donc prendre du retard sur l'horloge murale.
- Grille M, hauteur 3 m, aspect 2 : 1,5 : 1,25 (celui de Lance) : 96 × 80 × 64 cellules de 3,75 cm, soit 3,6 m de large.
- Une recette n'a qu'**une** combustion et un seul écoulement : tous les tableaux les partagent.
- L'éclairage de scène additionne `estimateBrushPower` sur les brosses de recette et d'outils seulement.
- Aucun système de particules trouvé dans le cœur : pas d'étincelles dans cette série.
- `studioAudio` accompagne l'activité visuelle, avec quatre détonations au plus. Il n'y a ni musique ni horloge audio.

**Règles de la série** (en plus des règles communes) :
- **Moteur.** TSL seul. `festival` rejoint `TSL_ONLY_PRESETS` : le moteur wasm la refuse comme `cabane`, et la porte de bascule continue de ne porter que sur les six recettes de parité.
- **Aucun kernel ne change.** Pas de nouvelle passe, pas de shader, pas de storage texture : le lecteur ne produit que des `FlameBrush`. S'il faut toucher à un kernel, arrêter et rapporter.
- **Neutralité des recettes existantes.** Sans partition, `advanceTools` produit exactement les mêmes brosses. `recipes:check` 6/6 (deux passages sous Chrome 156), `dispatchesPerStep` inchangé.
- **Déterminisme.** Le temps de la partition est un compteur entier de pas simulés, multiplié par `SIMULATION_DT`, jamais une somme de flottants ni l'horloge murale. L'état à un pas donné est une fonction pure de la partition et du pas.
- **Invariants.** Aucun readback GPU → CPU dans la boucle ; aucune allocation par pas (emplacements réutilisés, comme `updateReused`) ; `reset()` repart du pas 0 ; `dispose()` reste idempotent. Une valeur non finie arrête le lot.
- **Partition.** Elle vit dans la recette, comme `collapse` : ni sérialisée, ni éditable. Le document de scène reste v1 et accepte `festival` sans nouvelle clé. Pas de recherche dans le temps : un fluide ne se rembobine pas.
- **Aucun personnage**, aucune marque, aucun spectacle existant reproduit.
- **Branche** : `refonte/p0-socle`.

## Lot C62 — Partition, lecteur et recette festival

**Prérequis.** C61 fusionné (`94fc8c3`). Lot sans dépendance à la tolérance entre bras : il ne touche pas à la porte de bascule.

**But.** Écrire une partition, la valider avant toute allocation GPU, et la jouer dans la boucle de simulation. Preuve par un tableau d'ouverture : six bougies qui s'allument une à une sur le temps, puis coupure au noir.

**Partition (`src/core/show/score.ts`).**
- Données pures et versionnées : `version`, `bpm`, `beatsPerBar`, `tableaux`, et des `cues` qui portent un temps en battements, une durée, une voix et les paramètres d'un effet.
- `validateScore(score, domain)` lève en français avant toute allocation. Bornes : `bpm` de 40 à 200, durée totale au plus 300 s, 256 `cues` au plus, valeurs finies, positions dans le domaine.
- **Polyphonie vérifiée statiquement** : jamais plus de `MAX_BRUSHES` brosses actives au même temps. Un dépassement est une erreur de partition, pas une troncature silencieuse.
- Effets de ce lot : `flame` (source fixe avec enveloppe), `gust` (rafale `force`), `cut` (extinction `quench`).

**Lecteur (`src/core/show/session.ts`).**
- `createShowSession(score)`, puis `updateReused(step)` : fonction du pas, aucune allocation, enveloppes de montée et de chute.
- Intégration dans `FlameCore` à côté de la session d'outils. La partition passe avant les outils : `room` devient `MAX_BRUSHES` moins recette moins brosses actives de la partition.
- `estimateBrushPower` inclut les brosses de la partition, sinon le spectacle n'éclaire rien.
- `metrics.show` : pas, battement, tableau, fini ou non. Sans partition, le champ vaut `null`.
- `pause` arrête le compteur avec le temps simulé ; le temps abandonné par `MAX_SUBSTEPS` retarde la partition avec les flammes, jamais l'inverse. Le journal le relève.
- En fin de partition, plus aucune brosse active, sans boucle. `reset()` rejoue.

**Recette `festival`.** Hauteur 3 m, aspect 2 : 1,5 : 1,25, aucune brosse propre, caméra frontale. La combustion part de celle de Lance et s'ajuste dans le lot, avec la valeur retenue au journal.

**Fichiers.** `src/core/show/**` (nouveau), `src/core/FlameCore.ts`, `src/core/presets.ts`, `src/core/engine/select.ts`, le typage de `metrics` dans `src/core/engine/FlameEngine.ts`, les listes de recettes de la persistance et de l'app si les tests l'exigent, `scripts/test-core-show.mjs` (nouveau), `package.json`, `docs/refonte/journal/C34-closure.json`, `docs/refonte/journal/C62.md`, `docs/README.md`, `project-status.json`, la ligne Résultat de ce brief et `MANIFEST.sha256`.

**Interdits** : kernels, `src/core/render/**`, `crates/**`, `electron/**`, `baselines/**`, les six recettes de parité et `cabane`, le moteur wasm hors refus de la recette, toute évolution du document de scène.

**Preuves.**
- `validate:project` avant et après ; `core:check`, `app:check`, `typecheck`, `build`, `docs:check`, `scope:check`, `integrity:check`.
- CPU : même pas, mêmes brosses au bit près ; partitions invalides refusées ; polyphonie ; `reset` ; pause ; aucune nouvelle référence d'un pas à l'autre ; recettes existantes inchangées.
- Navigateur, sous verrou GPU : le tableau se joue en entier sans erreur WebGPU ; `reset` rejoue ; `recipes:check` 6/6.
- Une capture par temps fort, sans valeur de qualification.

**Sortie.** La recette `festival` joue son ouverture à la demande. Ce que le lecteur coûte par pas côté CPU. Combustion retenue. Le look attend le jugement de l'utilisateur.

**Rollback.** Revenir les commits du lot : aucune recette existante ne dépend du lecteur.

**Résultat.** [Journal C62](journal/C62.md) : l'ouverture se joue dans Chrome, six flammes allumées sur le temps, rafale, coupure au noir en moins de 0,34 s. Lecteur à 0,6 µs par pas. Six recettes inchangées : un passage 6/6 identique au bit près aux références, les autres écarts relevant des variantes de Chrome 156, témoin compris. `electron/deepLink.mjs` admet `festival` sur accord de l'utilisateur. Look non jugé.

## Lot C63 — Bolas, lances et délais de montée

**Prérequis.** C62 fusionné, et accord de l'utilisateur sur le look de l'ouverture : la combustion partagée décide de tout le reste.

**But.** Faire bouger le feu et savoir quand il répond. Une flamme réagit après la commande et s'éteint en traînant : une partition juste sur le papier sonne faux à l'image sans anticipation.

**Partie A — Bolas.**
- Effet `bolas` : deux têtes opposées autour d'un moyeu, soit deux brosses `fuel`. Rayon, plan, vitesse angulaire et phase sont donnés par la partition.
- Angle en **forme fermée** du pas, accélérations comprises, pour rester une fonction pure.
- **Capsule balayée** : `a` à la position du pas précédent, `b` à la position courante. À 2 tours/s sur 50 cm de rayon, une tête file à 6,3 m/s, soit 10 cm par pas, 2,8 cellules de grille M : une sphère laisserait des bouffées séparées.
- Comparaison sphère contre capsule en captures, et contrôle de la régularité de l'arc. Le combustible déposé par cellule baisse avec la vitesse : l'ajustement reste dans les paramètres de l'effet et se consigne.
- Figures : miroir, croisement par décalage de phase, accélération sur quatre mesures. Deux bolas, soit quatre brosses.
- Rien de visible hors du feu : ni corde, ni acteur.

**Partie B — Lances.** Effet `lance` : jet orientable par balayage en forme fermée, alternance gauche-droite sur le tempo, à partir de la buse de la recette Lance.

**Partie C — Délais.**
- Pour chaque effet à la grille M : temps entre la commande et 50 % de la luminance du pic, à la montée et à la chute.
- Mesure sur séquences capturées à pas fixes, hors de la boucle de frame, trois répétitions au moins. Le protocole et la dispersion figurent au journal.
- `lead` par effet, fixé depuis cette mesure : le lecteur devance la commande pour que le pic tombe sur le temps. La validation recalcule la polyphonie avec ce décalage.
- Une `cut` se mesure à part : si la chute reste trop lente, le dire. Ne pas renforcer `quench`, ce serait toucher au kernel.

**Fichiers.** `src/core/show/**`, la partition de `festival` dans `src/core/presets.ts`, `scripts/test-core-show.mjs`, un script de mesure des délais avec son entrée npm, `docs/refonte/journal/C34-closure.json`, `docs/refonte/journal/C63.md`, `docs/README.md`, `project-status.json`, la ligne Résultat de ce brief et `MANIFEST.sha256`.

**Interdits** : ceux de C62, plus `FlameCore.ts` hors correction de bug rapportée au journal.

**Preuves.**
- `validate:project` avant et après ; contrôles de C62.
- CPU : trajectoires à la main sur quelques pas, capsule continue entre deux pas, têtes dans le domaine, aucune allocation.
- Navigateur, sous verrou GPU : tableau complet sans erreur, `recipes:check` 6/6.
- Délais : données brutes dans `artifacts/refonte/C63/`, avec le matériel et la grille.

**Sortie.** Tableaux Bolas et Lances jouables. Table des délais par effet avec dispersion, et leurs limites : elle ne vaut que pour cette grille et cette combustion. Le look attend le jugement de l'utilisateur.

**Rollback.** Revenir les commits du lot : `festival` retrouve l'ouverture de C62.

**Résultat.** [Journal C63](journal/C63.md) : tableaux Bolas et Lances jouables après l'ouverture, 88 temps sans erreur WebGPU. Délais mesurés à la grille M (montée / chute) : flamme 0,235 / 0,175 s, bolas 0,318 / 0,249 s, lance 0,149 / 0,119 s, coupure 0,048 s ; avec ces avances, chaque réponse tombe à moins de deux pas du temps. Répétitions identiques au bit près. Capsule balayée deux fois plus lumineuse que les sphères. `recipes:check` 6/6 deux fois, images identiques au bit près. Aucun fichier hors périmètre. Look non jugé.

## Lot C64 — Spectacle complet et lecture dans le studio

**Prérequis.** C63 fusionné, et accord de l'utilisateur sur le look des bolas.

**But.** Jouer les cinq tableaux de bout en bout, depuis le studio, et savoir ce que le bouquet coûte.

**Partie A — Partition.**

| Tableau | Effets | Temps fort |
| --- | --- | --- |
| Ouverture | bougies | allumage une à une, sur le temps |
| Bolas | deux bolas en miroir | croisements, puis accélération |
| Lances | jets en éventail | alternance gauche-droite |
| Vent et fumée | rafales, foyer couvant | respiration, retombée lente |
| Bouquet | brasier, lances, bolas | coupure nette, noir complet |

La fumée et le brasier gardent la combustion unique de la recette. Si elle ne suffit pas, rapporter l'écart : changer la combustion en cours de spectacle est une décision à prendre, pas à glisser dans ce lot.

**Partie B — Studio.**
- Lecture et Recommencer quand `festival` est active, tableau courant affiché. Aucun éditeur.
- Clavier, `aria-pressed`, largeur 375 px, comme le reste du studio.
- Pas de nouvelle option Electron : le studio l'embarque tel quel.
- `studioAudio` continue d'accompagner l'activité, sans musique. Vérifier qu'il tient sur la durée.

**Partie C — Coût.**
- Trois lectures complètes à la grille M, en production, onglet visible, sous `--hold-calm`, avec le temps GPU par tableau et le temps abandonné.
- Si le bouquet dépasse le budget d'image, alléger la partition, jamais le cœur.
- Mesure indicative sur le Mac M4 partagé, sans qualification d'un autre matériel.

**Fichiers.** La partition, `src/app/**` limité à la lecture, les tests associés, un script de mesure, `docs/refonte/journal/C34-closure.json`, `docs/refonte/journal/C64.md`, `docs/README.md`, `project-status.json`, la ligne Résultat de ce brief et `MANIFEST.sha256`.

**Interdits** : ceux de C63, plus la persistance.

**Preuves.**
- `validate:project` avant et après ; contrôles de C62 et `desktop:check`.
- Navigateur : lecture complète, Recommencer en plein bouquet, changement de recette pendant la lecture, aucun état fantôme.
- Electron natif : une lecture, ou une limite écrite si elle n'a pas été faite.

**Sortie.** Spectacle complet jouable. Temps GPU par tableau et temps abandonné. Ce qui manque le plus à l'effet pyrotechnique, à décider avec l'utilisateur.

**Rollback.** Revenir les commits du lot : le studio perd la lecture, `festival` reste la recette de C63.

**Hors série, à ne planifier que sur demande.** Étincelles et particules (nouvelle passe, donc hors de la règle « aucun kernel »), calage sur une musique, combustion variable par tableau, éditeur de partition.

## Feu dirigé (10/11) : lance-flammes porté, sortilèges, maison en bois

**Demande de l'utilisateur (10/11, en chat).** « écris un plan d'amélioration pour l'app que opus exécutera. On peut utiliser les flammes pour faire des sortilèges magiques aussi, mais respectant la physique des flammes, ou diriger un lance flamme comme dans alien, ou faire brûler de façon réaliste une maison en bois. » Ce plan ne lance rien : chaque lot attend un accord séparé. Exécution par Opus seulement, un lot par worktree.

**But du plan.** Donner trois usages au même cœur, sans tricher sur le fluide :
- **Lance-flammes porté** (C66) : la buse est dans la main, on vise en vue subjective dans un lieu clos.
- **Sortilèges** (C67, C68) : des figures de feu lancées par un geste, faites des seules sources et forces du solveur.
- **Maison en bois** (C69, C70) : une maison qui prend feu, se creuse et s'effondre, à partir du combustible solide de C52 et C53.

Tout reste **visuel** : ni un jet, ni un sort, ni un incendie ne valident un comportement réel. L'outil de référence pour l'incendie réel est FDS (NIST), hors projet.

**Ce que « respecter la physique des flammes » veut dire ici.** C'est la règle de tout le plan :
- Un effet n'agit que par les quatre brosses du solveur : `fuel`, `heat`, `force`, `quench`. Le feu qu'on voit est celui que la combustion et l'écoulement produisent.
- Aucun sprite, aucune particule, aucune texture animée, aucune écriture directe dans les champs, aucune flamme qui traverse un solide.
- Un gaz froid ne brûle que s'il rencontre de la chaleur : une veilleuse, une étincelle ou une flamme voisine.
- Chaque effet a un débit de combustible borné, écrit au journal. Un sort ne crée pas de chaleur gratuite au-delà de sa brosse d'allumage.

**Constats du code au 10/11.**
- L'outil `lance` pose sa brosse **au point visé dans le volume** (`tools.ts`), avec une direction tirée de la caméra. La buse n'est pas dans la main.
- `pickWorld` vise un plan vertical passant par la cible de l'orbite. La caméra est en général **hors du domaine** : aucune recette ne se joue de l'intérieur.
- `MAX_BRUSHES` vaut 8, partagés entre recette, partition et outils. Une brosse se met à jour sans nouveau pipeline.
- Le lecteur de partition (C62, C63) sait jouer des effets en forme fermée du pas : flamme, rafale, coupure, bolas en capsule balayée, lance balayée. Un sort peut être une petite partition lancée à la demande.
- Combustible solide (C52, C53) : réserve de bois par cellule, pyrolyse, carbonisation, érosion, 8 groupes d'effondrement au plus. `woodLoad` et les seuils sont **globaux à la recette**.
- Limites connues de la cabane : le toit tombé ne brûle plus, la lumière de scène et l'audio ignorent le feu du bois, les rondins se trouent tard, look jamais jugé.
- Moteur wasm : il ne porte ni `cabane` ni `festival` (`TSL_ONLY_PRESETS`). La porte de bascule ne porte que sur les six recettes de parité.

**Leçons des lots récents, à appliquer.**
- Toute modification de `presets.ts`, `FlameCore.ts` ou `sim/emitters.ts` fait dériver les empreintes des oracles Rust. Les lots qui y touchent listent donc ces fichiers d'empreintes dans leurs fichiers autorisés : `crates/flame-core/assets/{cpu-cases,recipes,sim-cases}.json`, `crates/flame-core/src/scene/reference.json`, `scripts/rust/render-cases.json`. **Seules les empreintes** peuvent y changer ; tout autre écart arrête le lot.
- Une nouvelle recette doit entrer dans la liste blanche de `electron/deepLink.mjs`, sinon `desktop:check` échoue.
- `recipes:check` se juge sur deux passages, avec témoin si un passage échoue (variantes d'image de Chrome 156).
- Les mesures de cadence sont inutilisables quand la machine est chargée (C65). Mesurer sous la porte de calme, et relever la charge.

**Ordre conseillé.**
1. **C66, puis C67, puis C68** : aucun kernel ne change, aucune référence d'image n'est à refaire. Ils peuvent passer avant la mise à jour de three.
2. **Mise à jour vers three r188** (reprise de C65, après le 25 novembre) : elle refait les références d'images et l'éclairage Rust.
3. **C69, puis C70** : ils touchent aux kernels du bois. Les faire après r188 évite de refaire deux fois les références de la cabane.
4. **C71** seulement si un lot bute sur les 8 brosses.

C64 (spectacle complet) reste indépendant de ce plan.

**Règles de la série** (en plus des règles communes) :
- **Moteur.** TSL seul. Toute nouvelle recette rejoint `TSL_ONLY_PRESETS`.
- **Neutralité des six recettes** : `recipes:check` 6/6 sur deux passages, `dispatchesPerStep` inchangé, même graphe TSL quand la recette n'utilise pas la nouveauté.
- **Invariants.** Aucun readback GPU → CPU dans la boucle ; aucune allocation par pas ; quatre storage textures au plus par passe ; `reset()` restaure l'état initial ; `dispose()` idempotent. Une valeur non finie arrête le lot.
- **Document de scène** : il reste v1. Une nouvelle recette y entre sans nouvelle clé.
- **Aucune œuvre reprise** : ni film, ni jeu, ni personnage, ni décor, ni son reconnaissable. « Comme dans Alien » fixe une sensation (vue subjective, lieu clos, jet qui éclaire), pas un décor à copier.
- **Accessibilité** : clavier, `aria`, largeur 375 px et mouvement réduit, comme le reste du studio.
- **Branche** : `refonte/p0-socle`.

## Lot C66 — Lance-flammes porté et recette couloir

**Prérequis.** C63 fusionné. Aucun autre.

**But.** Tenir le lance-flammes : la buse suit la caméra, le jet part de la main, s'allume à une veilleuse, s'écrase sur les parois et éclaire le lieu.

**Partie A — Recette `couloir`.**
- Un lieu clos, long et sombre : domaine d'environ 6 × 2,5 × 2,5 m, soit des cellules de 4 à 5 cm en M. Le journal donne la grille retenue.
- Parois, sol, plafond et quelques obstacles en solides **non combustibles** : montants, conduites, une cloison à mi-longueur percée d'un passage.
- Aucune brosse permanente. Lumière ambiante très basse : le jet est la source de lumière.
- Bords : fermés sur les parois, ouverts aux deux bouts, pour que la fumée s'évacue. À ajuster, valeur retenue au journal.
- Décor original, sans reprise d'un film.

**Partie B — Vue subjective.**
- Caméra **dans le domaine**, à hauteur d'épaule. On regarde au pointeur, on avance et on recule au clavier, sans sortir du domaine ni traverser un solide (test CPU contre les boîtes de la recette).
- Mode réservé aux recettes qui le déclarent (`firstPerson` dans la recette) ; l'orbite reste le mode des autres.
- Mouvement réduit : pas de balancement ni de recul.

**Partie C — Outil porté.**
- La buse est un point fixe du repère caméra : en bas à droite, à 40 cm devant l'œil. La brosse `fuel` est une capsule alignée sur la visée.
- **Capsule balayée** quand la buse bouge, comme les têtes de bolas (C63) : pas de bouffées séparées quand on tourne vite.
- **Veilleuse** : une petite brosse `heat` au bout de la buse, toujours allumée. Le jet sort **froid** (`heat` 0) et s'enflamme à la veilleuse. Si la veilleuse est éteinte, le gaz sort sans brûler : c'est le comportement attendu, pas un défaut.
- **Gâchette** : le débit monte avec la durée d'appui, sur 0,3 s. Vitesse de sortie de 12 à 18 m/s, à régler pour une portée de 3 à 4 m.
- **Réservoir visuel** : une jauge qui se vide et se recharge. Vide, le jet tombe à la veilleuse seule.
- Objet au premier plan : une buse simple et originale, non combustible, rendue par la scène.
- Deux places de brosse au plus (jet et veilleuse).

**Partie D — Studio.** Entrée « Lance porté » dans `ToolDock` quand la recette le permet, jauge, aide clavier. L'audio existant suit déjà l'activité `jet`.

**Fichiers.** `src/core/tools.ts`, `src/core/presets.ts`, `src/core/FlameCore.ts` (caméra dans le domaine, repère de la buse), `src/core/engine/FlameEngine.ts` et `select.ts`, `src/app/**` limité à l'outil, à la vue et à la jauge, `electron/deepLink.mjs` (liste blanche seulement), les tests `scripts/test-core-tools.mjs`, `scripts/test-app-*.mjs` concernés et un script navigateur avec son entrée npm, les fichiers d'empreintes Rust listés plus haut, `package.json`, `docs/refonte/journal/C34-closure.json`, `docs/refonte/journal/C66.md`, `docs/README.md`, `project-status.json`, la ligne Résultat de ce brief et `MANIFEST.sha256`.

**Interdits** : kernels, `src/core/render/**`, `crates/**` hors empreintes, `baselines/**`, les recettes existantes, l'outil `lance` actuel (il reste tel quel pour les autres recettes).

**Preuves.**
- `validate:project` avant et après ; `core:check`, `app:check`, `typecheck`, `build`, `desktop:check`, `docs:check`, `scope:check`, `integrity:check`.
- CPU : la buse suit la caméra ; capsule continue d'un pas au suivant ; caméra bloquée par les solides ; gâchette et réservoir ; aucune allocation par pas ; sans veilleuse, aucune chaleur injectée.
- Navigateur, sous verrou GPU : jet tenu 10 s en balayant le couloir, jet contre une paroi, jet coupé, veilleuse seule ; aucune erreur WebGPU, valeurs finies ; `recipes:check` 6/6.
- Une planche de captures pour l'utilisateur, sans valeur de qualification.

**Sortie.** Un couloir qu'on parcourt lance-flammes en main. Portée et débit retenus au journal. Limites à écrire : pas de gravité sur le jet (le combustible n'est pas un liquide), pas de combustible qui colle aux parois, cadence non qualifiée. Le look attend le jugement de l'utilisateur.

**Rollback.** Revenir les commits du lot : aucune recette existante n'en dépend.

**Résultat.** [Journal C66](journal/C66.md), fusionné le 10/11 : recette `couloir` (144 × 64 × 64, 4,06 cm, TSL seul), vue subjective bloquée par les solides, lance porté (buse en bas à droite à 0,4 m, capsule balayée, veilleuse `heat`, jet froid, gâchette 0,3 s, réservoir 12 s), jauge et touche 8 au studio. Vitesse 18 m/s, débit 60, portée 3,6 m en M ; veilleuse éteinte, aucune chaleur. Aucune erreur WebGPU, valeurs finies. `recipes:check` non 6/6 sous Chrome 157, base comprise : neutralité par construction seulement. Look non jugé.

## Lot C67 — Grimoire : des sorts faits de brosses

**Prérequis.** C63 fusionné. Indépendant de C66.

**But.** Lancer des figures de feu qui obéissent au fluide. Un sort est une **petite partition** (format de C62 et C63) jouée à la demande, placée dans le repère de la visée.

**Mécanique (`src/core/spells/**`, nouveau).**
- `castSpell(id, visée, pas)` instancie la partition du sort ; `sample(pas)` reste une fonction pure du pas depuis le lancer, sans allocation.
- Le lecteur de sorts tourne dans `advanceTools`, après la partition de la recette et avant les outils. Il prend les places que la partition laisse.
- **Pas assez de places** : le sort est refusé, avec un message. Jamais de troncature silencieuse.
- Un temps de recharge par sort, et deux sorts actifs au plus.
- Trajectoires et impacts calculés **sur CPU**, contre le sol, les bords du domaine et les solides déclarés de la recette. Aucun readback.

**Sorts de ce lot.** Chaque ligne donne le mécanisme physique sur lequel le sort s'appuie.

| Sort | Brosses | Ce que fait le fluide |
| --- | --- | --- |
| Boule de feu | 1 `fuel` en capsule balayée, puis l'explosion existante à l'impact | une poche de gaz enflammé avance à 8 m/s et laisse une traînée ; à l'impact, bouffée chaude et souffle radial |
| Mur de flammes | 3 capsules `fuel` au sol, le long du tracé | un front de flammes de 2 à 3 m, tenu 6 s, puis relâché |
| Cercle de feu | 2 têtes `fuel` tournant vite dans le plan du sol (bolas à plat) | la traînée ferme un anneau, comme mesuré en C63 à plus de 2 tours/s |
| Tourbillon | 1 `fuel` au pied, 4 lobes `force` tangents qui tournent autour d'un axe vertical | la rotation étire la flamme en colonne : un tourbillon de feu existe dans la nature |
| Souffle | 3 capsules `fuel` qui s'élargissent, plus 1 `force` | un cône court, allumé par une brosse `heat` à la bouche |
| Étouffement | 1 `quench` en sphère, plus 1 `force` vers le centre | la flamme est aspirée et refroidie ; la fumée reste |

- Le tourbillon tient 5 places : il n'est possible que si la recette en laisse assez. Sinon il est refusé.
- Débit, durée et places de chaque sort dans une table du journal.
- **Avances** : les délais de C63 valent pour le festival. Ici, un sort part au geste, sans temps à tenir ; aucune avance.

**Fichiers.** `src/core/spells/**` (nouveau), `src/core/show/**` si le lecteur doit exposer une transformation de repère, `src/core/FlameCore.ts`, `src/core/engine/FlameEngine.ts`, `scripts/test-core-spells.mjs` (nouveau) et son ajout à `core:check`, un script navigateur avec son entrée npm, les fichiers d'empreintes Rust listés plus haut, `package.json`, `docs/refonte/journal/C34-closure.json`, `docs/refonte/journal/C67.md`, `docs/README.md`, `project-status.json`, la ligne Résultat de ce brief et `MANIFEST.sha256`.

**Interdits** : kernels, `src/core/render/**`, `crates/**` hors empreintes, `electron/**`, `baselines/**`, les recettes existantes, `src/app/**` (c'est C68).

**Preuves.**
- `validate:project` avant et après ; contrôles de C66.
- CPU : même pas, mêmes brosses ; trajectoire et impact de la boule à la main ; lobes du tourbillon tangents et équilibrés (somme des forces nulle) ; refus quand les places manquent ; recharge ; `reset()` efface les sorts ; aucune allocation ; sans sort lancé, `advanceTools` produit les mêmes brosses qu'avant.
- Navigateur, sous verrou GPU : chaque sort lancé depuis la façade sur le Brasier et sur une scène vide ; valeurs finies ; `recipes:check` 6/6.
- Une capture par sort, sans valeur de qualification.

**Sortie.** Six sorts jouables par l'API. Ce que le lecteur coûte par pas. Limites à écrire : pas de couleur magique (la couleur vient du corps noir), pas de sort qui flotte sans combustible, tourbillon dépendant des places libres. Le look attend le jugement de l'utilisateur.

**Rollback.** Revenir les commits du lot.

**Résultat.** [Journal C67](journal/C67.md), fusionné le 10/11 : six sorts (`src/core/spells/`) joués par `castSpell(id, { origin, point })`, faits des seules brosses ; lecteur après la partition et avant l'outil porté et les outils, places réservées sur toute la durée du sort, deux sorts actifs, recharge, refus avec message ; trajectoire et impacts sur CPU. Coût du lecteur 2 à 3,5 µs par pas (CPU). Chaque sort lancé sur le Brasier et dans le couloir (scène vide), valeurs finies, aucune erreur WebGPU. `recipes:check` 6/6 deux fois, 72 images identiques à C72. Look non jugé.

## Lot C68 — Gestes, studio et recette arène

**Prérequis.** C67 fusionné, et accord de l'utilisateur sur le look des sorts.

**But.** Lancer les sorts à la main, dans un lieu fait pour eux.

**Partie A — Gestes.**
- Reconnaissance sur CPU du tracé du pointeur, sans bibliothèque : appui maintenu puis relâché (boule de feu, chargée par la durée), trait (mur), boucle fermée (cercle), spirale (tourbillon), balayage court (souffle), double appui (étouffement).
- Chaque geste a un **équivalent clavier** (touches 1 à 6, visée au pointeur ou aux flèches).
- Un geste non reconnu ne lance rien et le dit.

**Partie B — Studio.**
- Un panneau « Grimoire » dans `ToolDock` : sorts, recharge, places libres. Le tracé du geste s'affiche pendant le dessin, en surimpression DOM, pas dans le volume.
- Retour audio par l'activité existante ; aucune musique.

**Partie C — Recette `arene`.** Une cour sombre : dalle, quatre piliers de pierre (solides non combustibles), deux braseros faibles pour l'éclairage et l'allumage. Brosses permanentes : 2 au plus, pour laisser 6 places aux sorts.

**Fichiers.** `src/app/**` limité au grimoire et aux gestes, `src/core/presets.ts`, `src/core/engine/select.ts`, `electron/deepLink.mjs` (liste blanche seulement), les tests `scripts/test-app-*.mjs` concernés et un test des gestes, les fichiers d'empreintes Rust listés plus haut, `package.json`, `docs/refonte/journal/C34-closure.json`, `docs/refonte/journal/C68.md`, `docs/README.md`, `project-status.json`, la ligne Résultat de ce brief et `MANIFEST.sha256`.

**Interdits** : ceux de C67, plus `src/core/spells/**` hors correction de bug rapportée au journal.

**Preuves.**
- `validate:project` avant et après ; contrôles de C66.
- CPU : chaque geste reconnu sur des tracés enregistrés, y compris bruités ; tracés ambigus refusés ; équivalents clavier.
- Navigateur : les six sorts lancés au geste et au clavier dans l'arène ; changement de recette pendant un sort, aucun état fantôme ; largeur 375 px.
- Electron natif : une séance, ou une limite écrite si elle n'a pas été faite.

**Sortie.** Une arène où l'on lance six sorts à la main. Taux de reconnaissance sur les tracés de test. Le look attend le jugement de l'utilisateur.

**Rollback.** Revenir les commits du lot.

**Résultat.** [Journal C68](journal/C68.md), fusionné le 10/11 : gestes reconnus sur CPU sans bibliothèque (`src/app/gestures.ts`), touches 1 à 6 actives quand le grimoire est l'outil courant (G l'ouvre), panneau Grimoire (sorts, recharge, places libres), tracé en surimpression DOM ; recette `arene` (4,2 × 2,8 × 4,2 m, 96 × 64 × 96 en M, quatre piliers, deux braseros, 2 brosses permanentes, poussée 6,5 : tourbillon jusqu'à 2,56 m), TSL seul. Reconnaissance 2 152/2 160 (99,6 %) sur tracés synthétiques, 15 tracés ambigus refusés. Navigateur : six sorts au geste et au clavier dans l'arène, réinitialisation lue avant tout lancer (0 sort actif), changement de recette sans état fantôme, 375 px sans débordement. `recipes:check` 6/6 deux fois, 72 images identiques à C72. Écarts : boule non chargée en puissance (`castSpell` sans charge, hors périmètre), Electron natif non essayé. Look non jugé.

## Lot C69 — Maison en bois : structure et matériaux

**Prérequis.** C53 fusionné, mise à jour de three terminée (ou décision écrite de l'utilisateur de ne pas l'attendre), et **jugement de l'utilisateur sur le look de la cabane**, jamais rendu : ce lot en hérite tous les réglages.

**But.** Passer de la cabane en rondins à une maison : ossature, bardage, plancher, toit, ouvertures. Le feu y trouve des bois d'épaisseurs différentes et un tirage par les ouvertures.

**Partie A — Recette `maison`.**
- Une pièce et un comble, environ 4 × 3 × 3,5 m, porte et deux fenêtres ouvertes.
- Ossature en poteaux et poutres, bardage en planches, plancher du comble, toit à deux pans.
- **Épaisseur minimale : deux cellules.** En M, une planche fait donc 8 à 10 cm : c'est épais, et le journal le dit. Mesurer aussi en L, où la cellule tombe vers 4 cm, et donner le coût.
- Allumage par une brosse **temporaire** (corrige la flamme permanente de la cabane), ou par un outil.

**Partie B — Matériaux par solide.** Aujourd'hui `woodLoad` est global. Le rendre réglable par solide :
- une **charge** par solide (bois épais ou mince), écrite dans la rasterisation de la réserve au chargement ;
- une **humidité** par solide, qui retarde l'échauffement ;
- kernels inchangés si la charge suffit ; si l'humidité exige un terme dans la pyrolyse, le changement porte son miroir CPU et son test.

**Partie C — Tirage.** Vérifier ce que le solveur donne déjà : air aspiré par la porte, fumée sortant par le haut des fenêtres, couche chaude sous le plafond qui allume le plancher du comble. Ne rien scripter : si un de ces comportements manque, le rapporter avec une capture.

**Fichiers.** `src/core/presets.ts`, `src/core/sim/solids.ts`, `src/core/sim/solidFuel.ts`, `src/core/sim/FlameSolver.ts` limité au combustible solide, `src/core/engine/select.ts`, `electron/deepLink.mjs` (liste blanche seulement), `scripts/test-core-sim.mjs` et les tests du bois, un script navigateur avec son entrée npm, les fichiers d'empreintes Rust listés plus haut, `package.json`, `docs/refonte/journal/C34-closure.json`, `docs/refonte/journal/C69.md`, `docs/README.md`, `project-status.json`, la ligne Résultat de ce brief et `MANIFEST.sha256`.

**Interdits** : `src/core/render/**` hors lecture du champ de bois déjà en place, `crates/**` hors empreintes, `baselines/**`, les six recettes de parité, le studio.

**Preuves.**
- `validate:project` avant et après ; contrôles de C66.
- CPU : charge et humidité par solide dans le miroir ; bilan de combustible de C52 tenu ; `reset()` exact ; `cabane` inchangée au bit près dans ses tests.
- Navigateur, sous verrou GPU : 600 s simulées en M, relevés de bois restant et de chaleur hors boucle ; valeurs finies ; `recipes:check` 6/6 ; la cabane rejouée, sans écart.
- Coût : temps par pas de la maison en M et en L, sous la porte de calme, charge relevée.
- Une planche de captures (allumage, embrasement de la pièce, feu au comble).

**Sortie.** Une maison qui prend feu de proche en proche. Durées relevées, sans valeur physique. Limites à écrire : épaisseurs imposées par la grille, pas de vitrage, pas de mobilier, rien ne tombe encore. Le look attend le jugement de l'utilisateur.

**Rollback.** Revenir les commits du lot : `cabane` ne dépend pas des paramètres par solide tant qu'elle ne les déclare pas.

## Lot C70 — Incendie complet : effondrements, braises et lumière du bois

**Prérequis.** C69 fusionné, et accord de l'utilisateur sur le look de la maison.

**But.** Aller jusqu'au bout de l'incendie : la maison se creuse, s'effondre par étapes, et les décombres finissent en braises.

**Partie A — Effondrements.**
- Groupes pour chaque pan de toit, le faîtage, le plancher du comble, les linteaux et deux pans de mur. La limite de 8 groupes passe à 16 si nécessaire ; le tampon de réduction grandit en proportion, et le journal donne le coût.
- **Éboulis qui brûlent** : aujourd'hui le toit tombé ne brûle plus. Les éboulis reçoivent le bois restant de leur groupe, au lieu d'une charge fixe.
- Toute la décision reste sur GPU, comme en C53 : aucun readback.

**Partie B — Braises.** Un bois presque épuisé rougeoie longtemps sans flamme : émission faible tirée du champ de bois dans le rendu des solides, sans nouvelle passe de volume.

**Partie C — Lumière du feu de bois.** La lumière de scène ignore le feu du bois. La calculer **sur GPU** : une réduction de la chaleur par région dans un petit tampon, lu par le matériau de scène. Aucune lecture CPU.

**Partie D — Audio : décision à demander.** L'audio est piloté par le CPU, qui ne voit pas le feu du bois. Trois voies, à faire choisir par l'utilisateur avant de coder :
1. laisser l'audio sur les brosses, et l'écrire comme limite ;
2. estimer l'activité sur CPU avec le miroir du bois à très basse résolution ;
3. autoriser une lecture asynchrone d'un tampon de 64 octets, hors de la boucle de frame, deux fois par seconde. C'est une **dérogation à un invariant** : elle exige un accord explicite.

**Partie E — Tout ensemble.** Vérifier que le lance-flammes (outil existant, et outil porté si C66 est fusionné) et les sorts (si C67 est fusionné) allument le bois par la seule chaleur du gaz, et que l'eau éteint une paroi.

**Fichiers.** Ceux de C69, plus `src/core/sim/collapse.ts`, la lecture du champ de bois dans le rendu des solides, la lumière de scène dans `FlameCore.ts`, `docs/refonte/journal/C70.md`.

**Interdits** : ceux de C69, plus toute lecture GPU → CPU sans l'accord de la partie D.

**Preuves.**
- `validate:project` avant et après ; contrôles de C66.
- CPU : miroirs des effondrements étendus ; éboulis chargés du bois restant ; bilan de combustible tenu d'un bout à l'autre.
- Navigateur, sous verrou GPU : incendie complet en M, temps simulé de chaque effondrement relevé hors boucle ; aucune cellule fluide piégée ; valeurs finies ; `recipes:check` 6/6 ; `cabane` rejouée, écarts éventuels expliqués par les éboulis.
- Coût : ticks et réductions à 3 % du pas au plus en moyenne ; pic au tick rapporté.
- Une planche chronologique pour l'utilisateur.

**Sortie.** Une maison qui brûle jusqu'aux braises. Limites à écrire : effondrement par seuil d'appui, sans mécanique ; groupes déclarés à la main ; aucune validation d'incendie réel.

**Rollback.** Revenir les commits du lot : la maison retrouve l'état de C69.

## Lot C71 — Seize brosses (optionnel)

**Prérequis.** Un lot du plan a buté sur les 8 places, avec le cas écrit dans son journal, et l'utilisateur a demandé ce lot.

**But.** Porter `MAX_BRUSHES` de 8 à 16, pour jouer un tourbillon pendant une partition ou plusieurs sorts à la fois.

**Pourquoi c'est un lot à part.** Les brosses sont évaluées dans les kernels pour chaque cellule : le coût touche **toutes** les recettes, et le moteur wasm reproduit le même tableau.
- TSL, miroirs CPU, Rust et WGSL changent ensemble.
- Les oracles Rust sont régénérés, pas seulement leurs empreintes : `crates/**` est dans le périmètre.
- Porte de neutralité : `recipes:check` 6/6 sur deux passages et images identiques au bit près ; temps GPU par pas des six recettes à moins de 2 % d'écart sous la porte de calme, sinon le lot s'arrête et le rapporte.
- Voie de repli à évaluer d'abord : sauter les emplacements inactifs par un compteur de brosses actives.

**Fichiers.** `src/core/sim/emitters.ts`, `src/core/sim/FlameSolver.ts`, `src/core/FlameCore.ts`, `crates/flame-core/**`, les oracles et leurs tests, `docs/refonte/journal/C71.md` et les fichiers de documentation habituels.

**Sortie.** Seize places, six recettes inchangées, coût mesuré. Ou un arrêt motivé.

**Rollback.** Revenir les commits du lot.

## Combustible solide (26/10) : une cabane en rondins qui brûle

**Demande de l'utilisateur (26/10, en chat).** « Oui, rédige le brief du lot combustible solide sur une cabane en bois (étape 1 + étape 2), dans le format des briefs existants. » Ce brief est rédigé, mais aucun lot n'est lancé : chacun attend un accord explicite.

**But de la série.** Aujourd'hui, le bois des recettes est un décor. Les bûches du Bois sont des solides inertes, et le feu vient de brosses de combustible posées autour d'elles. Ces deux lots donnent aux solides une **réserve de bois**. Elle s'échauffe au contact du gaz chaud, libère du combustible gazeux, se carbonise, puis s'épuise. Le feu se propage alors de proche en proche, sans script.
- **Étape 1 (C52)** : propagation et carbonisation sur une géométrie fixe.
- **Étape 2 (C53)** : érosion des cellules consumées et effondrements discrets.

Tout reste **visuel** : ni la vitesse de propagation, ni la durée de combustion, ni un effondrement ne valident un comportement d'incendie réel. L'outil de référence pour l'incendie réel est FDS (NIST), hors projet.

**Règles de la série** (en plus des règles communes) :
- **Moteur.** TSL seul, avec miroirs CPU en TypeScript.
  - Le moteur wasm **refuse explicitement** la recette `cabane` : erreur typée, sans rendu partiel. Le sélecteur de moteur retombe alors sur TSL, avec un message.
  - Le port WGSL est un lot à planifier après C53. D'ici là, la porte de bascule C50 ne porte que sur les six recettes de parité, et le journal le dit.
- **Neutralité stricte des six recettes.** Les nouvelles passes et variantes de shader ne sont construites que pour une recette qui a des solides combustibles. Pour les six recettes existantes :
  - même graphe TSL et même `dispatchesPerStep` ;
  - `recipes:check` 6/6 contre les références C49 ;
  - images identiques au bit près à celles de C49 (`artifacts/refonte/C49/`).

  Un seul écart arrête le lot : le rapporter, sans élargir la règle.
- **Invariants.**
  - Aucun readback GPU → CPU, hors lectures explicites des tests ;
  - aucune voxelisation par frame ;
  - quatre storage textures au plus par passe, avec le compte par passe écrit dans le journal ;
  - aucune allocation par pas ;
  - `reset()` restaure exactement l'état initial du bois, et `dispose()` est idempotent.

  Une valeur non finie arrête le lot.
- **Paramètres.** Ils vivent dans la recette seulement : ni exposés dans le studio, ni sérialisés. Le document de scène reste v1 et accepte la recette `cabane` sans nouvelle clé. Si un test de couverture des paramètres l'exige, déclarer les clés comme non exposées.
- **Branche** : `refonte/p0-socle`.

## Lot C52 — Combustible solide et carbonisation sur une cabane fixe

**But.** Une septième recette, `cabane`, hors parité : une cabane en rondins allumée à un angle. Le feu gagne les murs puis le toit, et le bois noircit derrière le front. La géométrie ne change pas : une cellule consumée reste solide (l'érosion vient avec C53).

**Recette `cabane`.**
- **Domaine** : `worldHeight` 3,0 m, aspect 2 : 3 : 2, bords latéraux et sommet ouverts. `createGridSpec` donne :

  | Tier | Grille | Maille | Largeur |
  | --- | --- | --- | --- |
  | S | 48 × 80 × 48 | 3,75 cm | 1,80 m |
  | M | 64 × 112 × 64 | 2,68 cm | 1,71 m |
  | L | 112 × 160 × 112 | 1,88 cm | 2,10 m |
  | XL | 144 × 208 × 144 | 1,44 cm | 2,08 m |

- **Cabane en rondins**, en solides analytiques (`capsule`, `box`), 64 formes au plus :
  - emprise de 1,0 × 0,8 m, centrée ;
  - murs de six rondins de Ø 10 cm (0,6 m de haut) ;
  - toit à deux pans, faîtage à 1,0 m ;
  - une porte en façade avant (rondins coupés) et une fenêtre latérale ;
  - soubassement en pierre de 5 cm, **non combustible**.

  C'est l'échelle d'une petite cabane de jardin. Les rondins font 3 à 4 cellules en M et 2,7 en S : c'est la limite du budget de cellules, à écrire dans le journal.
- **Allumage** : un petit tas de bûches contre l'angle avant gauche, à l'extérieur (brosse combustible de faible débit, sur un solide combustible). L'outil `etincelle` peut aussi allumer n'importe quel rondin.
- **Rasterisation** : `rasterizeSolids`, étendue à 64 formes, doit rester bornée. Mesurer sa durée en M et en L sur le thread principal. Au-delà de 50 ms en M, la déplacer dans le Worker des obstacles, avec le contrat C5 : annulable, bornée, réponse obsolète ignorée.
- **Aperçu** : aucune image générée dans ce lot. `PREVIEW_ATLAS` admet l'absence d'aperçu pour `cabane` (aperçu masqué), et son test le vérifie. L'image se fera plus tard, par la procédure de `docs/refonte/apercus/`, avec l'accord de l'utilisateur.

**Champ de bois** : nouveau module `src/core/sim/solidFuel.ts` (formules pures) et passe `core/pyrolysis`.
- **Texture** RGBA16F, limitée à la boîte englobante des solides combustibles élargie d'une cellule. Son origine et ses dimensions passent en uniformes. Canaux :
  - `r` : bois restant w ∈ [0, 1] ;
  - `g` : échauffement de surface θ ∈ [0, 1] ;
  - `b` : débit de pyrolyse e ≥ 0 ;
  - `a` : carbonisation c ∈ [0, 1], monotone.
- **Initialisation.** L'occupation combustible R8 (rasterisée avec les seuls solides combustibles) est téléversée une fois dans une `Data3DTexture`. Une passe la recopie dans le champ, multipliée par `woodLoad`, à chaque `reset()`.
- **Pas.** Ping-pong ou recopie : la variante la moins coûteuse, mesurée et justifiée. Son placement dans le pas est aussi justifié dans le journal.
  1. La chaleur vue par une cellule de bois est le maximum de `heat` de ses voisins fluides (6-voisinage).
  2. θ monte vers 1 au taux `heatUpRate` au-dessus de `ignitionHeat`, et redescend au taux `coolDownRate` en dessous. Une conduction légère (`conduction`) diffuse θ vers les voisins de bois, avec un nombre de diffusion plafonné à 0,15.
  3. Les brosses `quench` (outil `eau`) refroidissent le bois comme le gaz : θ ×= exp(−taux · w_brosse · dt).
  4. Si θ ≥ `pyrolysisOnset` et w > 0 : e = `pyrolysisRate` · smoothstep(θ) · min(1, w / ε), puis w −= e · dt. c monte au taux `charRate` · θ.
  5. Une cellule sans voisin fluide n'émet pas : e = 0.
- **Couplage avec la réaction.** Variante de la passe réaction, construite pour `cabane` seulement. Chaque cellule fluide :
  - ajoute `fuelYield` · Σ e (sur ses voisins de bois) · dt à son combustible ;
  - porte sa chaleur au moins à `emberHeat` · smoothstep(e), pour les braises.

  La variante garde trois storage textures : le bois est lu en texture échantillonnée.
- **Bilan.** Le combustible injecté au total ne dépasse jamais `fuelYield` × le bois initial. Un test CPU le vérifie.

**Rendu.**
- Les rondins (`createPropMesh`) lisent le champ de bois à leur position monde. La teinte passe du bois au charbon selon c, et l'émission de braise suit e et θ. Aucun réglage CPU par frame. Un matériau partagé, ou un mesh fusionné, borne les draw calls.
- Le raymarch du volume n'est pas modifié.
- La lumière de scène et l'audio sont estimés sur CPU à partir des brosses : ils ignorent le feu du bois. C'est une limite à consigner. Une estimation GPU sans readback est hors périmètre.

**Fichiers.**
- **Cœur** :
  - `src/core/sim/solidFuel.ts` (nouveau) ;
  - `src/core/sim/FlameSolver.ts` : champ de bois, passes, variante de réaction ;
  - `src/core/sim/solids.ts` : drapeau combustible des formes, rasterisation de l'occupation combustible ;
  - `src/core/presets.ts` : recette `cabane` seulement ;
  - `src/core/FlameCore.ts` : matériau des rondins, allocation et remise à zéro ;
  - `src/core/sim/gridSpec.ts` : estimation mémoire du champ ;
  - `src/core/obstacles/**`, seulement si la rasterisation passe dans le Worker.
- **Moteurs** : `src/core/engine/select.ts` et `src/core/wasm/WasmFlameEngine.ts` (refus typé). `scripts/rust/export.mjs` exporte les six recettes de parité, sans `cabane`. Ses exports sont régénérés, y compris les hachages dans `crates/flame-core/assets/*.json`.
- **Studio** : `src/app/preparationPreview.ts` (aperçu absent admis). La liste des recettes du studio aussi, si elle n'est pas dérivée de `PRESETS`.
- **Tests et docs** :
  - `scripts/test-core-sim.mjs`, `scripts/test-core-persistence.mjs` et les `scripts/test-app-*.mjs` concernés ;
  - le test navigateur unifié de C36, avec un cas `cabane` ;
  - `docs/refonte/journal/C52.md` ;
  - `C34-closure.json`, si la fermeture change ;
  - `MANIFEST.sha256`.
- **Interdits** :
  - `src/core/render/**` (raymarch inchangé), `src/core/sim/combustion.ts`, `src/core/sim/multigrid.ts` ;
  - `crates/**`, hors exports régénérés ;
  - `baselines/**`, les autres recettes, `electron/**` ;
  - `scripts/recipes/config.mjs` : les recettes de parité restent six ;
  - les règles et tolérances de C37, C44, C47 et C50.

**Miroirs et tests.**
- **Formules pures** de `solidFuel.ts`, testées dans `test-core-sim.mjs` : échauffement, refroidissement, pyrolyse, carbonisation monotone, eau, bornes, valeurs finies.
- **Miroir CPU de la propagation**, sur un petit domaine (une rangée de rondins chauffée à un bout) :
  - le front d'allumage avance de façon monotone ;
  - l'eau l'arrête ;
  - la pierre ne s'allume jamais ;
  - le bilan de combustible est respecté ;
  - `reset()` est exact.
- **GPU contre miroir CPU** : un pas de pyrolyse sur petit domaine, dans le test navigateur. La lecture y est explicite, hors boucle, avec une tolérance justifiée (demi-flottants).
- **Neutralité** des six recettes : voir les règles de la série.

**Observation navigateur** (`core.html?preset=cabane&tier=M`, onglet visible, pas fixes) :
- captures à 0, 10, 30, 60, 120 et 240 s simulées, en M et en S ;
- aux mêmes instants, relevés explicites du champ de bois, hors boucle : fraction de rondins allumés, fraction carbonisée, bois restant ;
- attendus visuels, que l'utilisateur jugera : le feu gagne l'angle, monte le long du mur, puis passe au toit. La carbonisation suit le front. Aucune flamme au plafond du domaine avant 60 s. L'eau éteint localement ;
- aucune valeur non finie, un seul device ; `dispose()` et le changement de recette restent propres.

**Coût** (trace C17, Mac libre, verrou GPU) :
- passes du bois ≤ 10 % du pas de simulation en M ;
- cadence du studio sur la cabane en M, mesurée comme C21.

Un dépassement se rapporte avec sa cause ; il n'arrête pas le lot.

**Sortie.**
- Une recette `cabane` qui brûle de proche en proche ; les six recettes inchangées au bit près.
- Une planche de captures pour le jugement de l'utilisateur.
- Un journal (`docs/refonte/journal/C52.md`) avec commandes, horaires, limites (échelle, lumière, audio, wasm absent) et rollback : revenir les commits du lot, dont aucune des six recettes ne dépend.
- Verrou GPU tenu, serveurs Portly arrêtés.

*Amendements du 26/10, après lecture du code et avant les mesures retenues* (détail dans le [journal](./journal/C52.md)) :
- champ de bois en RGBA32F, une perte de bois par pas disparaissant en demi-flottant ;
- coût mesuré par clôtures de file sur des lots de pas, la trace C17 ne séparant pas les passes ;
- `src/app/coreHost.ts`, `src/core-app/bench.ts`, les autres exports Rust et leurs fixtures, `scripts/refonte/c52-cabin-browser.mjs` et son script npm ajoutés au périmètre ;
- `electron/deepLink.mjs` : sa liste blanche n'admettait pas `cabane` (`desktop:check` en échec) ; `'cabane'` y est ajouté le 30/10, sur accord de l'utilisateur (« Oui, l'ajouter ») ;
- tas d'allumage déplacé contre la façade, l'angle n'allumant pas les rondins en M.

## Lot C53 — Érosion du bois consumé et effondrements discrets

**Prérequis.** C52 fusionné, et look de la cabane C52 approuvé par l'utilisateur.

**But.** En C52, une cellule de bois consumée reste solide. Le feu s'éteint donc quand la surface des rondins est épuisée, et la cabane garde sa forme. Ce lot ajoute deux mécanismes :
1. il retire du masque effectif les cellules consumées : le bois intérieur est exposé, et le feu creuse les rondins ;
2. il fait s'effondrer des groupes déclarés (pans de toit, linteau…) quand leurs appuis sont trop consumés.

**Déclenchement sur GPU, sans readback.** Le CPU ne peut pas savoir qu'un appui est consumé sans relire le GPU, ce que l'invariant interdit. Toute la décision reste donc sur GPU : ni reconstruction CPU du masque, ni voxelisation. La géométrie déclarée reste statique ; seul le masque effectif change, et seulement à des instants discrets.

1. **Masque effectif.**
   - Formule : occupation × (non combustible, ou w > `erosionThreshold`) × (groupe non effondré), plus les éboulis des groupes effondrés.
   - Recalculé sur GPU seulement aux ticks d'érosion (`erosionInterval`, 1 s simulée par défaut) et à chaque effondrement. La hiérarchie multigrille des solides n'est reconstruite qu'à ces instants.
   - Une cellule libérée repart avec vitesse et scalaires nuls. Une cellule qui devient solide perd ses scalaires, par la multiplication par le fluide qui existe déjà.
2. **Groupes d'effondrement** : 8 au plus par recette, déclarés dans la recette. Chacun a :
   - des formes membres et des formes d'appui ;
   - un seuil : fraction de bois d'appui restant, par exemple 0,35 ;
   - un pivot et un axe de chute ;
   - des éboulis latents au sol : formes combustibles, rasterisées au chargement, pré-échauffées (θ = 1).

   L'identifiant de groupe de chaque cellule tient dans une texture R8 statique, construite au chargement.
3. **Réduction d'appui.** Une passe somme le bois restant des cellules d'appui de chaque groupe, par atomiques en virgule fixe. Le résultat va dans un petit storage buffer : au plus 8 groupes × 4 mots (somme, somme initiale, drapeau, temps d'effondrement).
   - Le drapeau est monotone : un groupe effondré ne se relève qu'au `reset()`.
   - Aucune lecture CPU.
4. **Rendu.** Les rondins lisent le champ de bois et le drapeau de leur groupe. Aucun réglage CPU par frame.
   - Les fragments d'une cellule érodée sont rejetés : les rondins se trouent.
   - Un groupe effondré chute en 0,8 s environ autour de son pivot (vertex shader, à partir du temps d'effondrement), puis est masqué.
   - Les éboulis apparaissent à la fin de la chute.
5. **Cabane.** Groupes pour les deux pans de toit (appuis : sablières et pignons), le faîtage et le linteau de porte. Selon le côté allumé, le linteau ou le toit tombe en premier : c'est à juger à l'œil.

**Bornes.**
- Au plus 8 effondrements, et un tick d'érosion par seconde simulée.
- Les dispatches ajoutés par tick sont comptés.
- Si une API manque dans Three.js 0.185.1 (atomiques en compute TSL, par exemple), c'est un arrêt du lot.

**Fichiers.**
- Les fichiers du cœur de C52, plus `src/core/sim/collapse.ts` (nouveau : formules pures et déclaration des groupes).
- Tests et docs comme C52, avec `docs/refonte/journal/C53.md`.
- **Interdits** : ceux de C52.

**Miroirs et tests.**
- **Effondrement (CPU)** : deux poteaux portent une poutre. On brûle les poteaux.
  - La poutre tombe quand le seuil est franchi, une seule fois.
  - Les éboulis sont présents.
  - `reset()` rétablit tout.
  - Le masque effectif est identique à celui du miroir.
- **Érosion** : un rondin allumé se creuse cellule par cellule, et le combustible total reste dans le bilan de C52.
- **GPU contre miroir CPU** : un tick d'érosion et un effondrement sur petit domaine, avec lecture explicite dans le test.
- **Neutralité** des six recettes : règle de la série.

**Observation navigateur.** Celle de C52, prolongée jusqu'à 600 s simulées en M.
- Le test relève hors boucle le temps simulé de chaque effondrement, et une planche est préparée pour l'utilisateur.
- Contrôles :
  - aucune cellule fluide piégée sans issue (pression finie) ;
  - aucune explosion de vitesse à l'ouverture d'une cellule ;
  - valeurs finies.

**Coût.** Ticks d'érosion et réduction : en moyenne, 3 % du pas au plus sur 60 s. Le pic au tick est rapporté.

**Sortie.**
- Une cabane qui se creuse et dont le toit s'effondre.
- Un journal (`docs/refonte/journal/C53.md`) avec commandes, horaires et rollback, et ses limites :
  - l'effondrement est déclenché par un seuil d'appui, sans mécanique ;
  - les groupes sont déclarés à la main ;
  - les décors GLB restent non combustibles.
- Verrou GPU tenu, serveurs Portly arrêtés.

## Priorité 0 (24/10) — un socle propre

**Accord utilisateur (24/10, en chat).** « Lance la priorité 0 : sortir le legacy du dépôt (tag legacy-final), activer une CI GitHub Actions sur les contrôles CPU, unifier les tests navigateur et ajouter le banc de non-régression des recettes, en orchestrant Codex. »

**Branche et ordre.**
- Le tag **`legacy-final`** (`8b36334`) conserve tout le legacy.
- Les lots partent de **`refonte/p0-socle`** (lanceur : `codex-lot.sh <lot> refonte/p0-socle`).
- C34 passe seul, car il touche tout le dépôt. Ensuite C35 et C37 tournent en parallèle, puis C36. C36 et C37 utilisent le GPU sous verrou.

## Lot C34 — Sortir le legacy du dépôt

**But.** Le dépôt ne contient plus que Flame Core v2 : cœur, studio, banc, app de bureau, scripts et documentation utiles. Le legacy reste consultable au tag `legacy-final`.

**Périmètre par règle** (remplace la règle commune n° 2 pour ce lot).
- **À conserver**, puis à vérifier par un script :
  - la **fermeture transitive des imports** des entrées `index.html` (studio), `core.html` (banc) et `next.html` (alias) ;
  - le processus Electron (`electron/**`) ;
  - les scripts appelés, directement ou indirectement, par les scripts npm conservés ;
  - les fichiers `public/**` réellement chargés par ces entrées.
  - Calculer cette fermeture par un outil, par exemple le graphe de modules d'un build Vite ou un parcours d'imports, et pas à la main. Joindre la liste au journal.
- **Modules partagés** aujourd'hui sous des dossiers legacy, notamment `src/audio/fireAudio.ts`, `src/volume/blackbody.ts`, `src/diagnostics/buildIdentity.ts` et `src/version.ts` :
  - les **déplacer** vers un emplacement v2 (`src/core/…`, `src/app/…` ou `src/shared/…`) par `git mv`, sans changer leur contenu, sauf les imports ;
  - si un module mélange code utile et code legacy, ne garder que le nécessaire et le dire.
- **À supprimer** :
  - `legacy.html`, `src/main.tsx` et tous les modules hors fermeture ;
  - les scripts et tests legacy, les scripts npm correspondants et leurs dépendances npm devenues inutiles (`package.json`, `package-lock.json` régénéré par `npm install`, sans nouvelle dépendance) ;
  - la documentation legacy (`docs/*.md` hors refonte, `docs/history/**` sauf l'historique utile, `archive/**`, `VALIDATION.md`, etc.) ;
  - `.github/copilot-instructions.md` si elle ne décrit que le legacy.
- **Electron** : retirer l'entrée de menu « Ouvrir le labo legacy », la route `legacy.html` et la gestion legacy des liens profonds. Adapter `desktop:check`, `desktop:native` (C24) et `desktop:packaged` (C31) sans affaiblir leurs autres cas.
- **Build** : entrées Vite réduites à `index`, `core` et `next`, toujours relatives à `config.root` (contrainte C8). Adapter les manifestes de provenance et leurs tests.
- **Documentation et état** :
  - `AGENTS.md` réécrit pour v2 seulement : état, ordre de lecture, invariants du cœur, procédure, conditions d'arrêt, serveurs. Il mentionne le tag `legacy-final`.
  - `project-status.json` réduit à l'état v2. Garder les numéros de schéma s'ils sont contrôlés, ou adapter le contrôle.
  - `scripts/check-doc-contracts.mjs` : ne garder que les contrats v2 ; aucun contrat v2 affaibli.
  - Mettre à jour `README.md`, `START_HERE.md` et `docs/README.md`.
  - Ajouter une entrée `CHANGELOG.md`.
  - Les journaux de refonte (`docs/refonte/**`) restent ; un lien mort vers un fichier supprimé est réécrit vers le tag : `https://github.com/JLG-WOCFR-DEV/Flame-Lab/blob/legacy-final/<chemin>`.
- **Interdits** : modifier le comportement du cœur, du studio ou d'Electron au-delà des déplacements, des imports et du retrait legacy ; tout push et tout tag.

**Vérifications obligatoires** (dans cet ordre, toutes vertes) :
- `npm ci` sur le `package-lock.json` régénéré ;
- `npm run typecheck`, `npm run build`, `npm run core:check`, `npm run app:check`, `npm run desktop:check`, `npm run validate:project` (redéfini sur le périmètre v2), `npm run docs:check` ;
- `node scripts/check-manifest.mjs` après régénération.
- Tests navigateur sur un serveur Portly dédié : `app:browser`, `app:studio`, `app:a11y` et `perf:studio:check`.
- Relever la durée de `validate:project` avant et après.

**Sortie.** Journal C34 :
- chiffres avant/après (fichiers suivis, lignes de code, scripts npm, dépendances, durée de validation) ;
- fermeture des imports conservée ;
- déplacements effectués ;
- tout ce qui a été gardé alors qu'on aurait pu le croire legacy, avec la raison.

## Lot C35 — CI GitHub Actions sur les contrôles CPU (annulé)

**Annulé le 24/10** : « pas de GitHub Actions ». Les contrôles restent locaux. Brief conservé pour mémoire.


**But.** Chaque push et chaque PR exécutent automatiquement les contrôles qui ne demandent pas de GPU, pour attraper les régressions que les fusions locales ont laissé passer.

**Fichiers.** `.github/workflows/**` (remplacer ou retirer `reproducible-build.yml` et `static-contracts.yml` s'ils visent le legacy), `package.json` (script `ci` si utile), `docs/refonte/journal/C35.md`, `README.md` (badge et section CI), `MANIFEST.sha256`. **Interdits** : `src/**`, `electron/**` ; aucune modification des réglages du dépôt GitHub (l'orchestrateur activera Actions).

**À faire.**
1. Un workflow `ci.yml`, déclenché sur `push` et `pull_request` (branches `main` et `refonte/**`) :
   - `ubuntu-latest`, Node de `.nvmrc` avec cache npm, `npm ci` ;
   - `typecheck`, `core:check`, `app:check`, `docs:check`, contrôle du manifeste, `build`, `desktop:check` s'il ne demande ni affichage ni GPU (sinon le séparer et le dire) ;
   - jobs parallèles quand c'est utile ; durée totale visée sous 10 minutes ;
   - aucun secret, permissions minimales (`contents: read`), actions officielles épinglées par SHA.
2. Tester le workflow localement autant que possible (même suite de commandes dans un conteneur ou un shell propre) et noter ce qui ne peut l'être qu'après activation.
3. Documenter ce que la CI **ne** couvre **pas** : GPU, navigateur, Electron natif.

**Sortie.** Workflow prêt. Journal avec les commandes et leur durée locale. Aucun push.

## Lot C36 — Tests navigateur unifiés

**But.** Une seule commande lance tous les tests navigateur du studio, sur un serveur cohérent, avec un rapport unique. Elle remplace les ports par défaut périmés (5203, 5209, 5210, 5230…) et les variables à passer à la main.

**Fichiers.** `scripts/test-app-*.mjs`, `scripts/e2e/**` (nouveau), `package.json`, `docs/refonte/journal/C36.md`, `README.md` (section tests), `MANIFEST.sha256`. **Interdits** : `src/**`, `electron/**`.

**À faire.**
1. Commande `npm run e2e`. Elle :
   - démarre ou réutilise un serveur Portly dédié au dépôt, développement ou aperçu de production au choix (`--build`) ;
   - prend le verrou `acquireCampaignLock` ;
   - lance dans l'ordre `app:browser`, `app:studio`, `app:a11y`, `app:mobile`, l'audio réel (`test-app-audio.mjs --browser`) et les autres tests navigateur existants du studio ;
   - écrit un rapport unique JSON et Markdown dans `artifacts/e2e/<date>/` ;
   - arrête le serveur qu'elle a démarré, et seulement celui-là.
2. Tous les tests lisent la même URL (`APP_URL`, avec pour défaut le serveur choisi par `e2e`), sans port codé en dur.
3. `npm run e2e -- --only a11y,studio` pour un sous-ensemble.
4. Les tests restent **indépendants** : chacun peut encore se lancer seul avec `APP_URL`.

**Sortie.** `npm run e2e` vert deux fois de suite. Journal avec la durée et la liste des tests couverts.

## Lot C37 — Banc de non-régression des recettes

**But.** Détecter automatiquement les régressions de look et de dynamique des six recettes, qu'un réglage peut introduire sans qu'on le voie à 8–12 s. C25 et C27 l'ont montré : feu qui regrandit jusqu'au plafond à 20–40 s, montée trop lente au démarrage.

**Fichiers.** `scripts/recipes/**` (nouveau), `baselines/recipes/*.json` (nouveau, références commitées), `package.json` (`recipes:check`, `recipes:baseline`), `docs/refonte/journal/C34-closure.json` (liste du contrôle de périmètre, régénérée par `node scripts/check-v2-scope.mjs --write`), `docs/refonte/journal/C37.md`, `MANIFEST.sha256`. **Interdits** : `src/**`.

**Méthode imposée.**
1. Pour chaque recette, dans le studio ou le banc, tier M, 1280×900, gouverneur figé à un réglage connu pour que la mesure ne dépende pas de la charge :
   - avancer en **temps simulé** (arrêts aux instants voulus, comme le diagnostic C27) de 0 à **60 s** ;
   - images à 0,5, 1, 2, 3, 5, 8, 12, 20, 30, 40, 50 et 60 s, avec l'interface et l'aperçu masqués.
2. Indicateurs par image, dans une zone propre à chaque recette (calibrée et documentée) :
   - aire de pixels chauds (détecteur C22) ;
   - sommet de la flamme ;
   - **contact avec le plafond du domaine** : flamme ou fumée coupée à plat sur la bordure supérieure projetée du domaine ;
   - aire de fumée ;
   - pour Bougie, Torche et Brasier, présence de bleu à la base.
3. Indicateurs dérivés :
   - temps pour atteindre 50 % de l'aire établie ;
   - aire et sommet moyens sur 40–60 s ;
   - dérive entre 12–20 s et 40–60 s, qui signale une croissance lente ;
   - nombre d'images en contact avec le plafond.
4. `recipes:baseline` enregistre les références de l'état courant, avec une tolérance par indicateur justifiée par la dispersion mesurée sur trois passages. `recipes:check` compare et échoue avec un rapport lisible (planche avant/après des images fautives).
5. **Indépendance du moteur** : le banc ne lit que des images et le temps simulé exposés par le banc ou le studio, jamais des champs internes du moteur TSL. Il accepte une option `--engine <id>` transmise telle quelle à l'URL (`engine=`), sans effet tant que le moteur wasm n'existe pas (C43) : il servira d'oracle de parité au portage (C44).
6. Valider que le banc détecte une régression connue : avec les réglages Bois de C25, avant C27, il doit signaler la croissance tardive et le contact avec le plafond. Faire cet essai par une surcharge temporaire en mémoire, pas en modifiant les recettes.

**Sortie.** Références des six recettes, banc vert sur l'état courant, preuve de détection de la régression C25. Journal avec les tolérances et leur justification. Verrou GPU, serveur arrêté.

## Lot C33 — Banc de couplage feu + eau sur un même GPU (abandonné)

**Abandonné le 24/10 à la demande de l'utilisateur** (« je laisse tomber »). Le lot s'était arrêté sur la dépendance Three.js partagée (commit `1dbb55b` de sa branche `refonte/C33`, non fusionnée). Le brief ci-dessous est conservé pour mémoire.

**Accord utilisateur (24/10, en chat).** « Prépare un banc d'essai de couplage feu + eau (Flame Core v2 + solveur APIC de Water2D sur le même GPU), avec les quatre échanges proposés et une mesure du coût par image, en le confiant à Codex. »

**Question à trancher par mesure.** Peut-on faire tourner le feu de Flame Core v2 et l'eau APIC de Water2D **dans la même page, sur le même `GPUDevice`, couplés dans les deux sens**, avec un coût par image compatible avec 60 fps sur ce Mac ? Ce lot est un **banc**, pas une fusion : le studio et le dépôt Water2D ne changent pas. Tous les effets sont **visuels** : aucune revendication de thermodynamique calibrée.

**Fichiers.**
- `src/coupling-bench/**` (nouveau) et `coupling.html` (nouveau, à la racine).
  - Page de **développement seulement** : ne pas l'ajouter aux entrées de build de `vite.config.ts`, ni aux manifestes de provenance.
- `src/coupling-bench/vendor/water2d/**` : copie du solveur APIC de Water2D, `/Volumes/Dev/Code/Water2D-Linux/src/next/liquid/apic/` et ses dépendances strictement nécessaires (contrats de scène, layout), au commit **`268d9a6`**.
  - `PROVENANCE.md` : chemin, commit, licence MIT, liste des fichiers et adaptations.
  - Entrée dans `THIRD_PARTY_NOTICES.md`.
  - Adapter le moins possible et lister chaque adaptation.
- `scripts/coupling/**` (mesure, tests), `package.json` (scripts `coupling:check`, `coupling:bench`) ;
- `docs/refonte/journal/C33.md`, `MANIFEST.sha256`.

**Interdits.**
- `src/core/**`, `src/app/**`, `electron/**`, le legacy, et **toute écriture dans `/Volumes/Dev/Code/Water2D-Linux`** (lecture seule).
- Le banc consomme Flame Core v2 tel quel. Si un point d'accroche manque dans le cœur, s'arrêter, et le décrire précisément (API, passe, coût) dans le rapport pour l'orchestrateur, sans modifier le cœur.

**Contraintes techniques.**
1. **Un seul `GPUDevice`** pour la page, celui du `WebGPURenderer` de Three.js (r185, version pinée), partagé avec APIC.
   - Vérifier dans les sources installées comment fournir ou récupérer ce device et les `GPUTexture` des champs de `FlameSolver` (`velocity`, `scalars`).
   - Si l'API est absente, **s'arrêter et le rapporter** (condition d'arrêt d'`AGENTS.md`), sans contournement fragile non documenté.
2. **Ordre par sous-pas fixe** (`1/60 s`) :
   1. pas du feu ;
   2. échanges feu → eau ;
   3. sous-pas APIC ;
   4. échanges eau → feu.

   Le documenter.
3. **Domaine commun** en coordonnées monde. Les deux grilles gardent leur résolution. Les échanges rééchantillonnent en monde (trilinéaire ou dépôt de particules) et ne supposent pas des grilles alignées.
4. **Limites WebGPU** : quatre storage textures au plus par passe ; `rgba16float` n'est pas inscriptible en lecture-écriture. Utiliser des champs d'échange intermédiaires (`r32float` ou tampons) possédés par le banc.
5. **Aucun readback GPU → CPU par image.** Les mesures utilisent les timestamps GPU dans un mode explicite (comme le mode trace C17), à basse fréquence.
6. **Lifecycle** : création annulable, `dispose()` idempotent des deux côtés, aucune ressource GPU dans un state React (le banc peut être sans React).

**Les quatre échanges** (formules dans un module pur, miroirs CPU testés par `coupling:check`) :
1. **Eau → feu, occupation et refroidissement.** La fraction de liquide par cellule du feu (dépôt des particules APIC, normalisé) :
   - réduit la chaleur et la réaction là où il y a de l'eau, jusqu'à l'**extinction visuelle** dans une cellule saturée ;
   - freine la vitesse du gaz, comme un obstacle mou.
2. **Feu → eau, chauffage.** Chaque particule porte une température, dans un tampon ajouté par le banc, sans modifier le format APIC si possible. Elle se rapproche de la chaleur du feu échantillonnée à sa position : flux `k·(chaleur − T)` borné, plus un refroidissement lent vers l'ambiant.
3. **Ébullition et évaporation.** Au-delà d'un seuil, une particule perd de la masse, ou est retirée par le mécanisme de réservoir s'il existe. Elle injecte une **source de vapeur** dans la grille du feu, à sa position.
   - La vapeur est rendue comme une fumée claire. Si le cœur n'a pas de canal adapté (`scalars` est plein), utiliser la suie avec un réglage de rendu du banc, et **documenter la limite** (canal vapeur à ajouter au cœur plus tard).
   - Bilan de masse : eau retirée = vapeur injectée, à un facteur d'échelle près documenté. Le vérifier en CPU.
4. **Jet d'eau sur le feu.** Un émetteur de particules APIC orientable : robinet ou impulsion existants de Water2D, sinon un émetteur du banc. Le jet qui traverse les cellules chaudes éteint (échange 1) et produit de la vapeur (échange 3).

**Scènes du banc** (sélection par query `?scene=`) :
- `casserole` : un bac d'eau posé au-dessus d'un feu de bûches (« feu sous l'eau → bout et s'évapore ») ;
- `extinction` : un jet d'eau dirigé sur un feu de bois (« eau sur le feu → l'éteint ») ;
- `temoin-feu` et `temoin-eau` : chaque moteur seul, mêmes réglages, pour isoler le coût du couplage.

**Rendu** : minimal et lisible, sans viser le look final. Volume de feu par `FlameVolumeRenderer`, eau en points ou en surface simple sur le même device, composés dans la même image ou dans un second canevas superposé. La profondeur croisée feu/eau n'est pas exigée ; la documenter si absente.

**Mesures** (`coupling:bench`, Chrome visible, 1280×900, verrou `acquireCampaignLock`) :
- pour chaque scène, à deux tailles (feu S et M ; eau au tier par défaut de Water2D et un tier inférieur) : 5 s de chauffe, 20 s de mesure ;
- temps GPU par section par timestamps : pas du feu, sous-pas APIC, chaque échange, rendu feu, rendu eau ; plus médiane et p95 de l'intervalle rAF ;
- évolution de la masse d'eau et de la vapeur injectée dans `casserole`, et chaleur totale du feu dans `extinction` : relevés CPU des miroirs, ou lectures GPU à basse fréquence en mode mesure uniquement ;
- captures à 2, 8 et 15 s de chaque scène dans `artifacts/refonte/C33/`.

**Sortie.**
- **Journal C33.** Il contient :
  - la conception réalisée ;
  - les adaptations du code copié ;
  - le tableau des coûts par section et par taille ;
  - un **verdict chiffré** : le couplage tient-il 60 fps ? À quelle taille ? Quel est le premier poste de coût ?
  - les limites (vapeur, profondeur, échelles non physiques) ;
  - ce qu'il faudrait ajouter au cœur pour une intégration produit.
- `coupling:check`, `typecheck` et `validate:project` verts. Arrêter tout serveur lancé.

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
| 4 | C14, C15, C16, puis C17, C18 | Objectifs ouverts du bilan au 18/10. |
| 5 | C19, C20 | Consolidation, appareils modestes et tactile. |
| 6 | C21 → C22, puis C23 ∥ C24 | Qualification des critères de sortie. C21 et C22 mesurent le GPU : jamais en parallèle d'un autre lot. |
| 7 | C28 → C29 | Autres navigateurs (mesure GPU sous verrou), puis consolidation documentaire. |
| 8 | C30 ∥ C31, puis C32 | Accessibilité et app de bureau empaquetée en parallèle ; premier chargement après C30 (même `src/app/**`). |
| 9 | C33 (abandonné) | Banc de couplage feu + eau, abandonné à la demande de l'utilisateur. |
| P0 | C34, puis C37, puis C36 (C35 annulé) | Socle : legacy sorti (tag `legacy-final`), CI CPU, tests navigateur unifiés, banc de non-régression des recettes. Branche `refonte/p0-socle`. |
| N1 | C38 ∥ C39 | Refactoring natif, phase 1 : essai S1 (cœur wgpu natif et web) et essai S2 (GPUI contre eframe). Portes chiffrées avant tout portage. |
| N2 | C40 ∥ C37, puis C41 ∥ C42, puis C43, puis C45, puis C44, puis C46, puis C47, puis C48, puis C49, puis C50, puis C51, puis C54, puis C55 (bûches, hors portage) | Phase 2, portage du cœur : fondation et oracle de parité en parallèle (C37 ne touche que `scripts/recipes/**`), rendu et scène en parallèle sur des modules disjoints, façade wasm, instrumentation du banc wasm (C45, ajouté après l'arrêt préalable de C44), puis parité. C36 se place quand le GPU est libre. C46 corrige la profondeur de scène TSL trouvée par C44 et renouvelle les références. C47 compare des ensembles de trajectoires perturbées pour les recettes chaotiques. |
| F1 | C52, puis C53 | Combustible solide : TSL et miroirs CPU seuls, six recettes inchangées au bit près. C53 attend l'accord de l'utilisateur sur le look de C52. Port WGSL à planifier ensuite. |
| F2 | C62, puis C63, puis C64 | Festival pyrotechnique : partition et lecteur, TSL seul, aucun kernel. Chaque lot attend l'accord de l'utilisateur sur le look du précédent. |
| F3 | C66, puis C67, puis C68 ; three r188 ; puis C69, puis C70 ; C71 optionnel | Feu dirigé : lance-flammes porté, sortilèges, maison en bois. TSL seul. C66 à C68 ne touchent aucun kernel ; C69 et C70 touchent au bois et passent après la mise à jour de three. Chaque lot attend un accord séparé. |

`package.json` est partagé (C1, C4 et C7 ajoutent des scripts). L'orchestrateur résout ces conflits mineurs à la fusion.

## Lot C74 — Prototype brasero et palette 3D

**Autorisation, 16 novembre 2026.** « vas-y, fais le prototype en 3D avec le
brasero et la palette manipulable à la souris ». Entrée de développement dédiée
`palette.html`, scène procédurale originale, simulation volumique TSL existante.

**Périmètre.** `src/palette/**`, entrée HTML, option explicite d'obstacle mobile
dans `FlameSolver.ts`, formules TSL et miroirs CPU `sim/movingObstacle*.ts`,
tests CPU/navigateur, script npm, fermeture C34, documentation et manifeste.
Les exports Rust `recipes.json` et `sim-cases.json` sont régénérés pour leur
empreinte de `FlameSolver.ts` ; les données des recettes et cas restent identiques.
La palette est une boîte orientée animée par uniformes : pas de voxelisation
par frame, pas de nouveau stockage GPU ni de readback dans la boucle.
Le solveur sans cette option garde ses graphes de shaders. Aucun changement de
format de scène, de façade `FlameCore`, du studio, du moteur wasm ou d'Electron.

**Vérification.** Géométrie et mouvement borné sur CPU ; convergence multigrille
sur des obstacles inclinés ; Chrome visible pour souris, caméra, clavier,
pause, comparaison avec/sans obstacle, champs échantillonnés finis, vitesse de
paroi GPU/CPU et destruction du device. Les readbacks du banc sont faits à
l'arrêt seulement. Contrôles du projet avant/après et build habituel.

**Résultat et rollback.** Voir [C74](journal/C74.md). Effets visuels uniquement ;
le manche est décoratif, la lame seule interagit. Supprimer l'option au constructeur
retrouve le solveur ordinaire ; revenir le commit du lot retire le prototype et
ses miroirs ensemble.

**Suite C74, 17 novembre 2026.** Après validation utilisateur du prototype,
demande de compromis réalisme/fluidité dans les options : trois profils de rendu
dans `src/palette/`, sans changement de kernel, du pas de simulation ou de format
sérialisé. Équilibré conserve les réglages initiaux ; Fluide baisse la résolution
du rendu, le nombre de pas du raymarch et le plafond de densité de pixels ;
Détaillé augmente résolution et échantillonnage. Contrôle natif accessible dans
`palette.html`, campagne C74 étendue avec `PALETTE_QUALITY=1`, mesures aller/retour
et conservation de la simulation/device/pose. Résultats dans le même journal.

## Image et usage (25/11) : pistes tirées d'EmberGen

**Autorisation, 25 novembre 2026.** Après lecture du
[bilan du 25 novembre](BILAN_EMBERGEN_2026_11_25.md) : « Je prends tes conseils, tu
fais valider par astra et tu codes avec Sol, Astra, Opus, et Fable selon les
besoins. Commit push merge et mets à jour le site web ». Les conseils acceptés :
lots C75 à C80 dans cet ordre, portage Rust/wasm gelé, rangement des branches.

**Règles de la série** (en plus des règles communes et d'`AGENTS.md`) :
- **Moteur.** TSL seul. Le wasm est gelé : aucune parité à tenir, aucune porte à
  repasser. `npm run validate:project` reste vert ; les empreintes exportées vers
  Rust sont régénérées (`npm run rust:export`) quand un fichier suivi change, et
  le code Rust n'est touché que si cet export l'exige, ce que le journal consigne.
- **Rollback par réglage.** Toute nouveauté d'image a une valeur neutre qui rend
  l'image d'avant. Avec cette valeur, le lot prouve `recipes:check` 6/6 sur deux
  passages contre les références de sa base, avant de régler les recettes.
- **Références.** Un lot qui change l'image refait `baselines/recipes`
  (`npm run recipes:baseline`) et livre, sous `artifacts/refonte/<lot>/`, des
  paires avant/après aux mêmes instants simulés pour le Bois, le Brasier, la
  Torche et la Fumée. Un lot qui ne doit pas changer l'image prouve
  `recipes:check` 6/6 sur deux passages.
- **Coût.** Temps GPU par passe mesuré avant et après, onglet visible, verrou de
  campagne tenu (`acquireCampaignLock`, `scripts/refonte/flame-server-guard.mjs`),
  charge de la machine consignée. Une mesure sous charge est dite telle.
- **Invariants.** Aucun readback GPU → CPU dans la boucle ; aucune allocation
  par pas ; quatre storage textures au plus par passe ; `reset()` restaure l'état
  initial ; `dispose()` idempotent ; miroir CPU testé pour chaque formule.
- **Document de scène** : il reste v1. Un nouveau réglage y entre comme
  surcharge optionnelle bornée, neutre quand elle est absente (précédent C48).
- **Studio** : des boutons et des curseurs simples, clavier, `aria`, largeur
  375 px, mouvement réduit. Pas de geste à dessiner, pas de refus faute de place.
- **Serveurs** : Portly, un port par lot (C75 5401, C76 5402, C77 5403, C78 5404,
  C79 5405, C80 5406), cache Vite `node_modules/.vite-<lot>`, serveur arrêté en
  fin de lot. Ne jamais toucher à `Flame Lab Volume` (5199).
- **Branche d'intégration** : `refonte/p0-socle`. Chaque lot commite sur la
  branche de son checkout, sans pousser ; l'orchestrateur fusionne et pousse.
- **Relecture** : chaque lot est relu par Astra avant fusion, images comprises.

**Réserves d'Astra retenues (relecture du plan, 25 novembre).**
- **Contrat Rust.** `FlameRenderParams` côté Rust refuse les champs inconnus et
  le catalogue exporté est embarqué dans le moteur wasm. Un réglage neuf ne
  rejoint donc pas l'export : `scripts/rust/export.mjs` projette les recettes
  sur le contrat gelé, ou le réglage reste interne au rendu TSL.
- **Ordre de composition, commun à C77 et C79**, en HDR linéaire :
  `scène × (1 − α du volume) + volume + braises`, puis halo, puis transformation
  de sortie, une seule fois. Les braises sont atténuées par la fumée située
  entre l'œil et elles, pas par celle qui est derrière.
- **Références.** Le détecteur de fumée de `scripts/recipes/analysis.mjs` exige
  une faible chromaticité : une fumée réchauffée peut sortir de `smokeArea`
  sans perdre de densité. C75 ajoute un contrôle de couleur près du feu et
  garde une zone haute témoin.
- **Les images de référence sont rendues à l'échelle 0,5 et 96 pas** : une part
  de la mollesse vient du sous-échantillonnage, à séparer du reste dans C76.

## Lot C75 — Fumée éclairée par le feu, bords de domaine fondus

**Prérequis.** Aucun.

**But.** La fumée proche des flammes prend leur couleur, et le panache ne
dessine plus la boîte de simulation.

**Constat.** Dans `FlameVolumeRenderer.ts`, la diffusion ne reçoit que la
lumière clé et l'ambiante ; le feu n'éclaire que le décor, par une lumière
ponctuelle estimée sur CPU. Le volume de lumière RGBA16F en demi-résolution
n'écrit que son canal R. Les éponges de C48 sont à 0 dans toutes les recettes.

**Partie A — Lueur du feu dans la fumée.** Collecte directe dans la passe de
lumière existante, sans historique d'une image à l'autre : par voxel de
demi-résolution, une moyenne pondérée de l'émission chaude sur un petit
voisinage symétrique fixe, écrite comme un scalaire dans le canal G. Les canaux
B et A restent libres pour C76. Le raymarch ajoute
`teinte du feu × G × σ_t × albédo` à la source. Réglages : intensité (0 = image
d'avant) et rayon court en cellules. Les échantillons hors domaine valent
zéro ; le masque des solides est contrôlé sur le trajet de chaque contribution,
pas seulement à l'arrivée.

**Partie B — Bords.** Un fondu **au rendu seulement**, avec son propre
interrupteur : sur les faces ouvertes, l'extinction et les termes sources
reviennent progressivement à zéro, et le calcul d'ombre applique la même
densité visuelle. Le sol, le plafond fermé du Couloir et ses parois ne sont
jamais fondus. Les éponges de C48 restent à 0 : elles changent la dynamique, et
C48 a vu le Brasier sortir de ses seuils avec elles.

**Isolement.** Comparer lueur seule, fondu seul, puis les deux.

**Fichiers.** `src/core/render/**`, `src/core/presets.ts` pour les réglages des
recettes, `src/core/persistence/sceneDocument.ts` pour les bornes,
`src/app/parameters.ts` si un réglage est exposé, les tests du rendu, les
références, les empreintes exportées, le journal, l'index, l'état et le manifeste.

**Preuve.** Miroirs CPU dans `flameShading.ts` et tests ; neutralité à réglages
nuls ; coût par passe ; paires avant/après ; nouvelles références.

## Lot C76 — Netteté sous-voxel

**Prérequis.** C75, sur la même branche de travail.

**But.** Des langues de flamme et des volutes plus nettes, sans changer la
simulation.

**D'abord mesurer.** Sur un même champ, comparer l'échelle de rendu 0,5 et 1,
puis le poids temporel 0 et 0,8, une variable à la fois : une part de la
mollesse vient du sous-échantillonnage et se règle sans code.

**Proposition.** La passe de lumière écrit en B et A la chaleur et la suie
moyennées sur le bloc 2 × 2 × 2. Le raymarch lit ces basses fréquences à la
même coordonnée déplacée que les scalaires fins et calcule
`fin + gain × (fin − bas)`, borné en bas **et en haut**. Réglage de gain
(0 = image d'avant). Le critère d'occupation du saut d'espace vide devient
conservateur pour le gain retenu : comparer saut activé et désactivé.

**Fichiers.** Ceux de C75.

**Preuve.** Celle de C75, plus un contrôle du scintillement sur une séquence
d'au moins soixante images consécutives, pas sur une image isolée.

## Lot C77 — Braises

**Prérequis.** Aucun pour le développement ; C76 fusionné avant d'activer les
braises dans une recette de référence.

**But.** Des braises qui montent avec l'air chaud au-dessus du bois.

**Proposition.** Quelques milliers de particules au plus, tenues dans deux
textures de stockage préallouées en ping-pong (état complet dans chacune),
avancées à pas simulé fixe par une passe de calcul qui lit le champ de vitesse
du solveur. Elles naissent de candidats proches des brosses de combustible,
validés par la réaction locale, et du bois qui brûle quand la recette en a ;
elles vivent quelques secondes et refroidissent. Redémarrage déterministe.

**Dessin.** Des quads instanciés dans une passe HDR dédiée, testés contre la
profondeur opaque de la scène, colorés par la table du corps noir, multipliés
par la transmittance de la fumée entre l'entrée du volume et la braise (courte
intégration de suie par braise). Leur radiance s'ajoute une seule fois, avant
le halo, par une couture unique du rendu (`radiance supplémentaire`), que
l'export de C79 reprendra. Débit par recette, 0 = aucune passe ajoutée et
image identique.

**Fichiers.** Un module neuf `src/core/embers/`, la couture dans
`FlameVolumeRenderer.ts` limitée à la composition, le branchement dans
`FlameCore.ts`, `presets.ts` pour le débit des recettes, tests, journal.

**Preuve.** Miroir CPU de l'intégration ; `reset()` et `dispose()` testés, y
compris après des changements répétés de recette ; neutralité à débit nul ;
coût GPU ; une même braise devant, au milieu et derrière une couche de fumée,
puis derrière une bûche opaque ; captures du Bois et de la Cabane.

**Résultat.** [Journal C77](journal/C77.md), branche du lot, non fusionnée : module
`src/core/embers/` (deux textures RGBA32F en ping-pong, pas fixe après le solveur,
naissances déterministes près des brosses validées par la réaction et dans le bois qui
brûle), quads instanciés dans une passe HDR dédiée, testés contre `sceneViewZ` et
atténués par 16 échantillons de suie. Couture `extraRadiance` ajoutée avant le halo,
absente sans débit. Miroir GPU/CPU : 0 divergence sur 60 pas (3 344 comparaisons).
Masquage : transmittance 1,000 / 0,597 / 0,342 contre un miroir à 1,000 / 0,597 / 0,341,
0 derrière la bûche. Coût sous charge : pas 0,083 ms, passe 0,13 à 0,14 ms.
`recipes:check` 6/6 deux fois à débit nul, 144 images identiques à la base. Cabane
(débit 420) et `palette.html` (45) activées ; Bois (36) dans le dernier commit,
références à refaire par l'orchestrateur. Écart : nom Portly imposé par
`recipes:check`. Look non jugé.

## Lot C78 — Cinq réglages simples

**Prérequis.** Aucun.

**But.** Régler un feu sans ouvrir quarante curseurs.

**Proposition.** Cinq curseurs en tête du panneau de réglages : taille,
nervosité, fumée, couleur, vent. Chacun pilote plusieurs réglages existants
autour des valeurs de la recette ; au centre, la recette est inchangée. Chaque
changement est calculé depuis une base stable et appliqué en une seule
modification du document : déplacer puis ramener un curseur ne cumule aucun
arrondi. Une retouche experte hors de la combinaison prévue reste possible et
le curseur simple l'affiche comme « personnalisé ». « Taille » agit sur la
taille apparente, par la combustion ; « vent » pilote le vecteur `flow.wind`,
déjà admis par le document. Les quarante réglages restent dans le tiroir
expert, à jour quand un curseur simple bouge. Aucun noyau, aucun shader, aucune
clé nouvelle dans le document de scène.

**Fichiers.** `src/app/**` et ses tests. Rien dans `src/core/`.

**Preuve.** Tests CPU de la correspondance (centre neutre, bornes respectées,
monotonie) ; contrôles navigateur du studio ; accessibilité ; `recipes:check`
6/6 sur deux passages.

**Résultat.** Les cinq curseurs et leur réinitialisation sont en tête du panneau
Réglages, devant le tiroir Expert. Les deux passages `recipes:check` valident
6/6 recettes, avec 72 images identiques aux références par passage. La reprise
après relecture restaure les réglages des décors au rechargement et applique
l'aperçu pendant le glissé.
[Journal et preuves](journal/C78.md).

## Lot C79 — Planche d'images en boucle

**Prérequis.** Aucun.

**But.** Sortir du studio une planche d'images utilisable dans un moteur de
jeu ou un montage.

**Proposition.** Un bouton « Planche » à côté de « Photo ». Choix simples :
nombre d'images, durée, boucle ou non.

**Horloge d'export.** La boucle interactive est suspendue, pas seulement mise
en pause ; caméra et qualité sont figées ; chaque image exécute un nombre fixé
de pas normaux, outils compris. Annulation possible, restauration en `finally`.
La simulation visible a avancé à la fin de l'export : c'est dit à l'écran.

**Rendu.** Une cible RGBA dédiée sur le renderer existant, sans décor ni sol.
Pas de soustraction de deux images noir et blanc : ACES et l'encodage de
sortie la faussent, et deux rendus avancent le jitter et l'historique.
L'alpha est un **alpha visuel documenté**, qui couvre la suie, l'émission et
le halo : une flamme sans suie n'a pas un alpha nul. Le fondu de boucle se
fait en linéaire prémultiplié ; la transformation de sortie est appliquée une
seule fois ; le PNG est encodé en alpha droit.

**Fichiers.** `src/app/**`, un module d'assemblage pur testable, et dans le
cœur le strict nécessaire : la cible d'export dans le rendu, l'horloge
d'export dans la façade, sans changer l'image ordinaire.

**Preuve.** Tests CPU de l'assemblage et du fondu ; contrôle navigateur d'une
planche réelle : jointure dernière/première, flamme sans suie, halo, sur fond
noir, blanc et damier ; `recipes:check` 6/6 sur deux passages.

**Résultat.** [Journal C79](journal/C79.md), branche de lot non fusionnée :
bouton « Planche » (16, 36 ou 64 images ; 1, 2 ou 4 s ; boucle), horloge
d'export dans la façade (`exportFrames`, absente du wasm), cible RGBA du feu
seul sur le renderer existant, construite sur la fonction commune
`hdrBeforeHalo` que lit aussi l'image ordinaire ; alpha visuel
`max(couverture de suie, ACES(L))`, PNG sRGB en alpha droit. Reprise du 26/11
après la relecture d'Astra : perte du device, vue et qualité figées, lignes de
lecture, pas comptés à l'annulation, durée de lecture réelle, cadrage « Feu
entier » par défaut ; coût GPU de l'image ordinaire sans écart mesurable ;
`recipes:check` 6/6 deux fois, images identiques à C72. Look non jugé.

## Lot C80 — Sources moins géométriques

**Prérequis.** C76 fusionné.

**But.** Une base de feu irrégulière : le Brasier ne part plus d'une ligne droite.

**Proposition.** Moduler le bord des brosses de combustible par le bruit et
ajouter un gradient d'émission du centre vers le bord, horizontal (X/Z) pour
la nappe mince du Brasier. Deux réglages par brosse, neutres par défaut. Le
graphe TSL actuel et le paquet de cinq `vec4` sont conservés pour le cas
désactivé ; la variante de réaction n'est construite que pour les recettes qui
activent le profil. Le poids partagé des brosses n'est pas modifié : il sert
aussi à la trempe du bois, au confinement et aux accélérations. Le miroir CPU
reçoit le même bruit déterministe.

**Fichiers.** `src/core/sim/emitters.ts`, `src/core/sim/FlameSolver.ts` limité
aux brosses, `src/core/presets.ts`, les tests du cœur, les empreintes
exportées, les références, le journal.

**Preuve.** Tests de `emitters.ts` et de `test-core-sim.mjs` (centre, bord,
extérieur, amplitude nulle) ; les 72 images à profil désactivé comparées au
parent immédiat du lot ; nouvelles références pour les recettes réglées ;
paires avant/après.

## Lot C81 — Combustion limitée par l'oxygène, suie de zone riche

**Autorisation, 26 novembre 2026.** L'utilisateur envoie comme référence la
vidéo de JangaFX « EmberGen 2 Physically Based Combustion R&D »
(`https://youtu.be/cwTGnOiBN9A`, 22 s, publiée le 2 septembre 2026), sous-titrée
« Soot & Oxygen Modelling ». Huit images extraites sont rangées sous
`artifacts/refonte/reference-embergen2/` (hors dépôt, pour comparaison
seulement, jamais publiées ni copiées dans le produit).

**Ce que montre la référence.** Des flammes en nappes plissées et déchirées,
pas un volume plein : la lumière vient de la frontière entre le combustible et
l'air. Des voiles de suie sombres devant le cœur brillant. Un petit feu jaune
vif, un grand feu plus haut, plus orange et plus sombre. Aucun halo, des bords
nets. La description donne l'échelle : 364,5 millions de voxels actifs, 3 à
5 images par seconde sur une RTX 6000, capture accélérée. Flame Lab simule
0,5 à 4 millions de voxels en temps réel : on vise la structure, pas la finesse.

**Prérequis.** C76 fusionné. Ce lot passe avant C80, qui touche le même noyau.

**Constat.** Le noyau `react` brûle le combustible partout où il est chaud :
le volume entier s'allume d'un bloc. La suie est produite en proportion de ce
qui brûle, et son oxydation est coupée par un seuil de combustible
(`sootOxidationFuelCut`) qui tient lieu d'oxygène.

**Proposition, corrigée après la relecture d'Astra du 26 novembre.**
- **Un déficit d'oxygène `D`** entre 0 (air frais) et 1 (air épuisé), conservé
  d'un pas à l'autre dans le canal `w` des textures de vitesse, qui vaut 0
  partout aujourd'hui. Aucune texture ni passe ajoutée.
- **Même parcelle pour brûler et pour débiter l'oxygène.** `D` est transporté
  pendant l'advection des **scalaires**, vers `scalB.w` (l'ancien taux de
  réaction qui s'y trouvait est ignoré, la réaction le recalcule) ; avec
  MacCormack, `scalB.w` est recopié dans `scalC.w` sans correction. La réaction
  et la passe de vitesse lisent ce même déficit stocké : pas de retard d'un pas,
  pas de combustion au-delà de l'air disponible.
- **Frontières.** Le hors-domaine répète le bord : l'air frais vient du masque
  `enteredFromOutside`, déjà utilisé pour les scalaires. Au sol et aux faces
  fermées, le bord est prolongé. Près des solides, l'interpolation ne mêle pas
  les texels de mur : donneurs fluides renormalisés, repli sur la cellule de
  départ. La projection recopie `velB.w` tel quel, sur les deux chemins de C74.
- **Équations par pas**, dans l'ordre, pour une demande `q > 0` (`B` et `P` par
  pas, `R` par seconde) :
  1. `Dₐ` = déficit transporté, borné à [0, 1], 0 à l'entrée ouverte.
  2. Brosses, trempe et bois comme aujourd'hui ; `g` = porte d'allumage,
     `A = 1 − Dₐ`.
  3. `B = min(F × (1 − exp(−burnRate × g × dt)), A / q)` ; `F₁ = F − B` ;
     `H₁ = H + heatRelease × B` ; `D₁ = min(1, Dₐ + q × B)` ; `R = B / dt`.
  4. Suie de zone riche, prise sur le combustible restant :
     `P = F₁ × (1 − exp(−formation × g × D₁ × dt))` ; `F₂ = F₁ − P` ;
     `S₁ = S + sootYield × P`. Ni chaleur ni réaction bleue pour cette part.
  5. Refroidissement inchangé ; la suie s'oxyde selon `(1 − D₁)` et la porte de
     chaleur existante, à la place du seuil de combustible.
  6. Les scalaires sont écrits avec `R` ; la passe de vitesse écrit
     `velB.w = clamp(Dₐ + q × dt × R, 0, 1)` depuis le même `scalB.w`.
- **Réglages** : demande d'oxygène `q` (0 = modèle éteint) et formation de
  suie. Pas de mélange de sous-maille au premier essai : le transport diffuse
  déjà. La variante est **choisie en TypeScript** : à demande nulle, les graphes
  historiques sont construits tels quels. Le solveur est créé avant
  `setCombustion` et les surcharges de scène arrivent après : le passage
  `0 → positif → 0` est traité, avec une règle écrite de remise à zéro de `D`.
- **Avant de coder, un témoin de rendu seul** : à champ et caméra fixes, après
  C76, comparer halo coupé, exposition, `gasGlow` et extinction. Ce qui relève
  du contraste se règle là ; C81 doit montrer une différence dans le **champ
  de réaction** (cœur riche, pourtour alimenté, reprise après ventilation).

**Ce qu'on attend à l'image.** Un cœur riche plus sombre, une flamme qui brûle
sur son pourtour et se plisse, un Brasier plus haut et plus fumeux qu'une
Torche, un feu qui s'étouffe dans une boîte fermée. La suie chaude émet
aussi : le voile sombre attendu est une couche refroidie devant une zone plus
brillante, pas simplement davantage de suie.

**Fichiers.** `src/core/sim/combustion.ts`, `src/core/sim/FlameSolver.ts`
(advection des scalaires, MacCormack, réaction, passe de vitesse, projection,
remise à zéro), `src/core/FlameCore.ts` pour le choix de la variante,
`src/core/presets.ts`, `src/core/persistence/sceneDocument.ts` pour les
bornes, `src/app/parameters.ts` si un réglage est exposé, les tests du cœur,
`scripts/rust/export.mjs`, `scripts/s1/export-reference.mjs` et la façade wasm
(les clés neuves sont projetées hors du contrat gelé), les empreintes exportées,
les références, le journal.

**Preuve.** Miroir CPU et tests : l'oxygène consommé égale la demande fois le
combustible brûlé, y compris avec l'arrondi en demi-précision près de `D = 1` ;
la combustion ne dépasse jamais l'oxygène de la parcelle qui arrive (cas
d'Astra : `burnRate` 80, `D` amont 0,9) ; `D` reste dans [0, 1] ; la suie
formée est bornée par le combustible ; une boîte **fermée et alimentée**
s'étouffe, le Couloir (deux bouts ouverts) reste ventilé ; une paroi mince et
les cellules libérées par la palette ne créent pas d'air. Modèle éteint : même
nombre de passes par pas et **72 images identiques au bit près, sur deux
passages, contre le parent immédiat du lot**, avant toute nouvelle référence.
Coût GPU avant et après. Paires avant/après placées à côté de la planche de
référence, avec une vue du champ de réaction. Nouvelles références pour les
recettes activées.

**Livré (26 novembre).** Mécanisme conforme, **éteint** (`oxygenDemand = 0`
dans toutes les recettes) : à toutes les demandes essayées, flamme et fumée
rapetissent, et la boîte fermée ne s'étouffe que sur CPU. Voir
[journal C81](journal/C81.md). Suite : C81b et C82 ci-dessous.

## Lot C81b — Mélange de sous-maille et transport conservatif de l'oxygène

**Prérequis.** C81 fusionné (`236a27d`), C80 fusionné ; profil d'émission de
C80 figé des deux côtés de chaque comparaison. Brief proposé par Astra à la
relecture de C81.

**Pourquoi.** Sans mélange de sous-maille, une parcelle riche ne rencontre
jamais l'air : la suie ne naît que du cœur et la flamme rapetisse. Le
transport actuel perd le déficit contre les parois (5 % de l'oxygène consommé
encore compté au bout de quelques secondes dans le navigateur).

**1. Mélange avec l'air disponible localement.** Pas de relaxation `D → 0`
pilotée par `curl.w` : dans une boîte uniformément épuisée, un tourbillon
recréerait de l'oxygène. Sur les six voisins de face :
`uᵢ = clamp(|curlᵢ| / ωref, 0, 1)`,
`aᵢⱼ = (1 − exp(−k·dt)) × min(uᵢ, uⱼ) / 6` sur chaque face fluide perméable,
0 sur une paroi, puis `Dmixᵢ = Dᵢ + Σⱼ aᵢⱼ (Dⱼ − Dᵢ)` sur un même état source.
Coefficients symétriques : la somme est conservée en enceinte fermée et
`Σⱼ aᵢⱼ ≤ 1`. Les entrées d'air relèvent du transport aux faces ouvertes.
Balayer `k = 0, 1, 4 s⁻¹` ; `ωref > 0` fixé d'après le champ de la grille
testée. Une seule valeur mélangée et transportée écrite dans `scalB.w`
(accord combustion / débit). Miroir CPU à six voisins ; tests : interface
riche/fraîche, champ uniforme épuisé en rotation, paroi mince, `k = 0`,
bornes, somme fermée. Coût des lectures voisines mesuré.

**2. La part brûlée garde sa suie.** `S₁ = S + sootYield × (B + P)`, `P`
prélevé sur `F − B` seulement ; seul `B` produit chaleur et réaction. Tester
`formation = 0` pour isoler la part de `B`, puis balayer formation et mélange
séparément.

**3. Transport conservatif du déficit**, condition pour revendiquer
l'étouffement au navigateur : flux amont partagé par face sur le seul canal
`D`, nul aux faces imperméables, limite de Courant, bornes contrôlées.
Commencer sans réaction (paquet de déficit contre une paroi), puis allumer et
suivre sur des instantanés de banc `Δ(déficit intégré) − consommation + flux
net sortant`. Erreur de demi-précision quantifiée à part.

**4. Alignements.** Miroir CPU et GPU sur la division par `q` (`max(q, 1e-6)`
des deux côtés, test `0 < q < 1e-6`) ; la convention « déficit non fini =
épuisé » est garantie sur GPU ou retirée du journal.

**Condition d'activation.** Même boîte alimentée et même source, sur CPU puis
WebGPU, fermée puis ventilée : réaction résiduelle < 15 % du pic en boîte,
> 85 % de la référence ventilée en couloir, fenêtre de mesure fixée avant
l'essai. Image : Brasier contre son témoin **et** contre la Torche, caméra,
rendu et temps simulé identiques ; hauteur du champ réactif, étendue du
panache, cœur sombre et voile refroidi sur planches. Double contrôle neutre
72/72 maintenu ; transport, mélange et pas complet chronométrés séparément
avant d'activer une recette.

## Lot C82 — Fuite des faces fermées et du sol

**Constat (C81).** Les faces de domaine fermées et le sol laissent passer le
flux ; la fuite précède C81 et touche aussi les scalaires historiques
(combustible, chaleur, suie).

**Proposition.** Lot solveur distinct, avant C81b ou avec lui. Isoler la fuite
par un essai à `q = 0` avec traceur passif et mesure du flux normal sur chaque
face ; corriger les conditions aux limites de l'advection et de la projection.
Le document de scène ne change pas.

**Preuve.** Traceur passif conservé dans une boîte fermée (CPU et WebGPU) ;
flux normal nul sur les faces fermées ; Couloir et recettes ouvertes
inchangés ou nouvelles références motivées ; coût mesuré.
