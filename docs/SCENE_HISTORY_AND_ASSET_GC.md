# Historique logique et garbage collection des assets

## 1. Objectif

Le document de scène doit pouvoir être annulé et rétabli sans dupliquer les champs volumétriques, tandis que les assets importés ne doivent pas être supprimés tant qu’une branche de l’historique peut encore les restaurer.

Les deux sous-systèmes sont donc liés par leurs références d’`assetId`, mais séparés dans leur implémentation :

```text
VolumeSceneHistory
└── documents logiques clonés

SceneAssetStore
└── fichiers mémoire + IndexedDB

Purge
└── union des références courantes, autosave, undo et redo
```

## 2. Historique logique

L’application utilise une capacité de 64 checkpoints. Chaque entrée contient :

- un clone profond du document ;
- un libellé utilisateur ;
- une empreinte JSON indépendante de `appVersion` et `savedAt`.

Les champs GPU, les objets Three.js et les fichiers ne sont pas copiés dans une entrée.

### Coalescing

Une interaction continue peut fournir :

```ts
{
  key: 'emitter:abc:settings:temperature',
  coalesceMs: 500
}
```

Le premier état avant le geste est conservé. Les événements suivants dans la fenêtre ne créent pas d’entrée supplémentaire. Après expiration, un nouveau checkpoint peut être créé.

### Navigation

```text
undo
├── pop past
├── push document courant dans future
└── restaurer target

redo
├── pop future
├── push document courant dans past
└── restaurer target
```

La mutation des stacks est validée avant la restauration. Si la restauration échoue, l’application remet les stacks dans leur état antérieur.

### Couverture applicative

L’historique couvre :

- contrôles globaux et domaine ;
- profil et mode de migration ;
- ajout, retrait, duplication et renommage ;
- sélection de surfaces et paramètres ;
- lifecycle et timeline ;
- transform d’un émetteur, capturé au début du drag ;
- presets, nouvelle scène, import et restauration locale.

Le clear des champs n’est pas un changement logique et n’est pas ajouté à l’historique.

### Champs GPU

Undo/redo restaure la scène avec `fieldMigrationMode: reset`. Cela garantit un coût borné et évite une capture de plusieurs dizaines ou centaines de MiB par interaction.

## 3. Références d’assets

`VolumeSceneHistory.getDocuments()` retourne les documents des branches `past` et `future`. La purge ajoute leurs `assetId` aux références protégées, avec :

- le document courant ;
- l’autosave navigateur ;
- les protections explicites éventuelles.

Un asset nécessaire uniquement à un redo reste donc protégé.

## 4. Analyse des orphelins

`SceneAssetStore.analyzeGarbageCollection()` construit un inventaire de :

- bundles connus en mémoire ;
- bundles présents dans IndexedDB lorsque la base est disponible ;
- nombre de fichiers ;
- taille totale ;
- date de création ;
- état mémoire/persisté.

L’analyse compare cet inventaire à l’ensemble des références et produit un `SceneAssetGarbageCollectionReport` sans supprimer quoi que ce soit.

## 5. Confirmation en deux phases

La purge est volontairement non immédiate.

### Phase A — aperçu

```text
Analyser les assets orphelins
→ afficher IDs, fichiers et octets
→ mémoriser expectedOrphanIds
→ aucune suppression
```

### Phase B — confirmation

```text
recalculer les références
→ refaire l’analyse
→ currentOrphans = orphelins après réanalyse
→ candidats = currentOrphans ∩ expectedOrphanIds
→ supprimer IndexedDB
→ supprimer mémoire seulement si autorisé
```

Ce double contrôle protège contre :

- un undo effectué entre les deux clics ;
- une restauration d’autosave ;
- un import réutilisant le même `assetId` ;
- un nouvel orphelin apparu après l’aperçu ;
- une transaction IndexedDB échouée.

## 6. Sémantique des erreurs

Si IndexedDB est indisponible :

- les assets purement mémoire peuvent être supprimés ;
- un asset connu comme persistant n’est pas présenté comme supprimé si la transaction ne peut pas être confirmée ;
- le rapport distingue `deletedAssetIds` et `failedAssetIds`.

La disponibilité de la base est un état de diagnostic, pas une preuve que tous les navigateurs acceptent le quota demandé.

## 7. Duplication et renommage

Le renommage :

- supprime les caractères de contrôle ;
- compacte les espaces ;
- limite à 240 caractères ;
- conserve un fallback non vide.

La duplication :

- crée un nouvel ID et un slot distinct ;
- produit un nom unique ;
- copie réglages, surfaces, lifecycle, timeline et transform ;
- décale la position ;
- recrée la géométrie de théière ou reparcourt les fichiers source de l’import ;
- conserve le même `assetId` pour éviter de dupliquer les fichiers dans IndexedDB.

## 8. Tests

`npm run scene-history:behavior` vérifie :

- capacité bornée ;
- coalescing ;
- isolation des clones ;
- undo/redo ;
- labels ;
- références d’assets des deux branches.

`npm run asset-gc:behavior` vérifie :

- calcul des orphelins ;
- tailles et compteurs ;
- filtrage des IDs invalides ;
- intersection avec `expectedOrphanIds` ;
- protection d’un asset redevenu référencé.

Les transactions IndexedDB réelles restent à valider dans Chrome/Edge, Safari et Firefox.
