# Roadmap révisée — Flame Lab

Cette roadmap remplace la séquence purement 2D envisagée avant la découverte de l’exemple Three.js `webgpu_volume_fire`. Deux tracks sont maintenues : un produit/VFX volumétrique rapidement démontrable et un solveur 2D research-grade plus rigoureux.

Aucune durée n’est une promesse. Chaque jalon se termine par un artefact testable et une décision explicite.

Pour l’exécution :

- séquence de PR : `docs/PR_SEQUENCE.md` ;
- work packages : `docs/WORK_PACKAGES.md` ;
- décisions fermes : `docs/EXECUTIVE_DECISIONS.md` ;
- gates de test : `docs/TEST_MATRIX.md`.

---

## Track A — produit/VFX volumétrique

### A0 — Baseline Gate

**But :** prouver que le code v0.3 actuel s’installe, compile et tourne réellement.

**Travaux :**

- installer les versions déclarées avec npm ;
- exécuter les contrôles statiques ;
- typecheck et build Vite ;
- lancer sur Chrome/Edge WebGPU ;
- compiler les shaders avec un vrai `slangc` ;
- vérifier que le WGSL généré reste compatible ;
- tester les dix diagnostics ;
- consigner navigateur, GPU, pilotes et erreurs ;
- créer `docs/BASELINE_REPORT.md`.

**Sortie :**

- baseline reproductible ;
- correctifs minimaux ;
- aucune migration majeure ;
- décision Go/No-Go A1.

**No-Go :** si le runtime WebGPU ou le partage du device est cassé, ne pas intégrer le volume avant correction.

---

### A1 — Parité visuelle `webgpu_volume_fire`

**But :** reproduire dans l’application React l’exemple officiel Three.js r185 avant toute réécriture.

**Travaux :**

- récupérer le fichier upstream depuis le tag r185 ;
- enregistrer URL, commit/tag, SHA-256 et licence ;
- ajouter un mode `Volume3D` distinct ;
- conserver initialement les compute nodes TSL ;
- intégrer volume, théière, caméra, lumière et post-traitement ;
- exposer les contrôles upstream : simulation, densité, température, durée feu/fumée, flottabilité, turbulence, damping, pression, raymarch, ombres, denoise, bloom et exposition ;
- préserver l’Inspector ou un diagnostic équivalent ;
- reproduire l’arrêt d’émission avec fumée persistante ;
- ajouter une mention UI : « arrêt d’émission », pas « extinction physique ».

**Critères d’acceptation :**

- visuel proche de l’exemple officiel à paramètres identiques ;
- mode 2D inchangé ;
- switch 2D/3D sans fuite évidente ;
- reset et resize fiables ;
- aucun readback par frame ;
- provenance/licence complètes.

**Hors périmètre :** port Slang, import GLB générique, collisions, fuel/O₂, eau.

---

### A2 — Extraction modulaire du moteur 3D

**But :** transformer l’exemple monolithique en backend maintenable sans changer son résultat.

**Modules cibles :**

```text
VolumeFireBackend
VolumeGrid
VolumeResources
VolumeFluidSolver
VolumePressureSolver
MeshEmitter
VolumeRenderer
VolumetricLighting
VolumeDiagnostics
VolumeQualityProfile
```

**Travaux :**

- identifier ownership de chaque texture/buffer ;
- isoler création, resize, reset et dispose ;
- dissocier paramètres de simulation et de rendu ;
- centraliser la gestion du temps ;
- conserver des snapshots de référence ;
- ajouter tests de lifecycle ;
- documenter le graphe de passes.

**Critères :**

- image diff acceptable par rapport à A1 ;
- paramètres identiques ;
- aucun changement intentionnel d’équation ;
- `dispose()` complet ;
- pas d’API privée Three.js non documentée.

---

### A3 — Émetteur générique GLTF/GLB

**But :** remplacer l’émetteur dépendant des sommets de la théière.

**Travaux :**

- import GLTF/GLB ;
- sélection de mesh, primitive, groupe ou matériau ;
- calcul d’aire de triangle ;
- distribution alias/CDF ou autre échantillonnage pondéré ;
- émission surfacique indépendante de la tessellation ;
- paramètres par zone : débit fumée, température, vitesse, rayon, intermittence ;
- plusieurs émetteurs ;
- transformations monde ;
- support initial des meshes statiques ;
- diagnostic des échantillons ;
- tests avec trois niveaux de tessellation.

**Critères :**

- débit comparable à aire égale ;
- pas de dépendance au nombre de sommets ;
- modèle hors volume géré proprement ;
- plusieurs émetteurs sans reconstruction par frame.

**Étape suivante facultative :** skinning/animation et masque de texture combustible.

---

### A4 — Voxelisation, SDF et collisions 3D

**But :** empêcher la fumée et la vitesse de traverser les objets.

**Approche progressive :**

1. primitives analytiques ;
2. voxelisation binaire d’un mesh statique ;
3. SDF ou distance approximative ;
4. fractions solides/ouvertures de faces ;
5. obstacles dynamiques à fréquence réduite.

**Travaux :**

- volume d’occupation ;
- diagnostic de slices ;
- boundary conditions sur vitesse ;
- traitement des scalaires solides ;
- réinitialisation fiable après mouvement ;
- tests obstacle fin, concave et fermé ;
- mesure du coût de voxelisation.

**Critères :**

- pas de pénétration persistante majeure ;
- pas de voxels fantômes ;
- update statique amorti ;
- limites du domaine stables ;
- visualisation SDF/occupation disponible.

---

### A5 — Spike Slang 3D

**But :** déterminer si le compute volumétrique custom peut migrer vers Slang sans fragiliser Three.js.

**Spike minimal :**

- une texture 3D ;
- une passe compute Slang ;
- une passe de rendu Three.js/TSL lisant la même ressource ;
- même `GPUDevice` ;
- zéro readback ;
- resize et dispose ;
- test Chrome + Safari ;
- validation du WGSL généré.

**Comparaison :**

- image diff ;
- temps GPU ;
- complexité des bindings ;
- APIs publiques utilisées ;
- effort de maintenance.

**Décision :**

- **Go** : migration incrémentale des passes simples ;
- **No-Go** : conserver TSL pour le volume et réserver Slang au backend 2D/custom ;
- **Conditional** : adaptateur isolé, version Three.js pinée et tests stricts.

Aucun résultat n’est considéré comme échec si la conclusion est documentée.

---

### A6 — Propagation et extinction physiques

**But :** dépasser l’arrêt d’émetteur et ajouter un vrai état combustible.

**Sous-jalons :**

#### A6.1 — Matériau combustible de surface

- fuel de surface ;
- température ;
- seuil d’ignition ;
- débit de pyrolyse simplifié ;
- masque brûlé ;
- conduction sur surface ;
- couplage avec le volume gazeux.

#### A6.2 — Gaz réactif réduit

- fuel gazeux ;
- O₂ ;
- produits ;
- chaleur ;
- suie ;
- extinction par manque de réactif ;
- positiveness/bounds.

#### A6.3 — Refroidissement et eau

- particules/gouttelettes ;
- collision ;
- évaporation ;
- chaleur latente ;
- vapeur ;
- baisse de température solide ;
- réduction de pyrolyse ;
- extinction locale.

**Critères :**

- arrêt de la flamme par épuisement, manque d’O₂ ou refroidissement ;
- fumée/steam distinctes ;
- bilan de masse/énergie instrumenté ;
- vocabulaire UI exact.

---

### A7 — Performance, qualité et production

**Axes :**

- profils Low/Medium/High/Ultra ;
- résolution volumétrique adaptative ;
- raymarch steps dynamiques ;
- temporal reprojection/denoise ;
- multigrille 3D ou solveur pression amélioré ;
- sparse bricks/active tiles ;
- compression/format mémoire ;
- DPR cap ;
- pause hors visibilité ;
- device lost recovery ;
- profiling GPU ;
- tests multi-navigateurs ;
- capture/preset/export ;
- documentation publique.

**Critères :**

- budgets mémoire documentés ;
- preset par classe de GPU ;
- dégradation contrôlée ;
- pas de fuite sur sessions longues ;
- métriques reproductibles.

---

## Track B — solveur 2D research-grade

### B0 — Métriques GPU et cas manufacturés

- réduction GPU min/max/somme ;
- norme de divergence ;
- résidu multigrille ;
- conservation des scalaires ;
- test de rotation d’un scalaire ;
- Taylor–Green ;
- Poisson manufacturé ;
- obstacle analytique ;
- convergence selon résolution.

**Sortie :** tableau de métriques et tests automatisables.

---

### B1 — Low-Mach à densité variable

- densité au centre ;
- enthalpie ;
- masse molaire moyenne ;
- équation d’état ;
- source de divergence `S_thermo` ;
- projection à coefficient variable ;
- couplage transport/réaction/projection ;
- splitting ou itération correctrice ;
- conditions aux limites adaptées.

**Gate :** démontrer expansion thermique sans instabilité ni drift majeur.

---

### B2 — Thermochimie tabulée

- outil Python/Cantera hors ligne ;
- tables `Z × c × Δh` ;
- format versionné ;
- interpolation GPU ;
- mécanismes/fuels pinés ;
- tests température adiabatique ;
- vitesse de flamme ;
- extinction counterflow ;
- checksum et metadata.

---

### B3 — Conservation et frontières

- advection conservative des espèces ;
- positivité ;
- somme des fractions ;
- diffusion cohérente ;
- cut-cells/fractions de face ;
- inflow/outflow ;
- obstacles froids ;
- éventuellement maillage sparse/AMR plus tard.

---

### B4 — Rendu physiquement informé

- emission blackbody de suie ;
- terme réactionnel bleu ;
- absorption Beer–Lambert ;
- densité optique réglable ;
- smoke scattering ;
- séparation render passes ;
- calibration exposition/tone mapping.

---

### B5 — Validation

- Cantera 1D ;
- flamme de diffusion counterflow ;
- Bunsen ;
- jet ;
- pool fire ;
- obstacle froid ;
- manque d’O₂ ;
- comparaison FDS/PeleLMeX ;
- rapport d’erreurs et limites.

Le but est une validation research-grade, pas une certification réglementaire.

---

## Backlog transversal

- UI minimaliste dark/light ;
- presets versionnés ;
- import/export JSON ;
- timeline et keyframes ;
- comparaison A/B de backends ;
- captures de diagnostics ;
- benchmark runner ;
- device capability profile ;
- CI shader ;
- tests de fuite/lifecycle ;
- documentation des unités ;
- système de scènes reproductibles ;
- intégration éventuelle Plume pour braises/étincelles ;
- distorsion thermique 2D ;
- LOD procédural ;
- Web Worker seulement si bénéfice mesuré ;
- export de textures/frames hors boucle interactive.
