# Gate d’interopération Slang 3D

## 1. Question à trancher

Le backend volumétrique initial fonctionne en TSL parce que l’exemple Three.js r185 utilise directement les abstractions de textures 3D, compute et rendu du renderer. Le gate détermine si une partie du compute 3D peut être déplacée vers Slang/WGSL natif sans fragiliser l’intégration.

Le gate n’a pas pour objectif de démontrer que Slang est « meilleur ». Il doit fournir une décision mesurée : `KEEP_TSL`, `HYBRID` ou `MIGRATE_INCREMENTALLY`.

## 2. Prérequis

- baseline 2D verte ;
- parité 3D A1 obtenue ;
- backend 3D modularisé A2 ;
- ownership/lifecycle documentés ;
- version Three.js pinée ;
- tests de reset, resize et backend switch ;
- source Slang compilable par une version pinée de `slangc`.

## 3. Spike minimal

Créer un répertoire isolé :

```text
experiments/slang-volume-interop/
├── README.md
├── shader.slang
├── generated/shader.wgsl
├── SlangVolumeInterop.ts
├── metrics.schema.json
└── report.md
```

Le spike doit :

1. créer une texture 3D `rgba16float` avec le `GPUDevice` partagé ;
2. écrire dans cette texture depuis un compute shader Slang→WGSL ;
3. lire la même ressource dans un matériau/raymarch Three.js/TSL ;
4. éviter toute copie CPU et toute double allocation cachée ;
5. gérer reset, resize et dispose ;
6. survivre à dix recréations ;
7. exposer une vue diagnostic des slices ;
8. valider les modules avec `getCompilationInfo()` et error scopes.

## 4. Passe de référence

Ne pas commencer par la pression. Utiliser une passe locale et déterministe, par exemple :

```text
clear/fill 3D
ou
injection d’un motif analytique
ou
advection simplifiée sans ping-pong complexe
```

La passe doit produire un résultat comparable à une version TSL de référence.

## 5. Contrats à vérifier

### Device et ressource

- même identité de `GPUDevice` ;
- usages `STORAGE_BINDING | TEXTURE_BINDING` ;
- view dimension `3d` ;
- format compatible ;
- aucun wrapper qui crée une copie ;
- pas d’accès à une propriété privée Three.js sans adaptateur isolé.

### Bindings

- layouts explicites ;
- noms/indices documentés ;
- format/sampling cohérents ;
- limites de device vérifiées ;
- aucune hypothèse sur `float32-filterable` ou `shader-f16` sans feature gate.

### Lifecycle

- pas de commande soumise après destruction ;
- nouveau volume construit avant swap ;
- ancien volume détruit après fin d’usage ;
- chemin `device.lost` documenté ;
- pas de boucle d’animation orpheline.

## 6. Mesures

Comparer sur la même machine :

```text
temps de compilation/pipeline
CPU encode/submit
GPU pass
mémoire estimée
nombre de bind groups/pipelines
temps de reset/resize
complexité du code
surface d’API Three.js non publique
```

Le rapport distingue coût one-shot et coût par frame.

## 7. Compatibilité minimale

- Chrome/Edge sur Windows ;
- Safari sur Apple Silicon avant décision de production ;
- Chrome sur macOS recommandé ;
- Firefox quand WebGPU 3D est disponible dans la configuration cible.

Un seul navigateur réussi ne suffit pas à une migration globale.

## 8. Décision

### `KEEP_TSL`

Choisir si :

- l’interop nécessite une API privée fragile ;
- une copie GPU supplémentaire est imposée ;
- le lifecycle n’est pas fiable ;
- le gain est absent et le coût de maintenance élevé.

### `HYBRID`

Choisir si :

- quelques kernels locaux sont simples à migrer ;
- le rendu et certaines passes restent nettement plus sûrs en TSL ;
- l’adaptateur d’interop est public, petit et testé.

### `MIGRATE_INCREMENTALLY`

Choisir si :

- zéro-copie démontré ;
- API publique ou adaptateur stable ;
- parité et performance satisfaisantes ;
- Chrome/Safari validés ;
- le code Slang réduit réellement la duplication ou améliore la maintenance.

## 9. Ordre de migration en cas de Go

```text
clear/init
→ émission
→ advection dye/température
→ advection vitesse
→ divergence
→ pression
→ projection
→ diagnostics
```

Chaque passe est une PR réversible. Ne pas porter tout le solveur en une fois.

## 10. Stop conditions

- texture non visible sans copie ;
- erreur de validation non expliquée ;
- dépendance à un patch local Three.js ;
- divergence du résultat impossible à borner ;
- lifecycle instable ;
- absence de compilation Slang reproductible.
