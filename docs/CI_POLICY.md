# Politique CI active

## Niveau statique

Le workflow `static-contracts.yml` ne nécessite pas d’installation npm :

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

Dès qu’un `package-lock.json` revu est disponible :

```bash
npm ci
npm run validate:project
npm run typecheck
npm run build
npm run integrity:check
```

L’absence de lockfile doit produire un échec explicite, pas un `npm install` implicite en CI.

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
