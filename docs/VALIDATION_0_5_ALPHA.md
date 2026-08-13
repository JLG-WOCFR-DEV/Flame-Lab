# Validation — `0.5.0-alpha.4`

## Portée

Cette validation couvre les contrats statiques et les tests comportementaux exécutables sans navigateur. Elle ne constitue pas une preuve de rendu WebGPU, de build Vite ou de performance GPU réelle.

## Contrôles exécutés

### Planar2D

```text
20 artefacts WGSL
20 contrats de bindings
maximum 7 sampled textures / 3 storage textures
MAC, BFECC, multigrille, CFL et SDF
68 dispatches avec les réglages par défaut
absence de readback applicatif par frame
```

### Volume3D

```text
8 volumes RGBA16F
compute TSL et rendu volumétrique
GPUDevice partagé
12 familles de passes d’émission/simulation
profiling timestamp optionnel
coupes XY/XZ/YZ
capture PNG et rapport JSON
```

### Domaine, import et émission

```text
domaine configurable et métrique anisotrope
fit aux émetteurs
import GLB/GLTF local et paths imbriqués
sélection mesh/groupe/matériau
sampling pondéré par aire
fixture 2 / 126 triangles
accumulation atomique uint32 point fixe
borne analytique sous uint32
```

### Scène multi-émetteurs

```text
huit slots maximum
water-filling déterministe
buffers surfaciques partagés
un accumulateur commun
une résolution commune par sous-pas
lifecycle réversible
timeline à 1 / 120 s
```

### Persistance et intégrité

```text
document logique schema 1
bundle binaire v2
SHA-256 par chunk
lecture compatible v1
validation avant mutation du SceneAssetStore
autosave localStorage
contrats mémoire + IndexedDB
```

### Migration de champs

```text
reset
stretch nearest-neighbour bit-exact
conservative finite-volume pour la densité
correction de masse globale
interpolation trilineaire bornée des autres canaux
rapport masse avant/après
```

### Outils de scène

```text
historique logique borné et coalescé
undo/redo et raccourcis
références d’assets des branches past/future
duplication et renommage d’émetteurs
analyse puis confirmation de purge
intersection avec la liste attendue d’orphelins
```

## Tests comportementaux

```bash
npm run domain:behavior
npm run multi-emitter:behavior
npm run checksum:behavior
npm run scene:behavior
npm run scene-document:behavior
npm run scene-history:behavior
npm run asset-gc:behavior
npm run field-migration:behavior
```

Les tests couvrent :

- domaines invalides, presets et fit ;
- budget multi-émetteurs et lifecycle ;
- vecteurs SHA-256, streaming et comparaison ;
- corruption de payload, checksums invalides, overlaps, gaps et troncature ;
- import d’un bundle v1 ;
- absence de mutation du store après metadata de champ invalide ;
- sanitization d’IDs, slots, transforms et assets ;
- packing RGBA16F et alignement 256 octets ;
- nearest-neighbour bit-exact ;
- downsample/upsample conservatifs ;
- changement de taille monde ;
- erreur de masse après quantification ;
- capacité, coalescing, clone isolation et undo/redo ;
- analyse d’orphelins et confirmation avec références réévaluées.

## Commandes de validation du dépôt

```bash
npm run validate:static
npm run package:check
npm run docs:check
npm run notices:check
npm run upstream:check
npm run integrity:check
```

`npm run validate:project` agrège les cinq premières familles. `npm run build` exige en plus les dépendances npm et le typecheck réel.

## Contrôles syntaxiques et sémantiques internes

En complément des scripts du dépôt :

```text
27 scripts Node `.mjs` analysés par `node --check`
31 fichiers TypeScript/TSX transpiliés syntaxiquement avec TypeScript 5.8.3 global
31 fichiers TypeScript/TSX soumis à `tsc --noEmit` avec déclarations externes temporaires
4 fichiers JSON parsés
7 fichiers YAML parsés
```

Le contrôle `tsc` temporaire conserve les options strictes du projet pour les relations internes, mais remplace React, Three.js, Vite et WebGPU par des déclarations ambiantes minimales placées hors du dépôt. Il peut détecter les erreurs internes évidentes, les paramètres implicites et les imports incohérents ; il ne valide pas la compatibilité avec les types npm réels.

## Tentative npm de ce jalon

```text
npm install --package-lock-only --ignore-scripts --no-audit --no-fund
registry : https://registry.npmjs.org/
timeout : 300 s
résultat : aucun lockfile ni node_modules produit
```

Cette tentative ne constitue pas une validation npm et n’a laissé aucun artefact partiel dans le paquet.

## Contrôles non exécutés

Ne sont pas présentés comme validés :

- génération de `package-lock.json` ;
- `npm ci` ;
- typecheck avec les paquets npm réellement installés ;
- build Vite ;
- compilation TSL par le navigateur ;
- affichage WebGPU ;
- `copyTextureToBuffer()` et `queue.writeTexture()` sur GPU réel ;
- coût et mémoire du mode conservatif sur Reference/High ;
- transactions IndexedDB et quotas réels ;
- suppression IndexedDB des assets orphelins ;
- round-trip visuel du bundle v2 ;
- atomiques de l’émission sur GPU réel ;
- timestamp queries ;
- consommation VRAM ;
- stabilité dix minutes ;
- Chrome/Edge, Safari et Firefox ;
- compilation Slang du backend Planar2D.

## Scénario navigateur requis

### A. Build et démarrage

```bash
npm install
npm run validate:project
npm run typecheck
npm run build
npm run dev
```

Archiver les versions Node/npm, le GPU, le pilote, le navigateur et le rapport JSON schema 7.

### B. Bundle v2

1. importer un GLB et un GLTF multi-fichiers ;
2. exporter sans champs ;
3. exporter avec champs ;
4. recréer une scène vide ;
5. importer les deux bundles ;
6. vérifier noms, transforms, surfaces, timeline et assets ;
7. corrompre une copie et confirmer l’absence de scène partielle ;
8. importer une fixture v1 historique.

### C. Historique et purge

1. ajouter, renommer et dupliquer un import ;
2. supprimer l’original ;
3. annuler puis rétablir ;
4. lancer l’analyse des orphelins ;
5. effectuer un undo avant la confirmation ;
6. confirmer que l’asset redevenu référencé n’est pas supprimé ;
7. refaire l’analyse puis la purge ;
8. recharger la page et vérifier IndexedDB.

### D. Migrations

1. créer un panache en Balanced ;
2. migrer vers Safe avec `stretch` ;
3. comparer les coupes ;
4. recréer un panache ;
5. migrer vers Reference avec `conservative` ;
6. relever masse avant/après et coût CPU ;
7. migrer un domaine monde de taille différente ;
8. répéter cinquante fois pour détecter une fuite ;
9. ne pas activer High si le budget mémoire est insuffisant.

### E. Stabilité

Exécuter dix minutes avec huit sources en alternant :

```text
ajout/retrait/duplication
renommage et drag
pause/reprise
lifecycle et timeline
reset/stretch/conservative
Volume3D ↔ Planar2D
sauvegarde/import/purge
captures et rapports
```

## Critère de promotion vers `0.5.1`

```text
package-lock.json versionné
npm ci réussi
typecheck réel réussi
build Vite réussi
session Windows 11 + Chrome/Edge + NVIDIA documentée
aucune erreur WebGPU non capturée
aucune perte de device reproductible
round-trip bundle et IndexedDB réussi
migrations mesurées
captures Safe/Balanced/Reference archivées
aucune croissance mémoire non bornée observée
```
