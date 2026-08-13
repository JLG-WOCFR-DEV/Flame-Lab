# Backlog technique priorisé

Ce backlog est dérivé du code présent et de la roadmap. Il ne remplace pas les issues GitHub ; il fournit les identifiants stables à utiliser lors de leur création.

## P0 — avant ou pendant la baseline

| ID | Sujet | Source | PR cible | Sortie attendue |
|---|---|---|---|---|
| FLAME-001 | course de cleanup pendant init async | AUD-001 | PR-000 | test Strict Mode + ownership corrigé si reproduit |
| FLAME-002 | compatibilité device partagé Three.js | AUD-002 | PR-000 | build/runtime sur version épinglée |
| FLAME-003 | lockfile absent | AUD-013 | PR-000 | `package-lock.json` + `npm ci` |
| FLAME-004 | preuve runtime v0.3 absente | VALIDATION | PR-000 | `BASELINE_REPORT.md` |
| FLAME-005 | source upstream non fetchée | source lock | PR-002 | source + licence vérifiées hors ligne |

## P1 — fondations produit

| ID | Sujet | PR cible |
|---|---|---|
| FLAME-101 | récupération `device.lost` | PR-005 |
| FLAME-102 | pause/reprise onglet caché | PR-005 |
| FLAME-103 | temps abandonné et surcharge observables | PR-006 |
| FLAME-104 | temps demandé vs temps CFL effectif | PR-006 / Track B |
| FLAME-105 | timestamp queries et rapport perf | PR-006 |
| FLAME-106 | mémoire estimée par profil | PR-006 |
| FLAME-107 | parité visuelle Volume3D | PR-003 |
| FLAME-108 | contrat multi-backend | PR-004 |
| FLAME-109 | lifecycle Volume3D | PR-005 |
| FLAME-110 | modularisation à résultat constant | PR-007 |
| FLAME-111 | émetteur pondéré par aire | PR-008 |
| FLAME-112 | import GLB et zones combustibles | PR-009 |
| FLAME-113 | obstacles analytiques 3D | PR-010 |
| FLAME-114 | voxelisation statique | PR-011 |
| FLAME-115 | gate Slang StorageTexture3D | PR-012 |

## P2 — qualité et produit

| ID | Sujet | PR cible |
|---|---|---|
| FLAME-201 | presets versionnés | PR-013 |
| FLAME-202 | workbench Base UI + StyleX | PR-014 |
| FLAME-203 | négociation automatique de qualité | après PR-006 |
| FLAME-204 | capture GPU déterministe | après observabilité |
| FLAME-205 | accessibilité clavier/lecteur d’écran | workbench |
| FLAME-206 | suppression usages GPU inutiles | après mesure |
| FLAME-207 | worker/offscreen selon support | après baseline perf |

## P3 — physique causale et validation

| ID | Sujet |
|---|---|
| FLAME-301 | fuel de surface et ignition |
| FLAME-302 | pyrolyse simplifiée |
| FLAME-303 | fuel gazeux/O₂/produits |
| FLAME-304 | formation/oxydation de suie |
| FLAME-305 | refroidissement et pertes thermiques |
| FLAME-306 | eau, vaporisation et vapeur |
| FLAME-307 | propagation sur matériaux |
| FLAME-308 | Planar2D low-Mach variable-density |
| FLAME-309 | tables Cantera |
| FLAME-310 | validation FDS/PeleLMeX |

## Règles de triage

- Une issue de physique doit inclure variables, unités et bilan attendu.
- Une issue performance doit inclure profil, GPU, navigateur et mesure avant/après.
- Une issue visuelle doit inclure seed, preset, caméra et capture de référence.
- Une issue lifecycle doit inclure séquence exacte d’actions et nombre de répétitions.
- Une issue upstream doit inclure tag, commit, blob et licence.
