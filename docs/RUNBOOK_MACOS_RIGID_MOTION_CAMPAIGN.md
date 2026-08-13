# Runbook macOS — campagne mouvement rigide

Version active : **`0.6.6-alpha.3`**.  
Machine de référence locale : **macOS · Apple Silicon (Metal/WebGPU)** · Chrome stable.

> La gate historique cite Windows 11 / NVIDIA. Sur macOS, les artefacts restent
> **valides pour smoke + calibration provisoire**, mais **ne remplacent pas**
> une baseline Windows/NVIDIA si vous visez la publication multi-plateforme.
> Archiver l’environnement dans chaque rapport runtime.

## Prérequis

```bash
node -v   # >= 22.12 (testé aussi avec Node 26)
npm -v
```

Chrome (ou Chromium) avec WebGPU :

```text
chrome://gpu  → WebGPU : Hardware accelerated
```

Safari WebGPU reste plus variable ; le runbook principal utilise **Chrome**.

## Tester WebGPU Windows / NVIDIA depuis le Mac (Tailscale)

**Question fréquente** : si le serveur tourne sur le Mac et que j’ouvre l’URL via
Tailscale depuis le PC Windows, est-ce le GPU NVIDIA qui calcule ?

**Oui pour le GPU, avec une contrainte de *secure context*.**

| Qui | Rôle |
|---|---|
| Mac | sert uniquement les fichiers JS/HTML (`vite preview` / `dist/`) |
| Navigateur **Windows** | exécute WebGPU → **GPU local (NVIDIA)** si le contexte est sûr |

WebGPU n’existe que dans le **navigateur client**. Le serveur Node ne fait aucun
compute GPU. Donc Chrome/Edge sur le PC Windows utilise bien le stack Windows/NVIDIA
**à condition** que la page soit un [secure context](https://developer.mozilla.org/en-US/docs/Web/Security/Secure_Contexts) :

| URL ouverte sur le PC Windows | Secure context ? | WebGPU |
|---|---|---|
| `http://127.0.0.1:4180` (preview **local** sur le PC) | oui | OK |
| `http://localhost:4180` | oui | OK |
| `https://…` (certificat valide, y compris Tailscale Serve) | oui | OK |
| `http://100.x.x.x:4180` (IP Tailscale en clair) | **non** en général | **souvent bloqué** |
| `http://mac-mini-m4:4180` | **non** en général | **souvent bloqué** |

Vérification immédiate dans la console Windows :

```js
const h = window.__FLAME_LAB_TEST_API__.getRuntimeHealth();
console.log(h.page);     // secureContext, webgpu, insecureRemoteHost
console.log(h.adapter);  // vendor / architecture — doit mentionner NVIDIA si OK
console.log(h.hints);
```

### Option A — recommandée pour la gate : build + preview **sur le PC Windows**

Sur le PC (repo cloné ou sync) :

```bash
npm ci
npm run build
npm run preview -- --host 127.0.0.1 --port 4180
# Chrome/Edge : http://127.0.0.1:4180
npm run rigid-motion-campaign:soak -- --url http://127.0.0.1:4180 --quality balanced --repeats 3
```

C’est le chemin le plus fiable pour `0.6.6-browser-scripted-rigid-motion-campaign-validation`.

### Option B — servir depuis le Mac, client Windows (Tailscale)

1. Sur le Mac, preview **écoutant le réseau** (pas seulement 127.0.0.1) :

```bash
npm run build
npm run preview:lan   # 0.0.0.0:4180
```

2. **HTTPS obligatoire** pour WebGPU hors localhost. Avec Tailscale Serve :

```bash
# Mac : expose le preview en HTTPS sur le tailnet
tailscale serve --bg 4180
tailscale serve status
```

Puis sur le PC Windows, ouvrir l’URL **https://** affichée (ex.
`https://mac-mini-m4.<tailnet>.ts.net/`), **pas** `http://100.…`.

3. Sur Windows : Chrome ou Edge, `chrome://gpu` → WebGPU Hardware accelerated.
4. Console : `getRuntimeHealth().adapter` doit coller à NVIDIA (pas un adaptateur
   fallback logiciel).

> Le Portly actuel `Flame Lab/preview` est souvent en `--host 127.0.0.1` : inaccessible
> depuis le PC. Utiliser `preview:lan` ou mettre à jour la commande Portly en
> `--host 0.0.0.0` si vous voulez le mode B.

### Option C — déployer le `dist/` statique

```bash
npm run build
# copier dist/ vers n’importe quel hébergeur HTTPS statique
# (Cloudflare Pages, Netlify, nginx+TLS, partage SMB + serveur local HTTPS, …)
```

Même règle : le **client** Windows doit charger en HTTPS (ou localhost). Le GPU
utilisé est toujours celui de la machine qui ouvre le navigateur.

### Ce que ça ne remplace pas

- Un run Playwright **sur le Mac** mesure Metal, pas NVIDIA.
- Pour la gate Windows 11 / Chrome|Edge / NVIDIA, les artefacts doivent être
  générés **depuis un navigateur sur le PC** (options A/B/C ci-dessus) avec
  `env.json` / `getRuntimeHealth().adapter` archivés.
- **Electron** peut venir plus tard comme shell desktop ; ce n’est **pas** la
  preuve de gate (voir [`WINDOWS_NVIDIA_GATE_HANDOFF.md`](./WINDOWS_NVIDIA_GATE_HANDOFF.md)).

### Remettre les vérifs NVIDIA à l’agent

```bash
# Sur le PC, après smoke/soak → dossier validation-artifacts/win-nvidia-…
npm run windows-nvidia:pack -- validation-artifacts/win-nvidia-YYYYMMDD
# → MANIFEST.windows-nvidia.json + HANDOFF.windows-nvidia.md
```

Checklist complète + Electron : [`WINDOWS_NVIDIA_GATE_HANDOFF.md`](./WINDOWS_NVIDIA_GATE_HANDOFF.md).

## Phase 0 — build reproductible

Depuis la racine du dépôt :

```bash
npm ci                 # ou npm install si le lockfile vient d’être créé
npm run validate:project
npm run typecheck
npm run build
npm run preview        # ou npm run dev
```

Ouvrir l’URL Vite affichée (souvent `http://localhost:4173` en preview,
`http://localhost:5173` en dev).

## Phase 1 — smoke runtime

1. Backend **Volume3D**, profil **Balanced**.
2. Scène théière ou cube collision.
3. Collisions **ON**, source **Émetteur sélectionné seulement**.
4. Attendre `collisionStatus = ready`.
5. Mouvement du solide → **Rigide sélectionné · warp expérimental**.
6. Déplacer / tourner l’émetteur : pas de rebuild par frame ; métriques
   `collisionMotionActive`, vitesses linéaire/angulaire finies.
7. **Mesurer flux relatif** une fois : rapport schema 1 sans NaN.

Critères smoke :

- pas de device lost ;
- pas de readback permanent (FPS stable hors diagnostic) ;
- fallback propre si échelle non uniforme.

## Phase 2 — campagne scriptée

### Autorun query-string (recommandé smoke)

```text
http://localhost:5173/?flameRigidCampaign=combined&quality=balanced&autoDownload=1
```

Paramètres :

| Query | Effet |
|---|---|
| `flameRigidCampaign` | preset (`combined`, `translation-slow`, …) |
| `quality` | `safe` / `balanced` / `reference` / `high` |
| `runtimeProfile` / `profile` | `lite` (défaut, rendu Safe) ou `gate` |
| `autoDownload=1` | télécharge JSON (+ PNG) à la fin |
| `samples` | nombre d’échantillons (optionnel) |
| `warmup` | secondes de warmup (optionnel) |
| `capture=0` | désactive le PNG |
| `preserveFields=0` | snapshot logique sans champs GPU |

Ne pas combiner avec `flameBaseline=…` dans la même URL (la baseline a priorité et annule l’autorun rigide).

### Diagnostics volume (pression + RHS GPU)

Hors mouvement rigide, cadre collision **statique** :

```bash
# Safe + Balanced, aperture SDF (défaut)
npm run volume-diagnostics:browser -- --url http://127.0.0.1:4180 --qualities safe,balanced

# Matrice qualité × mode d’aperture
npm run volume-diagnostics:browser -- \
  --url http://127.0.0.1:4180 \
  --qualities safe,balanced,reference \
  --apertures sdf,geometric-supersampled,geometric-contour,geometric-cutcell \
  --warmup 2 \
  --out validation-artifacts/macos-m4-volume-diagnostics-matrix-…

# → pressure-*/rhs-*/summary-*/matrix-diagnostics-*.json, DIAGNOSTICS.md
```

API : `setFaceApertureMode(mode)`, `prepareCollisionDiagnostics({ warmupSeconds })`,
`runPressureConvergenceDiagnostic` / `runSmallCellGpuRhsDiagnostic`.
Smoke aussi `getCollisionCacheStatus` + `rebuildCollisionForRigidReference`
(rebuild de référence, **pas** multi-émetteurs rigides).

Le prepare avance le **temps simulé**, allume les émetteurs, puis pause. Chaque
diagnostic sème sous freeze une advection non projetée + **impulse pure-write**
(`diagnostic-velocity-impulse`) pour un RHS operator-consistent. Pas d’overwrite
boost post-`divergenceRaw` (stagnait Jacobi). Les passes n’échantillonnent pas la
Storage3DTexture cible. Le runner échoue si le RHS reste trivial.

Dernière matrice macOS : `validation-artifacts/macos-m4-volume-diagnostics-matrix-20260804b`
(12/12 fixture ok ; contour/cutcell → SDF sur théière ; pas de claim Windows/NVIDIA).

Coûts dispatch/readback (après un run diagnostics) :

```bash
npm run volume-diagnostics:cost -- validation-artifacts/macos-m4-volume-diagnostics-cost-20260804c
# → COST_ANALYSIS.json + COST_ANALYSIS.md
```

Mesures wall-clock CPU uniquement. Production : toujours `divergence-raw` +
`divergence-finalize` (2 dispatches) ; `redistribute-rhs` change le travail de
finalize, pas le nombre de dispatches. Le dual-path diagnostic (clamp puis redis)
n’est pas le coût d’un sous-pas production.

### Tri-compare clamp / gather / oracle WSR

```bash
npm run small-cell-tri-compare:browser -- \
  --url http://127.0.0.1:4180 \
  --qualities safe,balanced \
  --out validation-artifacts/macos-m4-small-cell-tri-compare-…
# → gpu-rhs-*, oracle-wsr-*, compare-*, TRI_COMPARE.md
```

- GPU clamp + gather : même RHS live (impulse fixture)
- Oracle WSR **fluide** (`grid: 'fluid-resampled'`) : non vacuous, partial cells
- Oracle WSR **collision** : baseline souvent vacuous (0 small cells)
- `dumpDebugSnapshot()` v2 expose `lastDiagnostics` + hints (aperture/RHS/study)
- Dernier smoke : `validation-artifacts/macos-m4-small-cell-tri-compare-20260804d`

### Baseline locale figée (Safe + Balanced)

```bash
# preview Portly Flame Lab/preview :4180 déjà buildé
npm run rigid-motion-campaign:baseline -- --url http://127.0.0.1:4180
# → validation-artifacts/macos-m4-local-baseline-…/{safe,balanced}/
# → BASELINE.json + tracking-analysis.json + agent-analysis.json
# → validation-artifacts/LATEST_MACOS_BASELINE.json
```

### Rôles produit (décision macOS)

| Qualité | Rôle | Usage |
|---|---|---|
| **Safe** | interactif (défaut session) | édition ~60 Hz, smoke agent |
| **Balanced** | validation | GO paroi Metal, seuils calibrés |
| Reference / High | fidélité | non interactif |

### Playwright — matrice smoke + debug agent (recommandé macOS)

Smoke **agent / perf** (Safe + lite, une session Chrome) :

```bash
# preview via Portly (Flame Lab/preview :4180) ou :
npm run build && npx vite preview --host 127.0.0.1 --port 4180

node scripts/run-rigid-motion-campaign-browser.mjs \
  --url http://127.0.0.1:4180 \
  --matrix smoke \
  --quality safe \
  --profile lite \
  --samples 5 \
  --out validation-artifacts/macos-m4-smoke-safe-lite-$(date +%Y%m%d-%H%M%S)

npm run rigid-motion-campaign:analyze -- validation-artifacts/macos-m4-smoke-safe-lite-…
```

Smoke **calibration paroi** (Balanced, seuils `macos-metal-v1`) :

```bash
node scripts/run-rigid-motion-campaign-browser.mjs \
  --url http://127.0.0.1:4180 \
  --matrix smoke --quality balanced --profile lite --samples 5 \
  --out validation-artifacts/macos-m4-smoke-balanced-…
```

Options utiles :

| Flag | Effet |
|---|---|
| `--quality safe\|balanced\|…` | grille de départ + `setQuality` API |
| `--profile lite\|gate` | plafonds rendu (lite) ou gate paroi seule |
| `--isolate-browser` | un Chrome par preset (secours flake) |
| (défaut) session unique | un Chrome pour toute la matrice |

`env.json` contient désormais l’**adapter WebGPU** (vendor/architecture) et le profil grille.

Dans la console page :

```js
const d = window.__FLAME_LAB_TEST_API__.dumpDebugSnapshot();
console.log(d.hints, d.environment.adapterVendor);
await window.__FLAME_LAB_TEST_API__.setQuality('safe');
```

> Cette piste **ne remplace pas** la gate Windows 11 / NVIDIA documentée dans `ROADMAP_ACTIVE.md`.

### Interprétation Safe vs Balanced

| Profil | Usage | Observation macOS |
|---|---|---|
| **Safe + lite v2** | smoke perf / agent | GPU p50 ~13–16 ms, FPS ~58–60 ; seuils quality-aware Safe |
| **Balanced + lite v2** | calibration paroi / GO physics | GPU p50 ~33–34 ms (grille 80³ domine) ; **GO** Metal ; pas encore 60 Hz |

Dispatch budget (encodeSimulationStep) : `pressureIterations + 7` par sous-pas
(6 Jacobi lite → **13** dispatches/sous-pas hors émetteurs). Le ratio voxels
Safe/Balanced (~2×) explique l’essentiel de l’écart GPU ; Jacobi 8→6 + émission
off donne un gain mesuré modeste (~38 → ~34 ms) sur Balanced.

### Console — matrice smoke (3 presets)

```js
const api = window.__FLAME_LAB_TEST_API__;
await api.waitUntilReady(120_000);
api.downloadEnvironmentSnapshot();
const matrix = await api.runRigidMotionCampaignSmokeMatrix({ autoDownload: true });
console.log(matrix.summary);
// window.__FLAME_LAB_RIGID_MOTION_CAMPAIGN_MATRIX_RESULT__
```

Puis copier les fichiers du dossier **Téléchargements** vers
`validation-artifacts/macos-m4-YYYYMMDD/` et exécuter :

```bash
node scripts/summarize-rigid-motion-artifacts.mjs validation-artifacts/macos-m4-YYYYMMDD
```

Dans le panneau diagnostics / motion (ou API navigateur) :

### Matrice minimale macOS

| # | Profil | Géométrie | Preset | Coupling | Slip |
|---|---|---|---|---:|---|
| 1 | Safe | cube fermé | `translation-slow` | 1 | free-slip |
| 2 | Safe | cube fermé | `rotation-slow` | 1 | free-slip |
| 3 | Balanced | cube fermé | `combined` | 1 | free-slip |
| 4 | Balanced | théière | `combined` | 1 | free-slip |
| 5 | Balanced | cube fermé | `translation-fast` | 1 | free-slip |
| 6 | Balanced | cube fermé | `rotation-fast` | 1 | free-slip |
| 7 | Reference | cube fermé | `combined` | 1 | free-slip |
| 8 | Balanced | cube fermé | `combined` | 0.5 | free-slip |
| 9 | Balanced | cube fermé | `combined` | 1 | no-slip |
| 10 | Balanced | cube fermé | `combined` | 0 | free-slip |

Étendre ensuite : GLB fermé utilisateur, soak 10 min sur la ligne 3.

### API navigateur (console)

```js
// Une fois le viewport prêt (apiVersion >= 9)
const api = window.__FLAME_LAB_TEST_API__;
const result = await api.runRigidMotionCampaign({
  preset: 'combined',
  // options optionnelles : sampleCount, durationSeconds, preserveSceneFields, …
});
console.log(result.report.outcome, result.report.checks);
// Télécharger / copier result.report JSON + capture éventuelle
```

Si l’API expose un nom légèrement différent, lister les clés :

```js
Object.keys(window.__FLAME_LAB_TEST_API__ ?? {})
```

### UI manuelle

1. Choisir profil + géométrie.
2. Collisions ON, source émetteur sélectionné, mode rigide sélectionné.
3. Lancer **Campagne trajectoire rigide** (ou libellé équivalent).
4. Attendre la fin (warmup + N mesures + restauration).
5. Exporter le rapport JSON + PNG.

## Phase 3 — archivage

Créer un dossier horodaté, par exemple :

```text
validation-artifacts/macos-m4-YYYYMMDD/
  env.json
  campaign-01-safe-cube-translation-slow.json
  campaign-01.png
  campaign-03-balanced-cube-combined.json
  campaign-03.png
  runtime-report-….json
  NOTES.md
```

### `env.json` minimal

```json
{
  "os": "macOS",
  "osVersion": "…",
  "arch": "arm64",
  "gpu": "Apple M4",
  "browser": "Chrome …",
  "webgpu": "hardware",
  "node": "…",
  "appVersion": "0.6.6-alpha.3",
  "commit": "…",
  "qualityDefault": "balanced"
}
```

### Checklist par run

- [ ] `outcome` ∈ {`go`, `conditional-go`, `no-go`}
- [ ] `checks` : `sample-count`, `finite-fields`, `stable-reference-field`, `restoration`
- [ ] 0 NaN / Inf
- [ ] 0 rebuild collision pendant la trajectoire (`stable-reference-field` pass)
- [ ] restauration scène réussie
- [ ] PNG + SHA-256 si demandé
- [ ] notes si clamp vitesse ou clamp domaine

## Phase 4 — soak (après smoke OK)

### Soak lite agent (répétitions smoke, recommandé d’abord)

```bash
npm run build
# Portly Flame Lab/preview :4180
npm run rigid-motion-campaign:soak -- \
  --url http://127.0.0.1:4180 \
  --quality safe \
  --repeats 3 \
  --samples 5 \
  --headless \
  --out validation-artifacts/macos-m4-soak-safe-lite-$(date +%Y%m%d)

# → SOAK_REPORT.json / SOAK_REPORT.md + matrix-soak-*.json
```

Options : `--minutes 10` (budget mur), `--preset combined` seul via
`--matrix soak` + base presets smoke par défaut (translation/rotation/combined).

Entre chaque run, le runner appelle `getRuntimeHealth()` + `dumpDebugSnapshot()`
et abort si `deviceLost`.

Dernier smoke local : `validation-artifacts/macos-m4-soak-safe-lite-20260804`
(9 runs, ~1,4 min, worst=conditional-go, no device lost).

### Soak mur 10 min (validation plus lourde)

Profil Balanced, preset `combined`, cube :

- durée 10 minutes mur (`--minutes 10 --repeats 99` ou boucle manuelle) ;
- motion actif en boucle ou rejoué ;
- noter FPS p95, dropped sim seconds, overload frames, device lost (oui/non).

## Interprétation des seuils

Les seuils actifs sont **`calibrated-relative-wall-thresholds-macos-metal-v1`**
(baseline `macos-m4-smoke-wallfix-20260804-033933`) :

| Métrique | Seuil warning |
|---|---:|
| pénétration relative max | 0,12 |
| fumée dans le solide max | 0,01 |
| divergence interface L∞ max | 3,0 |
| suivi de vitesse p95 (échantillons au-dessus du plancher) | 0,25 |

Plancher de suivi : `max(0,15 ; 0,20 × pic linéaire ou angulaire de la trajectoire)`.

- Dépassement pénétration / fumée / divergence / tracking → `conditional-go` (warning), pas forcément `no-go`.
- NaN, samples incomplets, révision collision changée, restauration ratée → `no-go`.

Ne pas confondre cette calibration macOS Metal avec une gate Windows 11 / NVIDIA.

## Non-objectifs de ce runbook

- multi-solides mobiles ;
- cut-cell mobile exacte ;
- couplage bidirectionnel ;
- combustion physique ;
- refonte UI Base UI / StyleX (track séparé, après baseline).

## Commandes de non-régression (hors navigateur)

```bash
npm run rigid-motion:check
npm run rigid-motion:behavior
npm run rigid-motion-diagnostic:check
npm run rigid-motion-diagnostic:behavior
npm run rigid-motion-trajectory:behavior
npm run rigid-motion-campaign:check
npm run rigid-motion-campaign:behavior
npm run validate:project
```
