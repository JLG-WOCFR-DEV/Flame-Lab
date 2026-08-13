# Runbook de baseline — Flame Lab v0.3

**But :** transformer le prototype livré en une baseline reproductible avant toute intégration 3D.  
**Sortie obligatoire :** `docs/BASELINE_REPORT.md`, un `package-lock.json` vérifié et une décision Go/No-Go explicite.

Ce runbook est procédural. Il ne donne pas à Copilot l’autorisation de refactorer le projet.

## 1. Préconditions

### Machine principale

- Node.js compatible avec `.nvmrc` et `package.json` ;
- npm ;
- accès au registre npm ;
- Chrome ou Edge stable avec WebGPU ;
- contexte `localhost` ou HTTPS ;
- GPU et pilotes à jour ;
- `slangc` installé pour la phase de parité shader, ou statut `BLOCKED` documenté.

### Fichiers à ne pas modifier avant le premier passage

```text
src/
shaders/
src/shaders/generated/
package.json
vite.config.ts
```

Une correction n’est autorisée qu’après reproduction d’un échec et consignation de sa sortie exacte.

## 2. Phase 0 — Capture de l’environnement, sans installation

```bash
node --version
npm --version
npm run baseline:collect
npm run package:check
npm run docs:check
npm run notices:check
npm run upstream:check
```

Vérifier les fichiers générés :

```text
docs/BASELINE_ENVIRONMENT.md
docs/BASELINE_ENVIRONMENT.json
```

Compléter manuellement : GPU, pilote, navigateur, DPR, mode énergie et écran.

## 3. Phase 1 — Contrôles sans dépendances

```bash
npm run validate:handoff
npm run integrity:check
```

Résultat attendu : les contrôles structurels passent. Un échec ici doit être corrigé avant `npm install`, afin de distinguer les problèmes du dépôt des problèmes de dépendances.

## 4. Phase 2 — Installation reproductible

### Premier passage du handoff

Le dépôt ne contient volontairement pas de lockfile fabriqué sans installation complète. Exécuter :

```bash
npm install
```

Puis vérifier :

```bash
npm ls --depth=0
npm run package:check
```

Examiner le diff de `package-lock.json`. Ne pas accepter silencieusement :

- une version différente des versions exactes de `package.json` ;
- un changement de moteur Node ;
- un paquet inattendu ;
- un script de post-install non expliqué ;
- une modification de `package.json` par l’outil.

Une fois validé, les exécutions suivantes utilisent exclusivement :

```bash
npm ci
```

## 5. Phase 3 — TypeScript et build

```bash
npm run typecheck
npm run build
npm run preview
```

Conserver les sorties complètes en cas d’échec. Classer chaque défaut :

```text
ENVIRONMENT   Node/npm/OS/registre
DEPENDENCY    résolution, types, API de version
SOURCE        erreur TypeScript ou logique locale
SHADER        WGSL/Slang/bindings
GPU_RUNTIME   adapter/device/pipeline/validation
DOCUMENTATION contrat de handoff obsolète
```

## 6. Phase 4 — Parité Slang → WGSL

Définir le compilateur :

```bash
SLANGC=/chemin/vers/slangc npm run shader:build
npm run shader:check
npm run bindings:check
npm run typecheck
npm run build
```

Avant de committer, examiner :

```bash
git diff -- shaders src/shaders/generated
```

### Critère

- zéro diff : les artefacts livrés sont reproductibles ;
- diff expliqué : analyser version/flags Slang et WGSL généré ;
- échec : statut `FAIL` ou `BLOCKED`, jamais « probablement valide ».

Consigner la version complète de `slangc` et son origine.

## 7. Phase 5 — Runtime WebGPU 2D

### Démarrage

```bash
npm run dev
```

Ouvrir les DevTools avant le chargement. Relever :

- navigateur/version ;
- adapter et limites exposées ;
- erreurs `getCompilationInfo()` ;
- erreurs des error scopes ;
- avertissements Three.js ;
- statut `device.lost`.

### Cas obligatoires

1. presets Bougie, Torche et Déflecteur ;
2. dix diagnostics ;
3. obstacles `none`, `disc`, `baffle`, `pillars` ;
4. injection haute + CFL faible ;
5. un puis trois cycles multigrille ;
6. pause/reprise ×20 ;
7. reset ×20 ;
8. resize ×20 ;
9. changement de preset pendant la simulation ;
10. session continue de cinq minutes.

Pour chaque cas : `PASS`, `FAIL`, `BLOCKED`, `SKIPPED` ou `NOT_READY`.

## 8. Phase 6 — Lifecycle et capture de preuve

Collecter au minimum :

```text
artifacts/baseline/<date>/console.txt
artifacts/baseline/<date>/environment.json
artifacts/baseline/<date>/screenshots/*.png
artifacts/baseline/<date>/metrics/*.json
artifacts/baseline/<date>/gpu-capture/     # si disponible
```

Les gros artefacts ne sont pas nécessairement committés. Le rapport doit indiquer leur emplacement et leur hash.

Vérifier qu’il n’existe pas :

- deux boucles `requestAnimationFrame` simultanées ;
- texture ou buffer recréé par frame ;
- croissance monotone évidente après resets ;
- readback GPU→CPU dans la boucle ;
- appel après `dispose()` ;
- erreur de validation au resize.

## 9. Phase 7 — Rapport et décision

```bash
cp docs/BASELINE_REPORT_TEMPLATE.md docs/BASELINE_REPORT.md
```

Le rapport contient :

- commandes exactes ;
- sorties et erreurs ;
- versions ;
- captures ;
- changements minimaux ;
- tests non exécutés ;
- risques ;
- conclusion `GO`, `NO-GO` ou `CONDITIONAL GO` pour PR-002/PR-003.

### Go minimal vers la parité 3D

- installation et build réussis ;
- rendu 2D non noir ;
- pipelines créés ;
- reset/resize stables ;
- limites connues documentées ;
- aucun défaut P0 non contourné.

### Stop conditions

Arrêter l’ajout 3D si :

- le device partagé n’est pas fiable ;
- la chaîne Slang/WGSL est incohérente ;
- une fuite GPU reproductible existe ;
- une API Three.js déclarée dans le code n’existe pas dans la version installée ;
- la baseline dépend d’un patch non documenté.

## 10. Discipline de correction

Pour chaque correctif de baseline :

1. reproduire ;
2. écrire la cause ;
3. appliquer le plus petit changement ;
4. ajouter un contrôle de non-régression ;
5. réexécuter le runbook concerné ;
6. mettre à jour le rapport ;
7. ne pas profiter du correctif pour reformater ou réarchitecturer.
