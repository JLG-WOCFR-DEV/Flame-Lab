# Runtime Volume3D

Option R2 `world-emission-linear-half-hdr-fallback-v1` : défaut off, un champ dérivé RGBA16F et un dispatch avant chaque rendu actif, fallback original HDR/optique, aucun readback par frame. Voir [contrat et qualification](./OPTION_LISSAGE_EMISSION_R2_2026_10_12.md). Les preuves antérieures restent attachées à leurs builds.

## Optique de durée de vie — expérience du 10 octobre 2026

`lifetime-emission-absorption-v1` est une option transitoire séparée de la
simulation F1–F5, désactivée par défaut. Elle échantillonne la durée de vie
R32F avec huit lectures explicites en linéaire, une fois par pas du rayon, indépendamment
de l’occupation de fumée. La température garde son rôle de palette artistique.
Le même coefficient de flamme règle émission et absorption ; le segment
homogène utilise son intégrale analytique et une série pour les faibles tau.
La fumée et le film de carburant conservent leurs termes séparés.

`setFlameRenderOptions({ enabled, opacity, brightness })` et
`getFlameRenderState()` sont accessibles via l’API expérimentale existante.
`reconstruction: 'quadratic'` évalue un B-spline quadratique à 27 lectures,
sans texture de filtrage et sans modifier les champs de simulation. Le
linéaire reste la référence. La preuve locale valide l’oracle GPU ; le premier
protocole de coût est rejeté car il pouvait réutiliser des passes cachées.
Le rejeu par marqueurs de queue indépendants est **NO-GO** sur Safe : ratios
Torche/jet/plein 1,972 / 1,517 / 1,472. Il inclut les espaces entre soumissions
et exclut les timestamps internes négatifs ; ce n’est pas un FPS de l’app.
Une mesure par tick de renderer est préparée ; aucune qualité par défaut changée.
Le mode classique, reset et les champs restaurés sans durée de vie conservent
le rendu actuel. Le premier sous-pas flamme valide rend le champ disponible ;
ce statut est CPU, sans readback. Changer enabled dans la simulation efface
explicitement la durée de vie pour éviter un état ancien au rallumage.
L’option n’est pas sérialisée ; scènes v6 et bundles v2 restent inchangés.

La [campagne et ses limites](./EXECUTION_ROADMAP_IA_2026_10_10.md) couvrent
shader, champs figés, absorption sans fumée et restauration. Les recettes,
autres profils, cadrages, export et performance globale restent à qualifier.

## Ressources communes

Le profil sélectionné définit une grille fluide `(Nx, Ny, Nz)`. Douze textures `Storage3DTexture` sont allouées : six vecteurs `RGBA16F` et six scalaires `r32float` (pression A/B, divergence et flamme A/B/source). `r16float` n’est pas storage-capable en WebGPU de base ; `r32float` l’est partout. Rollback des scalaires historiques : constante `VOLUME_SCALAR_STORAGE_FORMAT = 'rgba16float'`.

```text
volume/velocity-a
volume/velocity-b
volume/dye-a
volume/dye-b
volume/divergence
volume/pressure-a
volume/pressure-b
volume/curl-noise
volume/dye-maccormack
volume/flame-a
volume/flame-b
volume/flame-source
```

Le champ flamme est transitoire, alloué mais désactivé par défaut. Ses gains
initiaux sont nuls ; il n'est ni sérialisé ni restauré depuis velocity/dye.
Reset, restore et clear l'effacent. Voir le
[cycle F2–F6](./EXECUTION_CHAMP_FLAMME_F2_F6_2026_10_05.md) pour l'ordre des
passes opt-in et le rollback. F6a reste désactivé après le
[rejeu de coût](./DIAGNOSTIC_COUT_CHAMP_FLAMME_F6.md).

`volume/dye-maccormack` est un scratch alloué une fois à la construction ; il n’est écrit que lorsque le schéma d’advection MacCormack est actif.

`volume/divergence`, `volume/pressure-a` et `volume/pressure-b` sont en `r32float` (filtre nearest : `float32-filterable` n’est pas une feature device requise ; les échantillons du solveur sont aux centres de texels). Les readbacks user-triggered de ces trois champs sont promus en layout `RGBA16F` (canal rouge quantifié) pour conserver le contrat des diagnostics CPU. Les snapshots/bundles de champs n’incluent toujours que `velocity` et `dye` en `RGBA16F`.

`dye.r` contient la densité de fumée, `dye.g` la température et `dye.b` l’âge.

Le moteur alloue également :

- un buffer partagé de positions surfaciques `vec4` ;
- un buffer partagé de normales surfaciques `vec4` ;
- un accumulateur partagé de deux atomiques `uint32` par voxel ;
- trois `Data3DTexture` `RGBA8` : occupation/SDF/fraction, normales/validité et apertures/fraction fluide ;
- les render targets internes de Three.js.

Ajouter un émetteur ne duplique pas les volumes. Le champ collision utilise une grille plus basse, propre au profil.

## Familles de passes compute

Passes communes :

```text
volume/clear-primary
volume/clear-pressure
volume/clear-emission-accumulator
volume/compute-curl-noise
volume/advect-velocity
volume/divergence-raw
volume/divergence-finalize
volume/jacobi-ab
volume/jacobi-ba
volume/project
volume/advect-dye
volume/maccormack-correct-dye
volume/maccormack-commit-dye
volume/vorticity-confine
volume/vorticity-commit
volume/resolve-surface-emission
```

Les deux passes `volume/maccormack-*` sont créées à la construction mais dispatchées uniquement quand `advectionScheme = maccormack` (+2 dispatches par sous-pas).

Les deux passes `volume/vorticity-*` sont créées à la construction mais dispatchées uniquement quand `vorticityConfinement > 1e-4` (+2 dispatches par sous-pas). Le défaut `0` ne dispatch rien.

Passes dynamiques :

```text
volume/emit-surface/<emitter-id>
```

La voxelisation n’est pas une passe TSL par frame. L’extraction du triangle soup est coopérative et annulable sur le thread principal ; la voxelisation volumique est exécutée sur CPU dans un Worker, sauf fallback. Un cache LRU de session peut restaurer directement les trois payloads `RGBA8` avant la création d’un Worker.

Le pas est fixe à `1 / 120 s`. L’accumulateur temporel est plafonné à **quatre** sous-pas
(~33 ms de simulation max par frame) ; le surplus est compté dans `droppedSimulationSeconds`.

## Préchauffage et budget GPU

Avant de publier l'état `ready`, Volume3D précompile la scène Three.js, soumet
une image du pipeline volumétrique et du post-traitement, puis attend uniquement
la fin de cette soumission GPU. Ce préchauffage ponctuel ne lit aucun champ GPU
et évite de reporter la compilation des pipelines sur la première interaction.

La politique qualité `auto` utilise ensuite le p95 compute/rendu d'une fenêtre
d'au moins trois mesures timestamp. Les mesures de démarrage incomplètes sont
traitées comme `warming`; le mode `fixed` reste le verrou utilisateur exact.
L'application de l'échelle de rendu conserve son hystérésis bornée afin de ne
pas provoquer de tempêtes de réallocation.

## Boucle d’un sous-pas

```text
événements timeline
→ progression des enveloppes
→ uniforms par émetteur
→ advection vitesse + flottabilité + vents locaux + rejet des solides
→ confinement de vorticité optionnel (ε·h·(N×ω) puis commit dans velocity B)
→ RHS brut pondéré par les apertures
→ clamp ou redistribution à un anneau des petites cellules
→ divergence finale normalisée
→ itérations Jacobi anisotropes à coefficients variables
→ projection et suppression des composantes normales
→ advection dye A vers dye B avec backtrace solide
→ correction MacCormack optionnelle du dye (scratch dédié puis commit dans dye B)
→ une passe par émetteur actif vers les atomiques
→ résolution commune et nettoyage des cellules solides
```

Le réglage de slip interpole entre une annulation principalement normale et une vitesse nulle plus proche du no-slip. Ce modèle reste discret, sans fractions de face.

### Advection MacCormack du dye (expérimentale)

Quand `advectionScheme = maccormack`, le résultat semi-lagrangien A→B est ré-advecté le long de la vitesse inversée, puis corrigé au second ordre : `corrigé = forward + 0.5 × (source_décayée − backward)`. La correction est bornée par le min/max de la source décayée sur les huit texels entourant la position rétro-tracée (limiteur de type Selle et al. — sans lui la correction oscille), puis re-masquée par le champ solide. Seules la densité (`r`) et la température (`g`) sont corrigées ; l’âge (`b`) garde la valeur forward. Identifiant versionné du miroir CPU : `maccormack-dye-neighborhood-clamped-v1` (`src/volume/maccormackAdvection.ts`, testé par `npm run maccormack:behavior`).

Coût : +2 dispatches par sous-pas et une neuvième texture `RGBA16F` persistante. Le schéma reste expérimental ; le rollback est le défaut `semi-lagrangian`, qui ne dispatch aucune passe supplémentaire et laisse le scratch inerte. La vélocité reste advectée en semi-lagrangien dans cette tranche.

### Confinement de vorticité (expérimental)

Quand `vorticityConfinement > 1e-4`, une passe fusionnée calcule ω = ∇×u (différences centrées sur `velocityB`), N = ∇|ω| normalisé, puis applique `force = ε · h · (N × ω)` à la vélocité **avant** la divergence. WebGPU interdit de sampler et d’écrire la même texture : le champ confiné est écrit dans `velocityA` (inactif à ce stade) puis recopié dans `velocityB` (`volume/vorticity-commit`). Aucune dixième texture persistante. Identifiant versionné du miroir CPU : `vorticity-confinement-fedkiw-v1` (`src/volume/vorticityConfinement.ts`, testé par `npm run vorticity:behavior`).

`turbulence` reste le bruit curl statique (grand mouvement lent). `vorticityConfinement` n’ajoute que du détail vif sur la vorticité déjà présente. Les deux coexistent. Le rollback est le défaut `0`, qui ne dispatch aucune passe supplémentaire.

## Construction du champ solide

```text
source all / combustible / selected-emitter
→ extraction world-space par lots avec AbortSignal
→ SHA-256 de la requête complète
→ hit cache LRU ou Worker CPU
→ transformation vers grille collision
→ triangle/AABB SAT conservatif
→ shell optionnel
→ fermeture morphologique 26-voisins optionnelle
→ flood-fill extérieur et remplissage fermé optionnel
→ filtre de petites composantes 6-connexes
→ analyse surface 26-connexe et intérieur 6-connexe
→ frontière 6-voisins
→ transformée de distance euclidienne anisotrope
→ gradient et normales sortantes
→ fraction solide sous-voxel heuristique
→ construction des apertures SDF ou géométriques
→ fraction fluide de cellule
→ packing de trois RGBA8
→ triple upload Data3DTexture
```

Canaux :

```text
solid-field
R occupation binaire
G surface/frontière
B distance signée euclidienne bornée
A fraction solide heuristique

solid-geometry
RGB normale sortante encodée
A   validité

packed-apertures
R ouverture partagée +X
G ouverture partagée +Y
B ouverture partagée +Z
A fraction fluide de cellule
```

Le push-out des backtraces utilise la profondeur SDF, la normale, la taille minimale de cellule et le réglage `collisionPushOut`. La projection supprime la composante de vitesse entrant dans le solide avant d’appliquer les gardes par axes et le réglage de glissement.

Un changement de géométrie, domaine, source collision ou réglage structurel marque les trois champs `dirty` et les désactive immédiatement. En mode statique, un transform ou un drag invalide le champ et déclenche une reconstruction différée. En mode `selected-rigid`, translation et rotation du seul émetteur sélectionné mettent à jour le warp de référence sans rebuild continu ; une modification d’échelle invalide immédiatement la référence. Les métriques conservent les composantes, fragments retirés, voxels isolés, contacts frontière et le risque de fuite heuristique.

## Snapshot et migration

Un snapshot logique est toujours disponible. Le snapshot des champs est optionnel et explicitement déclenché.

```text
snapshotCaptureInProgress = true
→ aucune progression de simulation
→ queue.onSubmittedWorkDone()
→ copyTextureToBuffer velocityA
→ copyTextureToBuffer dye courant
→ buffers MAP_READ alignés à 256 octets
→ snapshot RGBA16F
```

Le snapshot de scène ne lit ni pression, ni divergence, ni curl-noise, ni accumulateurs, ni champ collision. Ces champs sont dérivés ou transitoires. Le diagnostic RHS GPU constitue une opération séparée, déclenchée par l'utilisateur, qui lit ponctuellement RHS, divergence et pression puis restaure `pressureA`.

À la restauration :

```text
même grille
└── queue.writeTexture direct

grille différente + stretch
└── nearest-neighbor sur les quatre half-float bruts
   └── write velocity A/B et dye A/B

grille différente + conservative
└── remap CPU finite-volume/trilineaire
   └── write velocity A/B et dye A/B

reset
└── clear-primary
```

Dans tous les cas, pression et accumulateurs sont vidés. Le champ solide est reconstruit depuis la géométrie et le domaine. Le readback de snapshot n’est jamais exécuté par frame.

## Repacking des émetteurs

Les échantillons de toutes les sources sont concaténés dans les buffers partagés. Chaque source reçoit un offset et une longueur. Un repacking est déclenché par :

- ajout ou retrait d’un émetteur ;
- changement de sélection de primitives ;
- changement du nombre de points demandés ;
- application d’un template global ;
- restauration d’un document ;
- changement de profil après reconstruction du backend.

Lors d’une restauration, les émetteurs sont créés avec `deferFinalize`, puis un unique repacking est effectué après la boucle.

La voxelisation solide inspecte la source configurée : toute la géométrie compatible, les primitives combustibles sélectionnées, ou l’émetteur actif. En mode `combustible`, une modification de sélection invalide le champ. En mode `selected-emitter`, le changement de sélection d’émetteur invalide le champ.

## Reset

`reset({ rewindTimeline: true })` exécute les passes de clear et remet les compteurs à zéro tout en conservant :

```text
GPUAdapter
GPUDevice
WebGPURenderer
Storage3DTexture
StorageBufferAttribute
modèles et transforms
sélections de surfaces
paramètres des émetteurs
RenderPipeline
```

Le champ solide dérivé reste valide si sa signature géométrique n’a pas changé. Avec `rewindTimeline: true`, les sources programmées reviennent à `off` et les sources non programmées à `burning`.

## Import et restauration transactionnelle

Un import n’est ajouté qu’après parsing, normalisation, inspection et pré-échantillonnage réussis. Une restauration de document reconstruit les sources dans une transaction logique. Si un asset manque ou qu’un GLTF échoue, les objets partiellement restaurés sont détruits et une théière par défaut est recréée.

## Domaine monde

Les textures sont indexées en coordonnées voxel normalisées. Les uniforms suivants définissent leur interprétation monde :

```text
uVolumeWorldSize
uVolumeCenter
uVolumeDiagonal
uInverseCellSize
uInverseCellSizeSquared
uPressureDenominator
```

La divergence, Jacobi et la projection utilisent la métrique de cellule. Le redimensionnement monde seul conserve les indices des champs fluides ; il ne s’agit pas d’un resampling conservatif. Le champ collision est invalidé et reconstruit.

## Diagnostics et profilage

Les coupes échantillonnent directement les textures existantes. Les vues supplémentaires sont :

```text
solid
solid-surface
solid-interior
solid-distance
solid-normal
solid-aperture
cell-fluid-fraction
```

`timestamp-query` est demandé uniquement si l’adaptateur l’annonce. Les pools compute/rendu sont résolus à basse fréquence. Il n’existe **aucun readback GPU par frame** dans le code applicatif.

### Diagnostic RHS GPU

L'action utilisateur `runSmallCellGpuRhsDiagnostic()` :

```text
sauvegarde pressureA
→ clamp depuis velocityB pré-projection
→ redistribution depuis le même velocityB
→ cinq readbacks RGBA16F
→ conservation + miroir CPU + résidus
→ restauration pressureA et mode courant
```

La géométrie collision est reconstruite côté CPU par interpolation linéaire `RGBA8` avec clamp-to-edge. La texture temporaire de pression est détruite dans un `finally`. Aucun readback n'est effectué par frame.

## Architecture rendu (T5.1)

`volumeRenderOps.ts` n’est plus sous `@ts-nocheck`. Les méthodes sont des fonctions typées sur `VolumeRenderHost` (`volumeEngineHost.ts`) ; `attachVolumeRenderOps` reste un adaptateur une ligne. Les nœuds TSL partagent l’alias `TslNode` : les génériques r185 float/vec/pass ne forment pas un supertype utilisable.

Les mixins émetteur / collision / diagnostic sont typés sur `VolumeEngineCoreHost` (`this: VolumeEngineCoreHost`). `VolumeFireEngine.ts` reste sous `@ts-nocheck` : déclarer les champs de classe changerait le runtime sous `useDefineForClassFields`. Le fork `FlameVolumetricLightingModel` reste sous `@ts-nocheck` pour rester comparable ligne à ligne au source r185.

## Lifecycle GPU, Worker et React

- compute et rendu réutilisent le même `GPUDevice` ;
- `device.lost` et les erreurs non capturées remontent vers l’UI ;
- `DisposableScope` protège les acquisitions tardives ;
- `sceneOperationId` ignore les opérations obsolètes ;
- `volumeRuntimeGeneration` force un remount lors d’une restauration différée ;
- `viewport.isReady()` empêche une restauration impérative avant la création du moteur ;
- les object URLs d’import sont révoquées ;
- les modèles retirés et passes dynamiques sont libérés ;
- l’extraction géométrique possède un `AbortController` et cède périodiquement la main ;
- les jobs de voxelisation possèdent une génération et les résultats tardifs sont ignorés ;
- le cache collision utilise des copies immuables et un budget LRU borné ;
- le Worker est terminé au dispose ;
- le changement de profil détruit le backend précédent ;
- le démontage libère contrôles, passes, matériaux, géométries, textures et renderer.

## Limites

- vitesse collocée, pas de grille MAC 3D ;
- Jacobi à faible nombre d’itérations ;
- advection semi-lagrangienne ;
- occupation voxelisée et interface sous-voxel heuristique ;
- cut-cells géométriques expérimentales disponibles uniquement pour des meshes fiables, sans conservation locale de production ;
- redistribution RHS à un anneau expérimentale, sans Weighted State Redistribution complète ;
- pas de plusieurs vitesses de paroi mobiles simultanées ; un seul solide rigide sélectionné est expérimental ;
- distance euclidienne exacte pour les sites frontière voxelisés, mais approximative vis-à-vis des triangles ;
- extraction world-space encore sur le thread principal malgré le yielding coopératif ;
- fermeture morphologique susceptible de modifier la topologie ;
- filtre de composantes susceptible de supprimer une petite pièce intentionnelle ;
- risque de fuite heuristique, sans preuve de manifold ;
- cache collision CPU uniquement, session-local et non persistant ;
- voxelisation CPU statique, avec coût potentiellement élevé ;
- aucune chimie ni conservation quantitative du solveur ;
- huit émetteurs maximum ;
- stretch de champs non conservatif ;
- runtime navigateur non validé dans le conteneur de génération.


## Validation runtime associée

La mesure de flux normal, pénétration, fumée dans le solide, divergence et stress de reconstruction est décrite dans [`COLLISION_RUNTIME_VALIDATION.md`](COLLISION_RUNTIME_VALIDATION.md). Le diagnostic clamp/redistribution du RHS est décrit dans [`SMALL_CELL_GPU_RHS_RUNTIME_DIAGNOSTICS.md`](SMALL_CELL_GPU_RHS_RUNTIME_DIAGNOSTICS.md). Ces opérations sont ponctuelles et ne constituent pas une preuve de conservation cut-cell locale.

## Solide rigide sélectionné — 0.6.6-alpha.3

Le runtime possède un mode `selected-rigid` limité à l'émetteur sélectionné. Le champ collision est figé dans un repère de référence puis échantillonné par `reference-field-rigid-warp-moving-wall-v1`. Les apertures sont reconstruites par `warped-sdf-face-fraction-v1` à partir de la SDF warpée. La divergence et la projection utilisent la vitesse de paroi `v + omega × (x-c)`.

Le mode accepte translation, rotation et échelle uniforme constante. Il n'ajoute ni readback ni revoxelisation par frame. Un changement d'échelle, de source ou d'émetteur invalide la référence et force un rebuild.

Voir [`RIGID_MOVING_SOLIDS.md`](RIGID_MOVING_SOLIDS.md).

## Campagne rigide scriptée — `0.6.6-alpha.3`

Le runtime possède un état impératif de trajectoire, appliqué avant la mise à jour cinématique de collision à chaque sous-pas. `runRigidMotionTrajectoryCampaign()` attend des cibles de temps simulé et appelle le diagnostic mobile uniquement aux phases demandées. Le chemin normal ne contient aucun readback de campagne. Méthodes : `smooth-out-and-back-rigid-trajectory-v1` et `scripted-relative-wall-trajectory-campaign-v1`.

## Prototype de profondeur caméra avant

`setFlameRenderOptions({depthMode: "camera-forward"})` active le prototype
transitoire en composition transmittance. Le défaut reste `historical` après
un NO-GO de coût. Il borne le segment à la profondeur opaque depuis la caméra,
y compris dedans, sans nouvelle texture/passe ni readback par frame.
L’état API `active` reste celui de l’optique de durée de vie.
[Preuves, rollback et limites R2c](./PROTOTYPE_PROFONDEUR_R2C_2026_10_10.md).


## Eau visuelle et vapeur prescrite

Le geste Eau créé par l’interface porte `waterResponse: visual-water-steam-v1`.
L’absence de cette extension garde les capsules historiques. La réponse neuve
agit sur les pas simulés : l’enveloppe des sources touchées décroît, puis le
lifecycle existant poursuit leur arrêt. Un identifiant de cible éloignée ne
suffit pas ; le point doit aussi atteindre les bornes d’émission.

Une source chaude encore active ou les braises CPU connues peuvent produire une
bouffée ; un sol froid n’en produit pas. Huit bouffées au maximum émettent de la
densité neutre et une très faible température durant 0,4 s, sans carburant ni
nouvelle vie de flamme. Elles partagent les huit capsules du resolve existant,
après les gestes de l’utilisateur. Une impulsion radiale utilise l’advection
avec forces déjà présente ; aucun resolve atomique supplémentaire. Les forces
auteur restent prioritaires dans les huit emplacements. Si elles occupent
les huit places, la vapeur apparaît sans impulsion supplémentaire.

La densité froide reçoit un éclairage blanc local prescrit pendant 1,2 s.
Le bord reprend la texture R8 de détail possédée par le moteur ; ce réglage ne
change aucun champ, aucune géométrie et aucune lumière de la scène. Les horloges,
la cadence et les impulsions dépendent du temps simulé. Le bake intramoteur
capture cet état CPU, puis reconstruit les uniformes avec des places inactives
neutres ; la sauvegarde portable ne contient pas ce geste transitoire.

Le libellé reste « Étouffe visuellement — pas une extinction physique ».
Il s’agit de VFX prescrits : ni vaporisation thermodynamique, ni transfert de
chaleur gaz/solide, ni transport liquide sur les objets. La flaque et le
refroidissement local antérieurs sont conservés. Désactiver les interactions,
réinitialiser ou remplacer la scène retire ces états ; aucune lecture de champ
GPU n’est ajoutée à la boucle normale.

## Souffle orienté à la souris

L’outil Souffle attend un clic-glisser d’au moins six pixels, puis émet au
relâchement une impulsion VFX durant 0,4 s de simulation. Le point visé repose
sur un plan CPU vertical à la profondeur de la sélection ; une vue strictement
verticale reprend le plan perpendiculaire à la caméra. Le déplacement oriente
l’axe dans ce plan. Une flèche indique le glissé. Aucun champ ni depth
buffer GPU n’est lu pour viser. Échap, perte de capture et perte de focus
annulent le geste ; Alt et le clic droit gardent la caméra.

Le bouton « Souffler à droite de … » fournit l’action au clavier. Le rayon
initial de 1,4 possède son propre état d’interface, séparé du rayon historique
de 0,45 des autres outils. L’impulsion utilise `createAuthoredFlowForce` avec
le type `impulse`, puis une réponse privée `directed-flow-pulse-v1` : son
intensité totale est répartie sur les intervalles simulés, dernier intervalle
partiel compris. Elle réutilise l’advection avec forces et n’ajoute aucune
passe, capsule, particule ou texture. Les anciennes impulsions radiales
conservent leur réponse.

Les huit places sont partagées entre forces auteur, vapeur et souffle. Seule
la temporaire la plus ancienne est recyclée ; si huit forces auteur occupent
le quota, le geste est refusé avec un message. La pause ne consomme pas sa
durée. Le bake intramoteur capture la force, sa réponse et son compteur, puis
les restaure avec les champs GPU ; le geste ponctuel ne rejoint ni la
configuration de recette ni le document portable. Reset et remplacement de
scène le retirent. Il dévie le fluide visuellement sans éteindre le lifecycle
de la source ; aucune extinction physique n’est revendiquée.


## Boum au temps simulé

Les événements auteur `visual-burst-v1` utilisent le pas de 1/120 s ; les trente
pas actifs appliquent un débit ×6 aux sources de surface, volumiques et
directionnelles. Pour un film au sol, huit ellipses/uniformes réutilisent le
resolve existant : seul le masque chaud situé dans l’empreinte sélectionnée
reçoit le multiplicateur, sans seconde texture ni resolve supplémentaire.
L’état auteur du débit reste inchangé ; le facteur disparaît après 0,25 s.

Une impulsion radiale rejoint les huit forces partagées et le pool existant
reçoit exactement 120 naissances de particules. Ces particules ont une
intégration fixe distincte du calendrier de rendu ; les autres interactions
conservent leur intégrateur antérieur. Le flash emploie la lumière existante de
la source et une courbe de temps simulé. Les ressources du pool sont préparées
explicitement avant la commande, l’import ou le bake, jamais depuis un pas de
simulation. Ni nouveau volume ni lecture de champ par frame.

Le checkpoint de bake capture le pas traité, les forces temporaires et le pool
CPU ; le document 11 conserve les événements pour le replay à froid. Un quota
plein de huit forces auteur empêche le nouveau geste, neutralise le débit et
le flash, et empêche les nouvelles naissances/impulsions au pas de déclenchement,
sans supprimer ces forces. Le lifecycle source ne change pas. Explosion,
étincelles et flash restent des VFX prescrits.

## Son du feu optionnel

Le [son procédural](FIRE_AUDIO.md) suit les enveloppes CPU et la Lance après un geste utilisateur ; bouton de coupure et volume indépendants, préférences locales. Campagnes/autorun silencieux, aucune lecture GPU ou modification de scène. Le clip actuel reste sans son.

## Petits défis

Le [panneau Défis](CHALLENGES.md) charge trois scènes en primitives intégrées : trois bûches indépendantes, foyer à étouffer en moins de dix secondes de simulation, caisse à consumer en préservant la théière. Conditions CPU au pas fixe, progression locale et mouvement réduit ; aucune lecture de volume pour juger la réussite. Les tentatives ne sont pas sérialisées dans les documents de scène.
