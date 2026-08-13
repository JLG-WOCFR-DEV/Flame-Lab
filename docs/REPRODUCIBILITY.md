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
npm run preview
```

Pour la chaîne shader :

```bash
SLANGC=/path/to/slangc npm run shader:build
git diff --exit-code -- src/shaders/generated
```
