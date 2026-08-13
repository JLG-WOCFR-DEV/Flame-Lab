# Matrice d’adoption open source

Ce document transforme l’audit en décisions d’usage. La licence et le commit exacts doivent être revérifiés au moment de toute adoption. Seule la source Three.js r185 possède déjà un lock de provenance dans ce dépôt.

| Projet | Rôle envisagé | Statut | Copie de code | Gate avant adoption | Risque principal |
|---|---|---|---|---|---|
| Three.js `webgpu_volume_fire` r185 | base du backend volumétrique et rendu de parité | **APPROUVÉ, PINÉ** | oui, avec MIT et provenance | PR-002 puis PR-003 | exemple monolithique, API TSL mouvante |
| Three.js core/WebGPURenderer | scène, TSL, post-processing, Inspector | **DÉPENDANCE ACTUELLE** | via npm | lockfile + baseline | évolution rapide de l’API |
| `three-fluid-fx` | référence VFX 2D, BFECC/flowmaps, éventuel backend simplifié | **ÉVALUATION** | pas avant benchmark | comparer au Planar2D v0.3 | duplication et baisse de fidélité |
| `THREE.Fire` / équivalent procédural | LOD distant, previews, petites flammes | **CANDIDAT P2** | spike isolé | profil mobile/LOD | pas de fluide ni fumée advectée |
| Plume | étincelles, braises, cendres, particules secondaires | **CANDIDAT APRÈS A2** | spike isolé | compatibilité version Three.js | API pré-1.0 et coût GPU |
| Incendium | idées multigrille/volume WebGPU | **RÉFÉRENCE** | morceaux seulement après revue | licence/commit/tests | code de demoscene compact et couplé |
| Roquefort | référence multigrille 3D | **ÉTUDE SEULEMENT** | non sans décision AGPL | décision licence explicite | contamination de licence |
| Andrew Chan fire simulation | pédagogie Stable Fluids 2D | **CONCEPTS SEULEMENT** | non tant que licence non clarifiée | licence explicite | dépôt public sans permission de copie claire |
| Cantera | génération hors ligne de tables thermochimiques | **APPROUVÉ FUTUR** | dépendance tooling, pas runtime web | B2 + cas de validation | tables/version des mécanismes |
| FDS | référence incendie/panache | **VALIDATION EXTERNE** | pas dans le runtime | protocole et version du cas | coût et interprétation des écarts |
| PeleLMeX | référence low-Mach multi-espèces | **VALIDATION EXTERNE** | pas dans le runtime | cas contrôlé/HPC | complexité et coût de calcul |

## Règles par statut

### APPROUVÉ, PINÉ

- lock de source ;
- fichier de licence ;
- hash ;
- notice ;
- source upstream immuable ;
- adaptations séparées et documentées.

### ÉVALUATION / CANDIDAT

- aucun ajout dans les dépendances principales sans spike ;
- rapport d’API, licence, poids, compatibilité, maintenance et performance ;
- possibilité de supprimer proprement le spike ;
- décision ADR avant adoption.

### RÉFÉRENCE / CONCEPTS SEULEMENT

- équations, papers et idées peuvent guider une réimplémentation ;
- ne pas copier du code sans droit clair ;
- consigner l’inspiration dans les notes de conception.

### VALIDATION EXTERNE

- version et configuration du solveur externe ;
- cas et maillage archivés ;
- comparer des grandeurs définies, pas seulement des images ;
- ne pas présenter un accord qualitatif comme certification.

## Checklist d’adoption

```text
[ ] besoin produit précis
[ ] alternative interne évaluée
[ ] repository/tag/commit exacts
[ ] licence lue sur la révision exacte
[ ] compatibilité licence produit
[ ] source lock/hash
[ ] notice tierce
[ ] coût bundle/runtime
[ ] compatibilité Three.js/WebGPU
[ ] lifecycle/dispose
[ ] tests et rollback
[ ] propriétaire de maintenance
```
