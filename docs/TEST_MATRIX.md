# Matrice de tests — Flame Lab

## 1. Règle de preuve

Un contrôle statique, un build, un test navigateur, un benchmark et une validation numérique sont cinq catégories distinctes. Un succès dans l’une ne prouve pas les autres.

Chaque rapport utilise les statuts :

```text
PASS       exécuté et réussi
FAIL       exécuté et échoué
BLOCKED    impossible dans l’environnement, raison fournie
SKIPPED    volontairement non exécuté, justification fournie
NOT_READY  fonctionnalité absente
```

## 2. Matrice par gate

| ID | Catégorie | Test | Baseline 2D | Parité 3D | Production |
|---|---|---|---:|---:|---:|
| S-01 | statique | 20 WGSL présents et structurés | requis | requis | requis |
| S-02 | statique | contrats bindings | requis | requis | requis |
| S-03 | statique | architecture MAC/BFECC/CFL/multigrille | requis | non concerné | requis |
| S-04 | statique | aucun readback dans la boucle | requis | requis | requis |
| S-05 | statique | liens/docs/manifeste | requis | requis | requis |
| S-06 | statique | audit source/hash et graphe de tâches | requis | requis | requis |
| B-01 | build | `npm ci` | requis | requis | requis |
| B-02 | build | `tsc --noEmit` | requis | requis | requis |
| B-03 | build | Vite production | requis | requis | requis |
| H-01 | shader | compilation Slang réelle | requis | spike seulement | requis custom |
| H-02 | shader | `getCompilationInfo()` sans erreur | requis | requis TSL/WGSL | requis |
| R-01 | runtime | création renderer/device | requis | requis | requis |
| R-02 | runtime | image visible | requis | requis | requis |
| R-03 | runtime | pause/reprise/reset | requis | requis | requis |
| R-04 | runtime | resize | requis | requis | requis |
| R-05 | runtime | Strict Mode mount/unmount | requis | requis | requis |
| R-06 | runtime | device lost path | documenté | documenté | requis |
| L-01 | lifecycle | 50 resets | recommandé | requis | requis |
| L-02 | lifecycle | 20 backend switches | absent | requis | requis |
| L-03 | lifecycle | session 20 min | recommandé | requis | requis |
| L-04 | lifecycle | unmount pendant chaque `await` d’initialisation | requis | requis | requis |
| T-01 | temps | requested/effective/dropped distingués | documenté | requis instrumentation | requis |
| V-01 | visuel | captures de référence | requis | requis | requis |
| V-02 | visuel | image diff à paramètres identiques | recommandé | requis | requis |
| N-01 | numérique | norme divergence | futur B0 | diagnostic | requis par backend |
| N-02 | numérique | positivité/bornes | requis scalaires | requis dye | requis |
| N-03 | numérique | conservation | futur B0 | non physique | requis pour claims |
| P-01 | perf | contexte matériel complet | requis | requis | requis |
| P-02 | perf | p50/p95/p99 GPU | recommandé | requis | requis |
| P-03 | perf | mémoire estimée | recommandé | requis | requis |
| C-01 | compat | Chrome/Edge | requis | requis | requis |
| C-02 | compat | Safari Apple Silicon | avant release | avant release | requis |
| C-03 | compat | Firefox WebGPU | quand disponible | quand disponible | cible |
| O-01 | OSS | provenance upstream | non concerné | requis | requis |
| O-02 | OSS | notices/licence | requis | requis | requis |

## 3. Tests statiques existants

```bash
npm run shader:check
npm run bindings:check
npm run architecture:check
npm run numerics:check
npm run audit:check
npm run tasks:check
npm run memory:estimate
npm run docs:check
npm run upstream:check
npm run notices:check
npm run integrity:check
```

Les scripts doivent échouer avec un message actionnable et un code non nul.

## 4. Baseline navigateur 2D

### Environnement minimal

- Chrome ou Edge stable ;
- contexte HTTPS ou localhost ;
- WebGPU disponible ;
- console ouverte ;
- onglet Performance/Memory prêt.

### Cas

#### 2D-R01 — démarrage

1. charger l’application ;
2. vérifier absence d’erreur non capturée ;
3. vérifier rendu beauty ;
4. consigner adapter/device/limits.

#### 2D-R02 — diagnostics

Parcourir :

```text
beauty
velocity
fuel
temperature
oxygen
soot
pressure
divergence
obstacle
CFL
```

Aucune vue ne doit provoquer de pipeline rebuild par frame.

#### 2D-R03 — presets

Tester bougie, torche, vent, puis retour au preset initial.

#### 2D-R04 — obstacles

Tester none, disc, deflector, pillars ; déplacer/retourner/redimensionner.

#### 2D-R05 — stress lifecycle

- pause/reprise 20 fois ;
- reset 50 fois ;
- resize 20 fois ;
- cacher l’onglet 60 secondes ;
- reprendre ;
- unmount pendant `requestDevice()`, `renderer.init()` et compilation solveur ;
- vérifier qu’une ressource acquise tardivement est détruite ;
- laisser tourner cinq minutes.

## 5. Parité navigateur 3D

### 3D-R01 — source upstream

Reproduire avec :

```text
grid 100×100×200
pressure iterations 2
raymarch steps 16
volume resolution scale 0.5
fixed simulation step 1/120
```

### 3D-R02 — comportement théière

- théière visible ;
- drag ;
- motion boost ;
- wind lié au déplacement ;
- rotation ;
- sol et éclairage.

### 3D-R03 — arrêt d’émission

- état initial feu + fumée ;
- température émetteur à zéro ;
- disparition du feu ;
- persistance puis dissipation de fumée ;
- label UI « arrêt d’émission ».

### 3D-R04 — rendu

- scène ;
- pass volumétrique ;
- composition ;
- denoise on/off ;
- bloom on/off ;
- ombre volumétrique ;
- exposure/tone mapping.

### 3D-R05 — lifecycle

- 50 resets ;
- 20 resizes ;
- 20 switches 2D↔3D ;
- 20 minutes ;
- pas de croissance mémoire monotone inexpliquée.

## 6. Captures visuelles

Pour chaque capture de référence, stocker un sidecar JSON :

```json
{
  "id": "volume-r185-default-001",
  "backend": "volume-3d",
  "commit": "<local commit>",
  "upstreamCommit": "2431a09f46f34c560bc8e44b33be0e567723d5b9",
  "browser": "<name/version>",
  "gpu": "<adapter>",
  "canvas": [1920, 1080],
  "dpr": 1,
  "grid": [100, 100, 200],
  "pressureIterations": 2,
  "raymarchSteps": 16,
  "resolutionScale": 0.5,
  "seed": 12345,
  "timeSeconds": 4
}
```

Une capture sans paramètres n’est pas une baseline reproductible.

## 7. Tests numériques 2D futurs

### N2D-01 — projection

Après projection, mesurer L2/L∞ de la divergence sur cellules fluides.

### N2D-02 — BFECC borné

Advecter un carré/gaussienne et vérifier :

- pas de valeur hors extrema tolérés ;
- erreur L1/L2 ;
- comparaison semi-Lagrangian.

### N2D-03 — multigrille

Mesurer réduction de résidu par cycle et comparaison Jacobi.

### N2D-04 — CFL

Injecter une vitesse connue et vérifier `dt_eff` attendu sans readback par frame ; readback de test ponctuel autorisé.

### N2D-05 — obstacles

Vérifier flux normal, cellules solides et absence de NaN.

## 8. Tests de compatibilité

| Plateforme | Navigateur | Priorité | Notes |
|---|---|---:|---|
| Windows 11 | Chrome stable | P0 | GPU discret principal |
| Windows 11 | Edge stable | P0 | backend Chromium |
| macOS Apple Silicon | Safari stable | P0 release | mémoire unifiée/Metal |
| macOS Apple Silicon | Chrome stable | P1 | Dawn/Metal |
| Linux | Chrome/Chromium | P1 | support variable |
| Firefox | stable/nightly selon support | P2 | consigner flags éventuels |
| Android haut de gamme | Chrome | P2 | profil Safe seulement au départ |

## 9. Tests licence/provenance

- tag/commit exact ;
- blob SHA exact ;
- licence incluse ;
- SHA-256 local ;
- fichier upstream immuable ;
- adaptations séparées ;
- `THIRD_PARTY_NOTICES.md` à jour ;
- aucun code AGPL/GPL ou sans licence incorporé par erreur.

## 10. Definition of Done d’une fonctionnalité GPU

- code ;
- labels de ressources/pipelines ;
- test statique ;
- test runtime ;
- lifecycle ;
- diagnostic ;
- budget mémoire ;
- mesure performance ;
- documentation ;
- rollback ;
- licences ;
- aucune affirmation non vérifiée.
