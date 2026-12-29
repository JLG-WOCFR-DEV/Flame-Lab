# Third-party notices — Flame Core v2

Three.js (`three@0.188.0-dev.bbb0634`, r188 en développement, branche `dev`,
commit `bbb06340b3784fc611254e565448986413bdcbc9`, archive
[`vendor/`](vendor/README.md)) est distribué sous licence MIT. Copyright © 2010-2026
three.js authors. Les imports de TSL, WebGPU, OrbitControls, BloomNode et
GLTFLoader utilisent le paquet épinglé. Les adaptations ci-dessous ont été écrites
d’après r185 (`three@0.185.1`, commit `2431a09f46f34c560bc8e44b33be0e567723d5b9`) ;
la licence est identique. `src/core/render/TemporalVolumeNode.ts` reprend le lifecycle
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

Les cartes et atlas WebP dans `public/effect-library/` proviennent de captures
du rendu Flame Core v2 TSL en Chrome/WebGPU, avec les deux décors originaux
décrits ci-dessus. Les conditions de
capture et empreintes SHA-256 figurent dans
[`scripts/fixtures/preparation-atlases.json`](scripts/fixtures/preparation-atlases.json).
Le [journal C85](docs/refonte/journal/C85.md) décrit la capture et le raccord des boucles.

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
**30.0.2** (MIT ou Apache-2.0), serde **1.0.229** et serde_json **1.0.154**
(MIT ou Apache-2.0), bytemuck **1.25.2** (Zlib, Apache-2.0 ou MIT),
pollster **0.4.0** et png **0.18.1** (MIT ou Apache-2.0), wasm-bindgen
**0.2.130** (MIT ou Apache-2.0). Les liaisons web associées et la résolution
transitive sont verrouillées dans `Cargo.lock`.

C40 déclare directement **half 2.7.1**, déjà présent transitivement dans le
verrou, sous licence MIT ou Apache-2.0 ; auteur déclaré dans Cargo : Kathryn Long.
Il sert uniquement à reproduire les stores IEEE binary16 des champs RGBA16F
pour les miroirs et comparaisons ; aucun calcul du shader n'est changé par
cette dépendance. Aucun nouveau paquet transitif ni téléchargement d'asset.

## Passe de scène Rust / WGSL — C42

`crates/flame-core/shaders/scene.wgsl`, `scene_display.wgsl` et
`src/cpu/scene.rs` (dans cette crate) adaptent les équations de
`MeshStandardNodeMaterial` : GGX, visibilité Smith corrélée, Fresnel Schlick,
Lambert, compensation multi-diffusion et ACES de **Three.js r185 / 0.185.1**.
La LUT DFG half-float 16 × 16 de `DFGLUT.js` est conservée dans
`crates/flame-core/src/scene/reference.json`. La licence MIT intégrale ci-dessus
s'applique à ces adaptations et données (Copyright © 2010-2026 three.js authors).
Les géométries de recettes sont exportées des primitives Three du moteur TS ;
les deux décors glTF gardent la provenance originale décrite plus haut.

Le chargeur natif utilise **gltf 1.4.1** (MIT ou Apache-2.0), avec seulement les
features `utils` et `names`, et **base64 0.22.1** (MIT ou Apache-2.0) pour les
buffers embarqués. Ces deux dépendances directes sont épinglées exactement et
exclues de wasm. Aucun codec d'image, chargeur réseau ou nouvel asset tiers.
La résolution ajoute `gltf-json 1.4.1`, `gltf-derive 1.4.1` (MIT ou Apache-2.0),
`inflections 1.1.1` (MIT), `byteorder 1.5.0` (MIT retenue parmi MIT/Unlicense)
et `lazy_static 1.5.1` (MIT ou Apache-2.0). Leurs licences complètes sont fournies
dans les paquets Cargo correspondants ; versions et checksums sont verrouillés
dans `Cargo.lock`.

Sources : [gltf-rs 1.4.1](https://docs.rs/gltf/1.4.1/gltf/),
[base64 0.22.1](https://docs.rs/base64/0.22.1/base64/),
[éclairage Three r185](https://github.com/mrdoob/three.js/tree/r185/src/nodes/functions).

## Flamme 2D restaurée — C60

`flamme2d.html` reprend le code Planar2D écrit pour Flame Lab au tag
[legacy-final](https://github.com/JLG-WOCFR-DEV/Flame-Lab/tree/legacy-final),
copié sans modification sous `src/planar2d/`. Son panneau de réglages utilise
**dialkit 1.4.3** (MIT, © 2026 Josh Puckett), qui tire **motion 13.1.1** (MIT,
© 2024 Motion B.V.), **framer-motion 13.5.1**, **motion-dom 13.5.1**,
**motion-utils 13.5.0** (MIT) et **tslib 2.8.1** (0BSD). Ces paquets ne sont
chargés que par la page 2D. Leurs licences complètes sont livrées dans leurs
paquets npm, et les versions sont verrouillées dans `package-lock.json`.

## Audio du studio GPUI — C145c

Le studio macOS utilise [CPAL 0.18.2](https://crates.io/crates/cpal/0.18.2)
(Apache-2.0) pour les flux d’entrée et de sortie Core Audio. Il fournit callbacks
et gestion de périphériques dans une seule dépendance audio. CPAL s’appuie sur
[coreaudio-rs](https://crates.io/crates/coreaudio-rs/0.14.2) et
[dasp_sample](https://crates.io/crates/dasp_sample/0.11.0) (MIT ou Apache-2.0).
Les liaisons `objc2-audio-toolbox`, `objc2-core-audio`,
`objc2-core-audio-types` et `objc2-core-foundation` **0.3.2**, ainsi que
`dispatch2` **0.3.1**, sont sous licence Zlib, Apache-2.0 ou MIT.
AudioToolbox donne accès aux décodeurs système pour les pistes locales.
La résolution macOS réutilise aussi `objc2` **0.6.5**, `objc2-encode` **4.1.0**,
`objc2-foundation` **0.3.2** et `block2` **0.6.2** (MIT),
`bitflags` **2.13.2** et `libc` **0.2.191** (MIT ou Apache-2.0), ainsi que
`mach2` **0.6.0** (BSD-2-Clause, MIT ou Apache-2.0). La synthèse du feu est
originale et utilise des signaux du cœur CPU.

Le verrou Cargo résout aussi les dépendances des autres plateformes de CPAL.
Il ajoute `objc2-avf-audio` **0.3.2** (Zlib, Apache-2.0 ou MIT) pour iOS,
tvOS et visionOS, ainsi que `alsa` **0.11.0** (MIT ou Apache-2.0) et `alsa-sys`
**0.4.0** (MIT). Pour Android, il ajoute `combine` **4.6.9** (MIT),
`jni` et `jni-macros` **0.22.4**, `ndk` **0.9.0**, `ndk-context`
**0.1.1**, `simd_cesu8` **1.2.0** et `simdutf8` **0.1.5** (MIT ou
Apache-2.0), ainsi que `num_enum` et `num_enum_derive` **0.7.6**
(BSD-3-Clause, MIT ou Apache-2.0). La dépendance CPAL du shell est activée
uniquement sur macOS. Les licences complètes sont fournies dans les paquets
Cargo et les checksums figurent dans `crates/flame-shell-gpui/Cargo.lock`.

## Exports d’images du studio GPUI — C146a

Le shell macOS utilise **png 0.18.1** (MIT ou Apache-2.0) pour écrire les PNG
et les animations APNG et **tempfile 3.27.0** (MIT ou Apache-2.0) pour publier les fichiers à la
fin de la prise. Ces paquets et leurs dépendances figuraient déjà dans le
verrou du shell. Les licences complètes accompagnent les paquets Cargo.

Pour WebM, le shell sait utiliser un exécutable **FFmpeg** installé séparément
avec l’encodeur **libvpx-vp9**. FFmpeg est sous LGPL-2.1-or-later ou GPL selon
les options de compilation de la distribution. libvpx est sous BSD-3-Clause.
Aucun de ces deux binaires n’est distribué par Flame Lab.

## Scènes vitrines HD et Basis Universal — C239

`public/scene-library/arbre-hd.glb` et `public/scene-library/ruine-hd.glb`, ainsi
que les 11 textures `.ktx2` sous `public/scene-library/hd/`, sont des ressources
originales générées de manière procédurale pour Flame Lab (aucun modèle ou image
tiers téléchargé). Les textures sont encodées localement en Basis Universal
v2.50.0 (`ETC1S` pour l’albédo opaque, `UASTC LDR 4x4` pour les normales, l’ORM
et le feuillage RGBA).

Le transcodeur Runtime `public/basis/basis_transcoder.js` (modifié : les appels
embind n’utilisent plus `new Function`, voir `scripts/refonte/c241-basis.mjs`) et
`public/basis/basis_transcoder.wasm` (tel quel) proviennent du paquet épinglé
`three@0.188.0-dev.bbb0634` (`examples/jsm/libs/basis/`), issu de
[BinomialLLC/basis_universal](https://github.com/BinomialLLC/basis_universal),
distribué sous licence **Apache-2.0**. Il est chargé à la demande par les scènes
vitrines HD (`Détaillé`, `Ultra`) et par la forêt scannée.

## Forêt et bois scannés — C241, C242

Les fichiers de `public/scene-library/foret/` viennent de scans et de photographies
placés dans le domaine public (**CC0 1.0**), téléchargés le 29 décembre 2026 puis
allégés pour le web (maillages simplifiés, textures réduites et encodées en Basis
Universal ETC1S ou UASTC, panorama recadré en WebP). L’auteur est cité par
courtoisie ; la licence ne l’exige pas.

| Fichiers | Source | Auteur |
|---|---|---|
| `ciel.webp` | [Poly Haven · Misty Pines](https://polyhaven.com/a/misty_pines) | Greg Zaal |
| `sol-*` | [Forest Leaves 04](https://polyhaven.com/a/forest_leaves_04) | Rob Tuytel |
| `mousse-*` | [Forrest Ground 01](https://polyhaven.com/a/forrest_ground_01) | Rob Tuytel |
| `pit-*`, `foret.glb` | [Stone Fire Pit](https://polyhaven.com/a/stone_fire_pit) | Sebastian Platen |
| `ecorce-*` | [Pine Bark](https://polyhaven.com/a/pine_bark) | Dimitrios Savva |
| `tronc-*`, `foret.glb` | [Dead Tree Trunk](https://polyhaven.com/a/dead_tree_trunk) | Rob Tuytel |
| `souche-*`, `foret.glb` | [Tree Stump 01](https://polyhaven.com/a/tree_stump_01) | Rob Tuytel |
| `branche-*`, `foret.glb` | [Dry Branches Medium 01](https://polyhaven.com/a/dry_branches_medium_01) | Rico Cilliers |
| `debris-*`, `foret.glb` | [Bark Debris 01](https://polyhaven.com/a/bark_debris_01) | Greg Zaal, Jenelle van Heerden |
| `fougere-*`, `foret.glb` | [Fern 02](https://polyhaven.com/a/fern_02) | Rob Tuytel, Rico Cilliers |
| `herbe-*`, `foret.glb` | [Grass Medium 02](https://polyhaven.com/a/grass_medium_02) | Rico Cilliers |
| `buche-couleur.ktx2` | [Tree Bark 03](https://polyhaven.com/a/tree_bark_03) | Rob Tuytel |
| `bout-couleur.ktx2` | [ambientCG · TreeEnd002](https://ambientcg.com/view?id=TreeEnd002), [TreeEnd003](https://ambientcg.com/view?id=TreeEnd003) | ambientCG |

Le transcodeur Basis de C239 les lit dans tous les profils.

## Arme en main — C251

Les fichiers de `public/scene-library/arme/` sont assemblés, réduits et recuits dans Blender
à partir de scans et modèles du domaine public (**CC0 1.0**), téléchargés le 29 décembre 2026.
`arme.webp` en est une image, pour le mode Basique.

| Éléments | Source | Auteur |
|---|---|---|
| Brûleur, corps en laiton | [Poly Haven · Brass Blowtorch](https://polyhaven.com/a/brass_blowtorch) | Ulan Cabanilla |
| Tubes, raccords, vanne rouge | [Modular Industrial Pipes 01](https://polyhaven.com/a/modular_industrial_pipes_01) | Jorge Camacho |
| Caoutchouc du tuyau | [Rubberized Track](https://polyhaven.com/a/rubberized_track) | Charlotte Baglioni |

## Portages algorithmiques TSL (`vercel-labs/vgpu`) — C240, C222

`src/core/render/polarShadows.ts` (carte d’ombres radiales polaires 2D
précalculée sur CPU), `src/core/render/windBend.ts` (flexion de végétation
préservant la longueur et frémissement de feuillage, GPU Gems 3 ch. 16) et le
filtre de netteté adaptative RCAS 5-taps CPU dans `src/core/approx/flameField.ts`
(C222) sont des portages indépendants en TypeScript / TSL pur des algorithmes
publiés dans [vercel-labs/vgpu](https://github.com/vercel-labs/vgpu)
(`campfire.wgsl`, `length-preserving-wind-bend.wgsl` et `edge-adaptive-upscale`),
sous licence **MIT**. Aucune dépendance `vgpu` n’est ajoutée au projet.

```text
MIT License

Copyright (c) 2025 Vercel, Inc.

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
