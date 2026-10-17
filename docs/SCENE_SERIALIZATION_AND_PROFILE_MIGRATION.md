# Sérialisation de scène et migration de profil

## 1. Séparation des responsabilités

Le système persistant est découpé en quatre familles de données afin de ne jamais confondre état produit, assets et champs GPU lourds.

| Couche | Contenu | Persistance |
|---|---|---|
| Document logique | contrôles, domaine, profil, émetteurs, transforms, surfaces, matière auteur, lifecycle, timeline | JSON versionné |
| Assets source | GLB/GLTF, buffers et images sélectionnés localement | mémoire, IndexedDB, bundle portable |
| Champs transportés | velocity et dye `rgba16float` | bundle optionnel ou migration explicite |
| Champs dérivés | pression, divergence, curl-noise, accumulateurs atomiques | jamais persistés |

La pression et les accumulateurs sont systématiquement vidés après une restauration. La pression doit être reconstruite par le solveur ; l’accumulateur ne doit jamais rejouer une injection du sous-pas précédent.

## 2. Document logique schema 11

```ts
interface SurfaceMaterialAuthorState {
  presetId:
    | 'non-combustible-v1'
    | 'wood-v1'
    | 'fabric-v1'
    | 'simplified-plastic-v1'
    | 'custom-v1';
  overrides: Partial<SurfaceMaterialCoefficients>;
  initialFuelLoad: number;
  initialMoisture: number;
}

interface VolumeSceneEmitterSnapshotV3 extends VolumeSceneEmitterSnapshotV1 {
  material: SurfaceMaterialAuthorState;
  materialVfxState?: WoodVfxSnapshot; // optionnel, mode prescrit par objet
}

interface VolumeSceneDocumentV11 {
  kind: 'flame-lab-volume-scene';
  schemaVersion: 11;
  appVersion: string;
  savedAt: string;
  quality: 'low' | 'safe' | 'balanced' | 'reference' | 'high';
  realism: {
    requested: 'visual-vfx-v1' | 'surface-causal-v1' | 'reactive-volume-v1';
    modelVersion: 'visual-vfx-v1' | 'surface-causal-v1' | 'reactive-volume-v1';
  };
  fieldMigrationMode: 'reset' | 'stretch' | 'conservative';
  controls: VolumeControls;
  simulationTime: number;
  timelineClearTriggered: boolean;
  selectedEmitterId: string | null;
  emitters: VolumeSceneEmitterSnapshotV3[];
}
```

Le document ne contient aucun objet Three.js, `GPUTexture`, `GPUBuffer`, node TSL ou URL temporaire. Les documents entrants sont passés dans `sanitizeVolumeSceneDocument()` avant de réserver un ID, un slot ou une ressource GPU.

Le réglage d’émetteur optionnel `vfxSeedShape: 'upward-disc-v1'` réserve une
source de secours VFX à la mèche horizontale des nouvelles torches. Son dépôt
est nul sous une cellule en dessous de la surface, puis décroît au-dessus
sur 2,2 rayons. Son absence conserve exactement la colonne descendante
historique ; il n’est jamais ajouté aux anciennes scènes. Les lecteurs 1–8
ignorent cette ancienne clé réservée, le lecteur 9 refuse une valeur inconnue
ou sa combinaison avec une source directionnelle, un film ou du bois VFX.
Le bundle 2 et l’API10 restent inchangés. C’est une injection prescrite, sans
combustion ni couplage causal de la mèche.

Les contrôles visuels optionnels `emissionGamma` (1–4), `flameBlueStrength`
et `sootStrength` (0–1) prolongent le schéma 9 sans changer les champs ni le
bundle 2. Une valeur absente, non numérique ou non finie revient à 1/0/0,
indépendamment du look courant ; les nombres hors plage sont bornés. Ces
valeurs neutres conservent le rendu historique. Les looks A/B appliquent la
même migration pour les anciennes empreintes ; une capture refuse une
valeur explicite invalide. Ce sont des effets de couleur et d’absorption VFX,
sans réaction chimique ou température physique supplémentaires.
Le passage entre les trois valeurs neutres et un effet actif sélectionne une
variante shader distincte pour conserver les arrondis historiques exacts ;
les changements de valeurs à l’intérieur de la variante active sont uniformes.

`flickerAmount` (0–1) prolonge également le schéma 9 : absent, non numérique
ou non fini, il vaut toujours zéro, même si le look courant l’active. Zéro
conserve la lampe historique. Les nouveaux looks et recettes chaudes
l’activent ; les sources froides le coupent. La variation dépend du temps
simulé et du slot d’émetteur. La hauteur minimale de lampe passe progressivement
du repère local historique à une distance en unités monde, selon ce même
réglage. Le checkpoint de bake conserve ses lampes et reprend le calcul au
temps restauré ; aucun état aléatoire ou nouveau champ GPU n’est persisté.

`flameDetail` (0–1) est un contrôle visuel optionnel du schéma 9. Une valeur
absente, non numérique ou non finie revient à zéro indépendamment du look
courant ; les nombres hors plage sont bornés. Les anciennes empreintes Look
reviennent également à zéro. Le contrôle choisit une variante shader : zéro
conserve le détail historique de chaque profil, actif échantillonne une
texture R8 32³ déterministe, répétée et filtrée linéairement. Les champs
simulés ne changent pas. L’advection utilise le temps simulé déjà restauré
par les checkpoints ; pause et retour au temps sauvegardé figent la phase.
La réduction des animations désactive cette variante sans changer le document.
La texture appartient au lifecycle du moteur, sans readback normal.

`embers` (0–1) active les braises visuelles du schéma 9. Absent, non numérique
ou non fini, il vaut zéro indépendamment du look courant ; les nombres hors
plage sont bornés. Le pool CPU existant reste limité à 512 particules, dont
153 braises au maximum, avec priorité aux gestes. Chaque émetteur produit au
plus 40 braises/s selon son activité et son débit de surface. Leur graine
dérive de son identifiant et de son slot ; âge et trajectoire avancent au pas
simulé fixe, sans lecture du champ de vitesse GPU. Les billboards additifs
mesurent 2–6 pixels CSS ; Économe et la réduction des animations les coupent.
Ces particules décoratives ne portent ni chaleur ni réaction supplémentaire.
Les transactions internes Look et bake restaurent le pool et ses RNG à
l’identique. Le checkpoint portable et le document de scène ne contiennent
pas ce pool : un chargement en pause ne reconstitue pas les anciennes braises.
Le bundle 2 et l’API 10 restent inchangés.

`studioScale` (1–4) agrandit seulement le décor de présentation : coque du
studio et plateau de sol en Fluide+. Le volume simulé, les collisions, la
source et les coordonnées monde du film de sol restent inchangés. Absent,
non numérique ou non fini, ce champ optionnel du schéma 9 revient toujours
à 1 ; les nombres sont bornés. Les anciennes empreintes Look suivent la
même migration. Les nouvelles recettes utilisent 2, le Panache 4, afin de
garder les caméras à l’intérieur du décor. Économe conserve la taille de son
plateau à albédo UV pour ne pas étirer les taches. Aucun objet ou tampon GPU
n’est ajouté ; le réglage transforme les deux maillages de décor existants.

`isolateVolumeBackground` (booléen, défaut strict `false`) prolonge le même
schéma. Les nouvelles recettes l’activent : la passe du volume seul efface
son fond en noir transparent, puis restitue le fond et la couleur/alpha
d’effacement dans un `finally`. Le décor opaque reste dans sa passe normale.
Cela évite que le fond opaque du volume masque le studio hors du cube ;
aucune passe, texture ou lecture GPU supplémentaire n’est créée. L’ancienne
composition reste sélectionnée lorsque le champ est absent ou corrompu.

`toneMapper` (`aces` ou `agx`) est un contrôle visuel optionnel du schéma 9.
Absent ou invalide, il revient toujours à `aces`, indépendamment du look
courant. Les anciennes empreintes Look suivent la même migration ; une
empreinte de capture refuse une valeur explicite invalide. ACES conserve
le graphe historique, contraste HDR et bloom de composition compris.
AgX est une option Expert : bloom du volume seul, puis conversion publique
`renderOutput` et contraste dans l’espace de sortie ; la conversion
automatique du pipeline est alors désactivée pour éviter un double passage.
La vue diagnostic conserve `NoToneMapping`. Les recettes et le défaut
Fluide restent inchangés en attente du choix visuel sur les planches 2.4.

Le geste Lance peut porter `flamethrowerEnvelope: 'smooth-flamethrower-v1'`
et `cameraShake: true` dans `heldInteraction` de la configuration v1. Le
lecteur courant valide strictement le mode, le type de geste et le booléen ;
leur absence conserve le jet instantané historique. Aucun contrôle de scène,
champ volumique, format de capsule ou numéro de bundle ne change. La case de
tremblement est un réglage de session, éteint par défaut et neutralisé par la
préférence de réduction des animations. Seule la projection du jeu tremble ;
captures explicites et bakes gardent la caméra auteur.
L’enveloppe, les étincelles et la lumière suivent le temps simulé. Un bake
rejoue le geste encore tenu depuis zéro puis restaure son état vivant et son
pool ; une traîne déjà relâchée n’est pas rejouée comme une source tenue.
Cette configuration décrit une recette, pas un enregistrement des gestes.

Les petites flammes ajoutent trois champs optionnels au document 9 :
`miniatureDomain` (booléen, défaut strict `false`) autorise des côtés de
1,5/1,5/2 unités au minimum ; absent, les anciennes bornes 6/6/8 demeurent.
`volumeEmissionGain` (1–64, défaut strict 1) multiplie seulement l’émission
visuelle, sans changer les champs de gaz. `studioAmbient` (0–2, défaut strict
1) règle le remplissage indirect du studio ; les lampes locales restent
indépendantes. Les valeurs absentes ou mal typées n’héritent pas de la scène
active. Les lecteurs 1–8 ignorent ces clés réservées ; le bundle reste v2.
Les prises Look v1 migrent les deux gains manquants à 1 et refusent les
valeurs explicites invalides. Le petit domaine est une option VFX ; ses
contrôles ne qualifient pas de nouvelles campagnes de collision ou de physique.

Le schéma 5 ajoute le mode auteur optionnel `settings.floorFilmSource` par
émetteur. Son contrat est `finite-floor-film-source-v1` : centre et rayons
d’une ellipse fixe en coordonnées monde X/Z, stock VFX initial, point local
d’allumage et rayon. Le bloc est validé strictement : valeurs finies,
rayons 0,05–15, stock ]0,1], rayon d’allumage 0,05–3 et offset dans l’ellipse.
Une version inconnue ou un bloc malformé rejette la scène avant mutation.
L’absence du bloc conserve la source de surface historique ; les schémas
1–4 ignorent toute clé future `floorFilmSource`.

Le schéma 6 ajoute `settings.woodVfxSource` (`finite-wood-vfx-source-v1`) :
`burnSeconds` 1–30, `staggerSeconds` 0–8, `coolingSeconds` 0,5–20, tous
finis. Les blocs invalides, versions inconnues et coexistence film/bois
sur un émetteur sont rejetés avant mutation. Les lecteurs 1–5 ignorent
la clé future bois ; un document v5 conserve son film au sol.

Le checkpoint CPU `woodVfx` est propre au transfert de session : identifiant
d’émetteur, clé de recette/matière/sélection, temps de séquence, stock initial
et restant, noircissement et chaleur par élément. Les valeurs sont détachées
et validées. Une reprise à temps non nul sans checkpoint compatible laisse
la source indisponible, sans remplissage implicite. Un chargement froid ou
un reset explicite prépare une nouvelle réserve. Le bundle v2 et l’autosave
v7 ne contiennent pas ces états dynamiques. L’évolution est prescrite et VFX ;
la géométrie, les collisions et l’oracle thermique CPU restent distincts.

Le mode prépare le stock à un chargement logique froid ou à un reset explicite,
chauffe seulement le point prévu lors de l’entrée en allumage, puis utilise
le front CPU et son masque de gaz partagé. Il désactive la source de surface
et le seed volumétrique de cet émetteur. Le film reste fixé au sol : déplacer
le décor ne déplace pas son stock. Arrêter le front retire sa chaleur prescrite
sans recharger ni supprimer le carburant restant. Les ellipses qui se
recouvrent partagent le raster par maximum, sans bilan physique.

Les canaux dynamiques du film restent dans le snapshot de session, hors du
bundle portable. Une reprise avec ces canaux conserve le stock ; une reprise
à un temps non nul sans ces canaux ne doit jamais le recréer. Le choix
« Repartir à zéro » prépare à nouveau le stock auteur. L’export des canaux
du film reste une évolution distincte du conteneur.

L’assainissement contrôle notamment :

- nombres finis et bornes des contrôles ;
- couleurs et chaînes ;
- identifiants et slots uniques ;
- maximum de huit émetteurs ;
- quaternions normalisés ;
- échelles strictement positives ;
- références d’assets obligatoires pour les imports ;
- sélection courante réparée si l’émetteur n’existe plus.

Le schéma 4 ajoute `controls.showFloorGrid`, indépendant de `showDomainBounds`.
Les documents v1–v3 copient leur ancien `showDomainBounds` vers la grille,
même si une clé future `showFloorGrid` était présente. Les matières v3 sont
préservées. Les nouvelles scènes masquent grille et contours ; Présentation
masque grille, limites, axes et contours sans modifier le document. Le bundle
reste v2 : aucun changement de conteneur ni de checksum.

Le schéma 3 conserve le niveau de réalisme **demandé** du schéma 2 et ajoute,
pour chaque émetteur, l’intention auteur de matière. Les overrides acceptés sont
une liste fermée de 13 coefficients réduits, les valeurs sont finies et bornées,
et un objet entrant de plus de 32 clés est rejeté. Aucun échantillon dynamique
de température, fuel, eau ou char n’est persisté dans ce bloc.

Le niveau actif, la raison d’un fallback et les capacités du GPU restent des
données runtime : ils ne sont jamais sérialisés comme si le moteur demandé
avait réellement été exécuté.

Le lecteur accepte les schémas 1, 2, 3, 4 et 5, puis les migre de
façon pure vers le schéma 6. Le schéma 1 reçoit en plus `visual-vfx-v1`. Les
émetteurs historiques reçoivent toujours `non-combustible-v1`, charge initiale
nulle et humidité nulle, **même si une clé `material` réservée au schéma 3 est
présente ou valide**. Ouvrir une ancienne scène ne peut donc jamais créer une
combustion implicite. Les matières auteur v3 valides sont conservées. Les sauvegardes locales sont recherchées sous les
clés v6, v5, v4, v3, v2 puis v1 et assainies avant toute allocation. La signification des
schémas 1 et 2 reste figée.

## 3. Assets importés

Un émetteur importé référence un `assetId`, lequel représente le lot de fichiers complet :

```text
model/
├── scene.gltf
├── buffers/scene.bin
└── textures/
    ├── albedo.png
    └── emissive.webp
```

`SceneAssetStore` conserve le chemin relatif lorsque le navigateur le fournit. Les fichiers sont clonés lors de la lecture afin de ne pas dépendre d’object URLs expirées.

### Stockage navigateur

```text
localStorage
└── document logique uniquement

IndexedDB
└── lots de fichiers importés

mémoire
└── cache de session
```

Une sauvegarde locale contenant des imports n’est considérée réussie que lorsque tous les assets référencés sont persistés. Si IndexedDB est indisponible, la session reste utilisable en mémoire, mais le bundle `.flame-scene` est le seul mécanisme portable fiable.

## 4. Bundle portable

Le document et les assets peuvent être exportés dans un conteneur `.flame-scene`. Le format courant est **v2** et ajoute un SHA-256 à chaque chunk. Le lecteur conserve la compatibilité **v1** sans checksum.

Le détail du préfixe, du manifest et du payload est défini dans [`SCENE_BUNDLE_FORMAT.md`](SCENE_BUNDLE_FORMAT.md).

Depuis la stabilisation du 13 septembre 2026, les nouveaux snapshots VFX
identifient `fields.dyeLayout = density-temperature-age-visual-fuel-v1`.
Le canal alpha contient alors du carburant visuel. Sans cet identifiant,
l’alpha historique est un remplissage : il est remis à zéro sur une copie
au moment du restore, après vérification du bundle, avant upload GPU.
Densité, température et âge restent intacts. Les migrations de profil
conservent l’identifiant et le carburant restauré réactive sa passe même si
aucun émetteur n’injecte. Aucun readback par frame n’est ajouté. Le bundle
reste v2, le document logique v8 accepte les documents 1–7 ; les snapshots historiques restent lisibles.

Le décodeur suit une règle transactionnelle :

```text
préfixe et version
→ manifest et limites
→ couverture exacte du payload
→ métadonnées des champs
→ checksum de chaque chunk
→ reconstruction des File et ArrayBuffer
→ seulement ensuite mutation du SceneAssetStore
```

Un checksum invalide ou un champ tronqué ne peut donc pas remplacer partiellement un asset de session.

## 5. Migration entre profils

Les profils `Safe`, `Balanced`, `Reference` et `High` changent la grille voxel. Le document logique, les assets et les émetteurs sont conservés ; les champs utilisent une politique explicite.

### `reset`

```text
restaurer document et assets
→ vider velocity et dye
→ vider pression et accumulateurs
```

C’est le mode de référence pour les comparaisons reproductibles.

### `stretch`

```text
capture ponctuelle velocity + dye
→ nearest-neighbour dans l’espace des indices
→ copie bit-exacte des uint16 RGBA16F
→ upload dans les deux ping-pong
→ pression et accumulateurs vidés
```

Le mode `stretch` n’est pas conservatif. Il ne conserve pas la masse intégrée lorsque le nombre de cellules ou le volume physique change.

### `conservative`

```text
densité dye.r
→ remap finite-volume séparable par recouvrement physique
→ correction résiduelle de la masse intégrée globale

velocity.xyz + température/âge
→ interpolation trilineaire bornée par les huit voisins

finalisation
→ quantification RGBA16F
→ upload dans les deux ping-pong
→ pression et accumulateurs vidés
```

La quantité suivie est :

\[
M_\rho = \sum_i \rho_i\,\Delta V_i
\]

Le rapport de migration expose la masse source, la masse cible avant et après correction, les erreurs relatives, les plages de densité et température, les vitesses maximales et les compteurs de bornage.

Le mot *conservative* est limité à la masse intégrée globale de fumée. Le transfert ne conserve ni quantité de mouvement, ni énergie, ni moments locaux, ni structures turbulentes. Les domaines sont supposés co-centrés ; la quantification `rgba16float` introduit une erreur résiduelle mesurable.

## 6. Capture et restauration GPU

À l’import portable, la lecture et les checksums précèdent un aperçu. Reprendre
les champs ou les réinitialiser est un choix explicite, indépendant de leur
présence dans le fichier. Le chargement arrive en pause. La reprise conserve le
temps logique enregistré s’il est plus récent que la capture ; le dialogue
signale cette différence. La réinitialisation remet l’horloge et les événements
de timeline à zéro, sans changer les réglages des sources.

Le viewport transmet un reçu CPU après les uploads/clears existants. Le message
final utilise le mode effectivement appliqué (`direct`, `stretch`, `conservative`
ou `reset`), y compris après un remontage de moteur. Il ne relit pas les textures
pour certifier leur contenu. Une réception absente reste explicitement non
confirmée ; la présence de chunks n’est pas utilisée comme preuve de reprise.

La capture est déclenchée uniquement par l’utilisateur :

```text
queue.onSubmittedWorkDone()
→ copyTextureToBuffer velocity
→ copyTextureToBuffer dye
→ rowsPerImage et bytesPerRow alignés sur 256 octets
→ mapAsync ponctuel
```

Il n’existe aucun readback volumique par frame.

La restauration emploie `queue.writeTexture()` vers les deux textures ping-pong, puis vide pression et accumulateurs. Pour `conservative`, le rééchantillonnage est actuellement exécuté côté CPU ; le profil High peut donc produire une pause visible et devra être mesuré sur navigateur réel.

## 7. Historique logique

L’application instancie `VolumeSceneHistory` avec une capacité de **64 checkpoints**. Les snapshots contiennent seulement le document logique. Les sliders peuvent être coalescés par clé et fenêtre temporelle afin de conserver l’état précédant le geste sans générer une entrée par événement.

Undo/redo couvre notamment :

- contrôles et domaine ;
- profil et politique de migration ;
- ajout, retrait, duplication et renommage ;
- surfaces combustibles et paramètres d’émetteur ;
- lifecycle et timeline ;
- déplacement des émetteurs ;
- presets, import de scène, restauration locale et nouvelle scène.

Un simple clear des champs n’est pas ajouté à l’historique logique. Une navigation undo/redo restaure le document et réinitialise volontairement les champs GPU.

Les branches `past` et `future` conservent les références d’assets. Elles sont prises en compte par la purge afin qu’un modèle encore nécessaire à un redo ne soit pas supprimé.

## 8. Purge contrôlée des assets

La maintenance IndexedDB est en deux phases.

### Analyse

```text
scène active
+ autosave navigateur
+ documents undo
+ documents redo
+ protections explicites
→ assetId référencés
→ comparaison avec mémoire + IndexedDB
→ aperçu sans suppression
```

### Confirmation

La confirmation réanalyse les références, puis intersecte les orphelins courants avec la liste attendue de l’analyse précédente. Un asset redevenu référencé ou apparu après l’analyse n’est pas supprimé.

La suppression persistante est effectuée avant la copie mémoire. Si la transaction IndexedDB échoue, l’asset persistant reste signalé en échec et n’est pas retiré du cache comme s’il avait été supprimé.

## 9. Lifecycle asynchrone

Les opérations de scène utilisent :

```text
sceneOperationId monotone
volumeRuntimeGeneration
viewport.isReady()
DisposableScope
```

Une restauration, un import ou une capture terminés après une opération plus récente ne doivent jamais écraser la scène courante. Une ressource obtenue après l’annulation d’un montage est immédiatement détruite par le scope fermé.

## 10. Limites actives

- aucune validation runtime navigateur dans l’environnement de génération ;
- aucun snapshot de champs dans l’autosave navigateur ;
- migration conservatrice globale uniquement ;
- coût CPU et mémoire élevé possible en profil High ;
- aucune collision voxelisée ;
- aucune combustion fuel/O₂, pyrolyse, eau ou extinction physique.

## Forces VFX dans la scène 7

`controls.flowForces` contient au plus huit forces `authored-flow-force-v1`,
avec identifiant/nom, type vent/vortex/impulsion, activation, centre monde,
axe unitaire, rayon, force, début et durée. Les champs invalides et les IDs
dupliqués sont refusés. Les scènes 1–6 migrent vers une liste vide même si
elle était présente comme clé réservée. Le writer v7 de cette tranche est conservé en lecture. Le writer courant v8
écrit la clé v8 puis retire v7 et les clés antérieures seulement après réussite. Le bundle reste v2 avec lecteur v1.
Les clones historiques copient les vecteurs ; aucun asset supplémentaire.
Le calendrier dérive du temps simulé fixe, sans champ GPU à sérialiser.

## Source directionnelle dans la scène 8

`settings.directionalSource` est optionnel, méthode
`directional-emitter-source-v1`. Il contient une origine locale, une direction
unitaire locale, un rayon et une longueur en unités monde, une vitesse et un
balayage optionnel `simulated-source-direction-sweep-v1` (axe local unitaire,
amplitude, période, début en temps simulé). Les documents 1–7 ignorent cette
clé réservée ; les forces de v7 restent présentes. Les méthodes, vecteurs,
bornes et clés inconnues sont refusés avant mutation ou allocation GPU.
Le même émetteur ne combine pas ce descripteur avec le film de sol ou le bois.
Les autres émetteurs peuvent utiliser ces sources dans le volume partagé.

L’historique et les sauvegardes clonent les vecteurs et le balayage. L’autosave
8 remplace les anciennes clés uniquement après une écriture réussie ; la
lecture et la suppression comprennent encore 1–7. Le bundle reste v2 et
son lecteur v1 est conservé. Aucun chunk ni asset supplémentaire. Le restore
logique réinitialise les champs ; ce descripteur ne rend pas le checkpoint
dynamique portable. Les quatre recettes utilisent des primitives natives,
se chargent à froid en pause et réservent leurs points de surface existants.

Le balayage tourne seulement la direction, sans modifier la pose de l’objet
ni revoxeliser. Il ne certifie pas les collisions mobiles. Débit, densité et
température pilotent l’injection prescrite ; aucune combustion ou extinction
physique n’est annoncée.

## Émission interpolée — document et autosave v9

`controls.emissionReconstruction` est faux par défaut. Les lecteurs des scènes 1–8 le forcent faux ; v9 accepte uniquement le booléen vrai explicite. La clé v9 est écrite avant retrait de v8 et des clés antérieures. Le champ RGB dérivé est reconstruit par le moteur et ne rejoint ni bundle ni snapshot. Look A/B v1 accepte une extension additive avec absence → faux. Voir [contrat R2](./OPTION_LISSAGE_EMISSION_R2_2026_10_12.md).

## Consommation visuelle des objets — document 10

Le mode optionnel `woodVfxSource.method = finite-material-vfx-source-v1` partage une réserve CPU entre toutes les surfaces sélectionnées d’un objet en bois, tissu ou plastique simplifié. Il conserve les quatre gains GPU existants, sans nouvelle lecture de champs. La durée est une prescription artistique selon la matière et la taille lors de la préparation ; le noircissement et les braises ne simulent pas de transfert de chaleur.

Le checkpoint optionnel `emitter.materialVfxState` contient le stock, le noircissement, la chaleur visuelle et l’horloge de cette séquence. Le lecteur le valide avant chargement des assets : méthode, source, sélection, charge initiale et relation stock/noircissement doivent correspondre. Il est conservé dans le document, le bundle v2 et l’autosave v10. Les versions 1–9 restent lisibles ; elles ignorent ce nouveau mode et ce checkpoint, sans activer de consommation. Le mode historique des quatre bûches conserve son contrat v1 et son checkpoint limité à la session.

La nouvelle clé d’autosave v10 est écrite avant retrait de v9 et des clés antérieures. Une configuration JSON v1 reste un redémarrage de recette : elle retire le checkpoint avant de revenir au temps zéro.

L’historique logique demande le checkpoint CPU exact au viewport lorsqu’un objet utilise ce nouveau mode ; il conserve la réserve et l’horloge en annulant un réglage, puis réinitialise les champs GPU selon le contrat historique. Il ne capture aucun champ GPU. Désactiver la consommation ou la repréparer éteint la source ; seule la préparation explicite remet la réserve à sa charge initiale.


## Boum dans la timeline — document 11

`emitters[].settings.burstEvents` est facultatif : son absence conserve le rendu
et l’émission antérieurs. Le lecteur 11 accepte les documents 1–10 et ignore ce
champ réservé dans ces anciens documents. Dans un document 11, la liste est
validée strictement avant chargement d’assets : 32 événements maximum par source,
identifiants uniques, méthode `visual-burst-v1`, `tick` entier entre 1 et 10 368 000,
`seed` entier non signé sur 32 bits, aucune clé supplémentaire. La liste est
ordonnée par pas puis identifiant, sans dépendance à la locale.

Un clic est horodaté au prochain pas de 1/120 s. L’événement dure 30 pas et garde
une graine stable pour ses 120 étincelles. Il appartient au document auteur et à
la configuration de recette ; un redémarrage à zéro le rejoue. La sauvegarde
portable ne promet pas de reconstruire le nuage transitoire au milieu du geste.
Le checkpoint intramoteur capture son compteur de pas et le pool CPU.

L’autosave courant utilise `flame-lab:volume-scene:v11`, avec lecture des clés
v10 à v1. Une écriture v11 doit réussir avant retrait des anciennes clés. Le
bundle reste v2 et la configuration JSON v1 ; leurs checksums et validations
transactionnelles restent obligatoires.
