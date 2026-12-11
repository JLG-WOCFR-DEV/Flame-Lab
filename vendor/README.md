# Paquets vendorisés

## `three-0.188.0-dev.bbb0634.tgz`

Three.js r188 en développement. npm ne publie encore que r187.

- Source : `mrdoob/three.js`, branche `dev`, commit `bbb06340b3784fc611254e565448986413bdcbc9`
  (10 décembre 2026, dernier « Updated builds. », `REVISION = '188dev'`).
- Contenu : `build/`, `src/`, `examples/jsm/`, `package.json`, `LICENSE` et `README.md`,
  soit les `files` du paquet officiel. Version renommée `0.188.0-dev.bbb0634`,
  `scripts` et `devDependencies` retirés.
- SHA-256 : `36014a4ca67711e598d82719e13643da70348508cbb6125b2c89fe3ed0e748a0`.
- Reconstruction :

  ```bash
  git clone --filter=blob:none --no-checkout --depth 1 https://github.com/mrdoob/three.js three-dev
  cd three-dev
  git fetch --depth 1 --filter=blob:none origin bbb06340b3784fc611254e565448986413bdcbc9
  git sparse-checkout set --no-cone /build/ /src/ /examples/jsm/ /package.json /LICENSE /README.md
  git checkout bbb06340b3784fc611254e565448986413bdcbc9
  # version → 0.188.0-dev.bbb0634, scripts et devDependencies retirés, puis :
  npm pack
  ```

- `@types/three` reste à 0.187.0 (dernière publiée) : `GPUTimer` (r188) est typé
  localement dans `src/planar2d/components/FlameViewport.tsx`.
- Une fois r188 sur npm : `npm install three@0.188.0 --save-exact` (et `@types/three@0.188.0`
  s'il est publié), supprimer cette archive, puis remettre `three@0.188.0` dans
  `THIRD_PARTY_NOTICES.md` et `scripts/check-third-party-notices.mjs`.
