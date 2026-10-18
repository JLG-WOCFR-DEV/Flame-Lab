# Format du bundle `.flame-scene`

## 1. Objet du format

Le bundle est un conteneur portable pour :

- le document logique de scène ;
- les lots de fichiers GLB/GLTF et leurs dépendances ;
- éventuellement les champs `velocity` et `dye` en `rgba16float`.

Le document logique courant est de schéma **9**. Le lecteur migre encore les
schémas logiques 1 à 8. La version du document et celle du conteneur sont
indépendantes : le conteneur binaire courant reste en version **2** et son
lecteur accepte aussi le conteneur historique **1**. Le schéma 3 reste celui
qui a introduit la matière auteur ; les essais datés du 5 septembre 2026
concernent cette version-là.

## 2. Layout binaire

```text
offset 0
┌───────────────────────────────────────────┐
│ préfixe fixe — 16 octets                 │
├───────────────────────────────────────────┤
│ manifest JSON UTF-8                      │
├───────────────────────────────────────────┤
│ payload binaire contigu                  │
│ ├── fichiers d’assets                    │
│ ├── velocity RGBA16F optionnel           │
│ └── dye RGBA16F optionnel                │
└───────────────────────────────────────────┘
```

### Préfixe

| Offset | Taille | Type | Valeur |
|---:|---:|---|---|
| 0 | 8 | ASCII | `FLAMELAB` |
| 8 | 4 | `uint32` little-endian | version du bundle |
| 12 | 4 | `uint32` little-endian | longueur du manifest |

Le payload commence à `16 + manifestLength`.

## 3. Manifest v2

```ts
interface VolumeSceneBundleManifestV2 {
  kind: 'flame-lab-volume-bundle';
  schemaVersion: 2;
  createdAt: string;
  scene: VolumeSceneDocumentV10;
  assets: BundleAssetDescriptor[];
  fields?: BundleFieldDescriptor;
  payloadBytes: number;
}
```

Un chunk v2 possède obligatoirement :

```json
{
  "offset": 0,
  "length": 1234,
  "sha256": "64 caractères hexadécimaux minuscules"
}
```

Le checksum porte uniquement sur les octets du chunk dans le payload, pas sur le manifest.

`scene.material` ne contient que l’état auteur borné par émetteur : preset,
overrides de coefficients, charge combustible initiale et humidité initiale.
Les états matière dynamiques restent hors du document et du bundle. Les champs
VFX optionnels `velocity` et `dye` suivent le contrat ci-dessous ; ils ne sont
pas un snapshot thermochimique.

`settings.floorFilmSource` conserve l’intention d’une source VFX finie sur le
sol (`finite-floor-film-source-v1`). Le décodeur rejette son contrat inconnu,
ses tuples malformés et ses valeurs hors bornes avant toute mutation du store.
Les documents logiques v1–v4 ignorent cette clé future et gardent leur source
de surface. Les canaux CPU dynamiques du film ne sont pas encore des chunks
du bundle : le document permet de repréparer le stock froid, pas de reprendre
son évolution. Une reprise à un temps non nul sans ces canaux ne le recharge
pas. La version du conteneur et les checksums de chunks restent inchangés.

### Assets

```ts
interface BundleAssetDescriptor {
  id: string;
  files: Array<{
    offset: number;
    length: number;
    sha256: string;
    name: string;
    type: string;
    lastModified: number;
    relativePath: string;
  }>;
}
```

### Champs optionnels

```ts
interface BundleFieldDescriptor {
  format: 'rgba16float';
  dyeLayout?: 'density-temperature-age-visual-fuel-v1';
  sourceGrid: [number, number, number];
  domainWorldSize?: [number, number, number];
  capturedAtSimulationTime: number;
  velocity: TextureChunkDescriptor;
  dye: TextureChunkDescriptor;
}
```

Chaque texture conserve `grid`, `bytesPerRow`, `offset`, `length` et `sha256`. `bytesPerRow` doit respecter l’alignement WebGPU de 256 octets et la longueur doit correspondre exactement à `bytesPerRow × height × depth`.

`dyeLayout` est un identifiant versionné optionnel du bundle v2. La valeur
`density-temperature-age-visual-fuel-v1` attribue l’alpha au carburant VFX.
Sans ce champ, l’alpha historique reste du remplissage et est mis à zéro
sur une copie lors du restore GPU ; les trois autres canaux restent intacts.
Une valeur inconnue est refusée avant toute mutation du store. Le lecteur v1
ignore cette extension et conserve la sémantique historique. Les checksums
sont toujours vérifiés sur les octets originaux avant conversion.

## 4. Compatibilité v1

La version 1 utilise le même préfixe et une structure de manifest équivalente, sans checksum obligatoire et sans persistance garantie de `domainWorldSize`.

Politique :

```text
exports courants        → toujours v2
import v2              → checksum obligatoire pour chaque chunk
import v1              → accepté sans checksum
version inconnue       → rejet immédiat
```

Le lecteur v1 est un chemin de compatibilité. Les données v1 ne bénéficient pas d’une preuve d’intégrité cryptographique par chunk.

## 5. Vérifications structurelles

Avant toute mutation de session, le décodeur contrôle :

1. signature et version ;
2. taille du manifest ;
3. parsing JSON ;
4. document de scène assaini ;
5. nombre d’assets et de fichiers ;
6. IDs valides et uniques ;
7. offsets et longueurs entiers sûrs ;
8. chunks dans le payload ;
9. absence de chunks superposés ;
10. absence de trous ou d’octets non référencés ;
11. couverture exacte du payload ;
12. références d’assets exigées par la scène ;
13. grilles, format et alignement des champs ;
14. SHA-256 de tous les chunks v2.

L’ordre est important : les assets et champs sont reconstruits et vérifiés avant la première écriture dans `SceneAssetStore`.

## 6. Limites de taille

| Élément | Limite |
|---|---:|
| Manifest | 8 MiB |
| Payload total | 768 MiB |
| Lots d’assets | 8 |
| Fichiers d’assets | 256 |
| Un lot d’asset | 256 MiB |
| Assets cumulés | 512 MiB |
| Un champ volumétrique | 256 MiB |

Ces limites réduisent les risques de déni de service mémoire, sans constituer une sandbox complète.

## 7. SHA-256

Le checksum est **non authentifié**. Il détecte les corruptions et toute modification dont le manifest n’a pas été recalculé, mais il ne remplace pas une signature numérique, un MAC ou une chaîne de confiance. Un tiers capable de réécrire le bundle peut recalculer les SHA-256. Le décodeur doit donc continuer à appliquer toutes les limites, validations structurelles et règles de chemins, même lorsque les hashes sont valides.

Le calcul est incrémental et lit les `Blob` en streaming. Dans cette version, il reste exécuté sur le thread applicatif lors d’une action utilisateur ; le coût des gros bundles doit être mesuré pendant la baseline et pourra justifier un Worker.

`src/scene/checksum.ts` fournit une implémentation incrémentale :

```text
File / Blob stream
→ chunks Uint8Array
→ Sha256.update()
→ digest hexadécimal
```

Le calcul en streaming évite une seconde copie complète dédiée au checksum. La comparaison des hexadécimaux agrège toutes les différences avant de rendre le résultat, afin de ne pas s’arrêter au premier caractère différent.

Les tests couvrent :

- vecteurs SHA-256 connus ;
- cross-check avec `node:crypto` sur des tailles couvrant les limites de blocs SHA-256 ;
- mises à jour incrémentales ;
- Blob streaming ;
- format hexadécimal ;
- comparaison ;
- corruption d’un octet du payload ;
- checksum absent ou mal formé ;
- lecture d’un bundle v1.

## 8. Restauration transactionnelle

```text
lire et valider le manifest
→ vérifier champs et checksums
→ construire les File en mémoire
→ aperçu et choix explicite de l’état, sans mutation du store
→ seulement ensuite registerFiles(assetId)
→ publier le snapshot de scène
```

Un échec de checksum, de `bytesPerRow`, de taille ou de couverture ne doit laisser ni scène partielle ni asset remplacé.

Le dialogue d’import affiche uniquement les métadonnées ; les buffers décodés
restent dans une référence du workspace. L’annulation les libère sans enregistrer
les assets ni créer une entrée d’historique. La confirmation possède le token
d’opération courant ; un ancien dialogue ne peut ni confirmer ni annuler un
fichier plus récent.

Le choix de reprise remplace la politique `reset` enregistrée par `stretch` ou
`conservative`, avec pause explicite. La réinitialisation remet le temps à zéro,
réarme les événements de timeline et vide le volume ; les réglages de sources
sont conservés. Ces choix utilisent les champs communs des documents v4/v5 et ne
changent ni le format v2, ni les migrations v1–v4. Les champs présents dans le
fichier restent validés même si l’utilisateur choisit de les réinitialiser.

## 9. Sécurité des chemins

Les chemins relatifs sont normalisés. Les chemins absolus, segments `..`, segments `.` et caractères de contrôle sont rejetés au profit du nom de fichier sûr. Les fichiers du bundle ne sont jamais interprétés comme des URL réseau pendant le décodage.

## 10. Évolution future

Une version 3 ne pourra être introduite que si :

- les invariants v2 ne suffisent plus ;
- le lecteur v1/v2 reste explicite ou une politique de fin de support est documentée ;
- un test de migration et de corruption accompagne le changement ;
- le rapport runtime et `project-status.json` sont mis à jour.

### Recette de bois VFX — document v6

Le conteneur reste v2, avec les mêmes chunks et contrôles SHA-256. Le document
auteur v6 accepte `finite-wood-vfx-source-v1` ; versions inconnues, durées
invalides et sources film/bois concurrentes sont rejetées avant entrée des
assets dans le store. Les documents v1–v5 restent lisibles, sans activation
d’une clé bois future. Le checkpoint CPU de réserve/noircissement/chaleur
reste en session et ne voyage pas dans le bundle. Reprendre un document à
temps non nul sans ce checkpoint ne crée pas une réserve neuve ; Repréparer
charge une scène froide. Aucun nouveau checksum ou layout de champ GPU.

### Forces de scène — document v7

Le writer logique v7 sauvegarde `controls.flowForces` (huit maximum), méthode
`authored-flow-force-v1`. Le conteneur reste v2 et son lecteur v1 reste accepté.
La validation des types, axes unitaires, bornes, méthodes et identifiants précède
la première mutation du store et l'allocation GPU. Les documents 1–6 migrent
vers des forces vides ; une méthode inconnue dans un header v7 est refusée.
Aucun chunk GPU ou référence d'asset supplémentaire.

### Source directionnelle — document v8

Le writer courant v8 sauvegarde `emitters[].settings.directionalSource`,
méthode `directional-emitter-source-v1`, avec son balayage optionnel
`simulated-source-direction-sweep-v1`. Les lecteurs acceptent 1–7 ; les
documents historiques ignorent ce champ réservé et conservent leurs forces
v7. Le conteneur reste v2, sans nouveau chunk, et le lecteur v1 reste accepté.
La validation stricte du descripteur précède toute mutation et allocation.
Un test de corruption modifie la méthode dans le header et vérifie le refus.

Le descripteur est un état logique VFX. Il n’est ni un champ GPU ni un
checkpoint portable. Les recettes natives ne demandent aucun asset importé.

### Provenance d’export — source de bake v1

Le JSON opaque `controlsFingerprint` des sidecars atlas/séquence v1 contient
maintenant un `bakeSource` versionné 1, méthode
`cold-logical-scene-bake-source-v1`, avec document logique v8 sans `savedAt`.
La scène est capturée après reset froid, avant simulation ; les anciens
fingerprints JSON globaux sont lus avec source inconnue. Aucun nouveau chunk
ou checksum de bundle, ni changement du writer de scène. Voir la
[qualification de provenance et checkpoint](./PROVENANCE_SOURCES_BAKE_R5B_2026_10_11.md).

### Émission interpolée — document v9

Le choix `controls.emissionReconstruction` est sauvegardé dans la scène v9 ; les scènes 1–8 gardent faux. Le conteneur binaire reste v2, avec lecteur v1. Le RGB dérivé ne constitue pas un nouveau chunk. Le roundtrip du booléen et la corruption vers une scène future v11 sont testés avant toute mutation du store. Voir [R2](./OPTION_LISSAGE_EMISSION_R2_2026_10_12.md).

### Réserve visuelle portable — document v10

Le document v10 peut ajouter `emitters[].materialVfxState` pour le mode prescrit `finite-material-vfx-source-v1`. Le stock, la carbonisation visuelle et l’horloge sont validés ensemble avant toute mutation du store. Le conteneur reste v2, ses chunks d’assets et de champs gardent leurs SHA-256 ; aucun payload GPU supplémentaire ne porte cette réserve CPU. Les lecteurs des documents 1–9 conservent les comportements antérieurs. Voir [sérialisation](./SCENE_SERIALIZATION_AND_PROFILE_MIGRATION.md).


### Geste Eau dans une configuration de recette

L’extension optionnelle `heldInteraction.waterResponse = visual-water-steam-v1`
est acceptée uniquement pour un geste Eau dans la configuration JSON v1. Une
méthode inconnue ou un autre outil est refusé avant restauration. Une recette
redémarre ce geste à zéro ; le bundle v2 et le document 10 restent inchangés.
Les bouffées et forces temporaires appartiennent au checkpoint de bake
intramoteur, sans prétention de portabilité de ces états dynamiques.


### Événements Boum — document v11

Le conteneur binaire reste v2. Le document logique v11 peut contenir
`emitters[].settings.burstEvents` : chaque entrée porte `method: visual-burst-v1`,
`id`, `tick` et `seed`. La méthode, les entiers bornés, les clés exactes et les
identifiants uniques sont contrôlés avant allocation du runtime. Les documents
1–10 restent lisibles et leur éventuel champ réservé est ignoré.

Une configuration JSON v1 conserve cette timeline auteur lors de son redémarrage
à zéro. Les ressources GPU et le nuage d’étincelles vivant restent hors du
bundle ; le checkpoint intramoteur est distinct de la sauvegarde portable.
Voir [le contrat et les bornes de la timeline](./SCENE_SERIALIZATION_AND_PROFILE_MIGRATION.md).
