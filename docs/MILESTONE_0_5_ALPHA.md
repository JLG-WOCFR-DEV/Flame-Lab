# Jalon 0.5.0-alpha.4 — migration conservatrice et outils de scène

## Résumé

`0.5.0-alpha.3` a introduit le document logique, le bundle binaire, l’autosave navigateur et la migration nearest-neighbour. `0.5.0-alpha.4` ferme les principales lacunes de ce socle :

- troisième politique de migration `conservative` ;
- métriques de masse avant/après ;
- bundle `.flame-scene` v2 avec SHA-256 par chunk ;
- compatibilité de lecture v1 ;
- historique logique undo/redo borné et coalescé ;
- analyse puis purge contrôlée des assets orphelins ;
- duplication et renommage des émetteurs ;
- rapport runtime `schemaVersion: 7`.

Le solveur VFX, le renderer volumétrique, les huit émetteurs, la timeline et Planar2D sont conservés.

## 1. Mode `conservative`

Le sélecteur de changement de grille propose maintenant :

```text
Réinitialiser les champs
Étirement nearest-neighbor
Conserver la masse de fumée
```

Le troisième mode traite séparément les canaux :

```text
dye.r — densité de fumée
└── remap finite-volume séparable par recouvrement physique des cellules
   └── correction résiduelle pour égaler la masse globale source

dye.g / dye.b / dye.a — température, âge, auxiliaire
└── interpolation trilineaire bornée par les huit voisins

velocity.xyz
└── interpolation trilineaire bornée par les huit voisins
```

La masse mesurée est :

\[
M = \sum_{i=1}^{N} \rho_i\,\frac{L_xL_yL_z}{N_xN_yN_z}
\]

Le transfert produit un `VolumeFieldMigrationReport` contenant grilles, tailles monde, masse source, masse cible avant/après correction, erreurs relatives, plages de densité/température, vitesse maximale et compteurs de bornage.

### Portée exacte

Le terme conservatif signifie uniquement :

> préservation approchée de la masse intégrée globale de fumée après quantification RGBA16F.

Il ne signifie pas :

- conservation locale cellule par cellule ;
- conservation de quantité de mouvement ;
- conservation d’énergie ;
- conservation du spectre turbulent ;
- reconstruction d’une solution CFD équivalente.

Les domaines source et cible sont traités comme co-centrés. Une réduction drastique de volume peut augmenter la densité moyenne afin de conserver la masse globale.

## 2. Bundle `.flame-scene` v2

Le document logique reste de `schemaVersion 1`. Le conteneur portable passe à :

```text
VOLUME_SCENE_BUNDLE_VERSION = 2
```

Chaque descripteur de payload contient :

```json
{
  "offset": 0,
  "length": 1234,
  "sha256": "64 caractères hexadécimaux"
}
```

Les checksums couvrent :

- chaque fichier d’asset ;
- le champ velocity optionnel ;
- le champ dye optionnel.

Le décodeur vérifie le SHA-256 après validation structurelle du manifest et avant mutation du `SceneAssetStore`. Un bit modifié dans le payload provoque un rejet explicite.

### Compatibilité

- export : toujours v2 ;
- import : v2 avec checksum obligatoire ;
- import historique : v1 accepté sans checksum ;
- version inconnue : rejetée.

L’implémentation SHA-256 est incrémentale et sait lire un `Blob` en streaming. Elle n’exige pas de charger une seconde copie complète du fichier dans un seul `ArrayBuffer` uniquement pour le hash.

## 3. Historique logique

L’application configure `VolumeSceneHistory` avec une capacité de 64 checkpoints. Il sépare :

```text
past
current document
future
```

Les interactions continues peuvent être coalescées par clé et fenêtre temporelle. Le premier état avant une série de sliders est conservé ; les événements intermédiaires n’ajoutent pas des dizaines de snapshots identiques.

Les actions couvertes incluent :

- contrôles globaux ;
- domaine ;
- profil et mode de migration ;
- ajout, retrait, duplication et renommage ;
- sélection des surfaces combustibles ;
- paramètres et timeline ;
- déplacement d’émetteur ;
- presets, nouvelle scène, import et restauration locale ;
- import de scène et restauration navigateur.

### Décision de coût

L’historique ne capture pas les champs GPU. Undo/redo :

```text
restaure document + assets
→ réinitialise velocity/dye/pression/accumulateurs
```

Cette décision évite plusieurs dizaines ou centaines de MiB par entrée d’historique.

## 4. Garbage collection des assets

Les imports supprimés de la scène peuvent rester dans la mémoire de session ou IndexedDB. Le nouveau workflow est explicitement en deux phases.

### Analyse

```text
scène active
+ autosave navigateur
+ branche undo
+ branche redo
+ protections supplémentaires
→ ensemble des assetId référencés
→ comparaison avec mémoire + IndexedDB
→ rapport sans suppression
```

Le rapport expose nombre de fichiers, taille, présence mémoire/persistée et IDs orphelins.

### Confirmation

La seconde action :

1. réanalyse les références ;
2. intersecte les nouveaux orphelins avec les IDs attendus de la première analyse ;
3. supprime d’abord IndexedDB dans une transaction ;
4. ne retire la copie mémoire que si la suppression persistante a réussi ou si l’asset n’était pas persisté ;
5. retourne IDs supprimés, échecs et octets libérés.

Cette garde empêche la suppression d’un asset devenu de nouveau référencé entre l’analyse et la confirmation.

## 5. Duplication et renommage

Chaque émetteur dispose maintenant de :

```text
Dupliquer
Renommer
```

Le nom est normalisé, limité et rendu unique. La duplication d’une théière recrée sa géométrie. La duplication d’un import reparcourt les fichiers sources associés à son `assetId`, afin que les deux instances possèdent des objets Three.js distincts et puissent être détruites indépendamment.

La duplication conserve :

- sélection des primitives ;
- réglages d’émission ;
- lifecycle/timeline ;
- transform, avec un décalage spatial contrôlé ;
- référence au même lot d’assets persisté.

## 6. Rapport runtime schema 7

Le rapport ajoute :

```text
bundle v2 et compatibilité v1
SHA-256 par chunk
mode reset/stretch/conservative
rapport de migration complet
historique logique
politique de purge des assets
limites de conservation
```

Le rapport continue de distinguer métriques CPU et timestamps GPU optionnels. Aucune télémétrie distante n’est envoyée.

## 7. Tests ajoutés

```bash
npm run checksum:behavior
npm run scene-history:behavior
npm run asset-gc:behavior
npm run field-migration:behavior
npm run scene:behavior
```

Les cas couvrent :

- vecteurs SHA-256, mises à jour incrémentales et Blob streaming ;
- corruption d’un payload v2 ;
- metadata de checksum invalide ;
- lecture d’un bundle v1 ;
- remap finite-volume, changement de grille et de volume monde ;
- erreur de masse avant/après quantification ;
- historique borné, coalescing et isolation des clones ;
- références d’assets des branches undo/redo ;
- analyse, purge et liste attendue d’orphelins.

## 8. Invariants conservés

- un `GPUDevice` partagé par backend ;
- aucune texture dans React state ;
- aucun readback de volume par frame ;
- pression et accumulateurs non persistés ;
- huit émetteurs maximum ;
- une résolution atomique commune par sous-pas ;
- import local sans URL réseau ;
- Planar2D Slang/WGSL préservé ;
- arrêt d’émission distinct d’une extinction physique.

## 9. Limites

- validation runtime navigateur non exécutée ;
- `copyTextureToBuffer`, `queue.writeTexture`, IndexedDB et atomiques à valider sur GPU réel ;
- migration conservatrice globale seulement ;
- quantification `rgba16float` ;
- aucune collision/voxelisation ;
- aucune combustion fuel/O₂ ;
- aucun lockfile ni build reproductible dans cet environnement.

## 10. Prochaine gate

Le prochain jalon n’ajoute pas immédiatement une nouvelle physique. `0.5.1` doit produire :

```text
package-lock.json
npm ci
typecheck réel
build Vite
baseline Windows 11 + Chrome + NVIDIA
captures Safe/Balanced/Reference
rapports CPU/GPU
round-trip bundle v2 et IndexedDB
stabilité de dix minutes
```
