# Prompts opérationnels pour Copilot

Chaque prompt est volontairement borné. Copier un seul bloc à la fois dans Copilot Agent.

## Prompt PR-000 — Baseline

```text
Lis START_HERE.md, HANDOFF_COPILOT.md, .github/copilot-instructions.md,
docs/EXECUTIVE_DECISIONS.md et docs/BASELINE_RUNBOOK.md.

N’effectue aucun refactor ni ajout fonctionnel. Exécute le runbook de baseline,
collecte les sorties exactes et crée docs/BASELINE_REPORT.md depuis le template.
Les seules modifications de source autorisées sont des correctifs minimaux pour
un échec reproduit. Ajoute un test ou contrôle de non-régression pour chaque
correctif. Génère package-lock.json avec npm, pas avec un autre gestionnaire.
Termine par une décision GO/NO-GO/CONDITIONAL GO pour le backend 3D et liste
tous les tests non exécutés. Ne prétends pas qu’un navigateur ou slangc a été
testé sans preuve.
```

## Prompt PR-001 — CI reproductible

```text
À partir d’une baseline verte, rends les commandes locales et CI identiques.
Utilise npm ci, Node 22 et les workflows existants. N’ajoute pas encore R3F,
Base UI, StyleX, oxlint, oxfmt ou React Doctor dans le même commit. Commence par
le build reproductible et les checks du handoff. Si tu ajoutes un outil de
qualité, fais un commit/PR séparé sans changement fonctionnel ni reformatage
massif. Mets à jour docs/CI_POLICY.md et le rapport de versions.
```

## Prompt PR-002 — Fetch upstream

```text
Lis docs/UPSTREAM_INTEGRATION_PLAN.md et
references/upstream/threejs-r185/source.lock.json. Exécute le fetch piné,
vérifie les Git blob SHA et SHA-256, conserve la source immuable et complète
THIRD_PARTY_NOTICES.md. N’adapte pas encore le code dans src/. Produis un rapport
de provenance et fais échouer les checks si la source ou la licence diffèrent.
```

## Prompt PR-003 — Parité volumétrique isolée

```text
Intègre une page/entry isolée reproduisant l’exemple Three.js r185 piné.
Adapte uniquement imports, montage et assets. Conserve grille, fixed timestep,
passes, paramètres et rendu upstream. Ajoute Start emission / Stop emission et
utilise le terme arrêt d’émission. Ne modularise pas profondément, ne porte pas
vers Slang, n’ajoute pas GLB générique ni collisions. Conserve le backend 2D.
Produis captures avec sidecars, métriques contextualisées et UPSTREAM_DELTA.md.
```

## Prompt PR-004 — Contrat backend

```text
Implémente le contrat de docs/BACKEND_CONTRACT.md autour des backends existants
sans réécrire leur logique. GpuRuntime possède adapter/device/queue. Le switch
attend le teardown complet, empêche deux RAF et sépare les états. Ajoute tests
de 20 switches, reset, resize et dispose. Aucun champ GPU dans React state.
```

## Prompt PR-005 — Modularisation 3D

```text
Extrais le backend Volume3D selon docs/THREE_VOLUME_FIRE_EXTRACTION_MAP.md.
Une PR ne change ni équations ni paramètres. Chaque module documente ressources
créées/empruntées, reset, resize et dispose. Compare à la baseline A1 avec le
protocole visuel. Toute divergence doit être expliquée. Ne porte pas vers Slang.
```

## Prompt PR-006 — Émetteur pondéré par aire

```text
Ajoute un émetteur GLB pour meshes statiques. Prétraite les triangles, calcule
leurs aires et construit une distribution CDF/alias. Le débit doit rester proche
pour trois tessellations de la même surface. Filtre les triangles dégénérés,
applique les transformations monde et offre un diagnostic des échantillons.
Conserve l’émetteur vertex upstream seulement comme preset de parité.
```

## Prompt PR-007 — Collisions 3D

```text
Commence par une primitive analytique puis une voxelisation binaire d’un mesh
statique. Ajoute une vue slice/occupancy, conditions de non-pénétration et reset
propre. Mesure mémoire et coût. Ne combine pas dans ce PR SDF haute qualité,
obstacles dynamiques, pyrolyse et eau.
```

## Prompt Gate Slang 3D

```text
Exécute exclusivement le spike décrit dans docs/SLANG_3D_GATE.md. Une texture
3D est écrite par Slang/WGSL natif et lue par Three.js/TSL sur le même GPUDevice,
sans readback ni copie. Compare une passe déterministe TSL et Slang, teste
lifecycle et Chrome/Safari, puis rédige un ADR KEEP_TSL/HYBRID/
MIGRATE_INCREMENTALLY. Ne migre aucune passe de production avant la décision.
```

## Prompt de revue d’une PR GPU

```text
Revois cette PR comme un changement GPU critique. Vérifie ownership, usages de
textures, bind group layouts, formats, dimensions, limites device, ping-pong,
ordre des passes, reset/resize/dispose, device lost, double RAF, allocations par
frame, readback, labels, erreurs async, tests et rollback. Distingue ce qui est
prouvé statiquement, au build, au runtime et par benchmark. Signale toute
affirmation de performance ou physique sans contexte/protocole.
```
