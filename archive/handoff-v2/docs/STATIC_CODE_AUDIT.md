# Audit statique du code v0.3

Date : 2026-07-28  
Portée : code présent dans le handoff, sans installation des dépendances et sans exécution WebGPU.  
Statut : **audit de risque**, pas preuve de défaut au runtime.

Cet audit complète `VALIDATION.md`. Il distingue les invariants déjà visibles dans le code, les risques à vérifier pendant PR-000 et les améliorations qui doivent rester hors de la baseline.

## Empreinte des fichiers audités

| Fichier | SHA-256 au moment du handoff |
|---|---|
| `src/components/FlameViewport.tsx` | `a93befabc4834b93b27ffac121b74b6a18bfadbe8fd11c5636d7bc99e9d09692` |
| `src/gpu/createGpuRuntime.ts` | `2105eeeb31b3186f49f57339a2e5bcf07f0a65bbc5e395932cede670581af8fe` |
| `src/gpu/createComputePipeline.ts` | `58726d9868d9b026f03a5202f5c922b78c01812936f074391958a8c66ed15a97` |
| `src/gpu/withGpuValidationScope.ts` | `c1f5d0a85c6f4b4a1b76d1271d4d0f67c54ea7431c8c7ebcc9dddf96bdb70fa6` |
| `src/simulation/FlameMacSolver.ts` | `d85936add163a0f29f943603063648400feffc20d6fad00017f20f31aa6f554d` |
| `src/simulation/GpuCflController.ts` | `158d6c7e0327f11704f5048b1d88ad92575753bc8157098ab984a5de9ce33b5c` |
| `src/simulation/GpuMultigridPressureSolver.ts` | `99ac842d9bb622a3d9ebb695682c9d2865d520da008f5f9832352fd77f0fef96` |
| `src/simulation/gpuTextures.ts` | `18a77eeb224d7b1637f8b93fbee9613e8d54d573948afb0f900ee6d4bb8677b4` |
| `src/App.tsx` | `cf749e4b694a02e0e35bb41aefc44c06d5434c617e7c80519c8fce9fde0aa8d1` |
| `src/styles.css` | `7e56db6b83fe80c9bc7334b038e29ba3798f8fcb36f71e739a8e5566e08125d4` |

Une modification de ces fichiers invalide les numéros de ligne et doit entraîner une mise à jour de cet audit.

## Points solides visibles statiquement

- Le solveur et Three.js reçoivent explicitement le même `GPUDevice`.
- Le code vérifie l’identité du device après `renderer.init()`.
- La sortie du solveur est enveloppée par `THREE.ExternalTexture`; aucune copie CPU n’apparaît dans la boucle normale.
- Le pas de simulation est indépendant du framerate, avec limite de sous-pas.
- Les pipelines WGSL interrogent `getCompilationInfo()` avant création.
- Les créations de pipeline sont enveloppées dans un error scope WebGPU.
- Les textures et buffers principaux sont créés une fois, puis les bind groups sont préconstruits.
- Les classes de solveur possèdent un état `disposed` et des méthodes de destruction explicites.
- Le CFL est réduit sur GPU et consommé par les kernels sans readback par image.
- La projection est organisée en hiérarchie multigrille distincte du solveur principal.

## Registre des observations

### AUD-001 — Course d’annulation pendant l’initialisation asynchrone

**Sévérité : P0 pour la baseline de développement**  
**Fichier :** `src/components/FlameViewport.tsx`, lignes 48–133 et 258–269.

`disposeRuntime()` devient définitivement inactif après son premier appel grâce au booléen `disposed`. Si React démonte l’effet pendant `await createGpuRuntime()`, le premier appel de cleanup se produit avant que `device` ne soit assigné. Lorsque la promesse se résout, le code assigne ensuite le nouveau device, détecte `cancelled`, puis rappelle `disposeRuntime()`, qui retourne immédiatement car `disposed === true`. Le device acquis tardivement peut alors ne pas être détruit.

Le même schéma doit être testé pendant `renderer.init()`, `FlameMacSolver.create()` et `renderer.compileAsync()`. React Strict Mode rend ce scénario particulièrement important en développement.

**Action PR-000 :** reproduire sous Strict Mode et remplacer l’idempotence globale par une gestion d’ownership capable de détruire toute ressource acquise après l’annulation. Voir `docs/DEVICE_LOSS_AND_LIFECYCLE_SPEC.md`.

### AUD-002 — Dépendance à une option et à un champ Three.js faiblement typés

**Sévérité : P0 de compatibilité, correction seulement si nécessaire**  
**Fichier :** `src/components/FlameViewport.tsx`, lignes 96–120.

L’option `device` est ajoutée par intersection de types puis castée. La vérification lit aussi `renderer.backend.device` via cast. Le comportement est intentionnel, mais dépend de la version épinglée de Three.js et d’une surface API moins stable que les API documentées historiques.

**Action PR-000 :** confirmer le build avec `three@0.185.1`, confirmer l’identité du device dans Chrome et Safari, et conserver un test d’intégration. Ne pas supprimer cette vérification pour faire taire TypeScript.

### AUD-003 — Perte de device signalée, mais pas récupérée

**Sévérité : P1**  
**Fichiers :** `src/gpu/createGpuRuntime.ts`, lignes 56–69 ; `src/components/FlameViewport.tsx`, lignes 84–89.

La perte inattendue déclenche un statut d’erreur, mais le renderer, les textures et les pipelines ne sont pas reconstruits. C’est acceptable pour le MVP, pas pour une application longue durée.

**Action :** PR lifecycle dédiée après la baseline. Conserver le preset et les paramètres CPU, recréer le runtime entier, réinitialiser la simulation et ne jamais tenter de réutiliser une ressource issue de l’ancien device.

### AUD-004 — Aucune politique explicite pour onglet caché ou suspension système

**Sévérité : P1**  
**Fichier :** `src/components/FlameViewport.tsx`, boucle lignes 202–255.

Le delta réel est plafonné à 50 ms et les sous-pas à trois, ce qui évite une spirale de rattrapage. En revanche, aucun listener `visibilitychange` n’arrête explicitement la simulation. Le comportement après tab background, veille ou forte contention doit être mesuré.

**Action :** ajouter pause automatique, reprise avec remise à zéro de l’accumulateur et métrique de temps abandonné. Voir `docs/TIME_STEPPING_POLICY.md`.

### AUD-005 — Temps affiché différent du pas effectif CFL

**Sévérité : P1 scientifique**  
**Fichiers :** `src/components/FlameViewport.tsx`, lignes 230–235 ; kernels d’advection/forces utilisant `effectiveDt()`.

Le compteur `simulatedSeconds` avance de `1/60` à chaque sous-pas. Les kernels réduisent toutefois le pas localement selon le maximum de vitesse et le nombre CFL. Le temps affiché représente donc le temps demandé, pas nécessairement le temps physique effectivement intégré.

**Action :** distinguer `requestedSimulationTime`, `effectiveSimulationTime` et `wallTime`. Le chemin interactif peut rester zéro-readback, mais les modes validation doivent exposer le pas effectif via un buffer GPU et un readback diagnostique à basse fréquence.

### AUD-006 — Temps abandonné lors de surcharge non mesuré

**Sévérité : P1 observabilité**  
**Fichier :** `src/components/FlameViewport.tsx`, lignes 225–241.

Après trois sous-pas, l’accumulateur est limité à un pas. Cette politique est raisonnable pour préserver l’interactivité, mais la quantité de temps abandonnée n’est ni comptée ni affichée.

**Action :** ajouter `droppedSimulationTime`, compteur d’overload frames et badge « simulation ralentie ».

### AUD-007 — Résolution et budget de rendu codés en dur

**Sévérité : P2**  
**Fichier :** `src/components/FlameViewport.tsx`, lignes 11–14 et 111.

La simulation est fixée à `320 × 320`, le pas à `1/60`, trois sous-pas, et le DPR rendu à deux. Cela donne une baseline claire mais empêche la négociation de qualité par device.

**Action :** ne pas modifier avant mesure. Introduire ensuite les profils qualité versionnés et la matrice de capacités.

### AUD-008 — Warnings WGSL non structurés

**Sévérité : P1 CI**  
**Fichier :** `src/gpu/createComputePipeline.ts`, lignes 28–55.

Les erreurs de compilation provoquent un échec, mais les warnings sont uniquement écrits dans la console. Ils ne sont ni collectés dans un rapport ni associés au profil matériel.

**Action :** en CI Slang/WGSL, warnings-as-errors. Au runtime, collecter les warnings dans le rapport de capacité sans bloquer par défaut.

### AUD-009 — Usage `COPY_SRC` réservé mais non documenté dans le runtime

**Sévérité : P2**  
**Fichier :** `src/simulation/FlameMacSolver.ts`, lignes 193–200.

La texture de sortie inclut `GPUTextureUsage.COPY_SRC`, alors que la boucle normale ne fait pas de copie. Cet usage peut être volontaire pour captures et tests.

**Action :** après baseline, soit documenter l’API de capture qui l’exploite, soit retirer le flag du profil production minimal.

### AUD-010 — Pas de télémétrie GPU réelle

**Sévérité : P1 performance**

Les métriques exposent dispatches, sous-pas et niveaux, mais pas le temps GPU, le temps CPU d’encodage, le temps de soumission, le coût renderer, la mémoire estimée, le résidu de pression ou les erreurs de conservation.

**Action :** suivre `docs/OBSERVABILITY.md`, `docs/PERFORMANCE_BUDGETS.md` et `docs/PHYSICS_VALIDATION_PLAN.md`.

### AUD-011 — État React global pour chaque slider

**Sévérité : P2 UI**  
**Fichier :** `src/App.tsx`, lignes 145–169.

Chaque mouvement de slider recrée l’objet `controls` et rerend l’interface. Le solveur est protégé par `controlsRef`, donc cela ne reconstruit pas le runtime. Le coût reste acceptable pour le prototype, mais le workbench final aura besoin d’un store de paramètres segmenté et de mises à jour throttled pour certains contrôles.

### AUD-012 — Dette d’interface déjà identifiée

**Sévérité : P2 produit**  
**Fichier :** `src/styles.css`, lignes 16–23.

Le layout de démonstration et le gradient décoratif ne correspondent pas au workbench final. Ne pas mélanger ce nettoyage avec la baseline ou la parité volumétrique.

### AUD-013 — Absence de lockfile dans le paquet pre-baseline

**Sévérité : P0 reproductibilité**

Le paquet fixe les versions dans `package.json`, mais ne contient pas encore de `package-lock.json`. La première installation réussie doit le générer avec la version npm consignée, puis les builds utilisent `npm ci`.

### AUD-014 — Qualité numérique non démontrée par l’audit statique

**Sévérité : P0 de preuve, pas nécessairement défaut de code**

La présence d’une grille MAC, de BFECC, d’un CFL GPU et d’un cycle multigrille ne prouve pas la convergence, la faible divergence ou la conservation. Les assertions structurelles actuelles doivent être complétées par des cas manufacturés et des réductions de métriques.

## Ordre de traitement recommandé

1. PR-000 : installation, build, runtime, Strict Mode et AUD-001/AUD-002/AUD-013.
2. PR-001 : CI, lockfile, rapport de warnings et contrôles reproductibles.
3. PR lifecycle : AUD-003/AUD-004/AUD-006.
4. PR observabilité : AUD-005/AUD-008/AUD-010/AUD-014.
5. PR qualité/UI : AUD-007/AUD-009/AUD-011/AUD-012.

## Ce que Copilot ne doit pas déduire

- Cet audit ne confirme pas qu’une fuite se produit sur tous les navigateurs.
- Il ne confirme pas que les shaders compilent avec `slangc`.
- Il ne confirme pas que `renderer.backend.device` reste accessible au-delà de la version épinglée.
- Il ne mesure ni FPS, ni temps GPU, ni résidu.
- Il n’autorise pas une refonte anticipée du code avant la baseline.
