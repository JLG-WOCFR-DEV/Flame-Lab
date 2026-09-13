# Format du bundle `.flame-scene`

## 1. Objet du format

Le bundle est un conteneur portable pour :

- le document logique de scène ;
- les lots de fichiers GLB/GLTF et leurs dépendances ;
- éventuellement les champs `velocity` et `dye` en `rgba16float`.

Le document logique courant est de schéma **3** ; le lecteur migre encore les
schémas logiques 1 et 2. La version du document et celle du conteneur sont
indépendantes : le conteneur binaire courant reste en version **2** et son
lecteur accepte aussi le conteneur historique **1**.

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
  scene: VolumeSceneDocumentV3;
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
→ seulement ensuite registerFiles(assetId)
→ publier le snapshot de scène
```

Un échec de checksum, de `bytesPerRow`, de taille ou de couverture ne doit laisser ni scène partielle ni asset remplacé.

## 9. Sécurité des chemins

Les chemins relatifs sont normalisés. Les chemins absolus, segments `..`, segments `.` et caractères de contrôle sont rejetés au profit du nom de fichier sûr. Les fichiers du bundle ne sont jamais interprétés comme des URL réseau pendant le décodage.

## 10. Évolution future

Une version 3 ne pourra être introduite que si :

- les invariants v2 ne suffisent plus ;
- le lecteur v1/v2 reste explicite ou une politique de fin de support est documentée ;
- un test de migration et de corruption accompagne le changement ;
- le rapport runtime et `project-status.json` sont mis à jour.
