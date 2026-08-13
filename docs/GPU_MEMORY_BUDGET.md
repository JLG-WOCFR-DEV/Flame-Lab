# Budget mémoire GPU

Les valeurs ci-dessous sont des estimations structurelles. Elles ne constituent pas une mesure de VRAM réelle du navigateur ou du pilote.

## Planar2D

Pour `512 × 512`, le total brut des textures principales reste proche de **~24 Mio** (estimation structurelle) : vitesses MAC ping-pong, scalaires, scratch BFECC, pression multigrille, SDF, divergence, curl, réduction CFL et sortie HDR.

## Volume3D

Le calcul prudent additionne :

```text
6 volumes RGBA16F (velocity ×2, dye ×2, curl, scratch MacCormack)
3 volumes r32float (pression A/B, divergence) — r16float n’est pas storage-capable
accumulateur atomique uint32 densité/température
buffers surfaciques position/normale
trois champs collision RGBA8
marge de 65 % sur les volumes pour le rendu et les ressources auxiliaires
```

Les trois champs collision consomment désormais **12 octets par voxel collision** :

```text
solid-field-rgba8        4 octets
solid-geometry-rgba8     4 octets
solid-apertures-rgba8    4 octets
```

| Profil | Grille volume | Grille collision | Volumes | Atomiques | Surfaces | Collisions | Budget prudent |
|---|---:|---:|---:|---:|---:|---:|---:|
| Safe | `64×64×128` | `40×40×80` | 30,00 Mio | 4,00 Mio | 0,13 Mio | 1,46 Mio | **55,09 Mio** |
| Balanced | `80×80×160` | `48×48×96` | 58,59 Mio | 7,81 Mio | 0,25 Mio | 2,53 Mio | **107,27 Mio** |
| Reference | `100×100×200` | `64×64×128` | 114,44 Mio | 15,26 Mio | 0,50 Mio | 6,00 Mio | **210,59 Mio** |
| High | `128×128×256` | `80×80×160` | 240,00 Mio | 32,00 Mio | 1,00 Mio | 11,72 Mio | **440,72 Mio** |

Commande reproductible :

```bash
npm run memory:estimate
```

## Mémoire CPU temporaire

La voxelisation peut allouer temporairement :

- triangle soup `Float32Array` ;
- occupation, surface, boundary et validité ;
- distance carrée `Float64Array` ;
- distance signée et normales `Float32Array` ;
- trois payloads RGBA8 ;
- files et tableaux de travail du flood-fill et de l’EDT.

La transformée euclidienne remplace la propagation Manhattan mais ajoute un tableau `Float64` à la taille du champ. La fermeture morphologique et l’analyse des composantes ajoutent aussi des masques, files et tableaux `visited` temporaires. Le profil High doit donc être mesuré sur la machine cible avant d’augmenter les limites.

## Cache collision CPU

Le cache LRU n’est pas inclus dans le budget GPU. Il conserve des copies CPU des trois payloads RGBA8 et des métriques. Son budget est calculé selon le profil, puis borné entre **32 et 128 Mio**.

Une restauration clone à nouveau les payloads avant publication. Pendant un court intervalle, une entrée peut donc coexister avec sa copie de sortie et les buffers d’upload. Le budget LRU limite les entrées conservées, mais ne représente pas le pic total de RAM du processus.

Le cache est session-local, non persistant et vidé avec le client.

## Exports et migrations

Un export avec champs ou une migration de profil déclenchée par l’utilisateur ajoute temporairement :

- un buffer CPU aligné pour `velocity` ;
- un buffer CPU aligné pour `dye` ;
- les données resamplées ;
- le Blob du bundle portable.

Aucun readback volumique n’est exécuté par frame.

## Non inclus

Les estimations ne couvrent pas précisément :

- render targets de la scène et du volume ;
- shadow maps ;
- blur, bloom et historique éventuel ;
- caches pipelines et samplers ;
- duplication interne du pilote ;
- ressources des modèles GLTF ;
- mémoire IndexedDB ;
- overhead du navigateur.


Le mode géométrique 2× utilise au minimum un tableau CPU/Worker transitoire contenant huit sous-voxels par voxel collision. Cette valeur ne représente pas le pic Worker : remplissage, morphologie et composantes peuvent ajouter plusieurs tableaux `Uint8Array` ainsi qu’une file `Int32Array`. Ces allocations CPU ne sont pas comptées dans les textures GPU permanentes.
