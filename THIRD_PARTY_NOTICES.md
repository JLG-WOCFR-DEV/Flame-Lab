# Third-party notices — Flame Core v2

Three.js (`three@0.185.1`, tag r185, commit `2431a09f46f34c560bc8e44b33be0e567723d5b9`)
est distribué sous licence MIT. Copyright © 2010-2026 three.js authors.
Les imports de TSL, WebGPU, OrbitControls, BloomNode et GLTFLoader utilisent
le paquet épinglé. `src/core/render/TemporalVolumeNode.ts` reprend le lifecycle
ping-pong et la sauvegarde/restauration du renderer des nodes Three.js ; le
clamp de voisinage et l’invalidation sont propres à Flame Lab.

`src/shared/blackbody.ts` conserve la LUT Planck → XYZ → Rec.709 originale du
projet, avec les ajustements analytiques des fonctions CIE de Wyman/Sloan/Shirley
(2013). Il s’agit de couleur visuelle, sans calibration de température.
`src/shared/fireAudio.ts` contient la synthèse procédurale originale de Flame Lab,
sans enregistrement ni fichier audio tiers.

`public/scene-library/piece-v2.gltf` et `public/scene-library/bougie-v1.gltf` sont
des décors originaux générés avec les primitives Three.js ; aucun modèle ou
texture tiers téléchargé. Les générateurs historiques et leurs notices sont
consultables au tag [legacy-final](https://github.com/JLG-WOCFR-DEV/Flame-Lab/tree/legacy-final).
La voxelisation SAT du cœur adapte le voxeliseur original de Flame Lab,
également archivé à ce tag. Aucun code de solveur legacy n’est embarqué.

Les cinq `public/effect-library/*-atlas.webp` sont des captures originales de
Flame Lab réutilisées pour les aperçus de préparation du studio. Leur provenance
historique est conservée dans `scripts/fixtures/preparation-previews.json` ;
leur affichage ne charge aucun module legacy.

React et React DOM (MIT) restent des dépendances runtime. Les licences des
outils de développement sont livrées dans leurs paquets npm ; aucune nouvelle
dépendance n’est introduite par C34. Les notices complètes du legacy restent
[archivées](https://github.com/JLG-WOCFR-DEV/Flame-Lab/blob/legacy-final/THIRD_PARTY_NOTICES.md).

## Licence Three.js

Copie [locale](references/upstream/threejs-r185/LICENSE.threejs), Git blob SHA-1
`8ada2a5f982916b0ba4b7a0aa7de347587e745d7`, contrôlée par `notices:check`.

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

## Fondation Rust / WGSL — C40

Les shaders et miroirs Rust sont des ports des sources internes de Flame Core
v2 (`src/core/sim`, `presets.ts`, `noise.ts` et rendu S1). Le TypeScript reste
leur référence ; aucun solveur tiers ni modèle externe n'est ajouté.

Dépendances directes du workspace, épinglées dans Cargo : wgpu et Naga
**30.0.1** (MIT ou Apache-2.0), serde **1.0.229** et serde_json **1.0.154**
(MIT ou Apache-2.0), bytemuck **1.25.2** (Zlib, Apache-2.0 ou MIT),
pollster **0.4.0** et png **0.18.1** (MIT ou Apache-2.0), wasm-bindgen
**0.2.129** (MIT ou Apache-2.0). Les liaisons web associées et la résolution
transitive sont verrouillées dans `Cargo.lock`.

C40 déclare directement **half 2.7.1**, déjà présent transitivement dans le
verrou, sous licence MIT ou Apache-2.0 ; auteur déclaré dans Cargo : Kathryn Long.
Il sert uniquement à reproduire les stores IEEE binary16 des champs RGBA16F
pour les miroirs et comparaisons ; aucun calcul du shader n'est changé par
cette dépendance. Aucun nouveau paquet transitif ni téléchargement d'asset.
