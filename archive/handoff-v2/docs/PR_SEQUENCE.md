# Séquence de PR recommandée

Cette séquence transforme la roadmap en unités révisables. Une PR ne doit pas mélanger un changement d’architecture, un changement numérique et une refonte UI.

## Convention

- **P0** : bloque tout le reste.
- **P1** : fondation produit.
- **P2** : amélioration importante, non bloquante pour la première démo.
- **P3** : recherche/extension.
- Une PR doit contenir un plan de rollback.
- Toute mesure doit inclure le contexte matériel et logiciel.

## PR-000 — Baseline v0.3

**Priorité : P0**  
**Branche suggérée :** `chore/baseline-v03`

### But

Installer, compiler et exécuter le code actuel sans modifier son architecture.

### Fichiers attendus

- `package-lock.json` généré par la version npm consignée ;
- `docs/BASELINE_REPORT.md` ;
- correctifs minimaux nécessaires ;
- éventuellement un test statique par bug corrigé.

### Commandes

```bash
npm install
npm run validate:handoff
npm run typecheck
npm run build
npm run integrity:write
npm run integrity:check
npm run dev
```

### Acceptation

- installation reproductible ;
- build Vite ;
- dix diagnostics visibles ;
- reset/pause/resize ;
- test de cinq minutes ;
- erreurs GPU et limites documentées.

### Exclu

- backend 3D ;
- R3F ;
- refonte UI ;
- modification des équations ;
- mise à jour globale de dépendances.

---

## PR-001 — Reproductibilité et CI

**Priorité : P0**  
**Branche :** `chore/reproducible-ci`

### But

Passer de « fonctionne localement » à « reproductible dans un environnement propre ».

### Travaux

- utiliser `npm ci` dès que le lockfile existe ;
- activer les workflows statiques et build ;
- ajouter cache npm ;
- ajouter `oxlint`, `oxfmt` et React Doctor dans un commit séparé si compatibles ;
- consigner les versions exactes ;
- ne pas reformater tout le dépôt sans PR dédiée.

### Acceptation

- CI verte sur Node 22 ;
- aucun artefact généré non commité ;
- rapport de dépendances explicite ;
- scripts locaux et CI identiques.

---

## PR-002 — Fetch upstream piné et provenance

**Priorité : P0**  
**Branche :** `chore/pin-three-volume-fire`

### But

Récupérer l’exemple officiel sans dépendre de `latest` ou de la branche `dev`.

### Travaux

- exécuter `npm run upstream:fetch:three-fire` ;
- vérifier commit, blob Git et SHA-256 ;
- stocker la source upstream sous `references/upstream/threejs-r185/source/` ;
- compléter `THIRD_PARTY_NOTICES.md` ;
- conserver la licence MIT ;
- produire un diff nul contre la source distante.

### Acceptation

- vérification de provenance automatisée ;
- aucun code upstream encore modifié ;
- source et licence accessibles hors ligne.

---

## PR-003 — Page de parité upstream isolée

**Priorité : P0**  
**Branche :** `feat/volume-upstream-parity-page`

### But

Faire fonctionner l’exemple r185 dans le projet Vite, sans le mélanger au backend 2D.

### Travaux

- adapter uniquement imports, asset paths et montage DOM ;
- conserver constantes et paramètres upstream ;
- ajouter une route ou un entry point indépendant ;
- ajouter bouton `Start emission / Stop emission` ;
- libeller correctement la fumée persistante ;
- capturer la baseline visuelle.

### Acceptation

- rendu proche de l’exemple officiel ;
- aucune régression du backend 2D ;
- source adaptée clairement annotée ;
- mesures CPU/GPU initiales.

### Exclu

- extraction en classes ;
- GLB ;
- collisions ;
- Slang ;
- changement de qualité numérique.

---

## PR-004 — Contrat multi-backend et sélecteur de mode

**Priorité : P0**  
**Branche :** `refactor/backend-contract`

### But

Introduire `Planar2D` et `Volume3D` derrière un contrat minimal sans réécrire les solveurs.

### Travaux

- implémenter le contrat décrit dans `docs/BACKEND_CONTRACT.md` ;
- ownership du `GpuRuntime` ;
- switch de mode explicite ;
- teardown complet avant initialisation du mode suivant ;
- état UI séparé par backend ;
- aucun état volumineux dans React.

### Acceptation

- dix alternances 2D/3D sans erreur GPU ;
- paramètres non compatibles non mélangés ;
- reset séparé ;
- aucune ressource orpheline détectée.

---

## PR-005 — Lifecycle Volume3D

**Priorité : P0**  
**Branche :** `fix/volume-lifecycle`

### But

Rendre le mode 3D robuste avant toute abstraction supplémentaire.

### Travaux

- resize atomique ;
- reset des textures ;
- pause quand l’onglet est caché ;
- reprise propre ;
- `device.lost` ;
- destruction de post-processing, textures, materials, geometry et contrôles ;
- test Strict Mode React.

### Acceptation

- 50 resets ;
- 20 resizes ;
- 20 switches de backend ;
- session de 20 minutes ;
- aucune croissance mémoire inexpliquée importante.

---

## PR-006 — Diagnostics et profil de qualité

**Priorité : P1**  
**Branche :** `feat/volume-diagnostics-quality`

### But

Rendre la qualité et le coût observables.

### Travaux

- profils `Safe`, `Low`, `Medium`, `High`, `Ultra` ;
- affichage grille, voxels, textures et mémoire estimée ;
- raymarch steps, resolution scale, pression, substeps ;
- vues velocity/dye/divergence/pressure/slices ;
- timer GPU si disponible, sinon métrique clairement marquée CPU ;
- export d’un rapport JSON.

### Acceptation

- chaque profil est reproductible ;
- pas de « FPS » sans contexte ;
- bascule de profil sans fuite ;
- garde-fous sur limites device.

---

## PR-007 — Modularisation à résultat constant

**Priorité : P1**  
**Branche :** `refactor/volume-engine-modules`

### But

Découper le fichier de parité sans modifier intentionnellement le résultat.

### Modules

```text
VolumeFireBackend
VolumeGrid
VolumeResources
VolumeFluidSolver
VolumePressureSolver
VertexEmitterCompatibility
VolumeRenderer
VolumetricLighting
VolumePostProcessing
VolumeDiagnostics
```

### Acceptation

- capture de référence stable ;
- mêmes paramètres ;
- même ordre de passes ;
- différence d’image dans la tolérance définie ;
- lifecycle couvert.

---

## PR-008 — Émetteur de surface pondéré par aire

**Priorité : P1**  
**Branche :** `feat/area-weighted-emitter`

### But

Éliminer la dépendance au nombre de sommets.

### Travaux

- CDF/alias table des aires de triangles ;
- échantillons stables avec seed ;
- sélection mesh/groupe/matériau ;
- transformations monde ;
- plusieurs émetteurs ;
- diagnostic des points émis.

### Tests

- trois tessellations d’une même géométrie ;
- débit par unité d’aire ;
- triangles dégénérés ;
- géométrie indexée/non indexée ;
- scale non uniforme.

---

## PR-009 — Import GLTF/GLB

**Priorité : P1**  
**Branche :** `feat/gltf-combustible-import`

### But

Charger un objet utilisateur et choisir ses zones émettrices.

### Travaux

- GLTFLoader ;
- progression/erreurs ;
- matériaux et groupes ;
- limite de taille ;
- normalisation de scène ;
- asset local sans upload serveur par défaut ;
- fallback teapot.

### Exclu

- propagation ;
- skinning ;
- animation ;
- voxelisation dynamique.

---

## PR-010 — Obstacles analytiques 3D

**Priorité : P1**  
**Branche :** `feat/volume-analytic-obstacles`

### But

Valider les conditions aux limites avant la voxelisation de meshes.

### Formes

- sphère ;
- box arrondie ;
- plan ;
- capsule.

### Acceptation

- visualisation SDF ;
- non-pénétration ;
- scalaires nettoyés dans les solides ;
- stabilité aux bords ;
- tests de mouvement lent.

---

## PR-011 — Voxelisation statique GLB

**Priorité : P1**  
**Branche :** `feat/static-mesh-voxelization`

### But

Faire interagir le volume avec un mesh statique réel.

### Travaux

- occupation binaire ;
- slices de diagnostic ;
- cache ;
- reconstruction explicite ;
- gestion des meshes ouverts ;
- comparaison CPU/GPU ou méthode retenue documentée.

### Acceptation

- théière fermée ;
- objet concave ;
- paroi fine ;
- pas de voxels fantômes après reset.

---

## PR-012 — Spike Slang 3D

**Priorité : P1**  
**Branche :** `spike/slang-storage3d-interop`

### But

Répondre à une question unique : peut-on écrire dans une texture 3D via Slang/WebGPU natif puis la lire proprement dans le rendu Three.js/TSL du même device ?

### Acceptation

- une passe minimale ;
- zéro readback ;
- Chrome + Safari ;
- resize/dispose ;
- temps GPU ;
- décision Go/No-Go/Conditional écrite dans un ADR.

### Exclu

- port de toutes les passes ;
- optimisation CFD ;
- changement visuel.

---

## PR-013 — Presets versionnés et sérialisation

**Priorité : P2**  
**Branche :** `feat/versioned-presets`

### But

Rendre les scènes reproductibles et partageables.

### Travaux

- schéma de `docs/PRESET_STATE_SCHEMA.md` ;
- migrations ;
- seed ;
- backend et quality profile ;
- unités ;
- import/export JSON ;
- validation et messages d’erreur.

---

## PR-014 — Workbench UI

**Priorité : P2**  
**Branche :** `feat/workbench-ui-shell`

### But

Adopter l’interface décrite dans `docs/UI_WORKBENCH_SPEC.md` sans changer la physique.

### Contraintes

- Base UI + StyleX ;
- pas de Dockview ;
- pas de gradients décoratifs ;
- dark/light ;
- accent pastel jaune ;
- viewport prioritaire ;
- panneaux contextuels ;
- raccourcis et command palette ;
- texte masqué sur les outils inactifs quand l’espace manque.

---

## PR-015 et suivantes — Physique causale

Séparer impérativement :

1. fuel de surface et ignition ;
2. pyrolyse simplifiée ;
3. fuel gazeux/O₂/produits ;
4. suie ;
5. refroidissement ;
6. eau/vapeur ;
7. propagation ;
8. validation.

Aucune PR ne doit annoncer une extinction physique avant que les bilans et mécanismes soient observables.
