# Politique CI active

## Niveau statique

Le workflow `static-contracts.yml` installe les dépendances avec `npm ci`, puis
exécute `validate:project` et le contrôle d’intégrité des sources. Les tests de
provenance utilisent Vite et certains tests comportementaux utilisent Three.js :
le terme « statique » ne signifie donc plus « sans dépendances npm ».
Le lockfile est obligatoire ; son absence fait échouer `npm ci`.
Node 22.16.0 est la cible ; les tests qui importent directement des `.ts` doivent
activer `--experimental-strip-types`, y compris le test de cadrage Planar2D.
Une validation locale sous Node 26 ne remplace pas ce contrôle.

Périmètre :

```text
syntaxe Node
artefacts WGSL
bindings
architecture
plan numérique
backend Volume3D
package policy
documentation
notices
lock upstream
intégrité
```

Il ne constitue pas une preuve d’exécution WebGPU.

## Build reproductible

Le `package-lock.json` versionné est l’autorité pour les deux workflows :

```bash
npm ci
npm run validate:project
npm run typecheck
npm run build
npm run integrity:check
```

L’absence de lockfile doit produire un échec explicite, pas un `npm install` implicite en CI.

## Intégrité des sources et du livrable

`npm run integrity:check` vérifie le `MANIFEST.sha256` versionné, sans le
régénérer en CI. Le périmètre source est défini une seule fois dans
`scripts/lib/integrity.mjs`, sans dépendance à Git ou aux ignore personnels.
Il inclut les nouvelles sources non encore indexées ; il exclut les sorties
locales documentées dans [REPRODUCIBILITY.md](REPRODUCIBILITY.md).
`.gitattributes` conserve les fins de ligne LF des textes au checkout.

Après le build, `reproducible-build.yml` copie `dist` dans un staging séparé et
produit un **second** `MANIFEST.sha256` à la racine de ce staging. Celui-ci
couvre tous les fichiers réguliers livrés, y compris cachés et manifestes
imbriqués. L’upload inclut les fichiers cachés du staging, conformément à
[l’option officielle de upload-artifact v4](https://github.com/actions/upload-artifact/blob/v4/action.yml).
Le dossier téléchargé contient donc `MANIFEST.sha256` et `dist/` ; servir `dist/`.
La génération de ce manifeste de livraison en CI est intentionnelle ; elle ne
remplace jamais la vérification du manifeste source revu.

Ne pas écrire de manifeste supplémentaire **dans** `dist` : cela invaliderait
l’ensemble exact des fichiers attestés par `dist/flame-lab-build.json`.
La provenance du build et les preuves GPU restent des contrôles distincts.
Un SHA-256 de fichiers prouve leur intégrité par rapport au manifeste fourni,
pas l’authenticité de sa provenance ni un résultat de performance.

`npm run integrity:behavior`, inclus dans `validate:project`, teste les
corruptions, ajouts, suppressions, chemins invalides et liens symboliques,
ainsi que les deux CLI sur des fixtures sans métadonnées Git.

## Shaders Slang

Une machine disposant d’une version pinée de `slangc` exécute :

```bash
npm run shader:build
git diff --exit-code -- shaders src/shaders/generated
```

La version et le checksum du compilateur doivent accompagner le résultat.

## Runtime GPU

Les tests navigateur WebGPU doivent être exécutés sur des machines identifiées. Chaque résultat indique : GPU, pilote, OS, navigateur, canvas, DPR, profil de grille, pression, ray steps, denoise et bloom.

Un runtime non disponible est `BLOCKED`, jamais `PASS`.
