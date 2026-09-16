# Flame Lab

Flame Lab est un laboratoire React/WebGPU consacré aux flammes, à la fumée, aux fluides et aux interactions entre volumes et géométries 3D.

Le dépôt contient deux backends complémentaires :

- **Volume3D** — simulation volumétrique Three.js/TSL, import GLB/GLTF, émetteurs surfaciques, collisions voxelisées, diagnostics et persistance de scène ;
- **Planar2D** — solveur WebGPU natif fondé sur une grille MAC, BFECC borné, multigrille, obstacles SDF et shaders Slang compilés en WGSL.

Version active : **`0.6.6-alpha.3`**.

Le [bilan du 13 septembre 2026](docs/AUDIT_2026_09_13.md) décrit l’état du
worktree, les corrections de sauvegarde du carburant et de préchauffage,
ainsi que les validations locales et les gates restantes.

RV1–RV7 sont livrés. V3 Safe 5× est recertifié en exact-raf après le cap de
rattrapage ; voir [HANDOFF_GROK.md](docs/HANDOFF_GROK.md). La gate
Windows/NVIDIA reste
`0.6.6-browser-scripted-rigid-motion-campaign-validation`.

Le [bilan produit, UX et rendu du 8 septembre 2026](docs/AUDIT_PRODUCT_2026_09_08.md)
documente les corrections locales, les captures comparatives et les prochaines
fonctionnalités proposées.

## Démarrage

Prérequis : Node.js 22.12 ou supérieur et un navigateur WebGPU accessible sur `localhost` ou en HTTPS.

```bash
npm install
npm run validate:project
npm run typecheck
npm run build
npm run dev
```

La chaîne Slang du backend Planar2D reste séparée :

```bash
SLANGC=/chemin/vers/slangc npm run shader:build
```

### Application macOS Electron

Une cible Electron 44 ARM64 emballe le même build WebGPU dans une application
macOS dont le renderer Chromium est sandboxé :

```bash
npm run desktop:build
npm run desktop:smoke
npm run desktop:package   # release-electron/mac-arm64/Flame Lab.app
npm run desktop:dist      # DMG + ZIP ARM64
```

Le banc de rendu local mesure la cadence active et capture deux images après
pause explicite, sans ajouter de readback à la boucle par frame :

```bash
npm run volume-look:diagnose -- --label macos-current
```

La baseline d’interaction pré-V0 GPU se lance dans Electron visible avec un
profil isolé :

```bash
npm run interaction-performance:gate
npm run interaction-baseline:run -- --scenario stationary-emission --quality balanced --repetition 1
npm run interaction-baseline:aggregate -- --scenario stationary-emission --quality balanced
node scripts/run-interaction-performance-baseline-electron.mjs --matrix
```

Le script court `interaction-performance:gate` vérifie la télémétrie et le
lifecycle Balanced, sans SLA FPS. Balanced publie toujours p95/p99. Le contrat
Safe impose 55 FPS p50 et 20 ms p95 ; pour le tester :

```bash
npm run interaction-baseline:run -- --scenario stationary-emission --quality safe --repetition 1 --assert-interactive
```

### Preuves courantes — 2026-09-05, Apple Metal

Méthode `exact-raf-intervals-v1`, schéma de campagne 3. Un rebuild produit
une nouvelle identité ; ne pas recopier un hash après recompilation.

- **Safe stationnaire 5×20 s** (build `05c194bfb7737eca…`) : pass. 5972
  intervalles rAF, FPS p50 59,952, p95 17,60 ms. Budget Safe 55 FPS p50 /
  20 ms p95 conservé. Non rejoué après le cap de rattrapage.
- **V3 Safe 5×** (build `a98b50ef46c4e184…` / sorties `3968906e69566df0…`) :
  pass. 217/217 gestes, premier geste p50 68 ms, burst p95 17,5 ms, idle-after
  p95 17,5 ms, pic 78/512, device lost 0. Les cinq répétitions passent,
  y compris le repos après rafale. Seuils inchangés. Ce n’est pas un A/B
  contrôlé contre le NO-GO RV6 (build différent).
- **Matrice huit scénarios × Safe/Balanced** : non rejouée. Les 80 fenêtres
  sous `da1a35382cdb1583` restent historiques (HUD ~2 Hz, build non attesté).
- **Windows 11 / NVIDIA** : inchangé.

Sur ce Mac/Metal, la correction historique du profil Balanced (ombre interne
interactive, ombre volumétrique complète conservée en Référence/Cinéma) a
fait passer cinq runs stationnaires de 38,71 à 59,95 FPS p50 et de 34,10 à
17,60 ms de frame p95. C’est une observation locale, pas un SLA multi-GPU.
Balanced varie selon la charge et reste un profil de mesure.

Le transport V0 des interactions locales se vérifie séparément :

```bash
npm run interaction-capsules:behavior
npm run floor-stain:behavior
```

Il teste un layout v2 de huit capsules de 48 octets, l’allocation Three paresseuse, le
drain borné et la libération par master flag. V1 les lit maintenant dans une
variante du resolve qui remplace la passe historique uniquement pendant un
geste : chaleur, refroidissement et combustible sont localisés, mais restent
des effets VFX sans extinction ou combustion physique. Le pont objet entier
reste le fallback. V2 ajoute un pool fixe de 512 quads instanciés pour les
gouttes, étincelles et braises : un draw maximum lorsqu’il est actif, aucun
draw à vide, et une densité adaptée au profil de qualité. L’activation d’un
outil préchauffe le rendu et toutes les passes optionnelles avant le premier geste. Vérifications :

```bash
npm run interaction-particles:behavior
npm run interaction-vfx:run -- --quality safe --repetition 1
npm run interaction-vfx:aggregate -- --quality safe
```

La campagne V3 macOS/Metal 5× archivée sous l’empreinte source `bc7bd713f14fd140`
reste historique : 250 gestes sur 250, premier geste médian 46 ms, 59,95 FPS
p50, 18,50 ms de frame p95 échantillonné (~2 Hz) et +0,38 % de variation
pendant la rafale. La [review du 2026-09-05](docs/CODE_REVIEW_2026_09_05.md)
a rouvert cette certification (build non attesté, frames sous-échantillonnées,
agrégateur trop permissif). RV1–RV5 ont corrigé ces contrats ; RV6 a rejoué V3 Safe 5× en exact-raf et a
produit un **NO-GO** (repos après rafale, répétition 4) sur
`05c194bfb7737eca…`. Après le cap de rattrapage, V3 Safe 5× **passe** sur
`a98b50ef46c4e184…` (idle-after p95 17,5 ms). Les nombres HUD historiques
ne remplacent pas ce verdict.

La [provenance des builds](docs/BUILD_PROVENANCE.md) est implémentée et
vérifiée par un smoke Electron. Les rapports v3 exigent un manifeste, les
mêmes options de compilation, un handshake renderer et des intervalles rAF
exacts. Les anciennes mesures v1/v2 ne deviennent pas attestées
rétroactivement. Avant une nouvelle campagne :

```bash
npm run desktop:build
npm run build-provenance:check
```

Désactiver les nouveaux gestes locaux dans le build :

```bash
VITE_INTERACTIVE_MATERIALS=0 npm run desktop:build
```

Le carburant déjà déposé ou restauré continue sa réaction VFX ; ce flag ne
restaure pas les shaders pré-carburant. Un reset vide les champs.
Voir la [roadmap IA / effort de publication](docs/ROADMAP_RELEASE_IA_2026_09_13.md).

Le développement réutilise le serveur Vite géré par Portly sur le port 5199 :

```bash
portly status --json
npm run desktop:dev
```

Voir [`docs/ELECTRON_MACOS.md`](docs/ELECTRON_MACOS.md) pour le modèle de
sécurité, la signature/notarisation et les limites de validation.

En Volume3D, les menus compacts **Qualité** et **Réalisme** sont indépendants.
**Économe** est le profil de survie (petite grille, sans IBL ni film TSL au
sol ; les taches d’eau et de carburant restent une albedo CPU, et Allumer
embrase visuellement la nappe connectée). **Fluide**
reste le défaut des sessions interactives. Le dernier profil choisi est
mémorisé dans ce navigateur ; une campagne ou `?quality=` reste prioritaire.
Un adaptateur WebGPU de repli, un GPU logiciel ou une RAM très faible peut
basculer automatiquement vers Économe. La palette ⌘K propose aussi Économe.
Le niveau Visuel est actuellement le seul moteur actif ; demander Matériau ou
Réactif conserve l’intention dans la scène mais affiche un fallback explicite.
L’overlay **Scène** garde l’ajout de flamme direct et rassemble primitives,
fixture et imports dans le menu compact **+ Objet**.
L’onglet **Sélection** sépare maintenant **Matière** de **Source VFX** : preset,
charge initiale et humidité sont sauvegardés dans le document logique v3,
tandis que les coefficients avancés restent repliés en mode Labo. Les scènes
v1/v2 sans champ matière migrent vers une matière non combustible, sans
activation physique implicite. RV4 ignore les clés matière futures présentes
dans une ancienne scène et RV5 protège le preset Non combustible des
overrides contradictoires. Le conteneur `.flame-scene` reste
en version 2.
La palette du viewport permet de viser un objet, le sol du domaine ou
l’intérieur du volume avec Allumer, Eau, Carburant ou Lance. Les gestes
s’appliquent pendant le maintien. Le carburant déposé reste un film visuel
lisible au sol jusqu’à inflammation, y compris la nappe 2D connectée en Fluide
comme en Économe ; un changement de Qualité reprend ce film en session. L’eau laisse une flaque visuelle sans
extinction physique ; le lance-flammes tient un cône enflammé jusqu’à
l’impact tant que le clic reste enfoncé. Ce n’est pas une chimie C1 (pas
d’oxygène ni de pyrolyse). Les particules restent bornées et décoratives.
Voir [`docs/ADR_INTERACTIVE_REALISM_LEVELS.md`](docs/ADR_INTERACTIVE_REALISM_LEVELS.md)
et la [`roadmap d’interactions`](docs/ROADMAP_INTERACTIVE_MATERIALS.md).

> Les dépendances npm exactes sont installées et verrouillées. `validate:project`, le typecheck TypeScript 7 et le build Vite 8 passent sur macOS Apple Silicon. Un smoke Chrome/Metal couvre Volume3D, DialKit et Planar2D ; la compilation Slang réelle et la gate Windows 11 / NVIDIA restent à exécuter.

# Jalon 0.6.6-alpha.3

## Campagne scriptée de mouvement rigide

Le jalon ajoute une trajectoire déterministe et une campagne de validation répétée :

```text
smooth-out-and-back-rigid-trajectory-v1
scripted-relative-wall-trajectory-campaign-v1
```

Les cinq préréglages `translation-slow`, `translation-fast`, `rotation-slow`, `rotation-fast` et `combined` avancent selon le **temps simulé**. À plusieurs phases, le moteur déclenche les readbacks ponctuels du diagnostic de paroi mobile, compare la vitesse attendue à la vitesse mesurée, archive pénétration relative, flux entrant, fumée dans le solide, divergence et performances, puis restaure la scène et les champs `RGBA16F` lorsqu'ils ont pu être préservés.

```bash
npm run rigid-motion-trajectory:behavior
npm run rigid-motion-campaign:check
npm run rigid-motion-campaign:behavior
```

L'interface propose **Campagne de mouvement rigide**, **Lancer la trajectoire** et **Exporter JSON + PNG**. Le rapport autonome utilise `schemaVersion: 1`, le rapport runtime `schemaVersion: 25` et l'API navigateur `apiVersion: 10`. Les seuils actifs sont `calibrated-relative-wall-thresholds-macos-metal-v1` (baseline macOS Metal Balanced) ; `provisional-relative-wall-thresholds-v1` est legacy.

Voir [`docs/RIGID_MOTION_VALIDATION_CAMPAIGN.md`](docs/RIGID_MOTION_VALIDATION_CAMPAIGN.md).


## Diagnostic relatif à la paroi mobile

Le mode rigide sélectionné possède désormais une mesure propre aux frontières mobiles :

```text
warped-reference-sdf-relative-moving-wall-flux-v1
```

L'action **Mesurer flux relatif** effectue un readback ponctuel de la vitesse, de la fumée/température/âge et de la divergence, puis compare :

```text
flux absolu      u · n
flux relatif    (u - u_wall) · n
u_wall(x)        v + omega × (x - c)
```

Le rapport distingue pénétration absolue et pénétration relative, mesure le flux entrant, la vitesse relative dans le solide warpé, la fumée interne et la divergence à l'interface. Le calcul est exécuté dans un Worker et n'ajoute aucun readback par frame.

```bash
npm run rigid-motion-diagnostic:check
npm run rigid-motion-diagnostic:behavior
```

Formats associés : rapport autonome `schemaVersion: 1`, rapport runtime `schemaVersion: 25`, API navigateur `apiVersion: 10`.

Voir [`docs/RIGID_MOVING_WALL_DIAGNOSTICS.md`](docs/RIGID_MOVING_WALL_DIAGNOSTICS.md).


## Solide rigide mobile sélectionné

Volume3D peut maintenant conserver un champ collision voxelisé à une pose de référence, puis déplacer **un seul émetteur sélectionné** sans revoxelisation continue :

```text
reference-field-rigid-warp-moving-wall-v1
warped-sdf-face-fraction-v1
```

Le point monde courant est ramené dans le champ de référence par :

```text
x_reference = M_reference × inverse(M_current) × x_current
```

La condition de frontière utilise la vitesse cinématique de paroi :

```text
u_wall(x) = v + omega × (x - c)
```

La divergence mélange le flux fluide et le flux de paroi selon l'ouverture locale. La projection retire ensuite la composante de vitesse **relative** entrant dans le solide. Le contrôle de glissement reste interprété relativement à la paroi mobile.

Le mode est expérimental et opt-in. Il exige :

```text
source collision = Émetteur sélectionné seulement
mouvement = Rigide sélectionné · warp expérimental
translation / rotation
échelle uniforme constante
```

Le champ directionnel `packedApertures RGBA8` n'est pas tourné. Les ouvertures mobiles sont reconstruites depuis la fraction solide de la SDF warpée, ce qui reste une approximation et non une cut-cell géométrique mobile.

Les diagnostics historiques fondés sur la pose collision statique sont bloqués pendant le mode mobile. Les campagnes de baseline et de calibration repassent explicitement en mode `static`, puis restaurent la scène, afin de ne pas comparer une SDF warpée à un champ CPU non transformé.

Voir [`docs/RIGID_MOVING_SOLIDS.md`](docs/RIGID_MOVING_SOLIDS.md).

Commandes dédiées :

```bash
npm run rigid-motion:check
npm run rigid-motion:behavior
```

## Diagnostic de convergence de pression

Volume3D peut maintenant balayer plusieurs nombres d’itérations Jacobi à partir du **même état pré-projection** :

```text
velocityB du dernier sous-pas
→ RHS calculé une seule fois
→ pressureA sauvegardée GPU → GPU
→ 2 / 4 / 6 / 8 / 12 / 16 itérations
→ un readback de pression par point
→ résidus CPU à coefficients variables
→ restauration finale de pressureA
```

La méthode est identifiée par :

```text
same-rhs-same-warm-start-jacobi-iteration-sweep-v1
```

Elle garantit pour chaque point :

- le même RHS ;
- la même divergence ;
- le même warm start de pression ;
- la même géométrie cut-cell ou SDF ;
- le même mode de stabilisation des petites cellules.

Le rapport mesure :

- résidu `L1`, `L2` et `L∞` sur toutes les cellules fluides ;
- résidu restreint aux petites cellules ;
- variation de pression après retrait de la jauge additive ;
- réduction relative depuis le premier point ;
- hausses non monotones du résidu ;
- premier retour décroissant ;
- coût CPU et volume de readback.

La recommandation :

```text
lowest-iteration-within-residual-floor-tolerance-v1
```

choisit le premier point restant dans 15 % du meilleur résidu `L2` et 25 % du meilleur `L∞` mesurés. Elle est heuristique et propre à l’état simulé capturé.

Voir [`docs/PRESSURE_CONVERGENCE_DIAGNOSTICS.md`](docs/PRESSURE_CONVERGENCE_DIAGNOSTICS.md).

Commandes dédiées :

```bash
npm run pressure-convergence:check
npm run pressure-convergence:behavior
```

## Diagnostic runtime du RHS GPU

Le diagnostic précédent reste disponible et rejoue les deux opérateurs de stabilisation sur la même vitesse pré-projection :

```text
clamp
contre
redistribute-rhs
```

Sa méthode reste :

```text
dual-mode-rgba16f-runtime-rhs-conservation-pressure-residual-v1
threejs-linear-rgba8-clamp-to-edge-cpu-mirror-v1
```

Il effectue cinq readbacks ponctuels, compare la conservation globale du RHS, le miroir CPU à un anneau et les résidus de pression. Aucun readback n’est ajouté à la boucle par frame.

Voir [`docs/SMALL_CELL_GPU_RHS_RUNTIME_DIAGNOSTICS.md`](docs/SMALL_CELL_GPU_RHS_RUNTIME_DIAGNOSTICS.md).

## Redistribution GPU expérimentale du RHS

Le solveur conserve deux stratégies :

```text
clamp
└── mode historique, robuste et sélectionné par défaut

redistribute-rhs
└── open-face-weighted-pressure-rhs-gather-v1
   └── mode expérimental et opt-in
```

Le chemin TSL utilise `volume/divergence-raw` puis `volume/divergence-finalize`. Le **clamp reste le mode par défaut**. La redistribution ajoute un dispatch compute et ne redistribue ni fumée, ni température, ni vitesse, ni quantité de mouvement.

Voir [`docs/SMALL_CELL_GPU_RHS_REDISTRIBUTION.md`](docs/SMALL_CELL_GPU_RHS_REDISTRIBUTION.md).

## Oracle conservatif pour les petites cellules

La référence CPU de **Weighted State Redistribution** reste :

```text
open-face-priority-overlapping-neighborhood-v1
equal-ownership-weighted-state-redistribution-v1
```

Elle contrôle conservation pondérée, état constant, bornes, recouvrements et cellules non résolues. **Le solveur GPU expérimental reste distinct de cet oracle** : le premier utilise un gather à un anneau sur le RHS de pression, le second construit des voisinages recouvrants et des ownership weights sur CPU.

Voir [`docs/SMALL_CELL_STATE_REDISTRIBUTION_REFERENCE.md`](docs/SMALL_CELL_STATE_REDISTRIBUTION_REFERENCE.md).

## Apports géométriques hérités

Le mode expérimental `geometric-cutcell` produit un champ `packedApertures RGBA8` cohérent :

```text
R  ouverture partagée +X
G  ouverture partagée +Y
B  ouverture partagée +Z
A  fraction fluide géométrique de la cellule
```

Les méthodes actives restent :

```text
shared-face-boolean-union-divergence-volume-v2
plane-contour-even-odd-boolean-union-shared-face-v2
vertical-decomposition-even-odd-or-union-v1
rgba8-shared-face-cell-volume-operator-consistency-v1
```

Les surfaces ouvertes, non-manifold, non orientables ou volumétriquement incohérentes déclenchent un **fallback automatique vers `sdf`**.

Voir :

- [`docs/POLYGON_BOOLEAN_COPLANAR_UNION.md`](docs/POLYGON_BOOLEAN_COPLANAR_UNION.md) ;
- [`docs/PACKED_CUTCELL_CONSISTENCY.md`](docs/PACKED_CUTCELL_CONSISTENCY.md) ;
- [`docs/GEOMETRIC_CELL_VOLUME_FRACTIONS.md`](docs/GEOMETRIC_CELL_VOLUME_FRACTIONS.md) ;
- [`docs/GEOMETRIC_FACE_FRACTIONS_REFERENCE.md`](docs/GEOMETRIC_FACE_FRACTIONS_REFERENCE.md).

## Schémas et gate active

```text
rapport runtime général                schemaVersion: 25
rapport géométrique autonome           schemaVersion: 2
rapport diagnostic RHS GPU             schemaVersion: 1
rapport convergence de pression        schemaVersion: 1
API navigateur                         apiVersion: 10
```

La gate active est :

```text
0.6.6-browser-scripted-rigid-motion-campaign-validation
```

Elle doit exécuter le sweep de convergence et le diagnostic clamp/redistribution sur Windows 11, Chrome/Edge et NVIDIA, puis comparer résidus, conservation globale, pénétration, fumée dans le solide et coût compute GPU.

# Historique — jalon 0.6.3-alpha.2

## Champ d’apertures explicitement partagé

Le solveur Volume3D utilise maintenant un troisième champ collision `RGBA8` consacré aux faces :

```text
R  ouverture de la face +X
G  ouverture de la face +Y
B  ouverture de la face +Z
A  fraction fluide grossière de la cellule
```

Une face interne est représentée une seule fois après quantification, puis relue par les deux cellules adjacentes. La divergence, le Jacobi à coefficients variables et la projection utilisent donc un même coefficient de face, y compris lorsque la grille collision et la grille de simulation ne sont pas commensurables.

Trois constructeurs sont disponibles :

| Mode | Méthode | Statut |
|---|---|---|
| `sdf` | reconstruction continue depuis la distance signée | mode par défaut |
| `geometric-supersampled` | voxelisation d’occupation 2× puis agrégation | expérimental |
| `geometric-contour` | intersections triangle/plan, contours fermés et règle pair/impair | expérimental |

Le mode demandé et le mode réellement actif sont distincts dans les métriques :

```text
requestedMode
activeMode
fallbackApplied
fallbackReason
```

Si le constructeur par contours rencontre des chaînes ouvertes, des nœuds non-manifold, des scanlines impaires ou des triangles non finis, le moteur **repasse automatiquement aux apertures SDF**. Un champ géométrique non fiable ne peut donc pas être injecté silencieusement dans la projection.

Voir :

- [`docs/SHARED_FACE_APERTURE_FIELDS.md`](docs/SHARED_FACE_APERTURE_FIELDS.md) ;
- [`docs/GEOMETRIC_APERTURE_SOLVER_MODE.md`](docs/GEOMETRIC_APERTURE_SOLVER_MODE.md) ;
- [`docs/GEOMETRIC_CONTOUR_SOLVER_APERTURES.md`](docs/GEOMETRIC_CONTOUR_SOLVER_APERTURES.md).

## Référence géométrique indépendante

L’action **Comparer actif / référence géométrique** construit, dans un Worker dédié, un second champ de référence :

```text
triangle soup collision courant
→ intersections avec les plans cartésiens
→ assemblage de contours 2D
→ classification des boucles imbriquées
→ règle pair/impair
→ fractions ouvertes partagées X/Y/Z
```

Le rapport compare ensuite cette référence à deux candidats :

1. les apertures SDF reconstruites depuis le champ de distance ;
2. **le champ RGBA8 effectivement consommé par le solveur**, après quantification et décodage.

Les métriques incluent :

- MAE, RMSE, erreur maximale et biais signé ;
- ratios dans ±1 % et ±5 % ;
- faces partielles dans la référence et le candidat ;
- désaccords ouvert/fermé ;
- boucles fermées, chaînes ouvertes et nœuds non-manifold ;
- mode demandé, mode actif et éventuel fallback.

Le rapport autonome utilise `schemaVersion: 2`. Le rapport runtime général utilise `schemaVersion: 25`.

Cette opération est déclenchée par l’utilisateur. Elle ne s’exécute jamais par frame et n’ajoute aucun readback GPU récurrent. Le triangle soup est copié avant transfert au Worker ; les textures GPU ne sont pas lues pour construire la référence.

La référence reste limitée :

- elle est surtout interprétable sur des meshes fermés, non auto-intersectants et suffisamment résolus ;
- les recouvrements coplanaires sont désormais traités par union booléenne 2D ; l’union 3D générale des meshes reste absente ;
- elle ne fournit ni fraction volumique exacte, ni fusion de petites cellules, ni conservation locale cut-cell.

Voir [`docs/GEOMETRIC_FACE_FRACTIONS_REFERENCE.md`](docs/GEOMETRIC_FACE_FRACTIONS_REFERENCE.md).

## API de test navigateur

L’API étroite passe à `apiVersion: 10` :

```js
await window.__FLAME_LAB_TEST_API__.waitUntilReady();

const report = await window.__FLAME_LAB_TEST_API__
  .runGeometricApertureReference();

console.log(report.activeSolver);
console.log(report.activeSolverComparison.meanAbsoluteError);
```

Résultats également disponibles via :

```text
window.__FLAME_LAB_GEOMETRIC_APERTURE_RESULT__
flame-lab:geometric-aperture-reference-complete
```

La même API conserve les campagnes de baseline et le sweep de stabilisation des petites cellules.

### Bake déterministe et variations

Deux outils de production reproductibles sont également exposés par l’API navigateur :

```js
const bake = await window.__FLAME_LAB_TEST_API__.downloadDeterministicFlipbook({
  frameCount: 16,
  fps: 24,
  startTime: 0,
  columns: 4,
  seed: 42,
});

const variations = window.__FLAME_LAB_TEST_API__.createParameterVariations({
  seed: 42,
  count: 8,
  simulationTime: 1.25,
  camera: {
    position: [2, 3, 4],
    quaternion: [0, 0, 0, 1],
    fov: 45,
  },
  parameters: [
    { key: 'temperature', minimum: 7, maximum: 12 },
    { key: 'windStrength', minimum: 1, maximum: 8 },
  ],
});
```

Le bake avance uniquement par pas fixes de simulation, fixe la graine de rendu et la caméra courante, puis télécharge un atlas PNG et un sidecar JSON contenant les temps demandés et réellement simulés, la géométrie de l’atlas et l’empreinte des contrôles. La scène et les champs `RGBA16F` sont sauvegardés puis restaurés autour de l’opération. Le readback reste explicitement déclenché par l’utilisateur.

L’alpha `black-plate-max-channel-unpremultiply-v1` est un détourage export sur fond noir, pas une transmittance physique. Le laboratoire de variations génère un plan stratifié déterministe à seed, caméra et temps fixes ; il ne modifie pas la scène et ne lance pas de simulations en arrière-plan.

```bash
npm run deterministic-bake:behavior
```

## Collisions et projection actuelles

Le pipeline collision reste :

```text
extraction world-space coopérative et annulable
→ cache SHA-256/LRU ou Worker CPU
→ overlap triangle/voxel par SAT
→ fermeture morphologique optionnelle
→ remplissage intérieur optionnel
→ filtrage de composantes
→ distance euclidienne anisotrope
→ normales et fraction solide sous-voxel
→ champ d’apertures partagées
→ upload de trois textures RGBA8
```

La projection utilise :

- des flux pondérés par ouverture de face ;
- un Jacobi à coefficients variables ;
- un gradient centré ou unilatéral selon les faces ouvertes ;
- une fraction fluide minimale configurable ;
- un retrait de la composante de vitesse entrant dans le solide ;
- un push-out SDF des backtraces.

Ce modèle reste une approximation cartésienne. Il ne constitue pas encore une formulation cut-cell géométrique conservative.

## Fonctions déjà présentes dans Volume3D

- domaine physique configurable et métrique anisotrope ;
- profils Safe, Balanced, Reference et High ;
- jusqu’à huit émetteurs indépendants ;
- import local GLB/GLTF et résolution des ressources sélectionnées ;
- sélection de primitives combustibles ;
- échantillonnage surfacique pondéré par aire ;
- accumulation atomique point fixe ;
- lifecycle `off / igniting / burning / extinguishing` ;
- timeline à pas fixe ;
- sauvegarde locale et bundle `.flame-scene` v2 avec SHA-256 par chunk ;
- undo/redo logique et purge contrôlée des assets ;
- migration `reset`, `stretch` ou `conservative` des champs ;
- diagnostics XY/XZ/YZ ;
- validation collision déclenchée à la demande ;
- baseline navigateur automatisable ;
- timestamp queries compute/render lorsqu’elles sont disponibles ;
- obstacle rigide sélectionné avec warp du champ de référence et vitesse de paroi mobile.

## Commandes de validation

```bash
npm run validate:static
npm run rigid-motion:check
npm run rigid-motion:behavior
npm run geometric-faces:check
npm run geometric-faces:behavior
npm run geometric-faces:benchmark
npm run contour-aperture:behavior
npm run polygon-boolean:behavior
npm run cutcell-packed:behavior
npm run polygon-boolean-cutcell:check
npm run cutcell:behavior
npm run shared-aperture:behavior
npm run aperture-calibration:behavior
npm run aperture-oracle:behavior
npm run solid:behavior
npm run collision-validation:behavior
npm run browser-baseline:behavior
npm run integrity:check
```

`geometric-faces:benchmark` et `solid:benchmark` sont des benchmarks CPU Node sur des fixtures synthétiques. Ils ne mesurent ni le Worker dans Chrome, ni l’upload Three.js, ni le coût GPU.

## Garanties et limites

### Vérifié dans ce paquet

- contrats des 20 shaders WGSL Planar2D ;
- architecture MAC/BFECC/multigrille/CFL/SDF ;
- trois textures collision synchronisées ;
- quatre modes d’apertures ;
- union booléenne coplanaire exacte en 2D par face ;
- packing `RGBA8` contrôlé par le packer runtime et un oracle CPU borné ;
- fallback contour → SDF ;
- décodage du champ actif et comparaison à la référence ;
- absence de readback volumique par frame ;
- scripts de scène, bundle, checksum, migration, historique et cache ;
- transpilation syntaxique des sources TypeScript/TSX ;
- tests purs et typechecks ciblés.

### À vérifier sur la machine cible

- `npm install`, `package-lock.json` et `npm ci` ;
- typecheck avec les véritables paquets ;
- build Vite ;
- compilation TSL réelle ;
- Worker et upload des trois textures sur WebGPU ;
- exactitude des métriques sur Chrome/Edge ;
- coût compute GPU des quatre modes ;
- stabilité de dix minutes ;
- Windows 11 + NVIDIA ;
- compilation Slang réelle de Planar2D.

## Portée physique

Le moteur reste un simulateur VFX incompressible. L’arrêt d’un émetteur signifie :

```text
arrêt de l’injection
→ refroidissement
→ persistance puis dissipation de la fumée
```

Le carburant et l’eau des interactions restent des effets VFX réduits. Il
n’existe pas encore de réaction avec oxygène, produits, enthalpie, pyrolyse,
eau/vapeur physique ou extinction thermochimique.

## Gate historique de 0.6.3

Cette gate a ensuite été remplacée par les validations RHS, puis par la gate active `0.6.6-browser-scripted-rigid-motion-campaign-validation`. Le protocole historique était :

```text
build reproductible
→ Windows 11 + Chrome/Edge + NVIDIA
→ SDF / occupation 2× / contours
→ cube fermé / plan ouvert / théière / GLB
→ comparaison à la référence géométrique
→ pénétration / divergence / fumée interne
→ timings CPU/GPU
→ 50 reconstructions
→ soak 10 minutes
```

Les fractions cut-cell mobiles exactes, plusieurs parois mobiles et la fusion conservative des petites cellules restent des jalons séparés.

## Gate active

Prochaine gate : `0.6.6-browser-scripted-rigid-motion-campaign-validation`.

Elle doit valider le warp rigide, la vitesse de paroi, le free-slip/no-slip relatif, les clamps cinématiques et l’absence de revoxelisation par frame sur Windows 11 avec Chrome/Edge et NVIDIA, puis archiver les rapports JSON, captures PNG, mesures CPU/GPU et un soak de dix minutes.

## Gate active

```text
0.6.6-browser-scripted-rigid-motion-campaign-validation
```

Cette gate doit exécuter les cinq préréglages sur Windows 11, Chrome/Edge et NVIDIA, archiver les rapports JSON et PNG, vérifier la restauration et effectuer un soak de dix minutes.

### Intégrité reproductible

Le manifeste racine vérifie les **sources**, y compris après un clone sans les
sorties locales. Les paquets ont un manifeste séparé dans un staging exact :
voir [la politique CI](docs/CI_POLICY.md) et [le protocole d’intégrité](docs/REPRODUCIBILITY.md#9-deux-périmètres-dintégrité).
Le [plan de relais Grok du 8 septembre](docs/HANDOFF_GROK_2026_09_08.md) décrit
les prochaines tranches UX et les précautions de capture A/B.
