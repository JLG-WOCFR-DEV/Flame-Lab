# Émetteur de surface pondéré par aire

**Statut :** première implémentation livrée dans `0.4.0-alpha.4`.

La spécification détaillée et les limites d’import se trouvent dans [`GLTF_IMPORT_AND_SURFACE_EMITTER.md`](GLTF_IMPORT_AND_SURFACE_EMITTER.md).

## Contrat central

À aire, paramètres et transform équivalents, deux tessellations d’une même surface doivent produire un débit total et une distribution spatiale comparables. Le nombre de sommets ou de triangles ne doit pas être le facteur de débit.

## Pipeline actif

```text
GLB/GLTF local
→ inspection mesh/groupe/matériau
→ aire par triangle dans l’espace racine normalisé
→ CDF d’aires
→ tirage barycentrique déterministe
→ StorageBufferAttribute positions/normales
→ TSL compute par point
→ atomiques uint32 point fixe par voxel
→ résolution vers dye A
```

## Choix alpha.4

- prétraitement CPU à l’import et au changement de sélection ;
- CDF et recherche binaire, plutôt qu’alias table ;
- nombre fixe de points surfaciques par profil ;
- débit normalisé par le nombre de points ;
- seed déterministe ;
- pas de reconstruction par frame ;
- pas de masque UV ;
- jusqu’à huit émetteurs partageant les buffers et l’accumulateur.

## Tests

La fixture `public/fixtures/surface-emitter-regression.gltf` et `npm run emitter:check` comparent un panneau de 2 triangles et un panneau de 126 triangles de même aire. Les contrôles vérifient aire, centroïde et distribution par quadrants.
