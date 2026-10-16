# Plan d’exécution Codex — Flame Lab fun et réaliste

16 octobre 2026, Europe/Paris. Ce plan est destiné à un agent Codex qui reprend le dépôt. Il remplace, pour la priorité produit, la série d’études R2 du 10–14 octobre (matrices de rendu sans promotion). Les gates normatives d’`AGENTS.md` restent en vigueur ; ce plan ne les lève pas.

## 0. Mandat

**Objectif produit.** À l’ouverture, l’utilisateur voit en moins de 3 secondes un feu crédible qui éclaire la pièce, et peut immédiatement jouer avec : allumer, souffler, arroser, projeter, regarder brûler. Deux critères, dans cet ordre :

1. **Réaliste** : silhouette nette avec pointe fine, base bleue sur les petites flammes, cœur jaune-blanc, corps orange, extrémités rouges puis suie sombre ; lumière vacillante sur le décor ; braises ; échelle lisible.
2. **Fun** : un premier geste sans réglage technique, des jouets découvrables, une réponse visuelle immédiate, des petits défis, un partage d’image ou de clip.

**Constat de départ (observé le 16 octobre sur le serveur Portly `Flame Lab Volume`, port 5199).**

- L’app s’ouvre en Économe, sur une colonne rouge pixelisée.
- Le passage en Fluide laisse le viewport vide environ 30 s (« Initialisation Volume3D 64 × 64 × 128… »), puis tourne à 59–60 fps.
- En Fluide, la flamme forme un rideau de stries rouges granuleuses qui touche le plafond du domaine. Il n’y a ni pointe, ni base bleue, ni fumée visible, et le décor est à peine éclairé.
- La barre principale affiche « Matériau · Indisponible » et « Réactif · Indisponible ».
- Le profiler signale « Hybrid overload ».

**Causes techniques déjà identifiées dans le code.**

| Symptôme | Cause probable | Emplacement |
| --- | --- | --- |
| Grain figé en Fluide | En `cheapVolumeSampling`, le jitter du raymarch utilise `stableNoise` (bruit bleu **fixe** par pixel). Une moyenne temporelle ne peut pas l’effacer : le motif est identique à chaque frame. | `src/volume/engine/volumeRenderOps.ts`, `material.offsetNode` (~l. 324–344) |
| Moyenne temporelle qui traîne | `afterImage(beauty)` s’applique à la composition complète, décor compris, sans reset sur mouvement de caméra. | `rebuildPostProcessing`, ~l. 981–987 |
| Pas de langues fines en Fluide | Le micro-détail `snoise` n’existe que si `!cheapVolumeSampling`. | `getVolumeSample`, ~l. 239–248 |
| Couleur rouge uniforme | Rampe artistique par défaut (`fireColorMode: 'ramp'`, `fireEndColor: '#8a1200'`), émission ~linéaire en température ; aucune zone bleue. | `DEFAULT_VOLUME_CONTROLS` dans `src/components/volumeControlConfig.ts` ; `scatteringEmissiveNode` |
| Décor peu éclairé, lumière morte | Intensité de la lumière ponctuelle constante (aucun vacillement) ; ombres coupées en Fluide. | `updateEmitterLighting` dans `src/volume/VolumeFireEngine.ts` (~l. 4987) |
| Économe imposé durablement | `preferLowQuality()` (repli automatique) passe par `setVolumeQuality('low')`, puis l’effet de `src/App.tsx` le **persiste** via `saveLastVolumeQuality`. Le repli devient une préférence permanente. | `src/App.tsx` l. 124–127 et 155–158 ; `src/workbench/volumeQualityPreference.ts` |
| Écran vide au changement de profil | Le moteur et le device sont recréés ; aucune image de remplacement n’est affichée pendant l’initialisation. | `src/components/VolumeFireViewport.tsx`, `initialize` (~l. 1273) |

**Hors périmètre de ce plan** : campagne Windows/NVIDIA, port Slang 3D, grille sparse, R3b/R4b, couplage causal R6/R7, nouveaux modes de collision, toute présentation d’un effet VFX comme physique.

## 1. Règles d’exécution pour Codex

1. Lire `AGENTS.md`, puis ce plan. En cas de conflit, les **invariants** d’`AGENTS.md` priment ; la **priorité produit** est celle de ce plan.
2. Exécuter `npm run validate:project` avant et après chaque lot. Exécuter `npm run typecheck` après chaque modification TypeScript. Toute modification liée aux collisions mobiles impose `npm run rigid-motion:check` et `npm run rigid-motion:behavior`.
3. **Un lot = une intention = un commit** (ou une petite série), message en français à l’impératif, sur le modèle de l’historique (« Embrase la nappe 2D… »). Commits locaux uniquement ; ne pas pousser sans demande explicite.
4. Interdits : créer des GitHub Actions, dépenser de l’argent, commander, utiliser mail ou réseaux sociaux.
5. Serveurs : toujours via Portly. Commencer par `portly status --json` et réutiliser `Flame Lab Volume` (`srv_02fbd944`, `/Volumes/Dev/Code/ChatGPT-Flame-lab`, port 5199) s’il est sain. Ne jamais lancer `vite` directement en arrière-plan.
6. Invariants GPU à respecter dans chaque lot :
   - aucun readback GPU → CPU par frame ;
   - aucune ressource GPU dans un state React ;
   - un seul `GPUDevice` ;
   - destruction explicite dans le lifecycle ;
   - chaque changement GPU possède un **rollback par uniforme ou par contrôle** qui restaure le chemin précédent.
7. Pièges connus du dépôt :
   - ne pas attacher `setLayout()` à une `Fn` TSL qui capture des uniformes ou des built-ins : en r185, cela empoisonne le device (voir les commentaires dans `volumeRenderOps.ts`) ;
   - R32F n’est pas filtrable en WebGPU core ;
   - préférer les uniformes aux rebuilds de shader pour les bascules ;
   - respecter `prefersReducedMotion()`.
8. Sérialisation : tout nouveau champ de `VolumeControls` doit être ajouté à `sanitizeControls` (`src/scene/sceneDocument.ts`), avec une valeur par défaut qui reproduit exactement l’ancien comportement pour les scènes existantes. Consulter `docs/SCENE_SERIALIZATION_AND_PROFILE_MIGRATION.md` pour décider entre champ optionnel au schéma 9 et passage au schéma 10. En cas de passage à 10 : lecteur 1–9 conservé, migration déterministe et test de corruption ajouté (règles 4–5 de la procédure d’`AGENTS.md`).
9. Libellés : tout comportement VFX porte un libellé « visuel ». Ne jamais écrire « extinction physique » ni « combustion » au sens physique.
10. Ne pas inventer de résultat. Si l’automatisation navigateur est refusée, le dire, fournir les captures disponibles et laisser l’approbation du look à l’utilisateur.

## 2. Protocole de validation visuelle allégé

Les matrices de centaines de PNG ont bloqué toute promotion. Pour ce plan, chaque lot de rendu est jugé ainsi.

**Scènes de contrôle (fixes) :**

- A — défaut « Flamme au sol » ;
- B — bibliothèque Scènes › « Foyer de bois » (`sceneLibrary` id `bois`) ;
- C — « Bougie » (créée au lot 3.2 ; avant ce lot, utiliser la recette Torche).

**Conditions :** profil **Fluide**, viewport 1280 × 900, DPR 1, caméra de la scène, captures à 3 s et 6 s de temps simulé.

**Outils existants à réutiliser :**

- `window.__FLAME_LAB_TEST_API__` (`src/hooks/useFlameLabTestApi.ts`) : `setQuality`, `captureLookImagePair({ mode: 'ab' })`, `captureHighQualityStill`, `getPerformanceSnapshot` ;
- scripts `scripts/run-look-smoke-browser.mjs` et `scripts/run-look-aa-minimal-electron.mjs` comme modèles ;
- enregistreur de session de performance (`usePerformanceSessionRecorder`, panneau Profiler).

**Livrables par lot :**

1. une planche avant/après par scène (2 × 3 images) dans `artifacts/plan-codex-2026-10-16/<lot>/` (ignoré par git) ;
2. une fenêtre de 10 s de mesure en Fluide (FPS médian, intervalle p95) avant et après ;
3. une note de 15 lignes maximum dans `docs/journal/PLAN_CODEX_<lot>.md` : ce qui change, mesures, rollback, limites.

**Règle de décision :**

- **GO** si le rendu est meilleur à l’œil sur au moins 2 scènes sur 3 et qu’aucune n’est clairement pire ;
- et si, en Fluide, le FPS médian reste ≥ 55 et le p95 ≤ 20 ms, ou si la régression ne dépasse pas 10 % de l’intervalle moyen ;
- dans le doute, l’utilisateur tranche sur la planche ;
- **pas de matrice Safe/Équilibré × SL/MC × vie** dans ce plan.

## 3. Ordre et dépendances

| Phase | Lots | Effort relatif | Dépend de |
| --- | --- | --- | --- |
| 0 — Sauvegarde | 0.1, 0.2 | S | — |
| 1 — Premier wow | 1.1 → 1.5 | M | 0 |
| 2 — Réalisme du rendu | 2.1 → 2.7 | L | 0 (1.1 conseillé pour tester en Fluide) |
| 3 — Échelle et scènes | 3.1 → 3.3 | M | 2.1, 2.3 |
| 4 — Jouets et fun | 4.1 → 4.9 | L | 1.3, 2.6 |
| 5 — Mesure et finition | 5.1 → 5.3 | M | toutes les phases visées |

Les lots 2.1, 2.3 et 2.6 apportent le plus grand gain visible : les faire en premier dans la phase 2.

---

## Phase 0 — Sauvegarde

### Lot 0.1 — Commit de sauvegarde de l’état courant

**Pourquoi.** Le dernier commit date du 17 septembre ; environ 752 entrées de `git status` (+21 000 lignes) ne sont pas versionnées.

**Étapes.**

1. `git status --porcelain | wc -l`, puis `git diff --stat`, pour consigner l’état.
2. Créer la branche `wip/etat-2026-10-16` depuis `main`.
3. Commits séparés et lisibles :
   1. `src/` et `public/` (runtime) ;
   2. `scripts/` (QA) ;
   3. `docs/`, `examples/` et les fichiers racine (`README.md`, `CHANGELOG.md`, `AGENTS.md`, `project-status.json`, `MANIFEST.sha256`, etc.).
4. Vérifier qu’aucun fichier de `artifacts/` n’est ajouté (déjà ignoré par `.gitignore`), ni aucun fichier de plus de 5 Mo : `git diff --cached --stat | sort -k3 -n | tail`.
5. Exécuter `npm run validate:project` et noter le résultat dans le message du dernier commit. Un échec préexistant se consigne, il ne se corrige pas dans ce lot.
6. Ne pas pousser ; signaler à l’utilisateur que la branche est prête.

**Critère de sortie.** Arbre de travail propre (`git status` vide, hors fichiers ignorés), branche créée, résultat de validation consigné.

### Lot 0.2 — Gel des études R2 et point d’entrée unique

1. Ajouter en tête de `docs/ROADMAP_ACTIVE.md` un paragraphe de 3 lignes : priorité produit = ce plan, études R2 de grain/déplacement gelées sauf nouvelle hypothèse.
2. Dans `AGENTS.md`, section « État du projet », ajouter **une** ligne datée du 16 octobre qui pointe vers ce plan. Ne pas réécrire les entrées existantes.
3. Mettre à jour `project-status.json` uniquement si `npm run docs:check` l’exige.

**Critère de sortie.** `npm run validate:project` passe ou échoue exactement comme avant.

---

## Phase 1 — Premier wow

### Lot 1.1 — Le repli Économe ne doit plus devenir une préférence

**Fichiers.** `src/App.tsx`, `src/workbench/volumeQualityPreference.ts`, `src/components/VolumeFireViewport.tsx` (appel de `preferLowQualityRef`), éventuellement `src/components/WorkbenchStatusStrip.tsx`.

**Étapes.**

1. Distinguer le choix utilisateur du repli automatique : ajouter dans `App.tsx` un `useRef<boolean>` `qualityFromAutoFallback`.
   - `preferLowQuality` le passe à `true` ;
   - tout changement venant du sélecteur de qualité le repasse à `false`.
2. Dans l’effet qui appelle `saveLastVolumeQuality`, ne pas persister si `qualityFromAutoFallback.current` est vrai.
3. Afficher un bandeau non bloquant après un repli : « Profil Économe choisi automatiquement pour cette machine · [Essayer Fluide] ». Ce bouton change la qualité via le chemin existant.
4. Ajouter une migration de préférence : si la clé `flame-lab-volume-quality-v1` vaut `low` et qu’aucune clé `flame-lab-volume-quality-source-v1` = `user` n’existe, ignorer la valeur une fois au démarrage, laisser l’heuristique `shouldPreferLowQuality` décider, puis écrire la source au prochain choix explicite.
5. Ajouter un test Node dans le style de `scripts/check-*.mjs` (`node --experimental-strip-types`). Il vérifie :
   - un repli n’écrit pas la préférence ;
   - un choix utilisateur l’écrit ;
   - une ancienne valeur `low` sans source est ignorée une fois.

**Rollback.** Supprimer la condition de persistance.

**Critère de sortie.** Sur ce Mac, une visite fraîche s’ouvre en Fluide, sauf si l’heuristique force Économe ; dans ce cas, le bandeau apparaît et le choix n’est pas mémorisé.

### Lot 1.2 — Changement de profil sans écran vide, et plus rapide

**Fichiers.** `src/components/VolumeFireViewport.tsx` (`initialize`), `src/app-shell/AppViewportStage.tsx`, `public/effect-library/*.webp`.

**Étapes.**

1. **Mesurer d’abord.** Entourer chaque phase de `initialize` de `performance.mark`/`performance.measure` : `createGpuRuntime`, création du moteur, compilation des pipelines (premier `render`), collisions, restauration de scène. Publier les durées dans `recordRuntimeEvent` (déjà importé dans `App.tsx`). Consigner les mesures du passage Économe → Fluide dans la note du lot.
2. **Image de transition.** Avant de détruire l’ancien moteur, capturer la dernière frame :
   - si le canvas WebGPU ne conserve pas son buffer, utiliser à la place l’aperçu `public/effect-library/<recette>.webp` de la recette active, ou `foyer.webp` par défaut ;
   - l’afficher en `<img>` plein cadre, floutée (`filter: blur(6px) brightness(.8)`), avec la progression des phases (« Compilation des shaders… ») ;
   - la retirer au premier frame prêt ;
   - aucune lecture GPU supplémentaire : si une capture par `canvas.toBlob` exige une lecture, se limiter à l’aperçu statique.
3. **Accélérer selon les mesures** :
   - si la compilation domine, compiler les pipelines optionnels (ombres, film au sol, IBL) **après** le premier frame visible ;
   - si la création du device domine, vérifier si l’ancien device peut être réutilisé (invariant : un seul device actif ; ne réutiliser que si le lifecycle le garantit, sinon ne pas toucher).

**Critère de sortie.** Le viewport ne reste jamais noir ou vide plus de 300 ms ; l’objectif est moins de 5 s entre le changement et la flamme visible en Fluide sur ce Mac. Si l’objectif n’est pas atteint, publier la décomposition mesurée.

### Lot 1.3 — Scène d’accueil « Feu de bois » allumée et cadrée

**Fichiers.** `src/workbench/sceneLibrary.ts` (entrée `bois`), `src/workbench/sceneLibraryPreparation.ts`, `src/hooks/useVolumeSceneWorkspace.ts`, `src/components/WorkbenchOnboarding.tsx`, `src/workbench/workbenchPreferences.ts`, `src/workbench/presentationMode.ts`.

**Étapes.**

1. Première visite (préférence `flame-lab-welcome-seen-v1` absente) :
   - charger la scène `bois` par le chemin existant de la bibliothèque, puis déclencher son allumage (`sourceLabel: 'Allumer le foyer'`) automatiquement après 0,5 s ;
   - activer le mode Présentation et replier la bibliothèque et l’inspecteur ;
   - appliquer la caméra de la scène.
2. Afficher une carte d’accueil légère, non modale, en bas à gauche, avec trois actions :
   - « 🔥 Lance-flammes » : sélectionne l’outil Lance ;
   - « 💧 Arroser » : outil Eau ;
   - « Explorer les réglages » : quitte le mode Présentation.
   Pas d’emoji si les conventions UI existantes n’en utilisent pas : vérifier dans `ViewportInteractionPalette.tsx` et suivre l’existant.
3. Visites suivantes : restaurer l’autosave comme aujourd’hui, sans carte d’accueil. Un lien « Revoir l’accueil » est ajouté dans le Guide (`WorkbenchHelpDialog.tsx`).
4. Ne pas modifier la scène par défaut sérialisée (« Flamme au sol ») : les campagnes et la baseline en dépendent. L’accueil est un chemin UI distinct, désactivé si l’URL contient un paramètre de campagne, `?quality=` ou un autorun (`BROWSER_BASELINE_AUTORUN`).

**Critère de sortie.** Visite fraîche : feu de bois allumé visible en moins de 3 s après le premier frame, sans panneau technique ouvert. Les campagnes automatisées sont inchangées : vérifier avec `npm run validate:project` et un autorun de baseline.

### Lot 1.4 — Retirer les options indisponibles de la barre principale

**Fichiers.** `src/components/WorkbenchAppBar.tsx` (~l. 319), `src/components/WorkbenchAppBarOverflow.tsx`.

**Étapes.**

1. Dans le sélecteur « Degré de réalisme physique », ne rendre que les modèles disponibles. Si un seul est disponible, remplacer le sélecteur par une pastille « Visuel » avec une info-bulle qui explique que les modèles Matériau et Réactif sont en préparation.
2. Déplacer la liste complète dans le menu de débordement ou le Guide.
3. Le contrat `requested`/`modelVersion` du document reste inchangé.

**Critère de sortie.** Aucun libellé « Indisponible » visible dans la barre ; les scènes qui demandent un modèle indisponible continuent de s’ouvrir et l’affichent dans l’inspecteur.

### Lot 1.5 — Mode Simple et mode Expert

**Fichiers.** `src/components/panelCategories.ts`, `src/components/VolumeControlPanel.tsx`, `src/components/volume-panel/*`, `src/workbench/workbenchPreferences.ts`.

**Étapes.**

1. Ajouter la préférence `expertMode` (localStorage, défaut `false`).
2. En mode Simple, le panneau ne montre que :
   - **Feu** : intensité, taille (débit), couleur (préréglages de look), fumée ;
   - **Vent** : force, direction ;
   - **Qualité** : sélecteur de profil.
3. Le mode Expert affiche l’ensemble actuel (samples, domaine, collisions, raymarch, profiler, diagnostics). Le profiler (`P`) et la palette de commandes restent accessibles au clavier dans les deux modes.
4. Ne supprimer aucun contrôle et ne pas modifier `parameterDescriptors.ts`, sauf pour marquer `simple: true` sur les descripteurs visibles en mode Simple.

**Critère de sortie.** En mode Simple, sept contrôles visibles au maximum ; aucun libellé technique (« samples », « raymarch », « pression »).

---

## Phase 2 — Réalisme du rendu

### Lot 2.1 — Grain : jitter temporel + accumulation du seul volume, avec reset

**Fichiers.** `src/volume/engine/volumeRenderOps.ts` (`createVolumeMaterial`, `rebuildPostProcessing`), `src/volume/engine/volumeEngineHost.ts` (uniformes), `src/volume/VolumeFireEngine.ts` (détection de mouvement caméra), `src/components/volumeControlConfig.ts`, `src/hooks/volumeSceneWorkspaceModel.ts` (`controlsForVolumeQuality`), `src/volume/quality.ts`.

**Contexte.** La moyenne temporelle a été qualifiée numériquement et en coût (`docs/MOYENNE_TEMPORELLE_NUMERIQUE_R2_2026_10_14.md`, `docs/COUT_MOYENNE_TEMPORELLE_R2_2026_10_14.md`, `docs/MOUVEMENT_ET_RESET_MOYENNE_TEMPORELLE_R2_2026_10_14.md`) : 12/12 fenêtres Safe conformes, résidu du décor éliminé par le reset de vue. Elle n’a jamais été promue. Avec `stableNoise`, elle ne peut pas réduire le grain Safe.

**Étapes.**

1. Ajouter l’uniforme `uTemporalJitter` (0/1). Dans `material.offsetNode`, quand `cheapVolumeSampling` est vrai :
   `offset = mix(stableNoise.mul(SAFE_SPATIAL_JITTER), fract(blueNoise.mul(0.9).add(ign.mul(0.1))), uTemporalJitter)`
   (`blueNoise` défile déjà avec `uRenderFrameIndex`). Une bascule ne doit pas reconstruire le shader.
2. Déplacer l’accumulation **avant** la composition : appliquer `afterImage` à `volume` (sortie du volume pass, après débruitage spatial éventuel), et non à `beauty`. Le décor opaque ne doit plus jamais être moyenné.
3. Reset de l’historique : à chaque frame, côté CPU, comparer `camera.matrixWorld` et `camera.projectionMatrix` à ceux de la frame précédente (epsilon 1e-5), ainsi que la taille du canvas, le `renderScale`, la scène et la qualité. En cas de changement, mettre `damp` à 0 pendant une frame, puis restaurer la valeur du contrôle. Le nœud `afterImage` de Three r185 expose `damp` en uniforme : le vérifier dans `references/upstream/threejs-r185`. S’il ne le permet pas, implémenter une accumulation à deux render targets en ping-pong avec un uniforme `uHistoryWeight`.
   Reprendre la logique de reset du prototype QA : chercher `reset` dans les scripts `scripts/*temporal*` ou `scripts/*moyenne*`, sinon dans les documents cités ci-dessus.
4. Pendant une orbite continue, la moyenne est réinitialisée à chaque frame : c’est voulu, le grain réapparaît en mouvement. En option, si c’est jugé gênant : `damp = 0.5` en mouvement au lieu de 0, avec rejet par clamp de voisinage (min/max 3 × 3 du volume courant), comme un TAA sans reprojection.
5. Défauts :
   - activer `temporalDenoise: true`, `temporalDenoiseDamp: 0.84` et `uTemporalJitter = 1` dans `controlsForVolumeQuality` pour `safe` et `balanced` uniquement ;
   - Économe, Détaillé et Cinéma restent inchangés ;
   - `prefersReducedMotion()` coupe l’accumulation, comme aujourd’hui.
6. Rollback : `temporalDenoise: false` doit produire **exactement** l’ancien graphe, y compris `stableNoise`. Vérifier avec une paire A/A (`captureLookImagePair({ mode: 'aa' })`) contre une capture du build précédent, contrôle désactivé.

**Critère de sortie.** Protocole § 2 :

- grain clairement atténué sur A et B à caméra fixe ;
- aucune traînée du décor pendant une orbite à la souris (vérifiée sur une courte vidéo d’écran ou trois captures successives) ;
- performances Fluide dans les seuils ;
- mémoire supplémentaire publiée (une cible couleur à la résolution du volume pass).

### Lot 2.2 — Langues de flamme : détail procédural bon marché en Fluide

**Fichiers.** `src/volume/engine/volumeRenderOps.ts` (`getVolumeSample`), nouveau `src/volume/flameDetailNoise.ts`, `src/volume/engine/volumeEngineHost.ts`, `src/types.ts` et `src/components/volumeControlConfig.ts` (contrôle `flameDetail`), `src/scene/sceneDocument.ts`.

**Étapes.**

1. `flameDetailNoise.ts` : générer côté CPU, à l’initialisation, une texture 3D de bruit répétable 32³ en R8 (ou RGBA8 pour quatre octaves), à partir d’une graine fixe (déterministe pour les bakes). Coût : 32 Kio en R8, 128 Kio en RGBA8. Filtrage linéaire et répétition activés. La détruire dans le lifecycle via `host.textures`.
2. Dans `getVolumeSample`, branche `density > uEmptySpaceDensityDetail`, **y compris** si `cheapVolumeSampling` est vrai :
   - échantillonner une seule fois la texture à `positionRay * uDetailScale + vec3(0, -time * uDetailRise, 0) + age * 0.3` (`time` = uniforme du temps simulé : pause ⇒ figé) ;
   - en déduire `n` dans [-1, 1] ;
   - moduler la **température** dans la zone chaude, `temperature *= 1 + uFlameDetail * n * smoothstep(0.15, 0.5, temperatureLook)`, et la densité plus faiblement (× 0,5).
   Ainsi, la pointe se découpe sans changer les champs simulés.
3. Contrôle `flameDetail` dans [0, 1], défaut **0** dans `DEFAULT_VOLUME_CONTROLS` (rollback exact, scènes existantes inchangées). Réglages proposés à valider à l’œil : 0,35 dans les préréglages de look et les recettes Torche/Foyer/Bougie, `uDetailScale` 3,5, `uDetailRise` 1,2.
4. Ne pas toucher au chemin `snoise` des profils fidélité ; en fidélité, la texture le remplace seulement si `flameDetail > 0`.

**Critère de sortie.** Pointes et langues visibles sur A et C ; pas de « nuage de bruit » visible dans la fumée froide (vérifier la recette Fumée froide) ; coût en Fluide dans les seuils.

### Lot 2.3 — Couleur réaliste : base bleue, cœur blanc-jaune, puissance non linéaire, suie

**Fichiers.** `src/volume/engine/volumeRenderOps.ts` (`scatteringEmissiveNode`, `scatteringNode`), `src/volume/blackbody.ts`, `src/types.ts`, `src/components/volumeControlConfig.ts`, `src/scene/sceneDocument.ts`, `src/workbench/lookPresets.ts`.

**Étapes préalables (obligatoires).**

1. Vérifier la sémantique du canal `age` (`dye.b`) : chercher où il est écrit dans les passes de simulation (`src/volume/engine/volumeSimulationStepOps.ts`, `volumeFlameOps.ts`, émission). Établir son unité (secondes ou normalisée), sa valeur à l’injection et sa croissance. Consigner le résultat dans la note du lot.
2. Vérifier la sémantique de `flameA` (durée de vie restante, `src/volume/flameField.ts`) et si elle est disponible sans `uFlameOpticalActive`.

**Modèle de couleur visuel (non physique, à libeller comme tel).**

1. **Puissance** : remplacer le facteur d’intensité ~linéaire par `pow(temperatureLook, uEmissionGamma)` avec `uEmissionGamma` dans [1, 4]. La valeur 1 reproduit exactement l’existant, comme rollback. Valeur proposée : 2,4. Recalibrer `fireIntensity` pour conserver la luminance moyenne : multiplier le défaut des nouveaux looks par ≈ 1,6, à ajuster à l’œil.
2. **Couleur par défaut des nouveaux looks** : `fireColorMode: 'blackbody'`, `blackbodyTemperatureK` 2 200–2 600. Le défaut sérialisé `ramp` reste inchangé pour les scènes existantes ; seuls les préréglages, recettes et la scène d’accueil adoptent le nouveau look.
3. **Base bleue** :
   ```
   youth = 1 - smoothstep(0, uBlueAgeEnd, age)
   hot   = smoothstep(0.25, 0.6, temperatureLook)
   blueMask = youth * hot * uBlueStrength
   ```
   - couleur bleue `uBlueColor` (≈ `#3a6bff` en linéaire, faible luminance) ;
   - `color = mix(color, uBlueColor * k, blueMask)` avec `k` réglé pour que le bleu reste discret ;
   - **intérieur sombre** : réduire l’émission de 40 % là où `youth` est fort et `temperatureLook` moyen (cône sombre au-dessus de la mèche) ;
   - `uBlueStrength` défaut 0 (rollback), 1 pour la recette Bougie, 0,3 pour Torche, 0 pour les grands feux.
4. **Suie** : dans `scatteringNode`, `smokeAlbedo = mix(vec3(0.55), vec3(0.08, 0.07, 0.06), sootMask)`, où `sootMask = smoothstep(uSootAgeStart, uSootAgeEnd, age) * (1 - temperatureLook)` ; et dans l’extinction, `sigma *= 1 + sootMask * uSootAbsorption`. `uSootAbsorption` défaut 0 (rollback).
5. Exposer quatre contrôles sérialisés, avec défauts reproduisant l’existant : `emissionGamma` (1), `flameBlueStrength` (0), `sootStrength` (0), `flameDetail` (lot 2.2). Les regrouper en mode Simple dans un sélecteur « Couleur » avec trois préréglages :
   - « Bougie » : bleu fort, gamma 2,6, suie faible ;
   - « Feu de bois » : bleu nul, gamma 2,4, suie moyenne ;
   - « Hydrocarbure » : bleu nul, gamma 2,0, suie forte.

**Critère de sortie.** Sur C, base bleue visible et pointe jaune ; sur B, cœur jaune-blanc, corps orange, fumée sombre au-dessus ; sur A, plus de rideau rouge uniforme. Rollback vérifié par une paire A/A, contrôles à leur défaut.

### Lot 2.4 — Tone mapping AgX et bloom par défaut en Fluide

**Fichiers.** Initialisation du renderer (chercher `toneMapping` dans `src/volume`), `src/volume/quality.ts` (`defaultBloom`), `src/types.ts`, `src/scene/sceneDocument.ts`.

**Étapes.**

1. Ajouter le contrôle `toneMapper: 'aces' | 'agx'`, défaut sérialisé `'aces'` (rollback). Vérifier que `THREE.AgXToneMapping` existe dans la version r185 pinée ; sinon, arrêter le lot et le signaler (condition d’arrêt « API absente » d’`AGENTS.md`).
2. Nouveaux looks, recettes et scène d’accueil : `'agx'`. AgX désature mieux les hautes lumières : le cœur passe au blanc-jaune au lieu d’un orange saturé.
3. Bloom en Fluide : `defaultBloom: true`, résolution 0,25 (existant), `bloomThreshold` 0,6, `bloomStrength` ≈ 0,05. Mesurer le coût ; si le p95 dépasse le seuil, réduire la résolution du bloom à 0,125.
4. Revoir `exposure` pour chaque recette après 2.3 et 2.4.

**Critère de sortie.** Halo doux autour du cœur sans voile global ; performances Fluide dans les seuils.

### Lot 2.5 — Pas de rendu adapté aux flammes fines (optionnel, après 2.1–2.4)

À ne faire que si les stries restent gênantes après 2.1. Pistes déjà testées et refusées à **ne pas** répéter sans nouvelle hypothèse : deux sites par intervalle, raffinement des portions actives, déplacement borné, alignement du sampler de vie, grille d’émission optique.

Nouvelle hypothèse autorisée : réduire `velocity distortion` (`mul(0.15)` dans `getVolumeSample`) à 0,08 en Fluide, via un uniforme dont le rollback vaut 0,15. Ce warp, appliqué à basse résolution, est le principal suspect des stries horizontales du diagnostic du 14 octobre (`docs/DIAGNOSTIC_STRIES_JET_R2_2026_10_14.md`). Une seule comparaison A/B, puis décision.

### Lot 2.6 — Lumière vivante : vacillement déterministe et lueur sur le décor

**Fichiers.** `src/volume/VolumeFireEngine.ts` (`updateEmitterLighting`), nouveau `src/volume/flameFlicker.ts`, `src/volume/engine/volumeBakeStateOps.ts` (vérification), `src/volume/flamePointLight.ts`.

**Étapes.**

1. `flameFlicker.ts` : fonction pure `flickerGain(simulationTime, slot, activity)`, sans `Math.random`, sans `performance.now()`, entièrement déterminée par ses arguments :
   - somme de trois sinusoïdes à fréquences incommensurables (≈ 7,3 / 11,9 / 17,7 Hz, phases dérivées de `slot`) et d’un bruit de valeur 1D lissé à 3 Hz ;
   - amplitude totale ±18 % × `activity` ;
   - renvoie aussi un léger décalage de teinte (plus orange quand le gain baisse).
   Elle dépend du **temps simulé** : en pause, la lumière est figée, et un checkpoint de bake reprend à l’identique.
2. Dans `updateEmitterLighting`, multiplier `record.pointLight.intensity` par `flickerGain(...)` et décaler `record.pointLight.color` vers `#ff8a3d` (gain bas) ou `#ffc070` (gain haut).
3. Vérifier que `volumeBakeStateOps` sauvegarde et restaure toujours un état cohérent : l’intensité étant recalculée depuis le temps simulé, la continuation d’un checkpoint doit rester exacte. Rejouer le test de checkpoint existant (`scripts/check-flame-bake-checkpoint-evidence.mjs` ou l’équivalent indiqué dans `docs/BAKE_CHECKPOINT_R5B_2026_10_10.md`).
4. Lueur au sol en Fluide :
   - le profil Fluide a `shadowsEnabled: false` ; ne pas réactiver les ombres volumétriques ;
   - augmenter `pointLightIntensity` des recettes et vérifier que `pointLight.distance` couvre sol et murs ;
   - en Équilibré et au-delà, tester une ombre portée de la lumière ponctuelle avec une shadow map de 512 sur **un seul** émetteur (le plus actif), et publier le coût.
5. `flickerAmount` dans [0, 1] : contrôle sérialisé, défaut 0 pour les anciennes scènes (rollback), 1 pour les nouveaux looks.

**Critère de sortie.** Sur B, sol et bûches visiblement éclairés en orange avec un vacillement perceptible mais non stroboscopique (à juger sur 10 s à vitesse normale). En pause, la lumière est figée. Bake et continuation exacts.

### Lot 2.7 — Braises et étincelles ambiantes

**Fichiers.** `src/interactions/interactionParticlePool.ts` (types `spark` et `ember` déjà présents, 512 particules maximum), son rendu `InstancedMesh` (chercher `interactionParticles` dans `src/volume`), `src/volume/quality.ts` (`interactionParticles` : désactivé en Économe).

**Étapes.**

1. Ajouter un émetteur ambiant `spawnAmbientEmbers(pool, emitter, delta, rng)` : taux ∝ `activity × surfaceEmissionRate`, plafonné à 40 particules par seconde et par émetteur, et à 30 % du pool (les traits d’interaction gardent la priorité).
2. Mouvement CPU : flottabilité, traînée et bruit de curl **analytique** (aucune lecture du champ de vitesse GPU). Durée de vie de 0,8 à 2,5 s ; couleur selon la durée de vie, du jaune-blanc au rouge sombre ; taille de 2 à 6 px à l’écran, en additif.
3. RNG à graine fixe par émetteur, avancé au temps simulé, pour la reproductibilité des bakes. Les braises ne font pas partie du checkpoint : documenter cette limite.
4. Contrôle `embers` dans [0, 1] : défaut 0 pour les anciennes scènes, 0,6 pour Foyer et Brasier, 0,2 pour Torche, 0 pour Bougie et les fumées.

**Critère de sortie.** Braises visibles qui montent et s’éteignent sur B ; aucun surcoût mesurable au-delà de 0,3 ms CPU par frame en Fluide.

---

## Phase 3 — Échelle et scènes

### Lot 3.1 — Cadrage et échelle des recettes

**Fichiers.** `src/workbench/effectLibrary.ts`, `src/workbench/sourceRecipes.ts`, `src/workbench/sceneLibrary.ts`, `src/volume/domain.ts`, `src/workbench/cameraBookmarks.ts`.

**Étapes.**

1. Pour chaque recette et chaque scène, ajuster le domaine et la flottabilité pour que la pointe moyenne de la flamme atteigne 50 à 65 % de la hauteur du domaine. Elle ne doit jamais toucher le plafond pendant le régime établi : vérifier en vue de diagnostic « Température » (`debugView: 'temperature'`) à 3 et 6 s. Décision utilisateur du 16 octobre : Braise et Fumée froide conservent leur profil bas ; Nappe conserve son stock fini et peut retomber après épuisement. Ces exceptions ne relâchent ni la cible ni la marge au plafond des autres recettes.
2. Caméra : flamme occupant environ un tiers de la hauteur de l’image, horizon bas, focale 35–45°. Enregistrer chaque cadrage en bookmark A de la recette.
3. Ajouter un élément de référence d’échelle par recette : bûches (`public/scene-library/bois-v1.gltf`) pour Foyer et Brasier, torche pour Torche, bougie pour Bougie (lot 3.2). Utiliser uniquement des primitives intégrées ou les assets du dépôt (licence connue) ; sinon, ne rien ajouter.
4. Masquer `showDomainBounds` dans les recettes ; les traits orange du domaine cassent l’illusion.

**Critère de sortie.** Six recettes et trois scènes recadrées ; planche 3 × 3 relue.

### Lot 3.2 — Bougie jouable

**Point de départ.** `docs/BOUGIE_ALLUMETTE_REALISME_2026_10_14.md`, scènes `artifacts/video-realism-reference-2026-10-14/staging-v2/candle-match-*.flame-scene`, vidéo de référence (planche `contact-sheet-v2.png`).

**Étapes.**

1. Créer la recette « Bougie » dans `effectLibrary.ts` :
   - domaine compact 6 × 6 × 8 (hypothèse du document), source de faible débit, turbulence 0 au départ puis 0,3 ;
   - flottabilité réglée pour une pointe fine ;
   - `flameBlueStrength` 1, `emissionGamma` 2,6, `flameDetail` 0,25, `embers` 0, `flickerAmount` 0,6, AgX ;
   - un cylindre crème pour la cire et une mèche sombre (primitives intégrées), non combustibles.
2. Comparer à la référence aux temps 0,03–0,37 s de la vidéo (flamme calme) : silhouette, base bleue, intérieur sombre, cœur jaune. Une seule planche côte à côte.
3. Ajouter un aperçu `public/effect-library/bougie.webp` et un atlas via `scripts/capture-effect-library-previews.mjs`.

**Critère de sortie.** Planche côte à côte jugée crédible par l’utilisateur ; Fluide dans les seuils.

### Lot 3.3 — Recalibrer la bibliothèque d’effets

1. Appliquer le nouveau look (lots 2.1–2.7) aux six effets : Torche, Brasier, Foyer, Braise, Fumée froide, Panache.
2. Régénérer les aperçus et atlas (`scripts/capture-effect-library-previews.mjs`) et `public/effect-library/sidecar.json`.
3. Vérifier que les exports existants (`.flame-scene`, configuration JSON v1, bundle v2) relisent les recettes ; aucun format ne change, hors champs ajoutés par la phase 2.

---

## Phase 4 — Jouets et fun

Tous les comportements de cette phase sont des **VFX** et doivent être libellés comme tels dans l’UI et la documentation.

### Lot 4.1 — Lance-flammes satisfaisant

**Fichiers.** `src/volume/engine/volumeInteractionOps.ts`, `src/interactions/interactionStroke.ts`, `src/interactions/interactionCapsuleBuffer.ts`, `src/components/ViewportInteractionSurface.tsx`.

1. Tester l’outil Lance actuel à la main : maintenir le clic et viser le sol, un objet, puis la nappe de carburant. Noter latence, portée et lisibilité.
2. Améliorations :
   - montée en puissance sur 150 ms à l’appui et extinction sur 300 ms au relâchement ;
   - étincelles au départ du jet (pool, type `spark`) ;
   - lumière ponctuelle temporaire au point d’impact, vacillante (lot 2.6) ;
   - si la nappe au sol est touchée, elle s’embrase visuellement (chemin `floorFilm` existant).
3. Option « tremblement de caméra » de 2 à 4 px, désactivée si `prefersReducedMotion()`.

**Critère de sortie.** Vidéo courte ou trois captures : jet lisible, impact éclairé, nappe embrasée.

### Lot 4.2 — Allumette : approcher, allumer, retirer

1. Nouvel outil « Allumette » dans `ViewportInteractionPalette.tsx` : une petite source VFX (recette Bougie à échelle 0,4) suit le pointeur sur un plan à hauteur réglable (molette).
2. Règle d’allumage **visuelle**, calculée côté CPU sans lecture du volume : pour chaque émetteur combustible (`material` bois ou tissu), accumuler une « chaleur reçue » ∝ `max(0, 1 − distance / rayon)` × delta, avec une décroissance lente. Au-delà du seuil du préréglage matière (`src/interactions/materialPresets.ts`), passer l’émetteur en `lifecycle: 'burning'` par le chemin existant, avec une montée d’enveloppe.
3. Témoin froid : un objet non combustible ne s’allume jamais ; un contact trop bref n’allume pas.
4. Libellé : « Allumage visuel par proximité — pas un transfert de chaleur simulé ».

**Critère de sortie.** Les trois cas (contact suffisant, contact bref, objet non combustible) se comportent comme décrit ; ajouter un test Node de la règle d’accumulation.

### Lot 4.3 — Objets qui brûlent et se consument visuellement

**Fichiers.** `src/volume/woodCharAppearance.ts`, `src/volume/woodVfxPresentation.ts`, `src/interactions/woodVfxSource.ts`, `src/interactions/surfaceMaterialModel.ts`.

1. Généraliser la séquence bois existante (réserve finie, noircissement, braises) à toute primitive ou tout GLB dont le préréglage matière est bois, tissu ou plastique simplifié.
2. Réserve de combustible visuelle :
   - durée de combustion selon la matière et la taille de l’objet ;
   - noircissement progressif de la couleur de base ;
   - lueur rouge de braise en fin de vie, puis extinction de la source.
3. Afficher la réserve restante dans l’inspecteur (« Combustible visuel : 62 % »).

**Critère de sortie.** Une théière en bois s’allume, noircit, rougeoie puis s’éteint d’elle-même ; sauvegarde et restauration au milieu de la séquence reprennent au même état (la séquence dépend du temps simulé).

### Lot 4.4 — Eau : étouffer visuellement, avec vapeur

1. L’outil Eau existant crée une flaque visuelle et un refroidissement. Ajouter :
   - une baisse visible de l’enveloppe des émetteurs touchés ;
   - une bouffée de vapeur, c’est-à-dire une fumée blanche froide, injectée par une `flowForce` d’impulsion et une source temporaire de faible température.
2. Libellé : « Étouffe visuellement — pas une extinction physique ».

### Lot 4.5 — Souffle à la souris

1. Nouvel outil « Souffle » : un clic-glisser crée une force d’impulsion transitoire (`createAuthoredFlowForce('impulse', …)`, `src/volume/authoredFlowForces.ts`) au point visé, orientée selon le glissé, d’une durée de 0,4 s.
2. Respecter la limite de huit forces : recycler la plus ancienne force transitoire et ne jamais toucher aux forces créées par l’utilisateur.

### Lot 4.6 — Explosion ponctuelle (burst)

1. Bouton « Boum » ou touche `B` : sur l’émetteur sélectionné, émission × 6 pendant 0,25 s, impulsion radiale, 120 étincelles et un flash de lumière.
2. Consigné dans la timeline au temps simulé : la reproductibilité des bakes est conservée.

### Lot 4.7 — Son procédural (optionnel, désactivable)

1. Nouveau `src/audio/fireAudio.ts` en WebAudio, sans asset tiers :
   - bruit rose filtré pour le grondement ;
   - crépitements aléatoires (impulsions filtrées) dont le taux ∝ activité totale des émetteurs, lue côté CPU depuis les enveloppes, sans lecture GPU ;
   - souffle pour la Lance.
2. Démarrage seulement après un premier geste utilisateur (politique d’autoplay). Bouton de coupure dans la barre ; préférence en localStorage, son actif par défaut après le premier geste.
3. Aucun son en mode campagne ou autorun.

### Lot 4.8 — Petits défis

1. Panneau « Défis » (trois défis au départ), conditions évaluées côté CPU sur les états d’émetteurs existants :
   - « Allume les trois bûches » (scène Bois) ;
   - « Éteins visuellement le foyer en moins de 10 s » (Eau) ;
   - « Brûle la caisse sans allumer la théière » (scène dédiée en primitives intégrées).
2. Progression en localStorage, petite animation de réussite (respect de la préférence de mouvement réduit).

### Lot 4.9 — Photo et clip

1. Photo : réutiliser `captureHighQualityStill` et ajouter un bouton « Photo » visible en mode Présentation.
2. Clip de 5 s : `canvas.captureStream(30)` et `MediaRecorder` (WebM), déclenché par l’utilisateur, borné à 10 s, puis téléchargement. Documenter que c’est un enregistrement explicite, distinct des readbacks de simulation ; vérifier qu’il ne dégrade pas la simulation (mesure pendant l’enregistrement).

---

## Phase 5 — Mesure et finition

### Lot 5.1 — Baseline après le nouveau look

1. Rejouer la baseline native existante (`scripts/check-browser-baseline.mjs`, `docs/BROWSER_BASELINE_AUTOMATION.md`) sur le défaut **et** sur la scène d’accueil, en Fluide et en Équilibré.
2. Publier, sur une page : FPS médian, intervalle p95, secondes simulées par seconde réelle, mémoire estimée. Garder la mention « machine partagée » si c’est le cas.

### Lot 5.2 — Documentation

1. `CHANGELOG.md` : une entrée par phase livrée.
2. `docs/ROADMAP_ACTIVE.md` et `project-status.json` : état court.
3. `AGENTS.md` : **une** ligne d’état par phase, au plus ; ne pas allonger la section « État du projet ».
4. `THIRD_PARTY_NOTICES.md` : uniquement en cas d’adaptation de code tiers (aucune prévue).
5. Régénérer `MANIFEST.sha256` seulement pour un paquet livrable.

### Lot 5.3 — Version

Proposer à l’utilisateur `0.6.7-alpha.1` (« look et jouets ») sans l’appliquer d’office, car la gate `0.6.6-browser-scripted-rigid-motion-campaign-validation` reste ouverte. Conserver le libellé de gate existant.

---

## 4. Définition de « terminé » pour chaque lot

- [ ] `npm run validate:project` et `npm run typecheck` passent, ou l’échec préexistant est identique et consigné.
- [ ] Le rollback a été vérifié : contrôle ou uniforme à sa valeur par défaut ⇒ ancien rendu, par paire A/A quand le lot touche le shader.
- [ ] Les nouveaux champs sérialisés passent par `sanitizeControls`, avec des défauts qui reproduisent l’existant ; test de corruption ajouté si le bundle ou le schéma change.
- [ ] Aucun readback par frame, aucune ressource GPU dans React, destruction des nouvelles ressources dans le lifecycle.
- [ ] Planche avant/après et mesures Fluide publiées dans la note du lot, en 15 lignes maximum.
- [ ] Libellés VFX honnêtes ; aucune promesse physique.
- [ ] Commit local dédié, message en français.

## 5. Conditions d’arrêt propres à ce plan

S’arrêter et rapporter à l’utilisateur, sans contourner :

- API absente dans Three r185 (AgX, `afterImage.damp`, `captureStream`) ;
- device perdu ou erreur de pipeline reproductible après une modification TSL ;
- régression Fluide > 10 % non résorbée par les leviers du lot ;
- checkpoint de bake qui ne reprend plus à l’identique (lots 2.6, 2.7, 4.3, 4.6) ;
- besoin de modifier la scène par défaut sérialisée ou les campagnes de collision pour faire passer un lot.
