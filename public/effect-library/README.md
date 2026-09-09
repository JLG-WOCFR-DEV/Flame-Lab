# Vignettes de la bibliothèque d’effets

Les fichiers `*.webp` sont des captures **explicites** du canvas WebGPU Volume3D,
hors boucle par frame. Ils sont produits par :

```bash
npm run effect-library:capture
```

Protocole : `effect-library-preview-v1` (voir `sidecar.json`). Caméra home,
profil Safe, reset de champs au clic, 2 s simulées (feu) / 8 s (fumée), gizmos
masqués le temps du still, pause, `canvas.toBlob` WebGPU (sans overlay HTML),
recadrage 192×108 sur le volume, WebP. Le dégradé CSS de la carte reste le
fallback si l’image manque.

Ces stills ne sont pas une preuve de déterminisme, ni une gate Windows/NVIDIA,
ni un couple `frozen-look-image-pair-v1`. Aucun badge « 60 FPS garanti ».
