# Décisions exécutives — Flame Lab

**Statut :** document normatif pour le handoff Copilot  
**Date :** 28 juillet 2026  
**Révision :** handoff v2

Ce document résume les choix à appliquer sans relire toute l’historique. Les détails techniques restent dans `HANDOFF_COPILOT.md`, `docs/ROADMAP_REVISED.md` et les ADR du `docs/DECISION_LOG.md`.

## 1. Positionnement des trois trajectoires

| Trajectoire | Statut | Rôle | Décision |
|---|---|---|---|
| **Défaut actuel** | `Planar2D v0.3` | laboratoire numérique WebGPU, grille MAC, BFECC, multigrille, SDF, CFL GPU | baseliner et préserver |
| **Alternative immédiate** | `Volume3D TSL` dérivé de Three.js r185 | atteindre rapidement le rendu volumétrique de la théière et la fumée persistante | intégrer après la baseline |
| **Cible de livraison** | moteur à backends multiples | `Planar2D` + `Volume3D` + futur `ProceduralLOD`, UI commune, diagnostics et presets versionnés | construire progressivement |

La cible n’est pas un remplacement du solveur 2D par l’exemple Three.js. Les deux backends répondent à des objectifs différents.

## 2. Décisions fermes

### D-01 — Baseline avant innovation

Le premier travail de Copilot est de prouver que le dépôt v0.3 s’installe, compile et s’exécute réellement. Aucun port volumétrique, refactor global, migration UI ou mise à jour massive de dépendances avant le rapport `docs/BASELINE_REPORT.md`.

### D-02 — Un seul propriétaire du GPU

Un `GpuRuntime` possède le `GPUAdapter`, le `GPUDevice` et la `GPUQueue`. Les ressources partagées entre WebGPU natif et Three.js doivent être créées sur ce même device. Toute exception exige un ADR.

### D-03 — Zéro readback dans la boucle normale

Les lectures CPU sont réservées aux diagnostics explicitement déclenchés, aux captures ou aux tests. Elles ne doivent pas bloquer chaque frame.

### D-04 — Parité 3D avant modularisation

Le port initial de `webgpu_volume_fire` conserve d’abord les équations, paramètres et passes TSL upstream. La modularisation vient dans un PR séparé, avec comparaison visuelle et fonctionnelle.

### D-05 — Slang n’est pas obligatoire pour le premier volume

Le compute volumétrique reste TSL jusqu’au spike d’interopération Slang 3D. Le port vers Slang est une décision mesurée, pas un objectif idéologique.

### D-06 — Terminologie exacte

Mettre la température d’un émetteur à zéro est un **arrêt d’émission**. Une **extinction physique** exige un mécanisme causal simulé : manque de fuel ou d’O₂, refroidissement, eau, inertage, etc.

### D-07 — Réutilisation open source avec provenance

Le premier backend volumétrique part de Three.js r185, commit `2431a09f46f34c560bc8e44b33be0e567723d5b9`. Le fichier upstream ciblé est `examples/webgpu_volume_fire.html`, blob Git `a5000018b4959053493463d3da197a41a141271e`. La licence MIT est conservée avec sa notice.

### D-08 — Pas de dépendance à la tessellation de l’émetteur

La méthode upstream basée sur les sommets sert uniquement à la parité initiale. Le moteur générique doit échantillonner les triangles proportionnellement à leur aire ou utiliser une voxelisation/texture de masque.

### D-09 — UI viewport-first après la baseline

L’interface cible est une workbench technique : viewport central, navigation par catégories, inspecteur contextuel, tiroir inférieur pour timeline/debug/performance, barre de statut. Pas de Dockview, pas de gradients décoratifs, pas de panneaux flottants permanents qui recouvrent la simulation.

### D-10 — Les chiffres de performance sont contextualisés

Tout FPS ou temps GPU indique au minimum : GPU, OS, navigateur, résolution de grille, résolution de rendu, nombre de pas, itérations de pression, raymarch steps et DPR.

### D-11 — Annulation asynchrone sans ressource orpheline

Toute ressource obtenue après un `await` est enregistrée immédiatement dans un scope de destruction. Une ressource acquise après annulation doit être détruite immédiatement, même si le cleanup initial a déjà été exécuté.

### D-12 — Une seule tâche Copilot est déverrouillée

`copilot-tasks.json` est le graphe machine-readable. Tant que le statut reste `pre-baseline`, PR-000 est l’unique tâche `ready`; les autres PR sont bloquées par dépendance.

## 3. Ordre de livraison imposé

```text
P0  Baseline v0.3 réelle
P1  Reproductibilité : lockfile, CI, qualité et rapport matériel
P2  Fetch upstream piné + provenance + page de parité isolée
P3  Backend Volume3D intégré sans casser Planar2D
P4  Lifecycle, reset, resize, diagnostics et snapshots
P5  Modularisation à résultat constant
P6  Émetteur GLB pondéré par aire
P7  Voxelisation/SDF/collisions 3D
P8  Gate Slang 3D
P9  Propagation et extinction physiques
P10 Optimisation/sparse/qualité adaptative
```

Chaque étape doit pouvoir être annulée sans réécrire les étapes précédentes.

## 4. Critères Go/No-Go immédiats

### Go vers le backend 3D

- `npm install`, typecheck et build réussissent ;
- les shaders existants créent leurs pipelines sur un navigateur WebGPU réel ;
- le mode 2D rend une image et répond aux diagnostics ;
- les resets et resizes ne déclenchent pas d’erreur de validation GPU ;
- le rapport de baseline identifie les limites connues.

### No-Go temporaire

- le `GPUDevice` partagé ne peut pas être initialisé proprement ;
- les artefacts WGSL ne correspondent pas à la compilation Slang ;
- une fuite ou erreur de validation survient systématiquement au reset ;
- les versions déclarées ne s’installent pas ;
- le backend 2D ne produit aucun rendu fiable.

Un No-Go ne signifie pas abandonner le projet : il signifie corriger le socle avant d’ajouter une deuxième architecture.

## 5. Questions encore ouvertes

Copilot ne doit pas trancher silencieusement les points suivants :

1. React impératif seul ou introduction ultérieure de React Three Fiber ;
2. maintien durable de Three.js r185 ou montée de version après A2 ;
3. TSL durable pour le compute 3D ou migration Slang partielle ;
4. représentation des obstacles : voxel binaire, SDF, fractions de faces ou hybride ;
5. modèle de propagation de surface : texture UV, graphe de triangles ou volume solide ;
6. format de preset public et stratégie de migration ;
7. objectif de licence du produit final ;
8. niveau scientifique réellement revendiqué pour le backend 2D et le backend 3D.

Chaque décision doit être documentée dans `docs/DECISION_LOG.md` avec alternatives, preuve, conséquence et plan de repli.
