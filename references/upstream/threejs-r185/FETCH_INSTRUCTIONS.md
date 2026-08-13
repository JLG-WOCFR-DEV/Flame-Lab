# Fetch vérifié — Three.js r185 `webgpu_volume_fire`

Le backend local est déjà adapté, mais le snapshot HTML upstream complet n’est pas embarqué dans le paquet. Le lock permet de le récupérer sans utiliser `latest` ou `dev`.

## Révision

```text
repository: https://github.com/mrdoob/three.js
tag: r185
commit: 2431a09f46f34c560bc8e44b33be0e567723d5b9
example: examples/webgpu_volume_fire.html
example Git blob SHA-1: a5000018b4959053493463d3da197a41a141271e
license Git blob SHA-1: 8ada2a5f982916b0ba4b7a0aa7de347587e745d7
```

## Commandes

```bash
npm run upstream:check
npm run upstream:fetch:three-fire
npm run upstream:check:required
```

Le script télécharge uniquement les URL du lock, vérifie les Git blobs, écrit atomiquement dans `source/` et produit `FETCHED_MANIFEST.json`.

Après un fetch réussi :

1. conserver `source/` immuable ;
2. ajouter les SHA-256 à `PROVENANCE.md` et `THIRD_PARTY_NOTICES.md` ;
3. exécuter `npm run notices:check` ;
4. régénérer le manifeste d’intégrité.
