# Validation — 0.4.0-alpha.4

## Résultat global

Le jalon est **validé statiquement**, y compris le test statistique de l’émetteur surfacique et l’intégrité de la fixture. Il n’est pas encore validé comme build npm ni comme runtime WebGPU réel dans l’environnement de génération.

## Contrôles exécutés

### Planar2D

- 20 artefacts WGSL présents ;
- contrats de bindings ;
- architecture MAC/BFECC/multigrille/CFL/SDF ;
- plan numérique et dispatches par défaut ;
- absence de readback applicatif par frame.

### Volume3D

- huit volumes `RGBA16F` ;
- même `GPUDevice` entre runtime et Three.js ;
- douze familles de passes TSL ;
- trois passes de clear/résolution atomique ;
- coupes `XY/XZ/YZ` et sept champs ;
- capture PNG ;
- timestamp queries optionnelles et protection générationnelle ;
- rapport JSON schema 3 ;
- lifecycle async et destruction des modèles remplacés.

### Import et surface

- présence de `GLTFLoader.parseAsync()` ;
- Meshopt ;
- allowlist locale et blocage des schémas externes, des URI `blob:` du modèle et des URL protocol-relative ;
- messages de ressource locale manquante ;
- base locale dérivée du dossier racine et présence du sélecteur de dossier ;
- détection Draco/KTX2 requis ;
- inspection par mesh/groupe/matériau ;
- calcul d’aire avec transformations relatives ;
- CDF et barycentriques uniformes ;
- limites de `256` fichiers, `256 MiB`, `10 000` objets, `2 048` primitives et `500 000` triangles ;
- `StorageBufferAttribute` positions/normales ;
- atomiques `uint32` point fixe ;
- plafonds anti-overflow ;
- borne analytique avec les maxima UI : `1 365 333 333` unités fixes pour la densité et `819 200 000` pour la température, sous `uint32 max = 4 294 967 295` même si tous les points convergent vers un voxel ;
- import transactionnel ;
- fixture glTF intégrée avec 2 et 126 triangles ;
- décodage du buffer base64, validation des accessors, des indices, des aires égales à 4 et des comptes triangulaires réels.

### Régression statistique

`npm run emitter:check` effectue `80 000` tirages pour chaque tessellation d’un carré unité. Il contrôle :

- aire cumulative égale à 1 ;
- centroïde proche de `(0,5 ; 0,5)` ;
- quatre quadrants proches de 25 % ;
- écart coarse/dense sous les tolérances ;
- présence des contrats d’import et d’atomiques dans le code.

### Dépôt

- syntaxe de `16` scripts Node ;
- parsing de `4` fichiers JSON et `7` fichiers YAML actifs ;
- transpilation syntaxique de `23` sources TypeScript/TSX avec TypeScript 5.8.3 ;
- contrôle de cohérence strict avec déclarations temporaires, sans le présenter comme un typecheck npm ;
- génération déterministe de la fixture : hash identique avant/après régénération ;
- liens locaux des documents actifs ;
- notices et provenance Three.js ;
- manifeste SHA-256 de `198` fichiers, le manifeste étant le 199e fichier ;
- extraction et revalidation de l’archive finale.

## Contrôles non exécutés

Les éléments suivants ne doivent pas être présentés comme validés :

- `npm install` et création de `package-lock.json` ;
- typecheck avec les véritables types npm ;
- build Vite ;
- compilation TSL réelle par le navigateur ;
- import visuel d’un GLB/GLTF ;
- fonctionnement Meshopt sur un asset compressé ;
- atomiques sur GPU réel ;
- capture PNG réelle ;
- timestamp queries réelles ;
- framerate et mémoire VRAM ;
- Chrome/Edge, Safari et Firefox ;
- compilation Slang du backend Planar2D.

La dernière tentative `npm install --package-lock-only --ignore-scripts --no-audit --no-fund` a dépassé le délai de 45 secondes. Les tentatives antérieures avaient reçu `E503 Service Temporarily Unavailable` et `EAI_AGAIN`.

## Procédure locale obligatoire

```bash
npm install
npm run validate:project
npm run typecheck
npm run build
npm run dev
```

Puis :

1. utiliser **Charger la fixture 2 / 126 triangles**, puis répéter l’essai par import manuel de `public/fixtures/surface-emitter-regression.gltf` ;
2. tester séparément le panneau 2 triangles et le panneau 126 triangles ;
3. comparer rapports et captures après reset identique ;
4. importer un GLB simple, un GLTF avec `.bin`/images et un asset Meshopt ;
5. vérifier les erreurs Draco, KTX2, ressource manquante et URL distante ;
6. tester sélection vide, totale et partielle ;
7. changer le nombre d’échantillons ;
8. déplacer rapidement le modèle et surveiller les erreurs GPU ;
9. basculer les profils et les backends ;
10. exécuter au moins dix minutes sans croissance mémoire anormale.

## Critère de promotion

La promotion vers `0.4.1` exige : lockfile, build reproductible, captures de référence et au moins une session WebGPU documentée pour Safe, Balanced et Reference.
