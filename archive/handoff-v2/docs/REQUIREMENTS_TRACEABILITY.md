# Matrice de traçabilité des exigences

Cette matrice relie les demandes utilisateur, les décisions, le code et les preuves. Un statut `PLAN` n’est pas une fonctionnalité implémentée.

| ID | Exigence | Statut | Implémentation / plan | Preuve / gate |
|---|---|---|---|---|
| REQ-001 | simulation de flamme temps réel web | PARTIEL | Planar2D v0.3 | baseline PR-000 |
| REQ-002 | React pour l’interface | IMPLÉMENTÉ | `src/App.tsx` | typecheck/runtime à baseliner |
| REQ-003 | WebGPU compute | IMPLÉMENTÉ STATIQUEMENT | solveur custom | création GPU PR-000 |
| REQ-004 | Three.js WebGPURenderer | IMPLÉMENTÉ STATIQUEMENT | `FlameViewport.tsx` | runtime PR-000 |
| REQ-005 | Slang → WGSL | PARTIEL | 21 sources Slang, 20 WGSL | `slangc` réel PR-000 |
| REQ-006 | un seul GPUDevice | IMPLÉMENTÉ STATIQUEMENT | runtime partagé | test runtime/lifecycle |
| REQ-007 | zéro readback par frame | IMPLÉMENTÉ STATIQUEMENT | architecture actuelle | capture GPU PR-000 |
| REQ-008 | grille MAC | IMPLÉMENTÉ | solveur 2D | tests numériques B0 |
| REQ-009 | BFECC borné | IMPLÉMENTÉ | shaders 2D | cas advection B0 |
| REQ-010 | multigrille | IMPLÉMENTÉ | pression 2D | résidu/convergence B0 |
| REQ-011 | obstacles SDF | IMPLÉMENTÉ EN 2D | formes analytiques | flux normal B0 |
| REQ-012 | contrôle CFL GPU | IMPLÉMENTÉ | réduction 1×1 | test ponctuel B0 |
| REQ-013 | simulation volumétrique 3D | PLAN A1 | Three.js r185 | PR-003 parité |
| REQ-014 | théière/objet qui émet feu et fumée | PLAN A1/A3 | compatibilité upstream puis GLB | parité + émetteur |
| REQ-015 | arrêt de flamme avec fumée persistante | PLAN A1 | arrêt d’émission | V-PARITY-03 |
| REQ-016 | véritable extinction physique | PLAN A6 | fuel/O₂/refroidissement/eau | bilan et cas causal |
| REQ-017 | import GLTF/GLB | PLAN A3 | loader + preprocessing | PR-009 |
| REQ-018 | débit indépendant de la tessellation | PLAN A3 | échantillonnage aire | trois tessellations |
| REQ-019 | collisions fumée/objets | PLAN A4 | occupancy/SDF 3D | flux obstacle |
| REQ-020 | fumée, ombres et lumière volumétriques | PLAN A1 | rendu TSL upstream | parité visuelle |
| REQ-021 | diagnostics vitesse/pression/température/etc. | 2D IMPLÉMENTÉ / 3D PLAN | vues 2D + Inspector/slices | test matrix |
| REQ-022 | performance instrumentée | PARTIEL | compteurs structurels | observabilité/timestamps |
| REQ-023 | UI workbench minimale dark/light | PLAN | Base UI + StyleX | PR-014 |
| REQ-024 | pas de Dockview/gradients IA | DÉCISION | spec UI | revue PR-014 |
| REQ-025 | open source réutilisé proprement | PLAN VERROUILLÉ | source lock + notices | PR-002 |
| REQ-026 | compatibilité desktop multi-navigateur | PLAN | matrice Chrome/Safari | release gate |
| REQ-027 | presets partageables | PLAN | schéma versionné | PR-013 |
| REQ-028 | sécurité assets/supply chain | PLAN/CONTRAT | policies et scripts | revue + tests |
| REQ-029 | trajectoire low-Mach scientifique | PLAN Track B | enthalpie/densité variable | B1–B5 |
| REQ-030 | aucune revendication réglementaire | DÉCISION | terminologie/docs | revue continue |
| REQ-031 | lifecycle annulable sans ressource orpheline | SPÉCIFIÉ / À TESTER | resource scope + générations | AUD-001, PR-000/005 |
| REQ-032 | temps demandé/effectif/dropped distingués | SPÉCIFIÉ | politique scheduler | PR-006 / Track B |
| REQ-033 | budget mémoire avant allocation 3D | IMPLÉMENTÉ EN ESTIMATION | script + profils | `memory:estimate`, mesures PR-006 |
| REQ-034 | tâche Copilot unique et dépendances explicites | IMPLÉMENTÉ HANDOFF | `copilot-tasks.json` | `tasks:check` |

## Règle de mise à jour

Une PR change le statut uniquement si elle ajoute :

```text
code
+ test correspondant
+ niveau de preuve
+ documentation
+ limites
```

Les statuts autorisés :

```text
PLAN
PARTIEL
IMPLÉMENTÉ STATIQUEMENT
IMPLÉMENTÉ
VALIDÉ SUR CAS
BLOQUÉ
ABANDONNÉ
```
