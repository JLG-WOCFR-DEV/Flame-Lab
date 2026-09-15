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

## 2. Document logique schema 3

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
}

interface VolumeSceneDocumentV3 {
  kind: 'flame-lab-volume-scene';
  schemaVersion: 3;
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

L’assainissement contrôle notamment :

- nombres finis et bornes des contrôles ;
- couleurs et chaînes ;
- identifiants et slots uniques ;
- maximum de huit émetteurs ;
- quaternions normalisés ;
- échelles strictement positives ;
- références d’assets obligatoires pour les imports ;
- sélection courante réparée si l’émetteur n’existe plus.

Le schéma 3 conserve le niveau de réalisme **demandé** du schéma 2 et ajoute,
pour chaque émetteur, l’intention auteur de matière. Les overrides acceptés sont
une liste fermée de 13 coefficients réduits, les valeurs sont finies et bornées,
et un objet entrant de plus de 32 clés est rejeté. Aucun échantillon dynamique
de température, fuel, eau ou char n’est persisté dans ce bloc.

Le niveau actif, la raison d’un fallback et les capacités du GPU restent des
données runtime : ils ne sont jamais sérialisés comme si le moteur demandé
avait réellement été exécuté.

Le lecteur accepte `schemaVersion: 1` et `schemaVersion: 2`, puis les migre de
façon pure vers le schéma 3. Le schéma 1 reçoit en plus `visual-vfx-v1`. Les
émetteurs historiques reçoivent toujours `non-combustible-v1`, charge initiale
nulle et humidité nulle, **même si une clé `material` réservée au schéma 3 est
présente ou valide**. Ouvrir une ancienne scène ne peut donc jamais créer une
combustion implicite. Les matières auteur v3 valides sont conservées. Les sauvegardes locales sont recherchées sous les
clés v3, v2 puis v1 et assainies avant toute allocation. La signification des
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
reste v2, le document logique v3 et les snapshots historiques restent lisibles.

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
