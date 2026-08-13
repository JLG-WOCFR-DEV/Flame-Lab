# Flame Lab — handoff complet pour GitHub Copilot

**Date du handoff : 28 juillet 2026**  
**Dernier jalon applicatif : v0.3.0**  
**Révision du handoff : 0.3.3-handoff**  
**Nom de travail : Flame Lab / Flame2D** — le nom produit final n’est pas décidé.

---

## Index opérationnel du handoff v2

Le document conserve l’historique complet. Pour agir, utiliser d’abord :

1. `docs/EXECUTIVE_DECISIONS.md` — décisions fermes ;
2. `docs/STATIC_CODE_AUDIT.md` — risques réellement observés dans le code courant ;
3. `docs/BASELINE_RUNBOOK.md` et `docs/BASELINE_FIX_POLICY.md` — première exécution et limites de correction ;
4. `copilot-tasks.json` et `docs/PR_SEQUENCE.md` — graphe machine-readable et unités de livraison ;
5. `docs/AGENT_EXECUTION_PROTOCOL.md` — protocole d’action et conditions d’arrêt ;
6. `docs/WORK_PACKAGES.md` — dépendances entre lots ;
7. `docs/THREE_VOLUME_FIRE_EXTRACTION_MAP.md` — cartographie upstream ;
8. `docs/BACKEND_CONTRACT.md`, `docs/GPU_RESOURCE_LIFECYCLE.md` et `docs/DEVICE_LOSS_AND_LIFECYCLE_SPEC.md` — architecture/lifecycle ;
9. `docs/TIME_STEPPING_POLICY.md`, `docs/GPU_MEMORY_BUDGET.md` et `docs/OBSERVABILITY.md` — temps, mémoire et mesures ;
10. `docs/SLANG_3D_GATE.md` — décision d’interop 3D ;
11. `docs/TEST_MATRIX.md`, `docs/VISUAL_PARITY_PROTOCOL.md` et `docs/PHYSICS_VALIDATION_PLAN.md` — preuves ;
12. `docs/VOLUME_RENDERING_SPEC.md` — parité puis rendu physiquement informé ;
13. `docs/UI_WORKBENCH_SPEC.md` — interface future après baseline ;
14. `docs/ISSUE_BACKLOG.md` et `docs/COPILOT_TASK_PROMPTS.md` — backlog et prompts bornés.

`handoff.json` expose le statut et les pins à un agent. Le statut reste `pre-baseline` jusqu’à PR-000. Le backend `Volume3D` n’existe pas encore dans `src/`. `copilot-tasks.json` désigne PR-000 comme unique tâche `ready`; toute autre tâche est bloquée par dépendance.

---


## Durcissement ajouté dans la révision 0.3.3

Cette révision ne modifie pas le solveur applicatif. Elle améliore le transfert opérationnel :

- audit statique avec empreintes SHA-256 et observations `AUD-001` à `AUD-014` ;
- politique de correction stricte pour PR-000 ;
- spécification d’annulation asynchrone, ownership et récupération `device.lost` ;
- politique de pas de temps distinguant temps demandé et temps effectif CFL ;
- estimation mémoire reproductible pour Planar2D et profils Volume3D ;
- spécification du rendu volumétrique de la parité vers le rendu physiquement informé ;
- backlog `FLAME-*` priorisé ;
- graphe JSON acyclique des PR et script de validation ;
- protocole d’exécution pour Copilot avec stop conditions.

Le risque le plus concret identifié est la destruction idempotente pendant une initialisation asynchrone : une ressource acquise après le premier cleanup peut échapper au teardown. Ce point doit être reproduit sous React Strict Mode pendant PR-000 avant toute fonctionnalité 3D.

---

## 0. Mission de Copilot

Tu reprends un projet de simulation de flamme temps réel dans le navigateur. Le projet a commencé comme un simulateur **2D physiquement inspiré**, puis une démonstration volumétrique 3D proche du résultat visuel recherché a été identifiée dans les exemples officiels de Three.js.

La mission n’est pas de repartir de zéro. Elle consiste à :

1. rendre le prototype v0.3 réellement exécutable et vérifié sur un GPU WebGPU ;
2. préserver le solveur 2D comme backend de laboratoire ;
3. intégrer rapidement un backend volumétrique 3D en réutilisant proprement l’exemple officiel Three.js r185 ;
4. modulariser ce backend sans perdre la parité visuelle ;
5. généraliser les émetteurs aux modèles GLTF/GLB ;
6. ajouter progressivement collisions, propagation, combustion et extinction physiques ;
7. migrer les compute shaders 3D vers Slang seulement quand l’interopération 3D avec Three.js est démontrée sans API privée fragile.

Le résultat visé est un **moteur web interactif VFX/research-grade**, pas un outil réglementaire de sécurité incendie.

---

## 1. Intention utilisateur et exigences non négociables

### 1.1 Objectif produit

Créer un simulateur de feu et de fumée :

- temps réel et interactif ;
- visuellement crédible ;
- capable de fonctionner en 2D et en volume 3D ;
- contrôlable depuis une interface React ;
- capable à terme de faire brûler un objet importé, de produire de la fumée, puis de s’éteindre ;
- extensible vers une physique plus rigoureuse : fuel, oxygène, produits, suie, enthalpie, eau, vapeur et pyrolyse du solide ;
- instrumenté : diagnostics de vitesse, pression, densité, température, profondeur, CFL, résidu, conservation et performance.

### 1.2 Stack décidée

- **npm**, pas Bun ;
- **React** pour l’interface et le cycle de vie produit ;
- **TypeScript strict** ;
- **Three.js WebGPURenderer** pour la scène et le rendu ;
- **WebGPU natif** pour les solveurs custom ;
- **Slang → WGSL au build** pour les kernels compute custom ;
- **TSL** autorisé et recommandé pour le rendu Three.js, le post-traitement et le premier backend volumétrique ;
- Cantera hors ligne plus tard pour les tables thermochimiques ;
- FDS/PeleLMeX comme références de validation, pas comme dépendances runtime du navigateur.

### 1.3 Invariants GPU

1. Un seul `GPUDevice` doit être propriétaire de toutes les ressources qui doivent être partagées.
2. Aucun `mapAsync()`, `readPixels`, `getImageData`, `copyTextureToBuffer` ou transfert GPU → CPU dans la boucle de rendu normale.
3. Les champs de simulation ne passent pas dans `useState`.
4. Les pipelines et bind groups ne sont pas reconstruits à chaque frame.
5. Le solveur doit rester indépendant de React et, autant que possible, indépendant de Three.js.
6. Le rendu WebGL2 de secours de Three.js **ne constitue pas un fallback du solveur WebGPU**.
7. Ne jamais utiliser une API privée Three.js dans le produit sans ADR explicite, test de version et plan de repli.
8. Chaque ressource GPU a un propriétaire explicite et une méthode de destruction.
9. Les changements de taille ou de qualité doivent recréer les ressources de façon atomique et sans fuite.

### 1.4 Discipline scientifique et communication

- Ne pas appeler « extinction physique » le simple arrêt de l’émission de température.
- Ne pas présenter le backend actuel comme un solveur low-Mach validé.
- Ne pas annoncer un FPS sans préciser GPU, navigateur, résolution, qualité et nombre de passes.
- Ne pas déclarer un test réussi sans l’avoir exécuté.
- Séparer systématiquement : VFX visuel, modèle physique simplifié, validation quantitative.
- Ne pas faire passer une simulation cartésienne 2D ou 3D réduite pour une prédiction réglementaire d’incendie.

---

## 2. Résumé chronologique de toute la conversation

### Étape 1 — Demande initiale : simulateur 2D state of the art

L’utilisateur a demandé un plan de simulateur de flamme 2D « state of the art », avec recherche documentaire et inventaire open source.

Le cadrage retenu :

- solveur eulérien GPU ;
- grille MAC ;
- advection de meilleure qualité que Stable Fluids basique ;
- combustion simplifiée puis low-Mach à densité variable ;
- fuel, oxygène, produits, température/enthalpie et suie ;
- rendu blackbody/chemiluminescence et fumée ;
- validation par Cantera, FDS ou PeleLMeX.

La direction de recherche complète distinguait trois niveaux :

1. VFX procédural rapide ;
2. fluide/combustion temps réel physiquement inspiré ;
3. solveur haute fidélité scientifique hors budget temps réel web.

Le niveau 2 a été retenu comme noyau produit, avec une trajectoire de validation vers le niveau 3.

### Étape 2 — Revue du texte Grok

Le document fourni par l’utilisateur confirmait globalement l’approche temps réel GPU et la stack React/WebGPU/Three.js/Slang. Sa copie est conservée dans [`references/grok-review.txt`](./references/grok-review.txt).

Les corrections apportées pendant la conversation :

- Three.js/WebGPU ne doit pas être traité comme une abstraction sans risque ;
- le fallback WebGL2 de Three.js ne peut pas exécuter un solveur compute WebGPU ;
- Slang doit être compilé vers WGSL au build, avec validation du WGSL généré ;
- le compute custom et Three.js doivent partager le même `GPUDevice` ;
- `ExternalTexture`/interopération sans copie est un contrat central ;
- TSL est pertinent pour le rendu, mais le solveur custom ne doit pas être forcé dans TSL ;
- une projection incompressible n’est pas équivalente à un modèle low-Mach à expansion thermique.

### Étape 3 — Décision de stack

La séparation retenue :

```text
React
└── interface, paramètres, presets, lifecycle

WebGPU natif + Slang → WGSL
└── compute custom

Three.js WebGPURenderer + TSL
└── scène, affichage, rendu volumétrique, post-traitement
```

Décision importante : le compute custom et Three.js utilisent le même `GPUDevice`. Le premier prototype devait prouver une interopération sans copie CPU.

### Étape 4 — Jalon v0.1 : spike d’interopération

Objectif : prouver la chaîne :

```text
Slang → WGSL → compute WebGPU → GPUTexture RGBA16F
→ THREE.ExternalTexture → WebGPURenderer
```

Le jalon était procédural, sans CFD réel. Il a établi :

- ownership du device ;
- construction des pipelines ;
- texture de sortie storage + sampled ;
- partage zéro-copie ;
- uniforms contrôlés depuis React ;
- pause/reset/lifecycle ;
- script de génération Slang → WGSL.

Archive : [`archive/v0.1-interop-spike.zip`](./archive/v0.1-interop-spike.zip).

### Étape 5 — Jalon v0.2 : MVP fluide

Ajouts :

- champs de vitesse, pression et scalaires ping-pong ;
- advection semi-lagrangienne ;
- flottabilité ;
- vorticité ;
- divergence et pression Jacobi ;
- projection ;
- réaction fuel/O₂ ;
- température, refroidissement et suie ;
- diagnostics.

Limites : grille collocée, projection incompressible, Jacobi mononiveau, chimie non calibrée.

Archive : [`archive/v0.2-fluid-mvp.zip`](./archive/v0.2-fluid-mvp.zip).

### Étape 6 — Jalon v0.3 : MAC/BFECC/multigrille/SDF/CFL

Le dernier code livré a ajouté :

- vraie grille MAC ;
- BFECC borné pour vitesse et scalaires ;
- contrôle CFL entièrement GPU ;
- multigrille géométrique ;
- obstacles SDF analytiques ;
- non-pénétration sur les faces ;
- 20 kernels Slang et 20 artefacts WGSL ;
- dix vues de diagnostic ;
- un seul encoder et une seule soumission par sous-pas ;
- aucune lecture GPU→CPU par frame.

Archive originale : [`archive/v0.3-original.zip`](./archive/v0.3-original.zip).

### Étape 7 — Découverte du démonstrateur volumétrique

L’utilisateur a fourni trois captures montrant une théière qui brûle, puis un arrêt visuel de la flamme laissant persister la fumée. Les captures sont dans [`references/screenshots`](./references/screenshots/).

Le comportement et l’interface correspondent à l’exemple officiel Three.js r185 `webgpu_volume_fire` :

- simulation 3D sur texture volumétrique ;
- advection semi-lagrangienne ;
- curl noise et flottabilité ;
- projection Jacobi ;
- émission depuis les sommets de la théière ;
- ray marching avec `VolumeNodeMaterial` ;
- Inspector, diagnostics, ombres, débruitage et bloom.

Cette découverte a modifié la priorité : la prochaine étape immédiate n’est plus de pousser directement le solveur 2D vers le low-Mach. Il faut d’abord obtenir une **parité volumétrique 3D propre et modulaire**, tout en gardant la voie 2D.

### Étape 8 — Décision open source

Le projet ne doit pas tout recoder :

- le mode 3D visuel part de l’exemple officiel Three.js r185 sous licence MIT ;
- le mode 2D v0.3 est conservé ;
- des projets comme `three-fluid-fx`, `THREE.Fire`, Plume et Incendium servent de briques ou de références ;
- Roquefort/AGPL et les dépôts sans licence ne doivent pas être copiés sans décision explicite ;
- la physique spécifique — matériaux combustibles, propagation, collisions, pyrolyse, eau, extinction — reste à développer.

---

## 3. État exact du dépôt actuel

### 3.1 Versions déclarées

Extrait de `package.json` :

```json
{
  "react": "19.2.8",
  "react-dom": "19.2.8",
  "three": "0.185.1",
  "typescript": "5.8.3",
  "vite": "8.1.5",
  "@webgpu/types": "0.1.71"
}
```

Node demandé : `>=22.12`.

Ces versions proviennent du jalon livré. Le premier travail de Copilot est de vérifier qu’elles s’installent effectivement et qu’elles sont mutuellement compatibles. Ne pas les mettre à jour avant d’avoir créé un rapport de baseline.

### 3.2 Structure principale

```text
src/
├── App.tsx
├── components/
│   └── FlameViewport.tsx
├── gpu/
│   ├── createComputePipeline.ts
│   ├── createGpuRuntime.ts
│   └── withGpuValidationScope.ts
├── simulation/
│   ├── FlameMacSolver.ts
│   ├── GpuCflController.ts
│   ├── GpuMultigridPressureSolver.ts
│   └── gpuTextures.ts
├── shaders/generated/
│   └── 20 fichiers WGSL
├── styles.css
└── types.ts

shaders/
├── common.slang
└── 20 kernels Slang

scripts/
├── compile-shaders.mjs
├── check-generated-shaders.mjs
├── check-binding-contracts.mjs
├── check-architecture.mjs
├── check-numerical-plan.mjs
└── check-manifest.mjs
```

### 3.3 Responsabilités runtime

`FlameViewport.tsx` :

- initialise le runtime GPU ;
- crée le `WebGPURenderer` ;
- crée le solveur ;
- gère le pas fixe et les sous-pas ;
- transmet les petits paramètres ;
- affiche la texture finale ;
- détruit les ressources au démontage.

`FlameMacSolver.ts` :

- détient les ressources de simulation ;
- crée les pipelines et bind groups ;
- met à jour les uniforms ;
- encode un pas complet ;
- délègue CFL et pression à des composants spécialisés ;
- expose la texture de sortie et les métriques structurelles.

`GpuCflController.ts` :

- réduit le maximum de vitesse sans readback ;
- produit une texture `1×1` consommée par les kernels temporels.

`GpuMultigridPressureSolver.ts` :

- détient la hiérarchie de pression ;
- encode pré-lissage, résidu, restriction, coarse solve, prolongation et post-lissage.

### 3.4 Topologie et ressources v0.3

Domaine scalaire :

```text
Nx = 320
Ny = 320
```

Vitesse MAC :

```text
u : (Nx + 1) × Ny = 321 × 320 — faces verticales
v : Nx × (Ny + 1) = 320 × 321 — faces horizontales
```

Champs principaux :

| Ressource | Format | Topologie | Usage |
|---|---|---|---|
| `uA/uB` | `r32float` | faces X | vitesse horizontale ping-pong |
| `vA/vB` | `r32float` | faces Y | vitesse verticale ping-pong |
| `scalarsA/B` | `rgba16float` | centres | fuel, température, suie, O₂ |
| `pressureA/B` | `r32float` | centres/hiérarchie | pression multigrille |
| `divergence` | `r32float` | centres | divergence |
| `curl` | `r32float` | centres | rotationnel |
| `obstacleSdf` | `r32float` | centres/hiérarchie | distance signée |
| `cflPyramid` | `r32float` | niveaux | réduction vitesse max |
| `output` | `rgba16float` | centres | HDR + alpha/diagnostic |

Scalaires `RGBA16F` :

```text
R = fuel
G = température réduite
B = suie
A = oxygène
```

### 3.5 Pipeline d’un pas v0.3

```text
0. mise à jour éventuelle des SDF
1. injection MAC des vitesses et scalaires
2. réduction GPU du maximum de vitesse
3. BFECC u : aller, retour, correction bornée
4. BFECC v : aller, retour, correction bornée
5. rotationnel au centre des cellules
6. flottabilité, vent et confinement de vorticité
7. divergence des flux de faces
8. cycle(s) V multigrille
9. projection des faces u et v
10. BFECC des quatre scalaires
11. réaction, refroidissement et traitement des solides
12. composition HDR / diagnostics
```

Réglages par défaut déclarés :

- 1 cycle V ;
- 2 pré-lissages ;
- 2 post-lissages ;
- 12 lissages au niveau grossier ;
- 6 niveaux de pression : `320² → 160² → 80² → 40² → 20² → 10²` ;
- réduction CFL : `320² → 80² → 20² → 5² → 2² → 1²` ;
- 68 dispatches par pas selon le plan statique du jalon.

### 3.6 Contrôle temporel

Le viewport utilise :

```text
fixedDt = 1/60 s
maxSubsteps = 3
```

Le CFL ne remonte pas au CPU. Les kernels lisent la valeur réduite et bornent leur `dt` effectif. Cela ralentit le temps physique si nécessaire mais évite toute synchronisation CPU/GPU par frame.

### 3.7 Obstacles v0.3

Modes analytiques :

- aucun ;
- disque ;
- déflecteur arrondi/orienté ;
- deux piliers.

Le SDF est recalculé sur chaque niveau. Les faces adjacentes à un solide imposent une non-pénétration simplifiée. Les scalaires dans les solides sont ramenés vers un état ambiant.

Ce ne sont pas encore des cut-cells ni des fractions ouvertes de faces.

### 3.8 UI actuelle

L’interface expose notamment :

- presets bougie, torche et vent ;
- fuel rate et largeur de source ;
- vitesse et température de source ;
- flottabilité, vorticité et vent ;
- burn rate, heat release et cooling ;
- dissipation vitesse/scalaires ;
- luminosité de flamme, absorption de fumée et exposition ;
- simulation speed et CFL ;
- cycles/lissages multigrille ;
- type, position, taille, aspect, angle et arrondi d’obstacle ;
- pause et reset ;
- vues : beauty, velocity, fuel, temperature, oxygen, soot, pressure, divergence, obstacle, CFL.

### 3.9 Ce que le modèle v0.3 est réellement

Le modèle est :

- eulérien ;
- incompressible ;
- à densité constante ;
- physiquement inspiré mais non calibré ;
- réaction globale réduite ;
- rendu 2D/planar ;
- conçu comme base de laboratoire GPU.

Il n’est pas encore :

- low-Mach à densité variable ;
- conservatif pour toutes les espèces ;
- multi-espèces détaillé ;
- validé avec Cantera/FDS/PeleLMeX ;
- volumétrique 3D ;
- doté de pyrolyse ou d’extinction par eau.

---

## 4. État de validation : vérité à préserver

### 4.1 Vérifications effectuées lors de la génération

Les jalons ont exécuté des contrôles statiques portant sur :

- structure des fichiers ;
- syntaxe des scripts Node ;
- présence et structure des shaders WGSL ;
- contrats de bindings ;
- plan de dispatches ;
- présence de la topologie MAC ;
- ping-pong BFECC ;
- niveaux CFL/multigrille ;
- recherche d’API de readback dans `src/` ;
- transpilation/typecheck interne partiel selon l’environnement ;
- intégrité des archives.

### 4.2 Vérifications non effectuées dans l’environnement de génération

Les points suivants **n’ont pas été prouvés** :

- `npm install` complet avec le registre ;
- build Vite réel avec toutes les dépendances ;
- compilation réelle des `.slang` par `slangc` ;
- parité exacte Slang → WGSL des artefacts versionnés ;
- création réelle des 20 pipelines sur un navigateur WebGPU ;
- rendu visible sur GPU ;
- stabilité numérique sur plusieurs minutes ;
- absence de fuites GPU ;
- compatibilité Chrome/Edge/Safari/Firefox ;
- FPS annoncé sur matériel réel ;
- qualité de convergence multigrille ;
- conservation quantitative.

Tout agent doit considérer le code comme **prototype à baseliner**, pas comme produit exécuté et certifié.

---

## 5. Baseline Gate — première tâche obligatoire

### 5.1 Ne rien refactorer avant la baseline

Le premier PR doit être minimal. Il ne doit pas :

- mettre à jour les dépendances « au passage » ;
- introduire R3F ;
- changer les équations ;
- modifier les bindings Slang/WGSL sans nécessité ;
- ajouter le backend 3D ;
- renommer massivement les fichiers.

### 5.2 Commandes

Suivre `docs/BASELINE_RUNBOOK.md`. Résumé :

```bash
node --version
npm --version
npm run baseline:collect
npm run validate:handoff
npm run integrity:check
npm install
npm run typecheck
npm run build
npm run preview
npm run dev
```

Avec Slang installé :

```bash
SLANGC=/chemin/vers/slangc npm run shader:build
npm run validate:handoff
npm run typecheck
npm run build
git diff --exit-code -- src/shaders/generated
```

### 5.3 Tests navigateur minimum

Sur Chrome ou Edge stable avec WebGPU :

1. démarrage sans erreur console ;
2. rendu beauty visible ;
3. les dix diagnostics répondent ;
4. pause/reprise ;
5. reset répété ;
6. chaque preset ;
7. chaque obstacle ;
8. changement d’angle/taille/position ;
9. resize fenêtre ;
10. démontage/remontage du composant ;
11. exécution au moins cinq minutes ;
12. surveillance mémoire et erreurs de validation GPU.

Puis Safari sur Apple Silicon avant release publique. Firefox WebGPU est recommandé quand disponible sur la plateforme de test.

### 5.4 Rapport obligatoire

Créer `docs/BASELINE_REPORT.md` depuis le template fourni, avec :

- OS, GPU, pilote, navigateur et version ;
- versions Node/npm ;
- résultat exact de chaque commande ;
- erreurs et stack traces ;
- captures des diagnostics ;
- comportement visuel ;
- mémoire et performance ;
- tests non exécutés ;
- corrections minimales effectuées ;
- décision Go/No-Go pour le backend 3D.

### 5.5 Règles de correction

- Corriger le minimum nécessaire pour obtenir une baseline.
- Ajouter un test de non-régression à chaque bug structurel.
- Ne pas masquer les erreurs de shader.
- Ne pas remplacer Slang par WGSL manuel sans documenter le delta.
- Conserver un commit avant correction et un commit baseline propre.

---

## 6. Nouvelle base volumétrique identifiée

### 6.1 Source à pinner

Référence principale :

```text
Three.js tag: r185
Example: examples/webgpu_volume_fire.html
License: MIT
```

Instructions de récupération : [`references/upstream/threejs-r185/FETCH_INSTRUCTIONS.md`](./references/upstream/threejs-r185/FETCH_INSTRUCTIONS.md).

Ne pas partir de `dev` ou d’un exemple courant non piné pour le premier port.

### 6.2 Ce que fait l’exemple upstream

Le démonstrateur public utilise approximativement :

```text
100 × 100 × 200 = 2 000 000 voxels
```

Champs/ressources observés dans l’exemple :

- vitesse volumétrique ping-pong ;
- densité/température/âge ping-pong ;
- divergence ;
- pression ping-pong ;
- curl noise ;
- profondeur/scene render targets ;
- volume rendu par ray marching.

Pipeline conceptuel :

```text
injection depuis la théière
→ advection vitesse
→ turbulence/curl noise
→ flottabilité
→ divergence
→ Jacobi pression
→ projection
→ advection densité/température/âge
→ ray marching volumétrique
→ éclairage, ombres, débruitage, bloom
```

L’exemple privilégie la vitesse visuelle : le nombre d’itérations Jacobi par défaut observé est faible. Ne pas interpréter les FPS de la capture comme une preuve de qualité CFD.

### 6.3 Émetteur de la théière

L’exemple injecte depuis les sommets du maillage de théière. Cette méthode est suffisante pour la démo, mais elle fait dépendre le débit de la tessellation.

Le moteur produit devra remplacer cela par :

- échantillonnage de triangles pondéré par aire ;
- sélection de matériaux/groupes combustibles ;
- masque de combustion ;
- débit indépendant du nombre de sommets ;
- plusieurs émetteurs ;
- support des transformations et animations ;
- éventuellement voxelisation de la surface.

### 6.4 Interprétation correcte de l’arrêt de flamme

Dans la démonstration, ramener la température de l’émetteur à zéro :

- arrête l’injection de nouvelle flamme ;
- laisse la température existante se refroidir ;
- laisse la densité de fumée persister plus longtemps ;
- produit l’effet visible dans la capture « extincted ».

Ce comportement est utile comme contrôle VFX, mais il ne constitue pas encore :

- un manque d’oxygène calculé ;
- un épuisement de fuel solide ;
- une vaporisation d’eau ;
- un bilan d’énergie ;
- une extinction locale physique.

### 6.5 Ce que l’exemple ne fournit pas

- moteur modulaire de production ;
- API React propre ;
- import GLB générique ;
- émetteur surfacique robuste ;
- collision volumétrique avec la théière ;
- fuel/O₂/produits/suie physiquement couplés ;
- pyrolyse du solide ;
- eau/vapeur ;
- low-Mach à densité variable ;
- validation scientifique ;
- compute Slang.

---

## 7. Architecture produit révisée

### 7.1 Trois backends, pas un seul moteur universel prématuré

```text
Flame Lab
├── Planar2D
│   └── solveur MAC/BFECC/multigrille v0.3
├── Volume3D
│   └── backend TSL basé sur Three.js r185
└── ProceduralLOD (futur)
    └── flammes légères pour distance/mobile/multiples sources
```

Usages :

| Backend | Usage principal |
|---|---|
| `Planar2D` | laboratoire, diagnostics, faibles GPU, recherche low-Mach |
| `Volume3D` | rendu principal réaliste, objets, fumée et lumière |
| `ProceduralLOD` | nombreuses petites flammes, arrière-plan, fallback visuel |

### 7.2 Interface conceptuelle commune

```ts
export interface FlameBackend {
  readonly id: 'planar-2d' | 'volume-3d' | 'procedural-lod';
  readonly state: 'initializing' | 'ready' | 'error' | 'disposed';

  initialize(context: FlameBackendContext): Promise<void>;
  resize(viewport: ViewportSize): void;
  setParameters(parameters: FlameParameters): void;
  reset(): void;
  step(dt: number, encoder?: GPUCommandEncoder): void;
  render(frame: FlameRenderFrame): void;
  getDiagnostics(): FlameDiagnostics;
  dispose(): void;
}
```

Ne pas forcer immédiatement les deux backends à partager tous les types de ressources. L’interface doit porter le lifecycle et les capacités communes, pas cacher artificiellement les différences topologiques.

### 7.3 Arborescence cible

```text
src/
├── app/
│   ├── FlameLabApp.tsx
│   ├── backend-selection/
│   └── controls/
├── core/
│   ├── FlameBackend.ts
│   ├── FlameBackendContext.ts
│   ├── FlameCapabilities.ts
│   ├── FlameClock.ts
│   └── diagnostics/
├── gpu/
│   ├── GpuRuntime.ts
│   ├── DeviceRecovery.ts
│   ├── ResourceTracker.ts
│   └── profiling/
├── backends/
│   ├── planar2d/
│   │   └── code v0.3 déplacé progressivement
│   ├── volume3d/
│   │   ├── VolumeFireBackend.ts
│   │   ├── VolumeGrid.ts
│   │   ├── VolumeFluidSolver.ts
│   │   ├── MeshEmitter.ts
│   │   ├── VolumeRenderer.ts
│   │   └── diagnostics/
│   └── procedural/
├── rendering/
│   ├── scene/
│   ├── postprocessing/
│   └── materials/
└── shaders/
    ├── slang/
    ├── generated-wgsl/
    └── tsl/
```

Cette arborescence est une cible. Ne pas déplacer tout le v0.3 dans le PR de baseline.

### 7.4 React et React Three Fiber

React Three Fiber n’est pas interdit à long terme, mais il est volontairement exclu de la reprise immédiate :

- le code actuel est impératif ;
- le partage de `GPUDevice` et le lifecycle doivent d’abord être stabilisés ;
- l’exemple Three.js est impératif ;
- introduire R3F pendant le port ajouterait une variable de migration inutile.

Réévaluer R3F après A2, via une ADR séparée et un prototype de lifecycle.

### 7.5 Ownership GPU cible

```text
GpuRuntime
├── GPUAdapter
├── GPUDevice
├── GPUQueue
├── ResourceTracker
│
├── Planar2D backend
│   └── textures/buffers/pipelines custom
│
├── Volume3D backend
│   └── ressources Three.js/TSL sur le même device si l’API le permet
│
└── WebGPURenderer
```

Le partage doit rester explicite. Deux devices distincts ne peuvent pas partager directement leurs textures.

---

## 8. Stratégie TSL / Slang / WGSL

### 8.1 Décision actuelle

```text
Planar2D compute custom
└── Slang → WGSL

Volume3D première intégration
└── TSL officiel Three.js

Rendu et post-traitement
└── TSL / NodeMaterial / Three.js
```

### 8.2 Pourquoi ne pas porter immédiatement le volume vers Slang

- la parité visuelle doit être obtenue avant toute réécriture ;
- le code upstream exploite l’écosystème `VolumeNodeMaterial` et l’Inspector ;
- les textures 3D et l’interopération peuvent dépendre de détails de backend ;
- le backend WGSL de Slang doit être testé sur chaque kernel ;
- un port simultané rendrait impossible de distinguer bug d’intégration, bug numérique et bug de traduction shader.

### 8.3 Gate de migration Slang 3D

Avant de migrer le solveur volumétrique :

1. créer une texture 3D avec le même `GPUDevice` ;
2. écrire une passe Slang/WGSL minimale ;
3. échantillonner cette texture dans le rendu Three.js via API publique ;
4. garantir zéro copie CPU ;
5. prouver le lifecycle et le resize ;
6. comparer un kernel TSL et Slang sur un cas identique ;
7. enregistrer image diff et temps GPU ;
8. documenter les limites de binding/format ;
9. isoler toute API non publique derrière un adaptateur versionné ;
10. prendre une décision ADR Go/No-Go.

Échec acceptable : conserver le compute 3D en TSL si l’interop publique n’est pas suffisamment stable. L’objectif produit prime sur la préférence de langage.

### 8.4 Discipline des shaders Slang

- `.slang` = source canonique ;
- WGSL généré = artefact versionné ;
- compilation avec warnings traités comme erreurs ;
- `getCompilationInfo()` au runtime ;
- contrats de bindings testés ;
- diff des WGSL après mise à jour Slang ;
- pas de compilateur Slang WASM embarqué dans l’application normale.

---

## 9. État de l’art et références scientifiques à conserver

### 9.1 Fondations numériques

- Stable Fluids / advection semi-lagrangienne pour le premier solveur stable ;
- BFECC/MacCormack borné pour réduire la diffusion numérique ;
- grille MAC pour cohérence vitesse/pression ;
- multigrille géométrique pour la pression ;
- CFL calculé GPU ;
- vorticity confinement comme correction VFX, à distinguer d’un modèle turbulence validé.

### 9.2 Combustion graphics moderne

La trajectoire documentaire discutée inclut :

- Nguyen, Fedkiw, Jensen — modèle de feu physiquement basé ;
- Physics-Based Combustion Simulation — thermodynamique, suie, pertes et adaptativité ;
- Fire-X — multi-espèces, stœchiométrie, évaporation et extinction ;
- Kora — solveur de production sparse/adaptatif et contrôle artistique ;
- travaux de combustion de structures en bois — pyrolyse et char.

Ces références définissent des directions, pas du code directement disponible pour le runtime web.

### 9.3 Modèle low-Mach cible

Long terme, le backend research-grade doit résoudre une forme réduite :

```text
masse
quantité de mouvement
espèces
enthalpie
équation d’état
projection à densité variable
```

La projection cible n’impose plus simplement :

```text
∇·u = 0
```

mais :

```text
∇·u = S_thermo
```

avec un Poisson à coefficient variable, schématiquement :

```text
∇·((1/ρ) ∇p) = (∇·u* - S_thermo) / Δt
```

### 9.4 Thermochimie cible

Trois niveaux :

1. réaction globale fuel/O₂ ;
2. cinétique finie/variable de progrès ;
3. tables flamelet/progress-variable générées hors ligne avec Cantera.

Variables tabulées possibles :

```text
Z = fraction de mélange
c = variable de progrès
Δh = perte d’enthalpie
```

Sorties : température, densité, espèces, source réactionnelle et suie.

### 9.5 Rendu physiquement informé

Le rendu final doit distinguer :

- incandescence de suie/température ;
- émission bleue/chemiluminescente de la zone réactionnelle ;
- absorption Beer–Lambert ;
- densité optique ;
- smoke scattering ;
- tone mapping HDR ;
- bloom discret ;
- éclairage de la scène par le feu.

Une simple rampe température `rouge → jaune → blanc` ne suffit pas comme modèle final.

---

## 10. Open source : inventaire et politique

Le détail est dans [`docs/OPEN_SOURCE_AUDIT.md`](./docs/OPEN_SOURCE_AUDIT.md).

### 10.1 À intégrer ou adapter sous contrôle de licence

- Three.js r185 `webgpu_volume_fire` : base directe du backend 3D ;
- `three-fluid-fx` : référence/intégration 2D, distorsion thermique et BFECC ;
- `THREE.Fire` : backend procédural/LOD possible ;
- Plume : étincelles, braises et particules GPU, après évaluation de stabilité ;
- Incendium : référence d’optimisation multigrille 3D.

### 10.2 À étudier sans copier par défaut

- Roquefort : AGPL-3.0 ;
- fireFoam/OpenFOAM : GPL et usage surtout validation/engineering ;
- dépôts sans licence explicite : concepts seulement ;
- code académique dont la licence n’est pas vérifiée.

### 10.3 Validation hors runtime web

- Cantera : tables et flammes 1D ;
- FDS : panaches/incendies macroscopiques ;
- PeleLMeX : références low-Mach réactives haute fidélité ;
- Mantaflow/Jet/CubbyFlow/PhiFlow/Taichi : références algorithmiques et prototypes.

### 10.4 Provenance obligatoire

Pour tout code tiers copié :

```text
project
repository URL
tag/commit
source file(s)
date fetched
license
local modifications
SHA-256
```

Mettre à jour `THIRD_PARTY_NOTICES.md` et conserver la licence upstream.

---

## 11. Roadmap priorisée

La version détaillée est dans [`docs/ROADMAP_REVISED.md`](./docs/ROADMAP_REVISED.md).

### Track A — produit/VFX volumétrique

```text
A0 Baseline v0.3 réelle
A1 Parité visuelle Three.js volume fire
A2 Extraction modulaire
A3 Émetteur générique GLTF/GLB
A4 Voxelisation/SDF/collisions 3D
A5 Spike Slang 3D
A6 Propagation et extinction physiques
A7 Performance/qualité/production
```

### Track B — solveur 2D research-grade

```text
B0 Métriques et cas manufacturés
B1 Low-Mach à densité variable
B2 Thermochimie tabulée Cantera
B3 Conservation, cut-cells et frontières
B4 Rendu physiquement informé
B5 Validation Cantera/FDS/PeleLMeX
```

### Ordre recommandé

1. A0 ;
2. A1 ;
3. A2 ;
4. A3 ;
5. B0 en parallèle ;
6. A4 ;
7. A5 gate ;
8. A6 et B1 selon priorité produit/recherche ;
9. A7 continu.

---

## 12. Première série de PR recommandée

### PR 0 — Baseline vérifiée

Contenu :

- installation reproductible ;
- corrections minimales ;
- build ;
- runtime WebGPU ;
- `BASELINE_REPORT.md` ;
- aucun changement fonctionnel volontaire.

Critère de merge : les tests statiques et la matrice navigateur minimum sont documentés honnêtement.

### PR 1 — Volume 3D parity

Contenu :

- source Three.js r185 pinée avec notice ;
- nouvel écran/backend `Volume3D` ;
- théière, volume et paramètres upstream ;
- Inspector/diagnostics ;
- comportement arrêt émission + fumée persistante ;
- aucun port Slang ;
- aucune généralisation GLB ;
- aucune nouvelle physique.

Critère : comparaison visuelle avec l’exemple upstream et absence de régression 2D.

### PR 2 — Modularisation sans régression

Extraire :

- `VolumeGrid` ;
- `VolumeFluidSolver` ;
- `MeshEmitter` ;
- `VolumeRenderer` ;
- `VolumeDiagnostics` ;
- `VolumeFireBackend`.

Critère : image et paramètres équivalents à PR 1, lifecycle propre.

### PR 3 — Import GLTF/GLB et émetteur surfacique

- import de modèle ;
- sélection de mesh/material ;
- échantillonnage pondéré par aire ;
- débit indépendant de la tessellation ;
- plusieurs émetteurs ;
- presets ;
- diagnostic des points/triangles d’émission.

### PR 4 — Obstacles volumétriques

- voxelisation ou SDF ;
- diagnostic du volume solide ;
- frontières vitesse ;
- mise à jour statique puis dynamique ;
- tests de pénétration.

### PR 5 — Gate Slang 3D

Un spike séparé, sans réécrire l’ensemble du solveur.

---

## 13. Critères d’acceptation du mode 3D initial

### Fonctionnel

- mode 2D et mode 3D accessibles ;
- initialisation et destruction propres ;
- théière visible ;
- flamme et fumée volumétriques ;
- paramètres de simulation upstream ;
- pause, reset et resize ;
- arrêt de température laissant la fumée se dissiper ;
- diagnostics de scène, sortie, vitesse et profondeur ;
- absence d’erreur WebGPU console.

### Visuel

- silhouette de flamme dynamique ;
- panache de fumée cohérent ;
- absorption/transmittance ;
- ombres volumétriques ;
- débruitage ;
- bloom/tone mapping contrôlés ;
- pas de clipping évident du volume ;
- pas de banding excessif au preset qualité principal.

### Lifecycle

- switch `2D → 3D → 2D` vingt fois ;
- reset vingt fois ;
- resize répété ;
- démontage React ;
- pas de croissance mémoire continue manifeste ;
- aucune boucle RAF orpheline ;
- textures/render targets détruits.

### Performance

Toute mesure inclut :

```text
GPU
OS
navigateur/version
résolution voxel
nombre de voxels
itérations pression
raymarch steps
resolution scale
DPR
post-traitements
FPS et temps GPU si disponible
```

Ne pas fixer de seuil universel avant une baseline matérielle. Prévoir des presets de qualité.

---

## 14. Physique long terme

### 14.1 Champs gazeux

- vitesse ;
- pression ;
- densité ;
- enthalpie/température ;
- fuel ;
- O₂ ;
- produits ;
- vapeur d’eau ;
- suie ;
- variable de progrès ;
- éventuelle énergie sous-maille.

### 14.2 Solides combustibles

- température du solide ;
- humidité ;
- masse volatile ;
- vitesse de pyrolyse ;
- fraction de char ;
- récession ou masque de surface ;
- propriétés par matériau.

### 14.3 Eau et extinction

- gouttelettes lagrangiennes ;
- collision avec solide/gaz ;
- évaporation ;
- chaleur latente ;
- vapeur ;
- refroidissement du solide ;
- réduction de pyrolyse ;
- extinction locale ;
- éventuellement film de surface.

### 14.4 Propagation sur maillage

Première version VFX :

- graphe de triangles/texels ;
- température locale ;
- seuil d’ignition ;
- fuel de surface ;
- propagation par conduction + exposition à la flamme ;
- masque de combustion animé.

Version avancée : couplage solide/gaz et bilan d’énergie.

### 14.5 Validation

Cas recommandés :

- flamme prémélangée 1D ;
- flamme de diffusion contre-courant ;
- brûleur de Bunsen ;
- jet de combustible ;
- pool fire ;
- obstacle froid ;
- manque d’oxygène ;
- refroidissement/eau.

---

## 15. Diagnostics et observabilité à ajouter

### 15.1 GPU

- timestamp queries quand disponibles ;
- temps par famille de passes ;
- nombre de dispatches ;
- mémoire estimée ;
- tailles/format des textures ;
- pipeline compilation info ;
- device lost reason ;
- compteur de recréations de ressources.

### 15.2 Numérique

- norme L2/L∞ de divergence ;
- résidu multigrille par cycle ;
- min/max de scalaires via réduction GPU ;
- masse totale de fuel/O₂/suie ;
- énergie/enthalpie globale ;
- taux de clamp CFL ;
- cellules négatives/corrigées ;
- stabilité selon résolution.

Les readbacks périodiques sont autorisés uniquement dans un mode diagnostic explicite, jamais par frame par défaut.

### 15.3 Visuel

- render targets inspectables ;
- volume density ;
- temperature ;
- age ;
- velocity ;
- pressure/divergence ;
- light transmittance ;
- depth ;
- SDF/voxel occupancy ;
- emitter samples.

---

## 16. Risques principaux

| Risque | Impact | Mitigation |
|---|---|---|
| dépendances déclarées non installables | bloque baseline | ne pas mettre à jour avant rapport, corriger minimalement |
| WGSL généré non conforme à Slang | divergence source/artefact | compiler réellement, diff et CI |
| API Three.js WebGPU évolutive | casse interop/lifecycle | pinner r185, adaptateur et tests |
| textures 3D custom difficiles à partager | bloque Slang 3D | gate séparé, TSL acceptable |
| coût mémoire du volume | OOM/mobile | presets, formats réduits, résolution dynamique |
| pression Jacobi insuffisante | volume trop compressible | instrumentation, multigrille 3D futur |
| émission dépendante de tessellation | débit incohérent | échantillonnage par aire |
| collision voxel imprécise | fumée traverse objets | SDF/fractions et tests |
| confusion VFX/physique | promesses fausses | vocabulaire et modes séparés |
| licences incompatibles | risque juridique | audit et notices obligatoires |
| scope trop large | projet non livrable | PR courts et gates explicites |

---

## 17. Ce que Copilot ne doit pas faire

- Réécrire tout le dépôt « proprement » avant la baseline.
- Supprimer le backend 2D parce que le 3D est plus spectaculaire.
- Introduire R3F, Zustand, ECS ou une nouvelle UI library sans besoin démontré.
- Mettre les textures/arrays de simulation dans React state.
- Faire un readback pour calculer le CFL à chaque frame.
- Copier l’exemple Three.js depuis `dev` sans pinner un tag.
- Mélanger parité 3D, refactor, Slang, GLB et nouvelle physique dans un seul PR.
- Présenter les deux itérations Jacobi de la démo comme un solveur convergé.
- Appeler « physique » une simple rampe couleur ou un arrêt d’émetteur.
- Copier du code AGPL/GPL ou sans licence dans le produit sans décision.
- Annoncer « 120 FPS » sans protocole de mesure.
- Modifier les contrats de bindings sans tests synchronisés.
- Masquer les erreurs WebGPU ou ignorer `device.lost`.

---

## 18. Définition de handoff réussi

Le handoff est repris correctement lorsque :

1. la v0.3 s’installe, build et s’exécute sur un GPU réel ;
2. un rapport de baseline honnête existe ;
3. le code Three.js r185 est piné, attribué et intégré ;
4. le backend 3D reproduit la démo sans casser le 2D ;
5. le backend 3D est modularisé avec ownership/lifecycle clair ;
6. l’émetteur GLB est indépendant de la tessellation ;
7. les collisions ont un diagnostic voxel/SDF ;
8. le gate Slang 3D a une décision documentée ;
9. VFX et physique sont clairement séparés ;
10. la roadmap reste découpée en PR mesurables.

---

## 19. Références et fichiers inclus

### Code et archives internes

- code courant : racine du dépôt ;
- v0.1 : `archive/v0.1-interop-spike.zip` ;
- v0.2 : `archive/v0.2-fluid-mvp.zip` ;
- v0.3 original : `archive/v0.3-original.zip`.

### Captures utilisateur

- `references/screenshots/teapot-fire-01.png` ;
- `references/screenshots/teapot-fire-02.png` ;
- `references/screenshots/teapot-smoke-extinguished.png`.

### Texte fourni par l’utilisateur

- `references/grok-review.txt`.

### Upstream principal

- `https://github.com/mrdoob/three.js/tree/r185`
- `https://github.com/mrdoob/three.js/blob/r185/examples/webgpu_volume_fire.html`
- `https://github.com/mrdoob/three.js/blob/r185/LICENSE`

### Open source à étudier

- `https://github.com/artcodev/three-fluid-fx`
- `https://github.com/typeWolffo/THREE.Fire`
- `https://github.com/travisdmathis/plume`
- `https://github.com/Bercon/incendium`
- `https://github.com/Bercon/roquefort`
- `https://github.com/firemodels/fds`
- `https://github.com/AMReX-Combustion/PeleLMeX`
- `https://github.com/Cantera/cantera`

### Documents opérationnels du dépôt

- `docs/ROADMAP_REVISED.md`
- `docs/STATIC_CODE_AUDIT.md`
- `docs/BASELINE_FIX_POLICY.md`
- `docs/DEVICE_LOSS_AND_LIFECYCLE_SPEC.md`
- `docs/TIME_STEPPING_POLICY.md`
- `docs/GPU_MEMORY_BUDGET.md`
- `docs/VOLUME_RENDERING_SPEC.md`
- `docs/ISSUE_BACKLOG.md`
- `docs/AGENT_EXECUTION_PROTOCOL.md`
- `copilot-tasks.json`
- `docs/OPEN_SOURCE_AUDIT.md`
- `docs/VALIDATION_AND_ACCEPTANCE.md`
- `docs/DECISION_LOG.md`
- `docs/BASELINE_REPORT_TEMPLATE.md`
- `THIRD_PARTY_NOTICES.md`

---

## 20. Instruction finale à l’agent

Commence par la baseline, rapporte ce qui casse, corrige uniquement ce qui est nécessaire, puis demande une validation du rapport avant de démarrer A1. Le succès immédiat n’est pas de réécrire la physique : c’est d’obtenir une base reproductible, une parité volumétrique rapide grâce à l’open source, et des frontières architecturales qui permettront ensuite d’ajouter la vraie combustion sans repartir une quatrième fois de zéro.
