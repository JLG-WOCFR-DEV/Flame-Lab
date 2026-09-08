# Reproductibilité

## 1. Trois couches à verrouiller

### Dépendances JavaScript

- versions exactes dans `package.json` ;
- `package-lock.json` créé et revu après une installation locale réussie ;
- `npm ci` ensuite ;
- Node défini par `.nvmrc`, `engines` et rapports CI ;
- aucun gestionnaire alternatif.

### Shaders

- `.slang` = source canonique des kernels custom ;
- `.wgsl` = artefacts versionnés ;
- version et checksum de `slangc` consignés ;
- compilation atomique ;
- dépôt sans diff après régénération ;
- bindings vérifiés entre Slang, WGSL et TypeScript.

### Upstream volumétrique

- tag, commit et Git blob SHA verrouillés dans `references/upstream/threejs-r185/source.lock.json` ;
- fetch par script ;
- copie source immuable ;
- adaptations locales séparées ;
- licence et notice conservées.

## 2. Environnement de benchmark

Chaque rapport contient :

```text
commit application
commit/tag upstream
OS
CPU/RAM
GPU/VRAM ou mémoire unifiée
pilote
navigateur/version
Node/npm
Three.js
slangc
résolution canvas/DPR
mode énergie
backend
profil qualité
seed
fixed timestep
warmup et durée
```

## 3. Déterminisme

Le moteur temps réel ne sera pas bit-identique entre GPU. Pour rendre les comparaisons utiles :

- fixed timestep ;
- seed explicite pour le bruit/échantillonnage ;
- caméra et transform stockés ;
- mêmes paramètres ;
- frame ou temps simulé cible ;
- warmup défini ;
- pas de quality adaptation pendant une capture de référence ;
- comparaison sur la même machine pour les seuils serrés.

Niveaux de déterminisme :

```text
D0 aucun engagement
D1 preset/caméra/seed reproductibles qualitativement
D2 métriques bornées sur même GPU/navigateur
D3 cas numérique offline déterministe dans une tolérance
```

## 4. Presets et migrations

Les presets utilisent un `schemaVersion`. Une modification de structure ajoute une migration pure et testée. Ne pas réinterpréter silencieusement une valeur existante.

## 5. Artefacts de preuve

```text
artifacts/
├── baseline/<date>/
├── visual-parity/<id>/
├── benchmarks/<machine>/<commit>/
└── numerical/<case>/<commit>/
```

Chaque capture possède un sidecar JSON. Chaque rapport référence les hashes des artefacts non committés.

## 6. Protocole de montée de version

Une montée de Three.js, React, Vite, TypeScript ou Slang est une PR dédiée :

1. baseline avant ;
2. changelog/API diff ;
3. update ;
4. build et tests ;
5. comparaison visuelle/performance ;
6. migration documentée ;
7. rollback simple.

Ne pas mettre à jour plusieurs couches GPU dans la même PR.

## 7. Fichiers générés

Sont générés mais versionnés :

```text
src/shaders/generated/*.wgsl
MANIFEST.sha256
package-lock.json après baseline
```

Sont générés et non versionnés par défaut :

```text
node_modules/
dist/
.shader-build/
artifacts/ lourds
references/upstream/.../source/ tant que la PR de provenance n’est pas ouverte
```

## 8. Reproduction minimale

```bash
npm ci
npm run validate:project
npm run typecheck
npm run build
portly status --json
# Réutiliser le serveur sain du projet ; sinon le démarrer via Portly.
```

Pour la chaîne shader :

```bash
SLANGC=/path/to/slangc npm run shader:build
git diff --exit-code -- src/shaders/generated
```

## 9. Deux périmètres d’intégrité

### Sources du dépôt

Après revue des changements et avant de préparer un livrable :

```bash
npm run integrity:write
npm run integrity:check
```

Le manifeste racine conserve le format `SHA256  chemin/relatif` et est trié
par chemin. Les mêmes octets produisent le même manifeste. Il est vérifiable
dans une copie source sans `.git` ni `node_modules`, sur Node seul.
Les fins de ligne des textes sont fixées à LF par `.gitattributes` ; aucune
normalisation n’a lieu pendant le hashing. Les binaires sont hashés tels quels.

Exclusions **à la racine** : `.git`, `node_modules`, `dist`, `release-electron`,
`.vite`, `.shader-build`, `coverage`, `artifacts`, `output`, `.playwright-cli`,
`.impeccable`. Sous `validation-artifacts`, seul `README.md` est une source.
Les `.DS_Store`, fichiers `*.log` et `*.tsbuildinfo` sont exclus ; les dossiers
`references/upstream/threejs-r185/.source.tmp-*` le sont aussi.
Le manifeste racine ne se hashe pas lui-même. Les sources imbriquées telles que
`src/output/example.ts` restent contrôlées. Cette politique est explicite et
indépendante de `.gitignore`, de `.git/info/exclude` et de la configuration Git
personnelle ; toute nouvelle sortie locale exige une décision de périmètre.

Les fichiers manquants, supplémentaires ou altérés dans ce périmètre font
échouer le contrôle. La CI vérifie ce manifeste sans le réécrire. Les binaires
Electron et les rapports locaux autrefois présents dans ce fichier sont
conservés sur disque, mais ne sont plus présentés comme des sources clonables.

### Dossier livrable exact

Utiliser un staging **neuf**, distinct de la racine du dépôt, contenant seulement
les fichiers à distribuer. Exemple pour le build web déjà produit :

```bash
staging_dir=$(mktemp -d /tmp/flame-lab-delivery.XXXXXX)
cp -R dist "$staging_dir/dist"
npm run integrity:package:write -- "$staging_dir"
npm run integrity:package:check -- "$staging_dir"
```

Le second manifeste est écrit **à côté de** `dist`, pas dedans. Distribuer le
dossier staging entier. Après extraction, vérifier avec les scripts du dépôt :

```bash
npm run integrity:package:check -- /chemin/vers/le/dossier-extrait
```

Le mode package ne reprend aucune exclusion des sources : fichiers cachés,
logs, binaires, rapports et manifestes imbriqués sont inclus. Seul son propre
`MANIFEST.sha256` racine est exclu. Les dossiers vides, droits Unix et dates ne
font pas partie de ce format. Les fichiers sont hashés en flux pour ne pas
charger une archive entière en mémoire. Ne pas modifier le staging pendant
la génération, la vérification ou l’archivage.

Les deux modes refusent explicitement les liens symboliques et fichiers non
réguliers, les chemins ambigus/absolus/traversants, doublons et manifestes vides.
Pour macOS, placer les ZIP/DMG produits par le packager dans le staging ; ne pas
passer une `.app` dépliée contenant des liens de frameworks. Ne pas suivre ou
aplatir silencieusement ces liens. Le mode package refuse de cibler la racine
du dépôt, même via un alias de son chemin.

Cette séparation ne remplace ni `flame-lab-build.json`, ni les checksums de
bundles `.flame-scene`, ni les manifests de campagnes Windows/NVIDIA.
