# Third-party notices

## Three.js et exemple volumétrique

- Project: three.js
- Repository: https://github.com/mrdoob/three.js
- Package declared: `three@0.186.1`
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

Depuis le 23 octobre 2026, le paquet runtime est r186 (`0.186.1`). Les tags,
commits, hashes et forks r185 ci-dessous restent la provenance historique du
code adapté ; leur source lock n'est pas remplacé par celui du runtime.
Le fichier upstream `VolumetricLightingModel.js` est identique entre les deux
paquets inspectés. La licence du paquet r186 reste MIT.

Le module local `src/volume/studioSurfaceLighting.ts` règle l’appoint
artistique des deux lumières de surface existantes sans IBL. Ses palettes
sont propres à Flame Lab ; il utilise les classes de lumière Three.js et
ne modifie pas leur implémentation upstream.

La fenêtre `artistic-blackbody-cooling-window-v1` de `src/volume/blackbody.ts`
et son intégration TSL sont des réglages artistiques locaux. La LUT de
chromaticité Planck/CIE existante est conservée. Les explications de PBRT
sur la distinction spectre/couleur/radiance sont une référence documentaire,
sans copie de code ni calibration de la température du modèle. La
restauration locale reconstruit aussi la grille d’occupation avec la passe
TSL existante avant d’afficher les champs sauvegardés en pause.

Les trois familles de décors de `public/scene-library/` sont créées pour Flame Lab par
`scripts/generate-scene-library.mjs`, avec les primitives géométriques du même
paquet Three.js MIT. Géométrie, couleurs de sommets et emballage glTF sont
générés localement ; aucun modèle ou texture tiers téléchargé n’est ajouté.
Le catalogue conserve la taille, le nombre de triangles et le SHA-256 de
chaque fichier. Ces décors illustrent des effets VFX, sans données de
combustion mesurées.
Le repère `torche-v1.gltf` est généré localement par
`scripts/generate-torch-reference.mjs` avec quatre primitives Three.js ; son
manche ne contribue pas à l’émission, seul le disque de mèche est sélectionné.
Le même générateur produit `bougie-v1.gltf` avec un socle, un cylindre de
cire, une mèche sombre et son petit disque de sélection (232 triangles).
Ces primitives originales ne contiennent aucune image de la vidéo fournie.
Le générateur reprend l’emballage glTF du générateur de décors du dépôt.
Le décor de pièce v2 ajoute quatre boîtes de paroi/plafond, dont l’alpha
glTF est nul pour la coupe visuelle. Le v1 est conservé ; aucune provenance
externe ni texture supplémentaire n’est introduite.

## Fork du VolumetricLightingModel Three.js

Référence complémentaire pour l’expérience optique :
[Fire Pro de Daniel Greenheck](https://github.com/dgreenheck/threejs-fire-pro/tree/c284f0b13ed2234752087b8dce24f0cb38854147),
licence MIT, copyright 2026 Daniel Greenheck. Le masque de durée de vie et
la séparation émission/absorption ont été étudiés dans ses shaders. Les
nodes TSL et l’oracle de segment homogène ajoutés ici sont des implémentations
locales ; aucun fichier WGSL de Fire Pro n’est incorporé. Les coefficients
restent artistiques. Voir l’[audit](docs/AUDIT_FIRE_PRO_2026_10_10.md).
Le [cache de lampes R2d](docs/PROTOTYPE_ECLAIRAGE_R2D_2026_10_10.md) est une
implémentation locale en TSL de la mesure/réduction et du partage RGB par
`PointLight.colorNode`. L’étude de Fire Pro inspire la priorité produit ;
aucun shader ou mécanisme de readback automatique de Fire Pro n’est adapté.
La reconstruction quadratique optionnelle est également implémentée en
TSL local : 27 lectures explicites R32F, oracle CPU indépendant et aucun
copié-collé du shader WGSL de reconstruction Fire Pro. Sa qualification de
coût refuse la promotion sur Safe après correction des passes cachées et des
timestamps internes : marqueurs de queue indépendants, ratios 1,972 / 1,517 /
1,472. Elle reste expérimentale et la référence linéaire reste le défaut.

- Project: three.js (mêmes tag, commit et licence que ci-dessus)
- Source files: `src/nodes/functions/VolumetricLightingModel.js`, `src/materials/nodes/NodeMaterial.js`
- Local derived file: `src/volume/render/FlameVolumetricLightingModel.ts`
- QA-only derived file: `scripts/fixtures/RayPairLightingModel.ts`, generated from the local fork for two ordered sample sites and homogeneous half-segment composition. It is not imported by the production runtime; the same Three.js MIT notice applies.
- QA-only derived file: `scripts/fixtures/AdaptiveRayLightingModel.ts`, generated from the same local fork for midpoint activity detection and selected half-segment refinement, with synthetic diagnostic counters. It is not imported by the production runtime; the same Three.js MIT notice applies.
- QA-only subclass: `scripts/fixtures/TemporalMeanNode.mjs`, using the pinned Three.js AfterImage infrastructure (MIT) with a convex mean and explicit history reset. It is not imported by production; the same Three.js MIT notice applies.
- License: MIT

L’adaptation `setupLighting` du 12 octobre reprend le contexte et la queue
emissive de `NodeMaterial` r185 via les exports publics TSL, uniquement pour
transmittance sans lampes. Elle retire le guard vide qui empêchait émission
et extinction ; legacy reste inchangé, avec rollback interne. Voir
[le diagnostic](docs/VOLUME_SANS_LAMPE_R2_2026_10_12.md).

`FlameVolumetricLightingModel.ts` est un fork ligne-à-ligne du lighting model
volumétrique de three r185 avec des ajouts gardés par
`material.flameCompositeMode === 'transmittance'` : export de la transmittance
Beer–Lambert dans l’alpha du fragment (`diffuseColor.a`) et terminaison du
raymarch front-to-back à la profondeur de scène (`material.depthNode`).
Le rendu transmittance utilise aussi la densité pour l’extinction (coefficient
artistique 0,25 par unité monde), indépendante de la puissance des lampes,
et arrête les rayons opaques ; le sample détaillé est partagé entre les termes.
La variante couleur du 16 octobre ajoute un gain d’extinction artistique de
suie fourni par le matériau, seulement en transmittance. Elle reste distincte
du graphe neutre (gamma/bleu/suie 1/0/0), pour conserver ses arrondis exacts ;
aucun échantillon volumique supplémentaire ou calcul chimique n’est ajouté.
Le sélecteur interne de détail visuel du 16 octobre étend uniquement la clé
de variante shader du matériau : à zéro, le sample historique est conservé ;
actif, un sample R8 de bruit original Flame Lab remplace le détail procédural
dans le sample partagé. Il ne modifie aucun champ ni opérateur du solveur.
Le clip `domain-slab-segment-v1` borne le segment de raymarch à la boîte du
domaine en mode transmittance, avant la boucle d’échantillonnage ; il utilise
les uniformes existants. La recette slab et ses cas géométriques sont propres
à Flame Lab. Le mode classique conserve le segment upstream.
Ces adaptations ne modifient ni le solveur ni la chimie et ne constituent pas
une calibration physique.
L’expérience `lifetime-emission-absorption-v1` ajoute un échantillon R32F
partagé, une extinction artistique de flamme et le poids analytique d’un
intervalle homogène, avec limite transparente protégée. Ces ajouts sont
désactivés par défaut et ne relisent pas le GPU dans la boucle de rendu.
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

React, ReactDOM, Three.js, Effect, Vite, TypeScript et leurs paquets de types restent distribués selon leurs licences propres. Après l'installation du 23 octobre 2026, `package-lock.json` consigne les versions exactes, les intégrités et les métadonnées de licence de ses 366 entrées de dépendances (y compris les variantes optionnelles de plateforme). Le [journal de mise à jour](docs/DEPENDENCY_UPDATE_2026_10_23.md) détaille les versions directes ; le [lot Effect](docs/EFFECT_DECORS_WORKERS_2026_10_23.md) décrit son adoption.

### Effect 4.0.6

Utilisé pour les scopes de ressources des décors et Workers de Flame Core v2.
Paquet npm `effect`, source : https://github.com/Effect-TS/effect.
La version et l'intégrité de l'archive npm sont verrouillées dans `package-lock.json`.
Licence reproduite depuis `node_modules/effect/LICENSE` :

```text
MIT License

Copyright (c) 2023 Effectful Technologies Inc

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Shell desktop macOS

- Electron `45.0.0` — licence MIT, runtime Chromium/Node.js embarqué ;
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

### Foyer de bois VFX (3 octobre 2026)

Le modèle CPU de réserve prescrite et son guide sont du code original Flame
Lab. La présentation clone les matériaux standards Three.js r185 et restaure
leurs références au retrait. Le shader d’émission existant reçoit un gain
par primitive et une dose VFX bornée ; la version historique conserve un
gain et une dose unitaires. Aucun code de solveur bois externe, texture ou
asset tiers ajouté, et aucune modification du code Three.js vendored.

### Préparation et présentation de la nappe (3 octobre 2026)

L’atténuation basse `hot-film-bounded-floor-sponge-v1` adapte le graphe de
vitesse issu de l’exemple Three.js r185. La formule et son activation par le
masque CPU du film chaud sont propres à Flame Lab ; les fichiers Three.js
vendored restent intacts. Aucun code ou asset tiers supplémentaire. Ce
réglage VFX n’est pas une condition de paroi imperméable ou une certification
de transport thermique.

Le pic artistique de couleur de la recette Nappe (2600) est un réglage original
Flame Lab de la LUT existante ; il ne modifie ni son générateur ni Three.js.
Aucun asset ou code tiers supplémentaire, ni calibration thermique implicite.

Le lot de brillance utilise `MeshPhysicalNodeMaterial` et `bumpMap` de Three.js
r185, sans modification de ces sources. Le packing stock/chaleur/eau/couverture,
la palette et les deux lobes de reflet de studio sont originaux Flame Lab.
Le contexte d’échantillonnage du reflet est celui d’`EnvironmentNode` r185 ;
aucune carte externe ni asset tiers supplémentaire. Il s’agit d’un look VFX,
sans qualification optique ou physique.

Les brouillons de recette et la mesure CPU de réserve sont du code original
Flame Lab. Le support fixe utilise PlaneGeometry et les matériaux node
de Three.js r185 avec la texture de présentation existante ; les références
des matériaux sélectionnés sont restaurées au retrait. Aucun asset, texture
tiers ou code de solveur externe ajouté ; le code Three.js vendored est intact.

## Moyenne temporelle du volume (16 octobre 2026)

`src/volume/render/VolumeTemporalMeanNode.ts` reprend le lifecycle ping-pong
d’`AfterImageNode` de Three.js r185, sous licence MIT déjà reproduite ci-dessus,
et le prototype QA local `scripts/fixtures/TemporalMeanNode.mjs`. La moyenne
convexe RGBA, l’invalidation caméra et le dimensionnement sur le volume sont
propres à Flame Lab ; les fichiers Three.js vendored restent intacts.

## Format ZIP de la séquence PNG

`src/volume/pngSequenceArchive.ts` est un writer local original, utilisant
le mode ZIP stored et CRC32, sans nouvelle bibliothèque ou code tiers copié.
La référence de format est [PKWARE APPNOTE 6.3.10](https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT).
La documentation est citée par lien, sans être reproduite dans le dépôt.
