# Baseline report — Flame Lab v0.3

> Copier vers `docs/BASELINE_REPORT.md`. Remplir uniquement avec des résultats observés. Utiliser `PASS`, `FAIL`, `BLOCKED`, `SKIPPED` ou `NOT_READY`.

## 1. Identification

- Date :
- Commit :
- Branche :
- Opérateur :
- Handoff version :
- Changements locaux avant test :

## 2. Environnement hôte

- OS/version :
- CPU :
- RAM :
- GPU :
- VRAM/mémoire unifiée :
- Pilote :
- Écran/résolution :
- DPR :
- Alimentation/mode énergie :
- Node :
- npm :
- `slangc` :
- Navigateur/version :
- Three.js :
- WebGPU adapter :
- Features/limits pertinentes :

Référence : `docs/BASELINE_ENVIRONMENT.json` si généré.

## 3. Commandes sans dépendances

| Commande | Statut | Sortie/référence |
|---|---|---|
| `npm run baseline:collect` | | |
| `npm run validate:handoff` | | |
| `npm run memory:estimate` | | |
| `npm run integrity:check` | | |

## 4. Installation

### Commande initiale

```bash
npm install
```

- Statut :
- Durée :
- Erreur exacte :
- `package-lock.json` généré :
- `npm ls --depth=0` :
- Scripts de lifecycle observés :
- Audit/licences inhabituelles :

### Reproduction propre

```bash
rm -rf node_modules
npm ci
```

- Statut :
- Diff de lockfile :

## 5. Build et shaders

| Commande | Statut | Notes |
|---|---|---|
| `npm run typecheck` | | |
| `npm run build` | | |
| `npm run preview` | | |
| `npm run shader:build` | | |
| `git diff --exit-code -- src/shaders/generated` | | |

### Slang

- Exécutable/origine :
- Version complète :
- Checksum binaire :
- WGSL modifié :
- Analyse du diff :

## 6. Runtime WebGPU

- Adapter obtenu :
- Device créé :
- Features :
- Limits :
- `getCompilationInfo()` :
- Error scopes :
- `device.lost` :
- Warnings Three.js :
- Erreurs console :
- Image visible/non noire :

## 7. Cas fonctionnels Planar2D

| ID | Cas | Statut | Capture/notes |
|---|---|---|---|
| 2D-01 | Beauty | | |
| 2D-02 | Velocity | | |
| 2D-03 | Fuel | | |
| 2D-04 | Temperature | | |
| 2D-05 | Oxygen | | |
| 2D-06 | Soot | | |
| 2D-07 | Pressure | | |
| 2D-08 | Divergence | | |
| 2D-09 | Obstacle | | |
| 2D-10 | CFL | | |
| 2D-11 | Bougie | | |
| 2D-12 | Torche | | |
| 2D-13 | Déflecteur | | |
| 2D-14 | Obstacles ×4 | | |
| 2D-15 | Pause/reprise ×20 | | |
| 2D-16 | Reset ×20 | | |
| 2D-17 | Resize ×20 | | |
| 2D-18 | Session 5 min | | |
| 2D-19 | Onglet masqué/repris | | |
| 2D-20 | Strict Mode double mount | | |
| 2D-21 | Unmount pendant `requestDevice()` | | |
| 2D-22 | Unmount pendant `renderer.init()` | | |
| 2D-23 | Unmount pendant compilation solveur | | |

## 8. Lifecycle et ressources

- Double RAF détecté :
- Allocation/pipeline par frame :
- Croissance mémoire après reset :
- Erreur après dispose :
- Erreur resize :
- Readback par frame :
- Capture GPU effectuée :
- Ressource acquise après annulation détruite :
- Génération de runtime/log :
- Test `AUD-001` :

## 9. Performance

> Ne remplir que si mesuré. Toujours préciser la méthode.

- Résolution simulation :
- Dispatches/step :
- Sous-pas réels :
- Canvas/DPR :
- FPS p50/p95/p99 :
- Frame time p50/p95/p99 :
- `cpu-encode-ms` :
- `cpu-submit-ms` :
- `gpu-ms` et méthode :
- Mémoire brute estimée (`memory:estimate`) :
- Mémoire mesurée/outil :
- Warmup/durée/répétitions :

## 10. Défauts

### P0 bloquants

| ID | Catégorie | Reproduction | Cause | Contournement |
|---|---|---|---|---|

### P1 majeurs

### P2 mineurs

## 11. Correctifs minimaux appliqués

| Fichier | Défaut reproduit | Changement | Test de non-régression |
|---|---|---|---|

## 12. Tests non exécutés

| Test | Statut | Raison | Action requise |
|---|---|---|---|

## 13. Artefacts

| Artefact | Emplacement | SHA-256 |
|---|---|---|

## 14. Conclusion

- Baseline reproductible : OUI / NON
- Statut PR-000 : PASS / FAIL / CONDITIONAL
- Go vers PR-002/PR-003 : GO / NO-GO / CONDITIONAL GO
- Conditions :
- Risques ouverts :
- Prochaine PR autorisée :
