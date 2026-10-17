# Vignettes de la bibliothèque d’effets

Les fichiers `*.webp` sont des captures **explicites** du canvas WebGPU Volume3D,
hors boucle par frame. Ils sont produits par :

```bash
npm run effect-library:capture
```

Protocole : `effect-library-preview-v2` (voir `sidecar.json`). Le script exige
un build desktop courant, charge chaque recette depuis une scène vide et
contrôle sa source. Bake de 48 images à 16 images/s, temps simulé fixe et
caméras de `src/workbench/effectLibraryFrames.ts` ; départ à 3 s pour Bougie, Torche et Braise,
6 s pour Brasier et Foyer, 8 s pour Fumée froide et 9 s pour Panache. Profil Safe fixe, 128 pas et rendu 1,
moyenne temporelle désactivée, repères d’édition masqués. Master moteur 1024²,
poster WebP 640² et atlas 2048×1536, tuiles 256². Les quatre dernières images
de l’atlas sont fondues vers la première pour le raccord ; les PNG bruts
conservent les états simulés. Budgets : 100 Kio par poster et 1 Mio par atlas.

`--only=id,... --stage-only` prépare une sélection sans remplacer les fichiers
publics. Le script refuse une source héritée de la carte précédente ou des
réglages d’émission différents de ceux capturés. Les empreintes, dimensions,
temps, réglages et reçus de compilation sont consignés ; une capture partielle
conserve les reçus et fichiers des autres cartes. Le dégradé CSS reste le
fallback si l’image manque.

Les six autres effets ont été recapturés après recalibrage le 17 octobre 2026.
Torche, Brasier et Foyer ont ensuite été recapturés avec leurs vues rapprochées ;
les quatre autres cartes gardent leurs médias et leurs reçus.
Foyer a ensuite été recapturé seul pour son cœur plus lumineux, à source et intensité inchangées.
La Bougie conserve ses deux médias et son reçu, retenus par l’utilisateur.
Le build d’en-tête historique et les `captureBuild` par entrée gardent leur
portée d’origine ; `latestCaptureBuild` identifie la nouvelle série avant
remplacement des médias. Le hash complet des sources change ensuite avec
ces fichiers publics ; ce remplacement ne change ni le code ni les modèles.

Ces stills ne sont pas une preuve de déterminisme, ni une gate Windows/NVIDIA,
ni un couple `frozen-look-image-pair-v1`. Aucun badge « 60 FPS garanti ».
