# Three.js r185 — provenance verrouillée

Ce dossier verrouille la source utilisée pour le backend Volume3D alpha.

```text
tag: r185
commit: 2431a09f46f34c560bc8e44b33be0e567723d5b9
example blob: a5000018b4959053493463d3da197a41a141271e
license blob: 8ada2a5f982916b0ba4b7a0aa7de347587e745d7
```

Le fichier dérivé actif est `src/volume/VolumeFireEngine.ts`. La licence locale et les modifications sont décrites dans :

- `LICENSE.threejs` ;
- `PROVENANCE.md` ;
- `UPSTREAM_DELTA.md` ;
- `source.lock.json`.

Le snapshot HTML complet n’est pas embarqué, mais peut être récupéré et vérifié :

```bash
npm run upstream:fetch:three-fire
npm run upstream:check:required
```
