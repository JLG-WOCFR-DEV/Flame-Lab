# Third-party notices

## Three.js et exemple volumétrique

- Project: three.js
- Repository: https://github.com/mrdoob/three.js
- Package declared: `three@0.185.1`
- Tag: `r185`
- Commit: `2431a09f46f34c560bc8e44b33be0e567723d5b9`
- Source file: `examples/webgpu_volume_fire.html`
- Source Git blob SHA-1: `a5000018b4959053493463d3da197a41a141271e`
- License source file: `LICENSE`
- License Git blob SHA-1: `8ada2a5f982916b0ba4b7a0aa7de347587e745d7`
- License: MIT
- Local license copy: `references/upstream/threejs-r185/LICENSE.threejs`
- Local derived file: `src/volume/VolumeFireEngine.ts`
- Local provenance: `references/upstream/threejs-r185/PROVENANCE.md`
- Local delta: `references/upstream/threejs-r185/UPSTREAM_DELTA.md`

`VolumeFireEngine.ts` est une adaptation locale des mécanismes de l’exemple officiel. Les modifications principales sont l’intégration React, le device WebGPU partagé, les profils de qualité, le lifecycle async, l’arrêt d’émission, le reset par compute clear, les diagnostics, les timestamps GPU, l’import GLTF/GLB, l’échantillonnage surfacique pondéré par aire, l’accumulation atomique en point fixe, la voxelisation CPU, la distance euclidienne sur grille, les normales SDF et les conditions de collision sous-voxel. `GLTFLoader`, `MeshoptDecoder`, `DragControls`, `StorageBufferAttribute`, `RoomEnvironment` et `PMREMGenerator` proviennent également du paquet Three.js épinglé.

## Fork du VolumetricLightingModel Three.js

- Project: three.js (mêmes tag, commit et licence que ci-dessus)
- Source file: `src/nodes/functions/VolumetricLightingModel.js`
- Local derived file: `src/volume/render/FlameVolumetricLightingModel.ts`
- License: MIT

`FlameVolumetricLightingModel.ts` est un fork ligne-à-ligne du lighting model
volumétrique de three r185 avec deux ajouts gardés par
`material.flameCompositeMode === 'transmittance'` : export de la transmittance
Beer–Lambert dans l’alpha du fragment (`diffuseColor.a`) et terminaison du
raymarch front-to-back à la profondeur de scène (`material.depthNode`).
`directRectArea()` est omis (`LTC_Evaluate_Volume` n’est pas exporté
publiquement ; aucune rect-area light dans Flame Lab). Le mode `'legacy'`
compile le graphe upstream inchangé.

Le snapshot HTML upstream complet n’est pas embarqué dans ce paquet, car son téléchargement vérifié a échoué dans l’environnement de génération. Le lock `references/upstream/threejs-r185/source.lock.json` permet de le récupérer ultérieurement avec `npm run upstream:fetch:three-fire` et de vérifier le Git blob. La copie locale de la licence MIT est incluse.

### Licence Three.js

```text
The MIT License

Copyright © 2010-2026 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

## Dépendances npm

React, ReactDOM, Three.js, Vite, TypeScript et leurs paquets de types restent distribués selon leurs licences propres. Un inventaire exact doit être généré après une installation npm réussie et la création du lockfile.

## Shell desktop macOS

- Electron `44.0.0` — licence MIT, runtime Chromium/Node.js embarqué ;
- electron-builder `26.15.7` — licence MIT, utilisé uniquement pour assembler les artefacts macOS.

Le renderer Flame Lab reste sandboxé, sans intégration Node. Le code applicatif local
est servi par le protocole sécurisé `flame-lab://` et aucune API IPC privilégiée
n’est exposée par le preload.

## Projets étudiés mais non incorporés

Aucun code des projets suivants n’est copié dans le runtime actif :

- `three-fluid-fx` ;
- `@wolffo/three-fire` ;
- Plume ;
- Incendium ;
- Roquefort ;
- Andrew Chan fire simulation ;
- Cantera ;
- FDS ;
- PeleLMeX.
