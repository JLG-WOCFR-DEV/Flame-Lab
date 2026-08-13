# Work packages — Flame Lab

Les work packages sont des unités de livraison plus larges que les PR. `docs/PR_SEQUENCE.md` reste la source de vérité pour l’ordre des PR.

## WP-0 — Reprise reproductible

**Dépendances :** aucune.  
**Sorties :** lockfile, baseline report, CI, inventaire des versions, défauts P0 corrigés.

### Done

- `npm ci` fonctionne sur clone propre ;
- build et preview ;
- runtime 2D testé ;
- Slang marqué PASS/FAIL/BLOCKED ;
- aucun chiffre de performance non contextualisé.

## WP-1 — Parité volumétrique Three.js r185

**Dépendances :** WP-0.  
**Sorties :** source upstream vérifiée, page isolée, captures, contrôles upstream, arrêt d’émission + fumée persistante.

### Non inclus

- émetteur GLB générique ;
- collisions ;
- extinction physique ;
- port Slang.

## WP-2 — Plateforme multi-backend

**Dépendances :** WP-1.  
**Sorties :** `GpuRuntime`, contrat backend, switch 2D/3D, état séparé, dispose robuste, routes/presets versionnés.

### Done

- 20 switches sans erreur ;
- pas de double RAF ;
- ressources nommées ;
- reset/resize atomiques ;
- backend absent géré proprement.

## WP-3 — Moteur volumétrique modulaire

**Dépendances :** WP-2.  
**Sorties :** ressources, solver, pressure, emitter, renderer, lighting, diagnostics, quality profile.

### Done

- parité A1 conservée ;
- aucun changement d’équation non documenté ;
- snapshot et mesures ;
- ownership par module.

## WP-4 — Émetteurs de production

**Dépendances :** WP-3.  
**Sorties :** import GLB, sélection de surfaces, CDF/alias pondéré par aire, multiples zones, masque de matériau.

### Done

- débit indépendant de la tessellation ;
- transformations monde ;
- triangles dégénérés filtrés ;
- préprocess one-shot ;
- diagnostics d’échantillons.

## WP-5 — Solides et collisions 3D

**Dépendances :** WP-3, peut progresser en parallèle de WP-4.  
**Sorties :** occupancy/SDF, slices, boundary conditions, mise à jour statique puis dynamique.

### Done

- obstacle analytique puis mesh ;
- pas de pénétration majeure ;
- reset propre ;
- budget mémoire/temps ;
- limites connues.

## WP-6 — Gate Slang 3D

**Dépendances :** WP-3.  
**Sorties :** spike, rapport, ADR `KEEP_TSL`/`HYBRID`/`MIGRATE_INCREMENTALLY`.

### Done

- 3D storage texture partagée ;
- zéro-copie ;
- Chrome et Safari ;
- mesure TSL vs Slang ;
- décision réversible.

## WP-7 — Combustion et extinction

**Dépendances :** WP-4 et WP-5.  
**Sorties progressives :** fuel de surface, pyrolyse, fuel/O₂ gazeux, produits, suie, eau/vapeur.

### Done du premier incrément

- état combustible visible ;
- flamme cesse par épuisement ou refroidissement causal ;
- bilan instrumenté ;
- terminologie UI correcte ;
- arrêt d’émission reste disponible comme contrôle VFX distinct.

## WP-8 — Workbench UI

**Dépendances :** WP-2 pour la structure ; peut être prototypé après baseline.  
**Sorties :** activity rail, viewport, inspector contextuel, bottom drawer, timeline, diagnostics, light/dark.

### Contraintes

- Base UI + StyleX ;
- pas Dockview ;
- pas de dégradé décoratif ;
- accent jaune pastel ;
- raccourcis et densité type outil créatif ;
- pas de re-render GPU par slider.

## WP-9 — Observabilité et performance

**Dépendances :** transversal.  
**Sorties :** timestamp queries optionnelles, compteurs CPU/GPU, profil de capacité, quality tiers, benchmark automatisé.

## WP-10 — Validation research-grade

**Dépendances :** maturité 2D/3D.  
**Sorties :** cas manufacturés, Cantera, FDS/PeleLMeX, rapports de convergence et limites de revendication.
