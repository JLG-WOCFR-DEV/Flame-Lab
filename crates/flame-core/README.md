# Flame Core — fondation native C40

Six recettes visuelles, quatre tiers, Rust stable et wgpu 30.0.1. Le moteur
TypeScript reste la référence et le studio par défaut. Le rendu demeure celui
de S1 : fond constant, occupation, lumière, raymarch et composition ACES,
sans décor, bloom ni accumulation temporelle. Sa parité complète relève de C41–C44.

- `context` : exigences du device, limites WebGPU core et timestamps explicites.
- `field` : textures 3D, formats, champs A/B/C et hiérarchie de pression.
- `pipeline` : registre WGSL embarqué par `include_str!`, bind groups et ordre
  des dispatches ; constantes de domaine spécialisées à la construction.
- `grid` : budgets S/M/L/XL, cellules cubiques et plan multigrille.
- `recipe` : données TS désérialisées par serde, uniformes et sources.
- `sim` : pas, horloge fixe, outils, obstacles, reset, reconstruction et destruction.
- `cpu` : références indépendantes, dont un pas complet avec stores RGBA16F.
- `render` (C41) : lumière, raymarch, temporel, bloom et composition ACES ; `render_cpu` en porte les miroirs.
- `scene` (C42) : fond, sol, lumières et décors (`set_props`, glTF natif), couleur linéaire et profondeur pour la composition.
- `gpu` garde les imports du banc S1.

```rust,ignore
let mut core = Core::for_recipe(device, queue, format, "bois", Tier::M)?;
core.set_tool_brushes(&brushes)?; // sources de recette + places restantes sur 8
core.set_obstacle_mask(&mask)?; // union max avec les solides analytiques
core.step(); // exactement 1/60 s ; aucune lecture GPU
core.advance(interval_seconds)?; // au plus deux sous-pas, abandon de la dette
core.reset(); // efface immédiatement les champs, conserve sources et masque
core.set_obstacle_mask(&[])?; // retire le masque externe
core.reconfigure("lance", Tier::S)?; // même device, nouvelle grille, outils/masque retirés
core.dispose(); // idempotent ; Drop libère aussi les handles
```

`reconfigure` construit avant de remplacer l'instance ; les anciennes textures
sont détruites après l'échange. Aucun device de remplacement n'est demandé.
La hiérarchie d'obstacles est calculée sur CPU lors d'un changement structurel,
jamais par frame. Les entrées sont bornées avant l'allocation des textures.
Les mesures et copies de champs/images restent des opérations explicites du banc.
Les requêtes timestamp sont résolues et lues après la fenêtre de mesure.

```sh
npm run rust:export                  # régénère les recettes/cas depuis TS
npm run rust:check                   # dérive, fmt, tests CPU, clippy natif/wasm
npm run rust:gpu                     # parité native sous verrou 47391
npm run rust:gpu -- --bench          # six recettes M, 120 + 600, une image en vol
npm run rust:gpu -- --all            # parité puis mesures sous un seul verrou
node scripts/rust/cargo.mjs run --release -p flame-bench -- \
  --recipe bois --tier M --single-in-flight --out artifacts/refonte/C40/essai
```

Le lanceur GPU prend `acquireCampaignLock` avant le build. Les exécutables
lancés directement prennent le même port ; `FLAME_GPU_LOCK_HELD` est réservé
au lanceur parent qui conserve le verrou jusqu'à la fin du processus enfant.
Les sorties Cargo C40 sont isolées des sorties S1 et des shells. Aucune
installation système ni modification des dépendances npm partagées.

Les exports ont un schéma 1, des empreintes des sources et un contrôle de
contenu exact ; ils ne constituent pas un nouveau format de scène produit.
Les générateurs de bruit, masque et LUT s'exécutent à la création : les volumes
exportés servent exclusivement aux tests, sans raccourci d'initialisation.
Tolérances, mesures réellement exécutées et limites :
[journal C40](../../docs/refonte/journal/C40.md).
