# Plan d’intégration upstream Three.js r185

## 1. Objectif

Rendre la source volumétrique :

- pinée ;
- vérifiable ;
- disponible hors ligne après fetch ;
- immuable ;
- attribuée ;
- distincte du code local adapté.

## 2. Révision verrouillée

```text
Repository : mrdoob/three.js
Tag        : r185
Commit     : 2431a09f46f34c560bc8e44b33be0e567723d5b9
Release    : 1 juillet 2026
Example    : examples/webgpu_volume_fire.html
Blob       : a5000018b4959053493463d3da197a41a141271e
License    : MIT
License blob: 8ada2a5f982916b0ba4b7a0aa7de347587e745d7
```

Les métadonnées machine sont dans `references/upstream/threejs-r185/source.lock.json`.

## 3. Fetch

```bash
npm run upstream:fetch:three-fire
```

Le script :

1. lit le lock ;
2. télécharge les deux fichiers ;
3. calcule le Git blob SHA-1 ;
4. refuse une divergence ;
5. calcule SHA-256 et taille ;
6. écrit sous `references/upstream/threejs-r185/source/` ;
7. écrit `FETCHED_MANIFEST.json`.

Pour remplacer une copie existante :

```bash
npm run upstream:fetch:three-fire -- --force
```

Vérification locale sans réseau :

```bash
npm run upstream:check
```

Vérification stricte exigeant les sources présentes :

```bash
npm run upstream:check -- --require-fetched
```

## 4. Structure

```text
references/upstream/threejs-r185/
├── source.lock.json
├── FETCH_INSTRUCTIONS.md
├── source/
│   ├── webgpu_volume_fire.html
│   └── LICENSE.threejs
└── FETCHED_MANIFEST.json
```

`source/` est une copie immuable. Ne jamais y appliquer le port Vite ou des corrections locales.

## 5. Adaptation locale

```text
src/volume/VolumeFireEngine.ts
references/upstream/threejs-r185/UPSTREAM_DELTA.md
```

`UPSTREAM_DELTA.md` doit lister chaque divergence :

| Upstream | Local | Motif | Effet attendu | Test |
|---|---|---|---|---|

L’adaptation alpha est décrite dans `UPSTREAM_DELTA.md`. Toute nouvelle divergence doit y être ajoutée avant intégration.

## 6. Procédure de mise à niveau

Ne pas modifier le lock de r185. Pour évaluer r186+ :

```text
references/upstream/threejs-r186/
```

Puis :

1. créer un nouveau lock ;
2. fetch ;
3. comparer source et API ;
4. exécuter la suite de parité sur une branche ;
5. documenter migrations TSL/WebGPU/Inspector ;
6. décider par ADR ;
7. conserver l’ancien corpus tant que la migration n’est pas acceptée.

## 7. Sécurité de la supply chain

- aucune exécution du HTML upstream pendant le fetch ;
- téléchargement limité aux URLs du lock ;
- taille maximale raisonnable imposée par le script ;
- hash Git vérifié avant écriture définitive ;
- répertoire temporaire puis rename atomique ;
- pas de dépendance npm ajoutée au script ;
- pas de `eval` ;
- licence vérifiée par hash.

## 8. Notices

Quand du code est copié dans `src/`, compléter `THIRD_PARTY_NOTICES.md` avec :

```text
Project
Repository
Tag/commit
Source files
Fetched at
Git blob SHA
SHA-256
License
Local files derived
Summary of modifications
```

Les fichiers dérivés doivent conserver un commentaire de provenance en tête quand cela reste raisonnable.

## 9. Critère de parité

La parité est jugée sur :

- mêmes paramètres ;
- même ordre de passes ;
- même grille ;
- même scène/caméra ;
- même fixed step ;
- même arrêt d’émission ;
- captures et métriques sidecar ;
- aucune optimisation silencieuse.

L’objectif n’est pas un pixel perfect inter-GPU, mais un delta expliqué et borné sur la même machine.
